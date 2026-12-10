import {
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PCFShadowMap,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { CSS2DRenderer, type CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import type { UserView } from '../api/types'
import { loadAssets, type OfficeAssets } from './assets'
import { createLabel } from './labels'
import type { DeskSlot, OfficeLayout } from './layout'

// Classic isometric view: 45° around the vertical axis, ~35.26° down (camera on the (1,1,1) diagonal).
const VIEW_DIRECTION = new Vector3(1, 1, 1).normalize()
const ELEVATION = Math.asin(VIEW_DIRECTION.y)
const CAMERA_DISTANCE = 60
/** Screen right/up as ground-plane directions (for panning). */
const SCREEN_RIGHT = new Vector3(1, 0, -1).normalize()
const SCREEN_UP_ON_GROUND = new Vector3(-1, 0, -1).normalize().divideScalar(Math.sin(ELEVATION))
const MIN_ZOOM = 0.6
const MAX_ZOOM = 3

const COLORS = {
  background: '#e8ecf3',
  floor: '#f7f8fb',
  wallLeft: '#dfe5ee',
  wallBack: '#d2d9e5',
}
const WALL_HEIGHT = 2.6
const WALL_THICKNESS = 0.15

interface DeskObjects {
  group: Group
  plate?: CSS2DObject
  /** Name + colour the plate shows, to skip no-op updates. */
  plateKey?: string
}

/**
 * The isometric office: room, desks with name plates, library and door. Pan by dragging, zoom with
 * the wheel (both clamped), no rotation. Renders in a requestAnimationFrame loop paused while the
 * tab is hidden.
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
  /** Geometries/materials created per layout (model templates are shared and never disposed here). */
  private readonly owned: { dispose(): void }[] = []
  private readonly owners = new Map<number, UserView>()
  private desks = new Map<number, DeskObjects>()
  private layout?: OfficeLayout
  private assets?: OfficeAssets
  private viewSize = 20
  private frame = 0
  private disposed = false
  private drag?: { x: number; y: number }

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

    this.scene.background = new Color(COLORS.background)
    this.scene.add(new HemisphereLight('#ffffff', '#c9d1de', 2.2))
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0005
    this.sun.shadow.normalBias = 0.02
    this.scene.add(this.sun, this.sun.target, this.roomGroup)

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
    document.addEventListener('visibilitychange', this.onVisibilityChange)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()
    this.start()
  }

  /** Loads the 3D models and fills the room; rejects when they cannot be loaded (callers may retry). */
  async loadModels(): Promise<void> {
    const assets = await loadAssets()
    if (this.disposed) return
    this.assets = assets
    this.rebuild()
  }

  setLayout(layout: OfficeLayout) {
    this.layout = layout
    const { width, depth } = layout.room
    this.viewSize = Math.max(8, (width + depth) * 0.56)
    this.target.set(0, 0, 0)
    this.camera.zoom = 1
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

  setDeskOwner(index: number, user: UserView | null) {
    if (user) this.owners.set(index, user)
    else this.owners.delete(index)
    const desk = this.desks.get(index)
    if (desk) this.updatePlate(desk, user)
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    const canvas = this.renderer.domElement
    canvas.removeEventListener('pointerdown', this.onPointerDown)
    canvas.removeEventListener('pointermove', this.onPointerMove)
    canvas.removeEventListener('pointerup', this.onPointerUp)
    canvas.removeEventListener('pointercancel', this.onPointerUp)
    canvas.removeEventListener('lostpointercapture', this.onLostPointerCapture)
    canvas.removeEventListener('wheel', this.onWheel)
    this.clearRoom()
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
    this.buildRoom(layout)
    const assets = this.assets
    if (!assets) return
    for (const slot of layout.desks) {
      const desk: DeskObjects = { group: this.buildDesk(assets, slot) }
      this.roomGroup.add(desk.group)
      this.desks.set(slot.index, desk)
      this.updatePlate(desk, this.owners.get(slot.index) ?? null)
    }
    this.buildLibrary(assets, layout)
    this.buildDecor(assets, layout)
  }

  private clearRoom() {
    for (const { plate } of this.desks.values()) plate?.removeFromParent()
    this.desks = new Map()
    // CSS2DObjects leave their element in the label layer when removed from the scene graph.
    this.labelRenderer.domElement.replaceChildren()
    this.roomGroup.clear()
    for (const o of this.owned.splice(0)) o.dispose()
  }

  private box(width: number, height: number, depth: number, color: string): Mesh {
    const geometry = new BoxGeometry(width, height, depth)
    const material = new MeshStandardMaterial({ color, roughness: 0.95 })
    this.owned.push(geometry, material)
    const mesh = new Mesh(geometry, material)
    mesh.receiveShadow = true
    return mesh
  }

  private buildRoom({ room }: OfficeLayout) {
    const { width, depth } = room
    const floor = this.box(width, 0.1, depth, COLORS.floor)
    floor.position.y = -0.05
    const back = this.box(width + WALL_THICKNESS, WALL_HEIGHT, WALL_THICKNESS, COLORS.wallBack)
    back.position.set(-WALL_THICKNESS / 2, WALL_HEIGHT / 2, -depth / 2 - WALL_THICKNESS / 2)
    const left = this.box(WALL_THICKNESS, WALL_HEIGHT, depth, COLORS.wallLeft)
    left.position.set(-width / 2 - WALL_THICKNESS / 2, WALL_HEIGHT / 2, 0)
    this.roomGroup.add(floor, back, left)
  }

  private buildDesk(assets: OfficeAssets, slot: DeskSlot): Group {
    const { furniture } = assets
    const group = new Group()
    group.position.set(slot.position[0], 0, slot.position[1])
    // Desk frame: the seated person looks along -z (towards the monitor).
    group.rotation.y = slot.facing - Math.PI
    const deskHeight = furniture.desk.size.y

    const desk = assets.instance('desk')
    group.add(desk)
    const monitor = assets.instance('monitor')
    monitor.position.set(0, deskHeight, -furniture.desk.size.z / 2 + furniture.monitor.size.z)
    const keyboard = assets.instance('keyboard')
    keyboard.position.set(0, deskHeight, furniture.desk.size.z * 0.15)
    const chair = assets.instance('chair')
    chair.position.set(slot.seat[0] - slot.position[0], 0, slot.seat[1] - slot.position[1])
    chair.rotation.y = Math.PI
    group.add(monitor, keyboard, chair)
    return group
  }

  private updatePlate(desk: DeskObjects, user: UserView | null) {
    const key = user ? `${user.displayName}\u0000${user.color}` : undefined
    if (key === desk.plateKey) return
    desk.plate?.removeFromParent()
    desk.plate?.element.remove()
    desk.plate = undefined
    desk.plateKey = key
    if (!user || !this.assets) return
    const plate = createLabel(user.displayName, 'desk-plate')
    plate.element.style.backgroundColor = user.color
    // On the front edge of the desk, on the seated person's side.
    plate.position.set(0, this.assets.furniture.desk.size.y + 0.05, this.assets.furniture.desk.size.z / 2 + 0.1)
    desk.group.add(plate)
    desk.plate = plate
  }

  private buildLibrary(assets: OfficeAssets, layout: OfficeLayout) {
    const bookcaseWidth = assets.furniture.bookcase.size.x
    const shelfHeights = [0.12, 0.48, 0.84, 1.2].map(h => (h * assets.furniture.bookcase.size.y) / 1.76)
    for (const shelf of layout.shelves) {
      const group = new Group()
      group.position.set(shelf.position[0], 0, shelf.position[1])
      group.rotation.y = shelf.facing
      for (let i = -1; i <= 1; i++) {
        const bookcase = assets.instance('bookcase')
        bookcase.position.x = i * bookcaseWidth
        group.add(bookcase)
        shelfHeights.forEach((h, row) => {
          if ((row + i) % 3 === 0) return // leave some gaps
          const books = assets.instance('books')
          books.position.set(i * bookcaseWidth + (row % 2 ? -0.15 : 0.15), h, 0)
          group.add(books)
        })
      }
      this.roomGroup.add(group)
    }
  }

  private buildDecor(assets: OfficeAssets, layout: OfficeLayout) {
    const { width, depth } = layout.room
    const door = assets.instance('door')
    door.position.set(layout.door[0], 0, layout.door[1])
    const rug = assets.instance('rug')
    rug.position.set(0, 0.01, -depth / 2 + 1.5)
    const plantBack = assets.instance('plant')
    plantBack.position.set(-width / 2 + 0.5, 0, -depth / 2 + 0.5)
    const plantRight = assets.instance('plant')
    plantRight.position.set(width / 2 - 0.5, 0, -depth / 2 + 0.5)
    this.roomGroup.add(door, rug, plantBack, plantRight)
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
  }

  private placeCamera() {
    if (this.layout) {
      const { width, depth } = this.layout.room
      this.target.x = Math.min(width / 2, Math.max(-width / 2, this.target.x))
      this.target.z = Math.min(depth / 2, Math.max(-depth / 2, this.target.z))
    }
    this.camera.position.copy(this.target).addScaledVector(VIEW_DIRECTION, CAMERA_DISTANCE)
    this.camera.lookAt(this.target)
  }

  private start() {
    const loop = () => {
      this.renderer.render(this.scene, this.camera)
      this.labelRenderer.render(this.scene, this.camera)
      this.frame = requestAnimationFrame(loop)
    }
    this.frame = requestAnimationFrame(loop)
  }

  private readonly onVisibilityChange = () => {
    cancelAnimationFrame(this.frame)
    if (!document.hidden && !this.disposed) this.start()
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) return
    this.drag = { x: e.clientX, y: e.clientY }
    this.renderer.domElement.setPointerCapture(e.pointerId)
  }

  private readonly onPointerMove = (e: PointerEvent) => {
    if (!this.drag || !e.isPrimary) return
    const worldPerPixel = this.viewSize / this.camera.zoom / Math.max(1, this.container.clientHeight)
    const dx = (e.clientX - this.drag.x) * worldPerPixel
    const dy = (e.clientY - this.drag.y) * worldPerPixel
    this.drag = { x: e.clientX, y: e.clientY }
    // Dragging moves the floor with the pointer, so the view target moves the other way.
    this.target.addScaledVector(SCREEN_RIGHT, -dx).addScaledVector(SCREEN_UP_ON_GROUND, dy)
    this.placeCamera()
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
    const zoom = this.camera.zoom * Math.exp(-e.deltaY * 0.001)
    this.camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
    this.camera.updateProjectionMatrix()
  }
}
