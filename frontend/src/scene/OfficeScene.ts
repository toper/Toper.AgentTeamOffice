import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  MeshStandardMaterial,
  OrthographicCamera,
  PCFShadowMap,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { CSS2DRenderer, type CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import type { Mesh } from 'three'
import type { SessionView, SubagentView, UserView } from '../api/types'
import { loadAssets, type OfficeAssets } from './assets'
import { Character, type CharacterContext } from './Character'
import { planCharacters, syncArrivals, type CharacterPlan, type DeskMemory, type TaskPlate } from './characterPlan'
import { buildDecor, buildDesk, buildKitchen, buildLibrary, buildLogo, buildRoom, deskTop, monitorScreens, PALETTE, type Track } from './furnishing'
import { createLabel, createTag } from './labels'
import type { OfficeLayout } from './layout'
import { ShelfSpots } from './paths'

// Classic isometric view: 45° around the vertical axis, ~35.26° down (camera on the (1,1,1) diagonal).
const VIEW_DIRECTION = new Vector3(1, 1, 1).normalize()
const ELEVATION = Math.asin(VIEW_DIRECTION.y)
const CAMERA_DISTANCE = 60
/** Screen right/up as ground-plane directions (for panning). */
const SCREEN_RIGHT = new Vector3(1, 0, -1).normalize()
const SCREEN_UP_ON_GROUND = new Vector3(-1, 0, -1).normalize().divideScalar(Math.sin(ELEVATION))
const MIN_ZOOM = 0.6
const MAX_ZOOM = 12
/** While characters only play their in-place clips, frames are drawn at this rate; walking gets every frame. */
const IDLE_FPS = 24
/** When everyone is settled (no walking, no smoothed change due, nobody typing), in-place clips run at this rate. */
const SETTLED_FPS = 12
/**
 * Longest step fed to animations after a pause (e.g. a frame dropped by the browser). Must exceed the
 * slowest regular frame interval (1 / SETTLED_FPS), or settled animations would run slower than real time.
 */
const MAX_FRAME_SECONDS = 2.5 / SETTLED_FPS
/** Below this zoom the labels show less (no title lines, no subagent names): CSS class `far`. */
const FAR_ZOOM = 1.5
/** Below this zoom subagent name tags are hidden (CSS class `compact`), so the arc stays readable. */
const SUBAGENT_LABEL_ZOOM = 2
/** The desk plate on the side panel: share of the desk height, and distance out from the panel. */
const PLATE_HEIGHT = 0.55
const PLATE_OFFSET = 0.03

/** Live office state the characters are planned from (store contents). */
export interface OfficeInput {
  sessions: SessionView[]
  subagents: SubagentView[]
}

interface DeskObjects {
  group: Group
  plate?: CSS2DObject
  /** Name, colour and details the plate shows, to skip no-op updates. */
  plateKey?: string
  /** Who owns the desk, and what their main session works on (the plate's hover details). */
  owner: UserView | null
  task: TaskPlate | null
  /** "+N" for subagents beyond the visible ones. */
  badge?: CSS2DObject
  badgeCount: number
  screens: Mesh[]
  monitorOn: boolean
  memory?: DeskMemory
  /** Session key of the character sitting at the desk (its pose drives the monitor). */
  mainId?: string
}

/**
 * The isometric office: room, desks with name plates, library, coffee corner and door (furniture
 * is built in furnishing.ts), and the characters of everyone working (Character, planned per desk
 * by planCharacters). Pan by dragging, zoom with the wheel (both clamped), no rotation.
 * Renders on demand: every frame while someone walks, IDLE_FPS while a smoothed state change is
 * due (StateSmoother.nextChangeAt), SETTLED_FPS while characters only animate in place, not at all
 * when nothing changes; paused while the tab is hidden.
 */
export class OfficeScene {
  private readonly container: HTMLElement
  private readonly renderer: WebGLRenderer
  private readonly labelRenderer = new CSS2DRenderer()
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera()
  private readonly target = new Vector3()
  private readonly sun = new DirectionalLight('#ffffff', 2.4)
  private readonly roomGroup = new Group()
  private readonly resizeObserver: ResizeObserver
  /** Geometries/materials/textures created per layout (model templates are shared and never disposed here). */
  private readonly owned: { dispose(): void }[] = []
  private readonly track: Track = resource => {
    this.owned.push(resource)
    return resource
  }
  private readonly owners = new Map<number, UserView>()
  private desks = new Map<number, DeskObjects>()
  private layout?: OfficeLayout
  private assets?: OfficeAssets
  private viewSize = 20
  private frame = 0
  private disposed = false
  private readonly charactersGroup = new Group()
  private readonly characters = new Map<string, Character>()
  /** Characters walking out through the door (no longer in the store). */
  private readonly leaving = new Set<Character>()
  private characterContext?: CharacterContext
  private input: OfficeInput = { sessions: [], subagents: [] }
  /** Characters present at the first sync after a (re)build appear in place; later ones come in through the door. */
  private placed = false
  /** Whether setOffice has delivered live data (a snapshot) yet. */
  private hasOffice = false
  private dirty = true
  private lastFrame = 0
  private lastRender = 0
  private readonly screenOn = new MeshStandardMaterial({ color: '#d9efff', emissive: '#8fcfff', emissiveIntensity: 0.6, roughness: 0.4 })
  private readonly screenOff = new MeshStandardMaterial({ color: '#3b4047', roughness: 0.6 })
  private drag?: { x: number; y: number }
  /** Character under the pointer (its details are shown) and the ray used to find it. */
  private hovered?: Character
  private readonly raycaster = new Raycaster()
  private readonly pointer = new Vector2()

  constructor(container: HTMLElement) {
    this.container = container
    this.renderer = new WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    container.appendChild(this.renderer.domElement)

    const labels = this.labelRenderer.domElement
    labels.style.position = 'absolute'
    labels.style.inset = '0'
    labels.style.pointerEvents = 'none'
    container.appendChild(labels)

    this.scene.background = new Color(PALETTE.background)
    this.scene.add(new HemisphereLight('#ffffff', '#c9d1de', 2.2))
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0005
    this.sun.shadow.normalBias = 0.02
    this.scene.add(this.sun, this.sun.target, this.roomGroup, this.charactersGroup)

    const canvas = this.renderer.domElement
    canvas.style.display = 'block'
    // Absolute, so the canvas never props up the container it is sized from.
    canvas.style.position = 'absolute'
    canvas.style.inset = '0'
    canvas.style.touchAction = 'none'
    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerUp)
    canvas.addEventListener('lostpointercapture', this.onLostPointerCapture)
    canvas.addEventListener('wheel', this.onWheel, { passive: false })
    canvas.addEventListener('pointerleave', this.onPointerLeave)
    document.addEventListener('visibilitychange', this.onVisibilityChange)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()
    this.invalidate()
  }

  /** Loads the 3D models and fills the room; rejects when they cannot be loaded (callers may retry). */
  async loadModels(): Promise<void> {
    const assets = await loadAssets()
    if (this.disposed) return
    this.assets = assets
    this.rebuild()
  }

  setLayout(layout: OfficeLayout) {
    // The office grows while people watch it: keep their pan and zoom, frame only the first room.
    const first = !this.layout
    this.layout = layout
    const { width, depth } = layout.room
    this.viewSize = Math.max(8, (width + depth) * 0.56)
    if (first) {
      this.target.set(0, 0, 0)
      this.camera.zoom = 1
    }
    const half = Math.max(width, depth)
    const shadow = this.sun.shadow.camera
    shadow.left = shadow.bottom = -half
    shadow.right = shadow.top = half
    shadow.near = 1
    shadow.far = half * 6
    shadow.updateProjectionMatrix()
    this.sun.position.set(width * 0.4, half * 2, depth * 0.7)
    this.resize()
    this.rebuild()
  }

  /** Canvas background for the app theme (the room keeps its colours; plates follow CSS variables). */
  setTheme(theme: 'light' | 'dark') {
    this.scene.background = new Color(theme === 'dark' ? PALETTE.backgroundDark : PALETTE.background)
    this.invalidate()
  }

  /** Who sits at which desk (desk number → user); desks not in the map are free. One sync for all. */
  setDeskOwners(owners: ReadonlyMap<number, UserView>) {
    this.owners.clear()
    for (const [index, user] of owners) this.owners.set(index, user)
    for (const [index, desk] of this.desks) this.updatePlate(desk, owners.get(index) ?? null, desk.task)
    this.syncCharacters()
  }

  /** New live state: characters come in, change what they do, or leave through the door. */
  setOffice(input: OfficeInput) {
    this.input = input
    this.hasOffice = true
    this.syncCharacters()
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.resizeObserver.disconnect()
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    const canvas = this.renderer.domElement
    canvas.removeEventListener('pointerdown', this.onPointerDown)
    canvas.removeEventListener('pointermove', this.onPointerMove)
    canvas.removeEventListener('pointerup', this.onPointerUp)
    canvas.removeEventListener('pointercancel', this.onPointerUp)
    canvas.removeEventListener('lostpointercapture', this.onLostPointerCapture)
    canvas.removeEventListener('wheel', this.onWheel)
    canvas.removeEventListener('pointerleave', this.onPointerLeave)
    this.clearRoom()
    this.screenOn.dispose()
    this.screenOff.dispose()
    this.sun.dispose()
    this.renderer.forceContextLoss()
    this.renderer.dispose()
    this.renderer.domElement.remove()
    this.labelRenderer.domElement.remove()
  }

  // --- building -------------------------------------------------------------------------------

  private rebuild() {
    this.clearRoom()
    const layout = this.layout
    if (!layout) return
    this.roomGroup.add(buildRoom(this.track, layout))
    const assets = this.assets
    if (!assets) return
    for (const slot of layout.desks) {
      const group = buildDesk(assets, slot)
      const desk: DeskObjects = { group, owner: null, task: null, badgeCount: 0, screens: monitorScreens(group), monitorOn: false }
      for (const screen of desk.screens) screen.material = this.screenOff
      this.roomGroup.add(desk.group)
      this.desks.set(slot.index, desk)
      this.updatePlate(desk, this.owners.get(slot.index) ?? null, null)
    }
    this.roomGroup.add(
      buildLibrary(assets, layout),
      buildLogo(this.track, assets, layout, () => this.invalidate()),
      buildKitchen(assets, layout),
      buildDecor(assets, layout),
    )
    this.characterContext = {
      assets,
      layout,
      shelves: new ShelfSpots(layout.shelves),
      invalidate: () => this.invalidate(),
    }
    this.syncCharacters()
  }

  private clearRoom() {
    this.hovered = undefined
    for (const character of [...this.characters.values(), ...this.leaving]) character.dispose()
    this.characters.clear()
    this.leaving.clear()
    this.characterContext = undefined
    this.placed = false
    for (const { plate } of this.desks.values()) plate?.removeFromParent()
    this.desks = new Map()
    // CSS2DObjects leave their element in the label layer when removed from the scene graph.
    this.labelRenderer.domElement.replaceChildren()
    this.roomGroup.clear()
    for (const o of this.owned.splice(0)) o.dispose()
    this.invalidate()
  }

  // --- characters -----------------------------------------------------------------------------

  private syncCharacters() {
    const ctx = this.characterContext
    const layout = this.layout
    if (!ctx || !layout) return
    const arrivals = syncArrivals(this.placed, this.hasOffice)
    const plans = new Map<string, CharacterPlan>()
    for (const slot of layout.desks) {
      const desk = this.desks.get(slot.index)
      if (!desk) continue
      const user = this.owners.get(slot.index)
      const plan = user ? planCharacters(user, this.input.sessions, this.input.subagents, slot, desk.memory) : undefined
      desk.memory = plan?.memory
      desk.mainId = plan?.memory.main
      for (const c of plan?.characters ?? []) plans.set(c.id, c)
      this.updatePlate(desk, desk.owner, plan?.task ?? null)
      this.updateBadge(desk, slot.overflowBadgeSpot, plan?.overflow ?? 0)
    }

    for (const [id, character] of this.characters) {
      if (plans.has(id)) continue
      if (character === this.hovered) this.setHovered(undefined)
      this.characters.delete(id)
      this.leaving.add(character)
      character.leave(() => {
        this.leaving.delete(character)
        character.dispose()
      })
    }
    for (const [id, plan] of plans) {
      const existing = this.characters.get(id)
      if (existing && existing.modelName === plan.model) {
        existing.update(plan)
        continue
      }
      // A new model (the user chose another character): swapped in place, without walking in again.
      const character = new Character(ctx, plan)
      this.characters.set(id, character)
      this.charactersGroup.add(character.root)
      if (existing) {
        if (existing === this.hovered) this.setHovered(undefined)
        character.takePlaceOf(existing)
        existing.dispose()
      } else if (arrivals.mode === 'enter') character.enter()
      else character.placeAtHome()
    }
    this.placed = arrivals.placed
    this.updateMonitors()
    this.invalidate()
  }

  private updateBadge(desk: DeskObjects, [x, z]: [number, number], count: number) {
    if (count === desk.badgeCount) return
    desk.badgeCount = count
    desk.badge?.removeFromParent()
    desk.badge?.element.remove()
    desk.badge = undefined
    if (count <= 0) return
    desk.badge = createLabel(`+${count}`, 'overflow-badge')
    desk.badge.position.set(x, 0.1, z)
    this.roomGroup.add(desk.badge)
  }

  /** Monitors glow while the person at the desk works, and are dimmed when idle or nobody is there. */
  private updateMonitors() {
    for (const desk of this.desks.values()) {
      const main = desk.mainId ? this.characters.get(desk.mainId) : undefined
      const on = !!main && main.pose.monitorOn
      if (on === desk.monitorOn) continue
      desk.monitorOn = on
      for (const screen of desk.screens) screen.material = on ? this.screenOn : this.screenOff
      this.invalidate()
    }
  }

  /** Name plate on the desk; what the main session works on shows only while the pointer is over it. */
  private updatePlate(desk: DeskObjects, user: UserView | null, task: TaskPlate | null) {
    desk.owner = user
    desk.task = task
    const details = task ? task.tooltip.split('\n') : []
    const key = user ? JSON.stringify([user.displayName, user.color, details]) : undefined
    if (key === desk.plateKey) return
    desk.plate?.removeFromParent()
    desk.plate?.element.remove()
    desk.plate = undefined
    desk.plateKey = key
    if (!user || !this.assets) return
    const plate = createTag(user.displayName, details, 'desk-plate')
    plate.element.querySelector<HTMLElement>('.tag-name')!.style.backgroundColor = user.color
    // On the desk's side panel facing the camera (+z, the free end: pairs stand apart along z), half
    // way up, so it covers neither the seated person nor the desk top. Set in the desk's rotated frame.
    const reach = this.assets.furniture.desk.size.x / 2 + PLATE_OFFSET
    const turn = desk.group.rotation.y
    plate.position.set(-reach * Math.sin(turn), deskTop(this.assets) * PLATE_HEIGHT, reach * Math.cos(turn))
    desk.group.add(plate)
    desk.plate = plate
    if (this.hovered?.kind === 'main' && this.hovered.id === desk.mainId) plate.element.classList.add('hovered')
    this.invalidate()
  }

  // --- view -----------------------------------------------------------------------------------

  private resize() {
    const width = Math.max(1, this.container.clientWidth)
    const height = Math.max(1, this.container.clientHeight)
    const aspect = width / height
    this.camera.left = (-this.viewSize * aspect) / 2
    this.camera.right = (this.viewSize * aspect) / 2
    this.camera.top = this.viewSize / 2
    this.camera.bottom = -this.viewSize / 2
    this.camera.near = 0.1
    this.camera.far = CAMERA_DISTANCE * 3
    this.camera.updateProjectionMatrix()
    this.placeCamera()
    this.renderer.setSize(width, height)
    this.labelRenderer.setSize(width, height)
    this.invalidate()
  }

  private placeCamera() {
    if (this.layout) {
      const { width, depth } = this.layout.room
      this.target.x = Math.min(width / 2, Math.max(-width / 2, this.target.x))
      this.target.z = Math.min(depth / 2, Math.max(-depth / 2, this.target.z))
    }
    this.camera.position.copy(this.target).addScaledVector(VIEW_DIRECTION, CAMERA_DISTANCE)
    this.camera.lookAt(this.target)
    this.invalidate()
  }

  /** Asks for a frame (something changed); starts the loop if it is stopped. */
  private invalidate() {
    this.dirty = true
    if (this.frame || this.disposed || document.hidden) return
    this.lastFrame = performance.now()
    this.frame = requestAnimationFrame(this.loop)
  }

  private readonly loop = (now: number) => {
    this.frame = 0
    const animating = this.characters.size + this.leaving.size > 0
    let moving = false
    let pending = false
    for (const c of [...this.characters.values(), ...this.leaving]) {
      moving ||= c.moving
      pending ||= c.pending || c.lively
    }
    const fps = pending ? IDLE_FPS : SETTLED_FPS
    if (this.dirty || moving || (animating && now - this.lastRender >= 1000 / fps)) {
      const dt = Math.min(MAX_FRAME_SECONDS, (now - this.lastFrame) / 1000)
      this.lastFrame = now
      this.lastRender = now
      this.dirty = false
      for (const c of [...this.characters.values(), ...this.leaving]) c.tick(dt)
      this.updateMonitors()
      this.labelRenderer.domElement.classList.toggle('far', this.camera.zoom < FAR_ZOOM)
      this.labelRenderer.domElement.classList.toggle('compact', this.camera.zoom < SUBAGENT_LABEL_ZOOM)
      this.renderer.render(this.scene, this.camera)
      this.labelRenderer.render(this.scene, this.camera)
    }
    // A tick may have invalidated (and so already scheduled the next frame): never run two loops.
    if ((animating || this.dirty) && !this.frame) this.frame = requestAnimationFrame(this.loop)
  }

  private readonly onVisibilityChange = () => {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    if (!document.hidden) this.invalidate()
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) return
    this.drag = { x: e.clientX, y: e.clientY }
    this.renderer.domElement.setPointerCapture(e.pointerId)
  }

  private readonly onPointerMove = (e: PointerEvent) => {
    if (!e.isPrimary) return
    if (!this.drag) return this.hoverAt(e.clientX, e.clientY)
    const worldPerPixel = this.viewSize / this.camera.zoom / Math.max(1, this.container.clientHeight)
    const dx = (e.clientX - this.drag.x) * worldPerPixel
    const dy = (e.clientY - this.drag.y) * worldPerPixel
    this.drag = { x: e.clientX, y: e.clientY }
    // Dragging moves the floor with the pointer, so the view target moves the other way.
    this.target.addScaledVector(SCREEN_RIGHT, -dx).addScaledVector(SCREEN_UP_ON_GROUND, dy)
    this.placeCamera()
  }

  private readonly onPointerLeave = () => this.setHovered(undefined)

  /** Shows the details of the character under the pointer (the nearest one when several overlap). */
  private hoverAt(clientX: number, clientY: number) {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const areas = [...this.characters.values()].filter(c => !c.isLeaving).map(c => c.hitArea)
    const [hit] = this.raycaster.intersectObjects(areas, false)
    this.setHovered(hit?.object.userData.character as Character | undefined)
  }

  private setHovered(character: Character | undefined) {
    if (character === this.hovered) return
    for (const [c, on] of [
      [this.hovered, false],
      [character, true],
    ] as const) {
      if (!c) continue
      c.setHovered(on)
      // A seated person's details are on the desk plate (their own tag is hidden then).
      if (c.kind !== 'main') continue
      for (const desk of this.desks.values())
        if (desk.mainId === c.id) desk.plate?.element.classList.toggle('hovered', on)
    }
    this.hovered = character
  }

  private readonly onLostPointerCapture = () => {
    this.drag = undefined
  }

  private readonly onPointerUp = (e: PointerEvent) => {
    if (!e.isPrimary) return
    this.drag = undefined
    if (this.renderer.domElement.hasPointerCapture(e.pointerId))
      this.renderer.domElement.releasePointerCapture(e.pointerId)
  }

  private readonly onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const height = Math.max(1, this.container.clientHeight)
    const before = this.viewSize / this.camera.zoom / height
    const zoom = this.camera.zoom * Math.exp(-e.deltaY * 0.001)
    this.camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
    this.camera.updateProjectionMatrix()
    // Zoom towards the pointer: the floor point under it stays put (pan by the change in scale).
    const rect = this.renderer.domElement.getBoundingClientRect()
    const shift = before - this.viewSize / this.camera.zoom / height
    const sx = e.clientX - rect.left - rect.width / 2
    const sy = e.clientY - rect.top - rect.height / 2
    this.target.addScaledVector(SCREEN_RIGHT, sx * shift).addScaledVector(SCREEN_UP_ON_GROUND, -sy * shift)
    this.placeCamera()
  }
}
