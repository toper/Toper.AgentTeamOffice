import { Matrix4, Quaternion, Vector3, type Bone, type Object3D } from 'three'

/** One arm of the Rocketbox skeleton, shoulder to fingers. */
export interface Arm {
  side: 'L' | 'R'
  upper: Bone
  fore: Bone
  hand: Bone
  /** Finger joints with their straight (bind pose) rotation. */
  fingers: { bone: Bone; straight: Quaternion }[]
  /** In the hand's own frame: where the fingers point, and the way from the little finger to the index finger. */
  forward: Vector3
  across: Vector3
}

/** Where the wrists go, in the character's frame (it faces +z, its right hand is on the -x side). */
export interface HandTarget {
  /** Distance of each wrist from the middle. */
  side: number
  height: number
  ahead: number
  /** Which way the palms face: down on the keys, towards each other, up, or forward with the fingers up. */
  palm: 'down' | 'in' | 'up' | 'forward'
}

/** Fingers point this far down towards the keys (radians), and a tap adds TAP on top. */
const HAND_PITCH = 0.12
const TAP = 0.22
/** Hands turn this much towards each other (radians). */
const HAND_TOE_IN = 0.2
/** Share of the palm's turn that the forearm takes, so the wrist does not twist alone. */
const FOREARM_ROLL = 0.5

/** The arm's bones in a model in its bind pose; undefined when the skeleton lacks one of them. */
export function findArm(model: Object3D, side: 'L' | 'R'): Arm | undefined {
  const bone = (part: string) => model.getObjectByName(`Bip01_${side}_${part}`) as Bone | undefined
  const [upper, fore, hand, index, little] = ['UpperArm', 'Forearm', 'Hand', 'Finger1', 'Finger4'].map(bone)
  if (!upper || !fore || !hand || !index || !little) return undefined
  const fingers: Arm['fingers'] = []
  // The thumb (Finger0) keeps the clip's pose.
  for (const f of [1, 2, 3, 4])
    for (const joint of ['', '1', '2']) {
      const b = bone(`Finger${f}${joint}`)
      if (b) fingers.push({ bone: b, straight: b.quaternion.clone() })
    }
  const forward = index.position.clone().add(little.position).normalize()
  const across = index.position.clone().sub(little.position).normalize()
  return { side, upper, fore, hand, fingers, forward, across }
}

/** Every bone poseArm turns (to restore them before the mixer runs again). */
export const armJoints = (arm: Arm): Bone[] => [arm.upper, arm.fore, arm.hand, ...arm.fingers.map(f => f.bone)]

const worldPosition = (o: Object3D) => new Vector3().setFromMatrixPosition(o.matrixWorld)

/** Turns a bone by a world-space rotation and refreshes the matrices below it. */
function turn(bone: Bone, rotation: Quaternion) {
  const parent = bone.parent!.getWorldQuaternion(new Quaternion())
  bone.quaternion.premultiply(parent.clone().invert().multiply(rotation).multiply(parent))
  bone.updateMatrixWorld(true)
}

/** Rotation that takes the frame (forward, across) to the frame (toForward, toAcross). */
function align(forward: Vector3, across: Vector3, toForward: Vector3, toAcross: Vector3): Quaternion {
  const basis = (f: Vector3, a: Vector3) => {
    const x = f.clone().normalize()
    const z = x.clone().cross(a).normalize()
    return new Matrix4().makeBasis(x, z.clone().cross(x), z)
  }
  const to = basis(toForward, toAcross)
  return new Quaternion().setFromRotationMatrix(to.multiply(basis(forward, across).transpose()))
}

/**
 * Puts one hand where `target` says, e.g. over the keyboard: two-bone IK for shoulder and elbow (elbow
 * down and slightly out), fingers straight ahead (up when the palm faces forward). `tap` (0–1) presses the fingers down; `weight` (0–1) blends from
 * the pose the clip left. `root` is the character's frame.
 */
export function poseArm(arm: Arm, root: Object3D, target: HandTarget, tap: number, weight: number): void {
  const { upper, fore, hand, fingers } = arm
  const joints = armJoints(arm)
  const before = joints.map(b => b.quaternion.clone())
  root.updateWorldMatrix(true, false)
  upper.updateWorldMatrix(true, false)
  upper.updateMatrixWorld(true)

  const out = arm.side === 'R' ? -1 : 1
  const direction = (x: number, y: number, z: number) => new Vector3(x, y, z).transformDirection(root.matrixWorld)
  const wrist = root.localToWorld(new Vector3(out * target.side, target.height, target.ahead))

  const shoulder = worldPosition(upper)
  const elbow = worldPosition(fore)
  const a = shoulder.distanceTo(elbow)
  const b = elbow.distanceTo(worldPosition(hand))
  const reach = wrist.clone().sub(shoulder)
  // Out of reach: the arm stretches towards the keyboard, almost straight.
  const d = Math.min((a + b) * 0.995, Math.max(Math.abs(a - b) * 1.005, reach.length()))
  reach.normalize()
  const pole = direction(out * 0.35, -1, -0.2)
  pole.addScaledVector(reach, -pole.dot(reach)).normalize()
  const cos = Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d)))
  const upperTo = reach.clone().multiplyScalar(cos).addScaledVector(pole, Math.sqrt(1 - cos * cos))
  turn(upper, new Quaternion().setFromUnitVectors(elbow.sub(shoulder).normalize(), upperTo))

  const bend = worldPosition(fore)
  const foreTo = shoulder.clone().addScaledVector(reach, d).sub(bend).normalize()
  turn(fore, new Quaternion().setFromUnitVectors(worldPosition(hand).sub(bend).normalize(), foreTo))

  const pitch = HAND_PITCH + TAP * tap
  const forward =
    target.palm === 'forward' ? direction(out * 0.15, 1, 0.1) : direction(-out * Math.sin(HAND_TOE_IN), -Math.sin(pitch), Math.cos(HAND_TOE_IN))
  // From the little finger to the index finger: inwards with the palm down, so upwards with the palms together.
  const across = target.palm === 'in' ? direction(0, 1, 0) : direction(target.palm === 'up' ? out : -out, 0, 0)
  const inWorld = (v: Vector3) => v.clone().applyQuaternion(hand.getWorldQuaternion(new Quaternion()))
  const flat = (v: Vector3) => v.addScaledVector(foreTo, -v.dot(foreTo)).normalize()
  const from = flat(inWorld(arm.across))
  const to = flat(across.clone())
  const roll = Math.atan2(from.clone().cross(to).dot(foreTo), from.dot(to))
  turn(fore, new Quaternion().setFromAxisAngle(foreTo, roll * FOREARM_ROLL))
  turn(hand, align(inWorld(arm.forward), inWorld(arm.across), forward, across))
  for (const f of fingers) f.bone.quaternion.copy(f.straight)

  if (weight < 1) joints.forEach((joint, i) => joint.quaternion.slerpQuaternions(before[i], joint.quaternion.clone(), weight))
}
