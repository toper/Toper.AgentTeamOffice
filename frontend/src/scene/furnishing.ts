import {
  BoxGeometry,
  CanvasTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type Material,
  type Object3D,
} from 'three'
import type { OfficeAssets, Recolor } from './assets'
import { KEYBOARD_SHARE, type DeskSlot, type OfficeLayout, type Point } from './layout'

/** Colours of the real office: grey striped carpet, white desks, black chairs, light-grey walls. */
export const PALETTE = {
  background: '#e9ebee',
  /** Canvas clear colour in the dark theme (the room itself keeps its colours). */
  backgroundDark: '#0b2233',
  carpet: '#8a8d91',
  carpetStripe: '#83868a',
  wall: '#e2e4e7',
  frame: '#d3d6da',
  glass: '#9fb1c1',
  blinds: 'rgba(238, 240, 243, 0.92)',
}

const DESK: Recolor = { wood: '#f6f6f4', metal: '#b8bdc3' }
const MONITOR: Recolor = { metalDark: '#1f2124' }
const KEYBOARD: Recolor = { metalDark: '#2a2c2f', metalMedium: '#3a3d40' }
const MOUSE: Recolor = { metalDark: '#2a2c2f', metalMedium: '#3a3d40' }
const OFFICE_CHAIR: Recolor = { carpet: '#26282b', metalMedium: '#3b3e42' }
const CABINET: Recolor = { wood: '#f4f4f2', metal: '#c3c8cd' }
const KITCHEN_TABLE: Recolor = { wood: '#f7f7f5' }
const KITCHEN_CHAIR: Recolor = { carpetBlue: '#5aa865', metal: '#3f7f4b' }
const DOOR: Recolor = { wood: '#e6e8eb' }
const COUNTER: Recolor = { wood: '#f4f4f2', woodDark: '#d9dcdf' }

const WALL_HEIGHT = 2.6
const WALL_THICKNESS = 0.15
const CABINET_HEIGHT_SCALE = 1.15

/** Company logo on the back wall above the cabinets (public/brand), width / height of the image. */
const LOGO_URL = '/brand/pirios-logo.png'
const LOGO_ASPECT = 1000 / 243
const LOGO_MAX_HEIGHT = 0.75
/** Free wall left above the cabinets and under the ceiling edge. */
const LOGO_MARGIN = 0.06

/** Collects geometries, materials and textures created here so the scene can dispose them. */
export type Track = <T extends { dispose(): void }>(resource: T) => T

const at = <T extends Object3D>(object: T, [x, z]: Point, y = 0): T => {
  object.position.set(x, y, z)
  return object
}

function box(track: Track, width: number, height: number, depth: number, material: Material): Mesh {
  const mesh = new Mesh(track(new BoxGeometry(width, height, depth)), material)
  mesh.receiveShadow = true
  return mesh
}

const matte = (track: Track, color: string) => track(new MeshStandardMaterial({ color, roughness: 0.95 }))

/** Small repeating canvas texture (stripes for the carpet and the blinds). */
function stripes(track: Track, width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = track(new CanvasTexture(canvas))
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  return texture
}

/** Striped grey carpet, a light-grey back wall and a glazed exterior wall with blinds on the left. */
export function buildRoom(track: Track, { room }: OfficeLayout): Group {
  const { width, depth } = room
  const group = new Group()

  const carpet = stripes(track, 16, 4, g => {
    g.fillStyle = PALETTE.carpet
    g.fillRect(0, 0, 16, 4)
    g.fillStyle = PALETTE.carpetStripe
    g.fillRect(0, 0, 3, 4)
  })
  carpet.repeat.set(width * 2, 1)
  const floor = box(track, width, 0.1, depth, track(new MeshStandardMaterial({ map: carpet, roughness: 1 })))
  floor.position.y = -0.05

  const back = box(track, width + WALL_THICKNESS, WALL_HEIGHT, WALL_THICKNESS, matte(track, PALETTE.wall))
  back.position.set(-WALL_THICKNESS / 2, WALL_HEIGHT / 2, -depth / 2 - WALL_THICKNESS / 2)
  group.add(floor, back, buildGlazedWall(track, width, depth))
  return group
}

function buildGlazedWall(track: Track, width: number, depth: number): Group {
  const group = new Group()
  group.position.x = -width / 2 - WALL_THICKNESS / 2
  const frame = matte(track, PALETTE.frame)
  const sillHeight = 0.35
  const headerHeight = 0.15
  const glassHeight = WALL_HEIGHT - sillHeight - headerHeight

  const sill = box(track, WALL_THICKNESS, sillHeight, depth, frame)
  sill.position.y = sillHeight / 2
  const header = box(track, WALL_THICKNESS, headerHeight, depth, frame)
  header.position.y = WALL_HEIGHT - headerHeight / 2
  const glass = new Mesh(
    track(new BoxGeometry(0.03, glassHeight, depth)),
    track(new MeshStandardMaterial({ color: PALETTE.glass, transparent: true, opacity: 0.55, roughness: 0.2 })),
  )
  glass.position.y = sillHeight + glassHeight / 2
  group.add(sill, header, glass)

  const panes = Math.max(1, Math.round(depth / 1.9))
  for (let i = 0; i <= panes; i++) {
    const mullion = box(track, WALL_THICKNESS + 0.02, WALL_HEIGHT, 0.07, frame)
    mullion.position.set(0, WALL_HEIGHT / 2, -depth / 2 + (i * depth) / panes)
    group.add(mullion)
  }

  // Horizontal blinds, lowered over the upper part of the glass, on the room side.
  const blindsHeight = glassHeight * 0.6
  const slats = stripes(track, 2, 8, g => {
    g.fillStyle = PALETTE.blinds
    g.fillRect(0, 0, 2, 6)
  })
  slats.repeat.set(1, blindsHeight / 0.07)
  const blinds = new Mesh(
    track(new PlaneGeometry(depth, blindsHeight)),
    track(new MeshStandardMaterial({ map: slats, transparent: true, side: DoubleSide, roughness: 0.9 })),
  )
  blinds.rotation.y = Math.PI / 2
  blinds.position.set(WALL_THICKNESS / 2 + 0.03, WALL_HEIGHT - headerHeight - blindsHeight / 2, 0)
  group.add(blinds)
  return group
}

/** Height of the desk top (name plates sit on it). */
export const deskTop = (assets: OfficeAssets) => assets.furniture.desk.size.y

/** The screen faces of a desk's monitors (Kenney material "metal"), to light them up or dim them. */
export function monitorScreens(desk: Group): Mesh[] {
  const screens: Mesh[] = []
  for (const monitor of desk.children.filter(c => c.userData.monitor))
    monitor.traverse(o => {
      if (o instanceof Mesh && !Array.isArray(o.material) && o.material.name === 'metal') screens.push(o)
    })
  return screens
}

/** Small desk plants, used in turn, enlarged a little so they read at the office zoom. */
const DESK_PLANTS = ['plantSmall1', 'plantSmall', 'plantSmall3'] as const
const DESK_PLANT_SCALE = 1.6

/** White desk with two monitors, keyboard, mouse and a black office chair. */
export function buildDesk(assets: OfficeAssets, slot: DeskSlot): Group {
  const { furniture } = assets
  const group = at(new Group(), slot.position)
  // Desk frame: the seated person looks along -z (towards the monitors).
  group.rotation.y = slot.facing - Math.PI
  const top = deskTop(assets)
  const deskDepth = furniture.desk.size.z

  group.add(assets.instance('desk', DESK))
  for (const side of [-1, 1]) {
    const monitor = assets.instance('monitor', MONITOR)
    monitor.scale.setScalar(0.85)
    monitor.position.set(side * 0.34, top, -deskDepth / 2 + 0.2)
    monitor.rotation.y = -side * 0.22 // both turned slightly towards the seat
    monitor.userData.monitor = true
    group.add(monitor)
  }
  // Keyboard and mouse near the front edge, within reach of the seated person.
  group.add(at(assets.instance('keyboard', KEYBOARD), [0, deskDepth * KEYBOARD_SHARE], top))
  group.add(at(assets.instance('mouse', MOUSE), [0.42, deskDepth * KEYBOARD_SHARE], top))
  // A small plant on every other desk, in the front corner away from the mouse; three kinds in turn.
  if (slot.index % 2 === 1) {
    const kind = DESK_PLANTS[Math.floor(slot.index / 2) % DESK_PLANTS.length]
    const plant = at(assets.instance(kind), [-0.6, deskDepth * KEYBOARD_SHARE], top)
    plant.scale.multiplyScalar(DESK_PLANT_SCALE)
    group.add(plant)
  }
  // The group is rotated into the desk frame, so the seat goes in local coordinates: straight
  // behind the desk (+z), at the seat's distance.
  const seatDistance = Math.hypot(slot.seat[0] - slot.position[0], slot.seat[1] - slot.position[1])
  const chair = at(assets.instance('chair', OFFICE_CHAIR), [0, seatDistance])
  chair.rotation.y = Math.PI
  group.add(chair)
  return group
}

/** How many units of `unit` fit in `length` (tolerates float error, e.g. 2.4 / 0.8). */
const fit = (length: number, unit: number) => Math.floor(length / unit + 1e-6)

/** Shelf heights inside the Kenney open bookcases, as fractions of their height. */
const SHELF_LEVELS = { tall: [0.03, 0.27, 0.51, 0.75], low: [0.04, 0.52] }
/** Book colour variants, so the shelves do not repeat one pattern. */
const BOOKS: (Recolor | undefined)[] = [undefined, { carpetDarker: '#3d6fb6' }, { carpetDarker: '#d9a52b' }]

/**
 * The library agents walk to: white open bookcases full of books (tall along the back wall, low
 * under the windows), plus decorative white cabinets with plants on top.
 */
export function buildLibrary(assets: OfficeAssets, layout: OfficeLayout): Group {
  const group = new Group()
  let n = 0
  for (const shelf of layout.shelves) {
    const name = shelf.kind === 'tall' ? 'bookcaseTall' : 'bookcaseLow'
    const size = assets.furniture[name].size
    const run = at(new Group(), shelf.position)
    run.rotation.y = shelf.facing
    const count = Math.max(1, fit(shelf.width, size.x))
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * size.x
      run.add(at(assets.instance(name, CABINET), [x, 0]))
      for (const level of SHELF_LEVELS[shelf.kind])
        for (const side of [-1, 1]) {
          if (++n % 5 === 0) continue // a few gaps look more natural
          const books = at(assets.instance('books', BOOKS[n % BOOKS.length]), [x + side * size.x * 0.22, 0], level * size.y)
          books.scale.setScalar(1.2)
          run.add(books)
        }
    }
    group.add(run)
  }

  const cabinet = assets.furniture.cabinet.size
  const cabinetTop = cabinet.y * CABINET_HEIGHT_SCALE
  for (const cabinets of layout.cabinets) {
    const row = at(new Group(), cabinets.position)
    const count = fit(cabinets.width, cabinet.x)
    const logo = logoSize(cabinetTop, count * cabinet.x)
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * cabinet.x
      const unit = at(assets.instance('cabinet', CABINET), [x, 0])
      unit.scale.y = CABINET_HEIGHT_SCALE
      row.add(unit)
      // Plants stand only beside the logo, so they do not cover it.
      if (logo && Math.abs(x) < logo.width / 2 + cabinet.x / 2) continue
      // Alternate the two plant models; the taller potted plant is halved to match the small one.
      const plant = at(assets.instance(i % 2 ? 'plant' : 'plantSmall'), [x, 0], cabinetTop)
      if (i % 2) plant.scale.setScalar(0.5)
      row.add(plant)
    }
    group.add(row)
  }
  return group
}

/** Size and height of the logo over a cabinet row, or nothing when the wall there is too low or short. */
function logoSize(cabinetTop: number, rowWidth: number) {
  const free = WALL_HEIGHT - cabinetTop - 2 * LOGO_MARGIN
  const height = Math.min(LOGO_MAX_HEIGHT, free, (rowWidth * 0.8) / LOGO_ASPECT)
  if (height < 0.2) return undefined
  return { width: height * LOGO_ASPECT, height, y: cabinetTop + LOGO_MARGIN + free / 2 }
}

/**
 * The company logo as a flat sign on the back wall, centred over each cabinet row. The picture loads
 * in the background; `onLoad` lets the scene redraw then (it renders only on demand).
 */
export function buildLogo(track: Track, assets: OfficeAssets, layout: OfficeLayout, onLoad: () => void): Group {
  const group = new Group()
  const cabinet = assets.furniture.cabinet.size
  const cabinetTop = cabinet.y * CABINET_HEIGHT_SCALE
  for (const cabinets of layout.cabinets) {
    const size = logoSize(cabinetTop, fit(cabinets.width, cabinet.x) * cabinet.x)
    if (!size) continue
    const texture = track(new TextureLoader().load(LOGO_URL, onLoad))
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = 4
    // Unlit, so the brand colour stays the same under the scene lights and in both themes.
    const material = track(new MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }))
    const sign = new Mesh(track(new PlaneGeometry(size.width, size.height)), material)
    // On the wall face just behind the cabinets.
    sign.position.set(cabinets.position[0], size.y, -layout.room.depth / 2 + 0.01)
    group.add(sign)
  }
  return group
}

/** Coffee corner: round white table with green chairs, coffee machine on a small cabinet. */
export function buildKitchen(assets: OfficeAssets, { kitchen }: OfficeLayout): Group {
  const group = new Group()
  group.add(at(assets.instance('table', KITCHEN_TABLE), kitchen.table))
  for (const spot of kitchen.chairs) {
    const chair = at(assets.instance('kitchenChair', KITCHEN_CHAIR), spot)
    chair.rotation.y = Math.atan2(kitchen.table[0] - spot[0], kitchen.table[1] - spot[1])
    group.add(chair)
  }
  const counter = at(assets.instance('counter', COUNTER), kitchen.counter)
  counter.rotation.y = -Math.PI / 2 // front towards the room
  const machine = at(assets.instance('coffeeMachine'), kitchen.counter, assets.furniture.counter.size.y)
  machine.rotation.y = -Math.PI / 2
  group.add(counter, machine)
  return group
}

/** Door and the potted floor plants. */
export function buildDecor(assets: OfficeAssets, layout: OfficeLayout): Group {
  const group = new Group()
  group.add(at(assets.instance('door', DOOR), layout.door))
  layout.plants.forEach((spot, i) => {
    const plant = at(assets.instance('plant'), spot)
    plant.rotation.y = (i * 2.4) % (2 * Math.PI) // not all leaves the same way
    group.add(plant)
  })
  return group
}
