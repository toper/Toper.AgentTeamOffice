import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  OrthographicCamera,
  PCFShadowMap,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { CSS2DRenderer, type CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import type { UserView } from '../api/types'
import { loadAssets, type OfficeAssets } from './assets'
import { buildDecor, buildDesk, buildKitchen, buildLibrary, buildRoom, deskTop, PALETTE, type Track } from './furnishing'
import { createLabel } from './labels'
import type { OfficeLayout } from './layout'

// Classic isometric view: 45° around the vertical axis, ~35.26° down (camera on the (1,1,1) diagonal).
const VIEW_DIRECTION = new Vector3(1, 1, 1).normalize()
const ELEVATION = Math.asin(VIEW_DIRECTION.y)
const CAMERA_DISTANCE = 60
/** Screen right/up as ground-plane directions (for panning). */
const SCREEN_RIGHT = new Vector3(1, 0, -1).normalize()
const SCREEN_UP_ON_GROUND = new Vector3(-1, 0, -1).normalize().divideScalar(Math.sin(ELEVATION))
const MIN_ZOOM = 0.6
const MAX_ZOOM = 3


interface DeskObjects {
  group: Group
  plate?: CSS2DObject
  /** Name + colour the plate shows, to skip no-op updates. */
  plateKey?: string
}

/**
 * The isometric office: room, desks with name plates, library, coffee corner and door (furniture
 * is built in furnishing.ts). Pan by dragging, zoom with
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

    this.scene.background = new Color(PALETTE.background)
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
    this.roomGroup.add(buildRoom(this.track, layout))
    const assets = this.assets
    if (!assets) return
    for (const slot of layout.desks) {
      const desk: DeskObjects = { group: buildDesk(assets, slot) }
      this.roomGroup.add(desk.group)
      this.desks.set(slot.index, desk)
      this.updatePlate(desk, this.owners.get(slot.index) ?? null)
    }
    this.roomGroup.add(buildLibrary(assets, layout), buildKitchen(assets, layout), buildDecor(assets, layout))
  }

  private clearRoom() {
    for (const { plate } of this.desks.values()) plate?.removeFromParent()
    this.desks = new Map()
    // CSS2DObjects leave their element in the label layer when removed from the scene graph.
    this.labelRenderer.domElement.replaceChildren()
    this.roomGroup.clear()
    for (const o of this.owned.splice(0)) o.dispose()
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
    plate.position.set(0, deskTop(this.assets) + 0.05, this.assets.furniture.desk.size.z / 2 + 0.1)
    desk.group.add(plate)
    desk.plate = plate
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
