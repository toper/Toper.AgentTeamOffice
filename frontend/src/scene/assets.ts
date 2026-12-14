import { AnimationClip, Box3, Group, Mesh, MeshStandardMaterial, Vector3, type Bone, type KeyframeTrack, type Material, type Object3D } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'

/** Kenney furniture is about half our scene scale (a desk is ~0.73 wide natively). Characters are in metres. */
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
  plantSmall1: 'plantSmall1',
  plantSmall3: 'plantSmall3',
  table: 'tableRound',
  kitchenChair: 'chairModernCushion',
  counter: 'kitchenCabinet',
  coffeeMachine: 'kitchenCoffeeMachine',
} as const

export type FurnitureName = keyof typeof FURNITURE

/** Microsoft Rocketbox avatars (MIT, see public/models/characters/README.md), in metres. */
export const CHARACTERS = [
  'business-female-01',
  'business-female-02',
  'business-female-03',
  'business-female-04',
  'female-adult-02',
  'female-adult-04',
  'female-adult-05',
  'female-adult-08',
  'female-adult-09',
  'female-adult-11',
  'female-adult-12',
  'female-adult-13',
  'female-adult-14',
  'female-adult-15',
  'female-adult-17',
  'business-male-01',
  'business-male-02',
  'business-male-03',
  'business-male-05',
  'business-male-06',
  'business-male-07',
  'male-adult-01',
  'male-adult-02',
  'male-adult-03',
  'male-adult-04',
  'male-adult-08',
  'male-adult-09',
  'male-adult-12',
  'male-adult-13',
  'male-adult-16',
] as const

export type CharacterName = (typeof CHARACTERS)[number]

/** Which animation set (skeleton proportions) a model uses. */
export type CharacterBody = 'female' | 'male'

export const CHARACTER_BODY: Record<CharacterName, CharacterBody> = {
  'business-female-01': 'female',
  'business-female-02': 'female',
  'business-female-03': 'female',
  'business-female-04': 'female',
  'female-adult-02': 'female',
  'female-adult-04': 'female',
  'female-adult-05': 'female',
  'female-adult-08': 'female',
  'female-adult-09': 'female',
  'female-adult-11': 'female',
  'female-adult-12': 'female',
  'female-adult-13': 'female',
  'female-adult-14': 'female',
  'female-adult-15': 'female',
  'female-adult-17': 'female',
  'business-male-01': 'male',
  'business-male-02': 'male',
  'business-male-03': 'male',
  'business-male-05': 'male',
  'business-male-06': 'male',
  'business-male-07': 'male',
  'male-adult-01': 'male',
  'male-adult-02': 'male',
  'male-adult-03': 'male',
  'male-adult-04': 'male',
  'male-adult-08': 'male',
  'male-adult-09': 'male',
  'male-adult-12': 'male',
  'male-adult-13': 'male',
  'male-adult-16': 'male',
}

/** Names shown in the character picker (profile, admin panel). */
export const CHARACTER_LABELS: Record<CharacterName, string> = {
  'business-female-01': 'Ciemny garnitur',
  'business-female-02': 'Czerwony żakiet',
  'business-female-03': 'Brązowy żakiet',
  'business-female-04': 'Garnitur w prążki',
  'female-adult-02': 'Kremowy sweter',
  'female-adult-04': 'Skórzana kurtka',
  'female-adult-05': 'Różowa koszula',
  'female-adult-08': 'Szara koszulka',
  'female-adult-09': 'Marynarka z naszyjnikiem',
  'female-adult-11': 'Brązowa bluzka',
  'female-adult-12': 'Bluza z kapturem',
  'female-adult-13': 'Szara kamizelka',
  'female-adult-14': 'Beżowa marynarka',
  'female-adult-15': 'Fioletowa koszula',
  'female-adult-17': 'Zielona koszulka',
  'business-male-01': 'Czerwony krawat',
  'business-male-02': 'Granatowy garnitur',
  'business-male-03': 'Turkusowy krawat',
  'business-male-05': 'Garnitur z krawatem',
  'business-male-06': 'Biała koszula',
  'business-male-07': 'Krawat w paski',
  'male-adult-01': 'Polo w paski',
  'male-adult-02': 'Beżowy sweter',
  'male-adult-03': 'Tweedowa marynarka',
  'male-adult-04': 'Kurtka z kapturem',
  'male-adult-08': 'Niebieska koszula',
  'male-adult-09': 'Czarny T-shirt',
  'male-adult-12': 'Kurtka jeansowa',
  'male-adult-13': 'Sweter w romby',
  'male-adult-16': 'Niebieski T-shirt',
}

export function isCharacterName(id: string | null | undefined): id is CharacterName {
  return typeof id === 'string' && (CHARACTERS as readonly string[]).includes(id)
}

/** Pre-rendered picture for the picker (made by portraits.ts, see public/models/characters/README.md). */
export function portraitUrl(name: CharacterName): string {
  return `${MODELS_URL}/characters/portraits/${name}.webp`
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

// Rocketbox models use meshopt-compressed geometry.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

/** Loaded once per URL; a failed load is not cached, so a later call can retry. */
function cached<T>(cache: Map<string, Promise<T>>, url: string, load: (url: string) => Promise<T>): Promise<T> {
  let promise = cache.get(url)
  if (!promise) {
    promise = load(url)
    promise.catch(() => cache.delete(url))
    cache.set(url, promise)
  }
  return promise
}

/** Normalised templates per URL: a retry after a partial failure reuses the ones already loaded. */
const modelCache = new Map<string, Promise<ModelTemplate>>()
const clipCache = new Map<string, Promise<AnimationClip[]>>()
const characterCache = new Map<string, Promise<CharacterTemplate>>()

const loadModel = (url: string) => cached(modelCache, url, u => loader.loadAsync(u).then(gltf => normalise(gltf, MODEL_SCALE)))

/** The clips of an animation set, only their bone tracks (the face tracks target morphs our meshes do not bind). */
const loadClips = (url: string) =>
  cached(clipCache, url, u =>
    loader.loadAsync(u).then(gltf => gltf.animations.map(c => new AnimationClip(c.name, c.duration, c.tracks.filter(t => isBoneTrack(t))))),
  )

const isBoneTrack = (track: KeyframeTrack) => track.name.startsWith('Bip01')
const PELVIS_POSITION = /^Bip01[_ ]Pelvis\.position$/

/**
 * The animation set fitted to one model: the pelvis track keeps the clip's height changes (sitting
 * lowers it) scaled to this model's leg length, but not its forward drift, because Character moves the
 * whole character itself (walking clips have root motion).
 */
export function fitClips(clips: readonly AnimationClip[], pelvisHeight: number): AnimationClip[] {
  // The set's own standing pelvis height (its idle clip); without one the clips keep their heights.
  const rigHeight = clips.find(c => c.name === 'idle')?.tracks.find(t => PELVIS_POSITION.test(t.name))?.values[1] ?? 0
  const ratio = rigHeight > 0 ? pelvisHeight / rigHeight : 1
  return clips.map(clip => {
    const track = clip.tracks.find(t => PELVIS_POSITION.test(t.name))
    if (!track) return clip
    const values = track.values.slice()
    for (let i = 0; i < values.length; i += 3) {
      values[i] = 0
      values[i + 1] *= ratio
      values[i + 2] = 0
    }
    const fitted = track.clone()
    fitted.values = values
    return new AnimationClip(clip.name, clip.duration, clip.tracks.map(t => (t === track ? fitted : t)))
  })
}

function normalise(gltf: GLTF, scale: number): ModelTemplate {
  const model = gltf.scene
  model.scale.setScalar(scale)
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

/** A character with the clips of its body type fitted to it (loaded once, then cached). */
export function loadCharacter(name: CharacterName): Promise<CharacterTemplate> {
  const url = `${MODELS_URL}/characters/${name}.glb`
  return cached(characterCache, url, async u => {
    const [gltf, clips] = await Promise.all([loader.loadAsync(u), loadClips(`${MODELS_URL}/characters/anims-${CHARACTER_BODY[name]}.glb`)])
    let pelvis = 0
    gltf.scene.traverse(o => {
      if ((o as Bone).isBone && /^Bip01[_ ]Pelvis$/.test(o.name)) pelvis = o.position.y
    })
    return { ...normalise(gltf, 1), animations: pelvis > 0 ? fitClips(clips, pelvis) : clips }
  })
}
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
