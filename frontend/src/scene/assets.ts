import { Box3, Group, Mesh, Vector3, type AnimationClip, type Object3D } from 'three'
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
  bookcase: 'bookcaseOpen',
  books: 'books',
  door: 'doorway',
  plant: 'pottedPlant',
  rug: 'rugRectangle',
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
  /** Fresh copy of a furniture model (geometry and materials are shared). */
  instance(name: FurnitureName): Object3D
  /** Loaded on first use, then cached. */
  character(name: CharacterName): Promise<CharacterTemplate>
  /** Fresh, independently animatable copy of a character. */
  instanceCharacter(template: CharacterTemplate): Object3D
}

const loader = new GLTFLoader()
const gltfCache = new Map<string, Promise<GLTF>>()

function loadGltf(url: string): Promise<GLTF> {
  let promise = gltfCache.get(url)
  if (!promise) {
    promise = loader.loadAsync(url)
    // A failed load is not cached, so a later call can retry.
    promise.catch(() => gltfCache.delete(url))
    gltfCache.set(url, promise)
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

const characterCache = new Map<CharacterName, Promise<CharacterTemplate>>()

function character(name: CharacterName): Promise<CharacterTemplate> {
  let promise = characterCache.get(name)
  if (!promise) {
    promise = loadGltf(`${MODELS_URL}/characters/character-${name}.glb`).then(gltf => ({
      ...normalise(gltf),
      animations: gltf.animations,
    }))
    promise.catch(() => characterCache.delete(name))
    characterCache.set(name, promise)
  }
  return promise
}

let assetsPromise: Promise<OfficeAssets> | undefined

/** Loads the office models once (cached); characters other than the first load on demand. */
export function loadAssets(): Promise<OfficeAssets> {
  if (!assetsPromise) {
    const names = Object.keys(FURNITURE) as FurnitureName[]
    assetsPromise = Promise.all([
      ...names.map(n => loadGltf(`${MODELS_URL}/furniture/${FURNITURE[n]}.glb`).then(normalise)),
      character(CHARACTERS[0]),
    ]).then(([...loaded]) => {
      const furniture = Object.fromEntries(names.map((n, i) => [n, loaded[i]])) as Record<FurnitureName, ModelTemplate>
      return {
        furniture,
        instance: name => furniture[name].root.clone(),
        character,
        instanceCharacter: template => cloneSkinned(template.root),
      }
    })
    assetsPromise.catch(() => (assetsPromise = undefined))
  }
  return assetsPromise
}
