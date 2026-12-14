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
 * Small pictures of the characters for the picker (profile, admin panel): each model is loaded, put in
 * its idle pose and rendered once into a data URL by one shared offscreen renderer, then cached.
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
  scene.add(new AmbientLight(0xffffff, 1.6))
  const sun = new DirectionalLight(0xffffff, 2.2)
  sun.position.set(2, 4, 5)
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

  // Front three-quarter view, the whole figure in frame.
  const camera = new PerspectiveCamera(30, WIDTH / HEIGHT, 0.01, 100)
  const distance = (size.y * 1.15) / (2 * Math.tan((camera.fov * Math.PI) / 360))
  camera.position.set(centre.x + distance * 0.35, centre.y + size.y * 0.08, centre.z + distance)
  camera.lookAt(centre)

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
