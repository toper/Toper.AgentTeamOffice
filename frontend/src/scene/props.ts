import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Matrix4, type Object3D } from 'three'
import type { Act } from './animations'
import type { Arm } from './typingPose'

/** Small things people hold. Geometries and materials are shared by everyone and live as long as the module. */
export type Prop = 'phone' | 'cup' | 'papers'

const phoneGeometry = new BoxGeometry(0.15, 0.012, 0.075)
const phoneMaterial = new MeshStandardMaterial({ color: '#23272e', roughness: 0.4 })
const cupGeometry = new CylinderGeometry(0.04, 0.03, 0.095, 16)
const cupMaterial = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 })
const paperGeometry = new BoxGeometry(0.22, 0.28, 0.025)
const paperMaterial = new MeshStandardMaterial({ color: '#fdfdfb', roughness: 0.9 })

const PROPS: Partial<Record<Act, Prop>> = { phoneCall: 'phone', phoneText: 'phone', coffee: 'cup', tidy: 'papers' }

export const propFor = (act: Act): Prop | undefined => PROPS[act]

export function createPapers(): Mesh {
  const papers = new Mesh(paperGeometry, paperMaterial)
  papers.castShadow = true
  return papers
}

/** Centre of the held thing from the wrist: along the fingers and out of the palm (metres of the model). */
const HOLD = { phone: { along: 0.08, out: 0.03 }, cup: { along: 0.085, out: 0.045 } } as const

/** A phone or a cup in the palm of the hand; add it to `arm.hand`. Its x is along the fingers, its y out of the palm. */
export function createHeld(prop: 'phone' | 'cup', arm: Arm): Object3D {
  const x = arm.forward.clone().normalize()
  // Out of the palm: thumb side × fingers, mirrored between the hands.
  const y = x.clone().cross(arm.across).normalize().multiplyScalar(arm.side === 'R' ? -1 : 1)
  const z = x.clone().cross(y)
  const holder = new Group()
  holder.quaternion.copy(new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z)))
  holder.position.copy(x.clone().multiplyScalar(HOLD[prop].along)).addScaledVector(y, HOLD[prop].out)
  const thing = new Mesh(prop === 'phone' ? phoneGeometry : cupGeometry, prop === 'phone' ? phoneMaterial : cupMaterial)
  // A cup stands across the fingers.
  if (prop === 'cup') thing.rotation.x = Math.PI / 2
  holder.add(thing)
  return holder
}
