import {
  AmbientLight,
  AnimationMixer,
  Box3,
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  SkinnedMesh,
  Vector3,
  WebGLRenderer,
} from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { loadCharacter, type CharacterName } from './assets'

/**
 * Renders the picker pictures (public/models/characters/portraits/*.webp). The app does not import this:
 * the files are made once, after adding a character, as described in public/models/characters/README.md.
 * Each model is loaded, put in its idle pose and rendered into a data URL by one shared offscreen renderer.
 */
const cache = new Map<CharacterName, Promise<string>>()
let renderer: WebGLRenderer | undefined

const WIDTH = 160
const HEIGHT = 200

function getRenderer(): WebGLRenderer {
  if (!renderer) {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1))
    renderer.setSize(WIDTH, HEIGHT, false)
  }
  return renderer
}

async function render(name: CharacterName): Promise<string> {
  const template = await loadCharacter(name)
  const model = cloneSkinned(template.root)
  const scene = new Scene()
  scene.add(model)
  scene.add(new AmbientLight(0xffffff, 2))
  const sun = new DirectionalLight(0xffffff, 2.6)
  sun.position.set(1.5, 3, 5)
  scene.add(sun)

  const idle = template.animations.find(c => c.name === 'idle') ?? template.animations[0]
  if (idle) {
    const mixer = new AnimationMixer(model)
    mixer.clipAction(idle).play()
    mixer.update(0.4)
  }
  model.updateMatrixWorld(true)
  const box = new Box3().setFromObject(model)
  const size = box.getSize(new Vector3())
  const centre = box.getCenter(new Vector3())

  // Head and shoulders down to the waist, seen slightly from the side, so the face is recognisable.
  const camera = new PerspectiveCamera(30, WIDTH / HEIGHT, 0.01, 100)
  const focus = new Vector3(centre.x, box.min.y + size.y * 0.8, centre.z)
  const distance = (size.y * 0.42) / (2 * Math.tan((camera.fov * Math.PI) / 360))
  camera.position.set(focus.x + distance * 0.3, focus.y + size.y * 0.03, focus.z + distance)
  camera.lookAt(focus)

  const r = getRenderer()
  r.setClearColor(0x000000, 0)
  r.render(scene, camera)
  const url = r.domElement.toDataURL('image/png')
  model.traverse(o => {
    if (o instanceof SkinnedMesh) o.skeleton.dispose()
  })
  return url
}

/** A data URL with the character's picture (rejects when WebGL or the model is not available). */
export function portrait(name: CharacterName): Promise<string> {
  let promise = cache.get(name)
  if (!promise) {
    promise = render(name)
    promise.catch(() => cache.delete(name))
    cache.set(name, promise)
  }
  return promise
}
