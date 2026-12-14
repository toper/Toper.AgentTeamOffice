import { Box3, Group, Mesh, MeshStandardMaterial, Vector3, type AnimationClip, type Material, type Object3D } from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'

/** Kenney models are about half our scene scale (a desk is ~0.73 wide natively). */
export const MODEL_SCALE = 2

const MODELS_URL = '/models'

const FURNITURE = {
  desk: 'desk',
  chair: 'chairDesk',
  monitor: 'computerScreen',
  keyboard: 'computerKeyboard',
  mouse: 'computerMouse',
  cabinet: 'bookcaseClosedDoors',
  bookcaseTall: 'bookcaseOpen',
  bookcaseLow: 'bookcaseOpenLow',
  books: 'books',
  door: 'doorway',
  plant: 'pottedPlant',
  plantSmall: 'plantSmall2',
  table: 'tableRound',
  kitchenChair: 'chairModernCushion',
  counter: 'kitchenCabinet',
  coffeeMachine: 'kitchenCoffeeMachine',
} as const

export type FurnitureName = keyof typeof FURNITURE

export const CHARACTERS = [
  'female-a',
  'female-b',
  'female-c',
  'female-d',
  'male-a',
  'male-b',
  'male-c',
  'male-d',
] as const

export type CharacterName = (typeof CHARACTERS)[number]

/** Names shown in the character picker (profile, admin panel). */
export const CHARACTER_LABELS: Record<CharacterName, string> = {
  'female-a': 'Kobieta A',
  'female-b': 'Kobieta B',
  'female-c': 'Kobieta C',
  'female-d': 'Kobieta D',
  'male-a': 'Mężczyzna A',
  'male-b': 'Mężczyzna B',
  'male-c': 'Mężczyzna C',
  'male-d': 'Mężczyzna D',
}

export function isCharacterName(id: string | null | undefined): id is CharacterName {
  return typeof id === 'string' && (CHARACTERS as readonly string[]).includes(id)
}

/** New base colours by Kenney material name, e.g. `{ wood: '#ffffff' }`. */
export type Recolor = Readonly<Record<string, string>>

/** A model normalised to scene scale, centred on x/z and standing on y = 0. */
export interface ModelTemplate {
  root: Object3D
  size: Vector3
}

export interface CharacterTemplate extends ModelTemplate {
  animations: AnimationClip[]
}

export interface OfficeAssets {
  furniture: Record<FurnitureName, ModelTemplate>
  /**
   * Fresh copy of a furniture model. Geometry and materials are shared; recoloured materials are
   * clones (cached per colour), so the cached templates are never modified.
   */
  instance(name: FurnitureName, recolor?: Recolor): Object3D
  /** Loaded on first use, then cached. */
  character(name: CharacterName): Promise<CharacterTemplate>
  /** Fresh, independently animatable copy of a character. */
  instanceCharacter(template: CharacterTemplate): Object3D
}

const loader = new GLTFLoader()
/** Normalised templates per URL: a retry after a partial failure reuses the ones already loaded. */
const modelCache = new Map<string, Promise<CharacterTemplate>>()

function loadModel(url: string): Promise<CharacterTemplate> {
  let promise = modelCache.get(url)
  if (!promise) {
    promise = loader.loadAsync(url).then(gltf => ({ ...normalise(gltf), animations: gltf.animations }))
    // A failed load is not cached, so a later call can retry.
    promise.catch(() => modelCache.delete(url))
    modelCache.set(url, promise)
  }
  return promise
}

function normalise(gltf: GLTF): ModelTemplate {
  const model = gltf.scene
  model.scale.setScalar(MODEL_SCALE)
  model.traverse(o => {
    if (o instanceof Mesh) {
      o.castShadow = true
      o.receiveShadow = true
    }
  })
  model.updateMatrixWorld(true)
  const box = new Box3().setFromObject(model)
  const centre = box.getCenter(new Vector3())
  model.position.set(-centre.x, -box.min.y, -centre.z)
  const root = new Group()
  root.add(model)
  return { root, size: box.getSize(new Vector3()) }
}

/** A character model normalised to scene scale (loaded once, then cached). */
export const loadCharacter = (name: CharacterName) => loadModel(`${MODELS_URL}/characters/character-${name}.glb`)
const character = loadCharacter

/**
 * Recoloured material clones per template material and colour. They live as long as the shared
 * templates (module lifetime) and are shared by all instances, so OfficeScene must never dispose them.
 */
const tintedCache = new Map<Material, Map<string, Material>>()

function tinted(material: Material, recolor: Recolor): Material {
  const color = recolor[material.name]
  if (!color || !(material instanceof MeshStandardMaterial)) return material
  let byColor = tintedCache.get(material)
  if (!byColor) tintedCache.set(material, (byColor = new Map()))
  let copy = byColor.get(color)
  if (!copy) {
    const clone = material.clone()
    clone.color.set(color)
    byColor.set(color, (copy = clone))
  }
  return copy
}

function instance(template: ModelTemplate, recolor?: Recolor): Object3D {
  const copy = template.root.clone()
  if (recolor)
    copy.traverse(o => {
      if (o instanceof Mesh)
        o.material = Array.isArray(o.material) ? o.material.map(m => tinted(m, recolor)) : tinted(o.material, recolor)
    })
  return copy
}

let assetsPromise: Promise<OfficeAssets> | undefined

/** Loads the office furniture once (cached). Characters are not part of it: `assets.character()` loads them on demand. */
export function loadAssets(): Promise<OfficeAssets> {
  if (!assetsPromise) {
    const names = Object.keys(FURNITURE) as FurnitureName[]
    assetsPromise = Promise.all(names.map(n => loadModel(`${MODELS_URL}/furniture/${FURNITURE[n]}.glb`))).then(loaded => {
      const furniture = {} as Record<FurnitureName, ModelTemplate>
      names.forEach((n, i) => (furniture[n] = loaded[i]))
      return {
        furniture,
        instance: (name, recolor) => instance(furniture[name], recolor),
        character,
        instanceCharacter: template => cloneSkinned(template.root),
      }
    })
    assetsPromise.catch(() => (assetsPromise = undefined))
  }
  return assetsPromise
}
