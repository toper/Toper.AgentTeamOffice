import { Bone, Group, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { armJoints, findArm, poseArm, type HandTarget } from '../src/scene/typingPose'

/** A seated body facing +z, arms hanging down: shoulder at 1.1, upper arm 0.28, forearm 0.26. */
function body() {
  const root = new Group()
  root.position.set(3, 0, -2)
  root.rotation.y = 0.7
  for (const [side, x] of [['L', 1], ['R', -1]] as const) {
    const bone = (part: string, parent: Group | Bone, at: [number, number, number]) => {
      const b = new Bone()
      b.name = `Bip01_${side}_${part}`
      b.position.set(...at)
      parent.add(b)
      return b
    }
    const upper = bone('UpperArm', root, [x * 0.18, 1.1, 0])
    const fore = bone('Forearm', upper, [0, -0.28, 0])
    const hand = bone('Hand', fore, [0, -0.26, 0])
    // Palms towards the body: the index finger in front, the little finger behind.
    bone('Finger1', hand, [0, -0.09, 0.03])
    bone('Finger4', hand, [0, -0.08, -0.03])
  }
  root.updateMatrixWorld(true)
  return root
}

const target: HandTarget = { side: 0.13, height: 0.82, ahead: 0.35, palm: 'down' }
const local = (root: Group, bone: Bone) => root.worldToLocal(bone.getWorldPosition(new Vector3()))

describe('poseArm', () => {
  it('puts_each_wrist_over_the_keyboard_with_the_elbow_below_the_straight_line', () => {
    const root = body()
    for (const side of ['L', 'R'] as const) {
      const arm = findArm(root, side)!
      poseArm(arm, root, target, 0, 1)
      root.updateMatrixWorld(true)
      const wrist = local(root, arm.hand)
      expect(wrist.x).toBeCloseTo(side === 'R' ? -0.13 : 0.13, 3)
      expect(wrist.y).toBeCloseTo(0.82, 3)
      expect(wrist.z).toBeCloseTo(0.35, 3)
      const middle = local(root, arm.upper).add(wrist).multiplyScalar(0.5)
      expect(local(root, arm.fore).y).toBeLessThan(middle.y)
    }
  })

  it('points_the_fingers_ahead_with_the_index_finger_on_the_inside', () => {
    const root = body()
    for (const side of ['L', 'R'] as const) {
      const arm = findArm(root, side)!
      poseArm(arm, root, target, 0, 1)
      root.updateMatrixWorld(true)
      const [index, little] = ['Finger1', 'Finger4'].map(f => local(root, root.getObjectByName(`Bip01_${side}_${f}`) as Bone))
      expect(index.z - local(root, arm.hand).z).toBeGreaterThan(0.06)
      expect(Math.abs(index.x)).toBeLessThan(Math.abs(little.x))
    }
  })

  it('turns_the_palms_as_asked', () => {
    const root = body()
    for (const side of ['L', 'R'] as const) {
      const arm = findArm(root, side)!
      const fingers = (palm: HandTarget['palm']) => {
        poseArm(arm, root, { ...target, palm }, 0, 1)
        root.updateMatrixWorld(true)
        return ['Finger1', 'Finger4'].map(f => local(root, root.getObjectByName(`Bip01_${side}_${f}`) as Bone))
      }
      const [upIndex, upLittle] = fingers('up')
      expect(Math.abs(upIndex.x)).toBeGreaterThan(Math.abs(upLittle.x))
      const [inIndex, inLittle] = fingers('in')
      expect(inIndex.y).toBeGreaterThan(inLittle.y)
      const [forwardIndex] = fingers('forward')
      expect(forwardIndex.y).toBeGreaterThan(local(root, arm.hand).y + 0.05)
    }
  })

  it('a_tap_lowers_the_fingers', () => {
    const root = body()
    const arm = findArm(root, 'R')!
    const finger = root.getObjectByName('Bip01_R_Finger1') as Bone
    poseArm(arm, root, target, 0, 1)
    root.updateMatrixWorld(true)
    const up = local(root, finger).y
    poseArm(arm, root, target, 1, 1)
    root.updateMatrixWorld(true)
    expect(local(root, finger).y).toBeLessThan(up)
  })

  it('stretches_towards_a_keyboard_out_of_reach', () => {
    const root = body()
    const arm = findArm(root, 'L')!
    poseArm(arm, root, { ...target, ahead: 2 }, 0, 1)
    root.updateMatrixWorld(true)
    const reach = local(root, arm.upper).distanceTo(local(root, arm.hand))
    expect(reach).toBeGreaterThan(0.53)
    expect(reach).toBeLessThanOrEqual(0.54)
  })

  it('weight_zero_keeps_the_pose_of_the_clip', () => {
    const root = body()
    const arm = findArm(root, 'L')!
    const before = armJoints(arm).map(b => b.quaternion.clone())
    poseArm(arm, root, target, 0, 0)
    armJoints(arm).forEach((b, i) => expect(b.quaternion.angleTo(before[i])).toBeCloseTo(0, 5))
  })

  it('a_skeleton_without_the_arm_has_no_typing_pose', () => {
    expect(findArm(new Group(), 'L')).toBeUndefined()
  })
})
