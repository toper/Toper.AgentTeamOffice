import { AnimationClip, AnimationMixer, Group, Quaternion, SkinnedMesh, Vector3, type Bone, type Material, type Object3D } from 'three'
import type { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import type { ActorState } from '../api/types'
import { BROWSE_CYCLE, BROWSE_STEP_SECONDS, clipLayers, poseFor, resolveClip, type Anim, type ClipLayer, type Pose, type Posture } from './animations'
import type { CharacterName, CharacterTemplate, OfficeAssets } from './assets'
import { lighten, SUBAGENT_LIGHTEN, type CharacterPlan } from './characterPlan'
import { createLabel, createPlate } from './labels'
import { SIT_HEIGHT, type OfficeLayout, type Point } from './layout'
import { planRoute, type ShelfSpots } from './paths'
import { approachRelax, relaxOffsets, type RelaxOffsets } from './relaxPose'
import { StateSmoother } from './stateSmoother'
import type { ShirtTints } from './tint'

/** What characters share: models, the room plan, the library spots, shirt materials and a redraw request. */
export interface CharacterContext {
  assets: OfficeAssets
  layout: OfficeLayout
  shelves: ShelfSpots
  tints: ShirtTints
  invalidate(): void
}

/** Walking speed (scene units per second); longer walks are faster so that none takes over MAX_WALK_SECONDS. */
const WALK_SPEED = 2.2
const MAX_WALK_SECONDS = 4
/** Above this speed the character runs (sprint clip). */
const RUN_ABOVE = 3.6
/** How fast characters turn to the direction they want to face (exponential rate, 1/s). */
const TURN_RATE = 12
/** Leaning back on the chair (thinking): body pitch around the hips. */
const LEAN_BACK = -0.16
/** Top of the head of a seated character, as a fraction of the standing height above the seat. */
const SEATED_HEAD = 0.62
const LABEL_GAP = 0.25
/** Used until the model is loaded (Kenney mini character at MODEL_SCALE). */
const DEFAULT_HEIGHT = 1.8

type Place = 'home' | 'shelf' | 'door'

interface Target {
  point: Point
  facing: number
  place: Place
}

interface RestPose {
  bone: Bone
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
}

/** Clips restricted to some bones (so seated and standing clips combine), cached per source clip. */
const layerClips = new WeakMap<AnimationClip, Map<string, AnimationClip>>()

function layerClip(clip: AnimationClip, layer: ClipLayer): AnimationClip {
  if (!layer.except && !layer.only) return clip
  const key = `${layer.except?.join(',') ?? ''}|${layer.only?.join(',') ?? ''}`
  let byKey = layerClips.get(clip)
  if (!byKey) layerClips.set(clip, (byKey = new Map()))
  let filtered = byKey.get(key)
  if (!filtered) {
    const bone = (track: { name: string }) => track.name.split('.')[0]
    const tracks = clip.tracks.filter(t => (!layer.only || layer.only.includes(bone(t))) && !layer.except?.includes(bone(t)))
    byKey.set(key, (filtered = new AnimationClip(`${clip.name}|${key}`, clip.duration, tracks)))
  }
  return filtered
}

const X_AXIS = new Vector3(1, 0, 0)
const Z_AXIS = new Vector3(0, 0, 1)
const bend = new Quaternion()
const tilt = new Quaternion()

/** Arms the relaxed pose bends; +1/-1 mirrors the turn (the left arm sticks out along +x). */
const BENT_ARMS = { 'arm-left': 1, 'arm-right': -1 } as const
type BentArm = keyof typeof BENT_ARMS

interface Arm {
  bone: Bone
  mirror: 1 | -1
  /** Rotation of the 'sit' clip (the base of the bend). */
  sit: Quaternion
}

/** Instance numbers: a re-appearing id gets a new instance while the old one still walks out. */
let instances = 0

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

function angleTo(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

/**
 * One person or subagent in the office. Shows the store state smoothed by StateSmoother: walks
 * between home (chair, stool, arc spot) and a library shelf along planRoute, plays the pose's
 * clips (falling back to idle when the model lacks one), shows a bubble ("…" thinking, "!"
 * waiting) and a name tag or, for helpers, a small task plate. The model loads on demand; until
 * then (or if it fails) only the labels show.
 */
export class Character {
  readonly root = new Group()
  private readonly body = new Group()
  /** Shelf reservations are per instance, so a leaving and a new instance of one id do not clash. */
  private readonly token = `${++instances}`
  private readonly ctx: CharacterContext
  private plan: CharacterPlan
  private readonly smoother: StateSmoother
  /** Character time in ms (advanced by tick), the smoother's clock. */
  private clock = 0
  private shown: ActorState
  private template?: CharacterTemplate
  private model?: Object3D
  private mixer?: AnimationMixer
  private rest: RestPose[] = []
  private layersKey = ''
  private browseStep = 0
  private browseTime = 0
  private path: Point[] = []
  private speed = WALK_SPEED
  /** Where the character is (null while walking) and where the current walk leads. */
  private place: Place | null = null
  private target?: Target
  private onArrive?: () => void
  private yaw = 0
  private targetYaw = 0
  private leaving = false
  private disposed = false
  private height = DEFAULT_HEIGHT
  private tag?: CSS2DObject
  private tagKey = ''
  private bubble?: CSS2DObject
  private bubbleText: Pose['bubble'] = null
  private tintKey = ''
  /** Leaning back with the hands behind the head: 0 sitting normally … 1 fully (blended in and out). */
  private relax = 0
  private relaxPose: RelaxOffsets = relaxOffsets(0)
  private arms: Arm[] = []
  private armsBent = false
  private head?: Bone

  constructor(ctx: CharacterContext, plan: CharacterPlan) {
    this.ctx = ctx
    this.plan = plan
    this.smoother = new StateSmoother(plan.state, 0)
    this.shown = plan.state
    this.root.add(this.body)
    this.body.scale.setScalar(plan.scale)
    this.updateTag()
    this.updateBubble()
    ctx.assets.character(plan.model).then(
      template => {
        if (!this.disposed) this.attach(template)
      },
      error => console.warn('Nie udało się wczytać modelu postaci.', error),
    )
  }

  get id(): string {
    return this.plan.id
  }

  /** The model this character was built with (a different model needs a new Character). */
  get modelName(): CharacterName {
    return this.plan.model
  }

  /** The pose shown now (the desk's monitor follows the main character's). */
  get pose(): Pose {
    return poseFor(this.shown)
  }

  get isLeaving(): boolean {
    return this.leaving
  }

  /** Walking or turning: the scene renders at full rate while any character moves. */
  /** A smoothed state change is due without a new store event (the scene keeps animating briskly). */
  get pending(): boolean {
    return this.smoother.nextChangeAt() !== undefined
  }

  get moving(): boolean {
    return this.path.length > 0 || Math.abs(angleTo(this.yaw, this.targetYaw)) > 0.01 || (this.relax > 0 && this.relax < 1)
  }

  /** Appears where it belongs (at page load, after a layout change). */
  /**
   * Takes the spot of the character it replaces (a model swap): same position, facing and place, so nothing jumps;
   * one that was on its way somewhere continues to where it belongs.
   */
  takePlaceOf(old: Character): void {
    this.setPosition(old.position())
    this.place = old.place
    this.yaw = old.yaw
    this.targetYaw = old.targetYaw
    this.root.rotation.y = this.yaw
    if (old.path.length > 0) this.goTo(this.targetFor())
  }

  placeAtHome(): void {
    const target = this.targetFor(this.plan.home)
    this.setPosition(target.point)
    this.place = target.place
    this.yaw = this.targetYaw = target.facing
    this.root.rotation.y = this.yaw
  }

  /** Comes in through the door and walks to where it belongs. */
  enter(): void {
    this.setPosition(this.ctx.layout.door)
    this.place = 'door'
    this.goTo(this.targetFor())
  }

  /** Walks out through the door, then calls onDone (the caller disposes the character). */
  leave(onDone: () => void): void {
    this.leaving = true
    this.ctx.shelves.release(this.token)
    this.updateBubble()
    this.updateTag()
    this.goTo({ point: this.ctx.layout.door, facing: this.yaw, place: 'door' }, onDone)
  }

  update(plan: CharacterPlan): void {
    const previous = this.plan
    this.plan = plan
    this.smoother.observe(plan.state, this.clock)
    if (previous.color !== plan.color || previous.tint !== plan.tint) this.applyTint()
    if (previous.scale !== plan.scale) this.body.scale.setScalar(plan.scale)
    this.updateTag()
    const homeMoved =
      previous.home[0] !== plan.home[0] || previous.home[1] !== plan.home[1] || previous.facing !== plan.facing || previous.seated !== plan.seated
    if (!this.refreshState() && homeMoved && this.pose.at === 'desk') this.goTo(this.targetFor())
    this.ctx.invalidate()
  }

  tick(dt: number): void {
    if (this.disposed) return
    this.clock += dt * 1000
    this.refreshState()
    this.move(dt)
    // Arriving at the door may have disposed the character (leave → onDone).
    if (this.disposed) return
    this.yaw += angleTo(this.yaw, this.targetYaw) * (1 - Math.exp(-TURN_RATE * dt))
    this.root.rotation.y = this.yaw
    this.animate(dt)
    this.mixer?.update(dt)
    this.bendRelax()
  }

  dispose(): void {
    this.disposed = true
    this.ctx.shelves.release(this.token)
    this.mixer?.stopAllAction()
    if (this.model) this.mixer?.uncacheRoot(this.model)
    // Each clone has its own skeleton (bone texture); geometry and materials are shared, not ours.
    this.model?.traverse(o => {
      if (o instanceof SkinnedMesh) o.skeleton.dispose()
    })
    for (const label of [this.tag, this.bubble]) {
      label?.removeFromParent()
      label?.element.remove()
    }
    this.root.removeFromParent()
  }

  // --- state and walking ------------------------------------------------------------------------

  /** Applies a change of the shown state; true when it sent the character somewhere. */
  private refreshState(): boolean {
    if (this.leaving) return false
    const state = this.smoother.current(this.clock)
    if (state === this.shown) return false
    const wasAt = this.pose.at
    this.shown = state
    this.updateBubble()
    this.ctx.invalidate()
    if (this.pose.at === wasAt) return false
    this.goTo(this.targetFor())
    return true
  }

  /** Home, or the free library shelf spot nearest to `near` while browsing. */
  private targetFor(near: Point = this.position()): Target {
    if (this.pose.at === 'shelf') {
      const spot = this.ctx.shelves.reserve(this.token, near)
      return { point: spot.position, facing: spot.facing, place: 'shelf' }
    }
    this.ctx.shelves.release(this.token)
    return { point: this.plan.home, facing: this.plan.facing, place: 'home' }
  }

  private goTo(target: Target, onArrive?: () => void) {
    this.target = target
    this.onArrive = onArrive
    const here = this.position()
    if (distance(here, target.point) < 0.01) {
      this.path = []
      this.arrive()
      return
    }
    const route = planRoute(this.ctx.layout, here, target.point)
    let length = 0
    for (let i = 1; i < route.length; i++) length += distance(route[i - 1], route[i])
    this.path = route.slice(1)
    this.place = null
    this.speed = Math.max(WALK_SPEED, length / MAX_WALK_SECONDS)
    this.ctx.invalidate()
  }

  private move(dt: number) {
    if (!this.path.length) return
    let step = this.speed * dt
    let [x, z] = this.position()
    while (step > 0 && this.path.length) {
      const [tx, tz] = this.path[0]
      const d = Math.hypot(tx - x, tz - z)
      if (d > 1e-6) this.targetYaw = Math.atan2(tx - x, tz - z)
      if (d <= step) {
        x = tx
        z = tz
        step -= d
        this.path.shift()
      } else {
        x += ((tx - x) / d) * step
        z += ((tz - z) / d) * step
        step = 0
      }
    }
    this.setPosition([x, z])
    if (!this.path.length) this.arrive()
  }

  private arrive() {
    const target = this.target
    if (!target) return
    this.place = target.place
    this.targetYaw = target.facing
    const done = this.onArrive
    this.onArrive = undefined
    done?.()
  }

  private position(): Point {
    return [this.root.position.x, this.root.position.z]
  }

  private setPosition([x, z]: Point) {
    this.root.position.set(x, 0, z)
  }

  // --- model and animation ----------------------------------------------------------------------

  private attach(template: CharacterTemplate) {
    this.template = template
    this.model = this.ctx.assets.instanceCharacter(template)
    this.height = template.size.y
    this.body.add(this.model)
    this.model.traverse(o => {
      if ((o as Bone).isBone) {
        const bone = o as Bone
        this.rest.push({ bone, position: bone.position.clone(), quaternion: bone.quaternion.clone(), scale: bone.scale.clone() })
        if (bone.name === 'head') this.head = bone
      }
    })
    // The mixer does not rewrite constant tracks (sit's arms) every frame, so the bend is set from
    // the clip's values rather than added to what the bones hold.
    const sit = template.animations.find(c => c.name === 'sit')
    this.arms = []
    for (const r of this.rest) {
      if (!(r.bone.name in BENT_ARMS)) continue
      const track = sit?.tracks.find(t => t.name === `${r.bone.name}.quaternion`)
      const base = track ? new Quaternion().fromArray(track.values, 0) : r.quaternion.clone()
      this.arms.push({ bone: r.bone, mirror: BENT_ARMS[r.bone.name as BentArm], sit: base })
    }
    this.mixer = new AnimationMixer(this.model)
    this.tintKey = ''
    this.applyTint()
    this.layersKey = ''
    this.ctx.invalidate()
  }

  /** Shirt in the user's colour (lighter for subagents), via shared per-colour material clones. */
  private applyTint() {
    if (!this.model) return
    const color = this.plan.tint === 'light' ? lighten(this.plan.color, SUBAGENT_LIGHTEN) : this.plan.color
    if (color === this.tintKey) return
    this.tintKey = color
    this.model.traverse(o => {
      if (!(o instanceof SkinnedMesh) || Array.isArray(o.material)) return
      const base: Material = (o.userData.templateMaterial ??= o.material)
      o.material = this.ctx.tints.material(base, this.plan.model, o.skeleton.bones.map(b => b.name), color)
    })
  }

  private posture(): Posture {
    if (this.path.length) return this.speed > RUN_ABOVE ? 'running' : 'walking'
    return this.place === 'home' && this.plan.seated && !this.leaving ? 'seated' : 'standing'
  }

  private animate(dt: number) {
    const posture = this.posture()
    let anim: Anim = this.pose.anim
    // Browsing happens at the shelf only; on the way there or back the character just stands/walks.
    if (anim === 'browse' && this.place !== 'shelf') anim = 'leanBack'
    if (this.place === 'shelf' && posture === 'standing') anim = 'browse'
    if (this.leaving) anim = 'leanBack'

    let layers = clipLayers(anim, posture)
    if (anim === 'browse' && posture === 'standing') {
      this.browseTime += dt
      if (this.browseTime >= BROWSE_STEP_SECONDS) {
        this.browseTime = 0
        this.browseStep = (this.browseStep + 1) % BROWSE_CYCLE.length
      }
      layers = [{ clip: BROWSE_CYCLE[this.browseStep] }]
    }

    const seated = posture === 'seated'
    // Into the relaxed pose and out of it gradually while seated; standing up drops it at once.
    this.relax = seated ? approachRelax(this.relax, anim === 'relax' ? 1 : 0, dt) : 0
    this.relaxPose = relaxOffsets(this.relax)
    this.body.position.y = seated ? SIT_HEIGHT : 0
    this.body.rotation.x = (seated && anim === 'leanBack' ? LEAN_BACK : 0) + this.relaxPose.lean
    this.placeLabels(posture)

    const key = JSON.stringify(layers)
    if (key === this.layersKey || !this.mixer || !this.template) return
    this.layersKey = key
    this.play(layers)
    this.mixer.timeScale = posture === 'walking' ? this.speed / WALK_SPEED : 1
  }

  private play(layers: ClipLayer[]) {
    const mixer = this.mixer!
    const clips = this.template!.animations
    mixer.stopAllAction()
    // Bones not driven by the new clips go back to the rest pose (e.g. legs after sitting).
    for (const r of this.rest) {
      r.bone.position.copy(r.position)
      r.bone.quaternion.copy(r.quaternion)
      r.bone.scale.copy(r.scale)
    }
    const names = clips.map(c => c.name)
    for (const layer of layers) {
      const name = resolveClip(names, layer.clip)
      if (!name) continue
      const clip = clips.find(c => c.name === name)!
      mixer.clipAction(layerClip(clip, name === layer.clip ? layer : { clip: name })).reset().play()
    }
  }

  /** Bends the clip's pose (after the mixer wrote it): hands behind the head, head tipped back. */
  private bendRelax() {
    const { headTilt, armRaise, armBack } = this.relaxPose
    if (armRaise === 0) {
      // Back to plain sitting (standing up re-plays the clips, which set the arms themselves).
      if (this.armsBent && this.posture() === 'seated') for (const arm of this.arms) arm.bone.quaternion.copy(arm.sit)
      this.armsBent = false
      return
    }
    for (const arm of this.arms) {
      // Arms swing up over the shoulders towards the head, then back behind it.
      bend.setFromAxisAngle(Z_AXIS, arm.mirror * armRaise)
      arm.bone.quaternion.copy(arm.sit).multiply(bend).premultiply(tilt.setFromAxisAngle(X_AXIS, armBack))
    }
    this.armsBent = true
    // The head is rewritten by the idle clip every frame, so the tilt is added to it.
    if (this.head) this.head.quaternion.multiply(bend.setFromAxisAngle(X_AXIS, headTilt))
  }

  // --- labels -----------------------------------------------------------------------------------

  private updateTag() {
    const { kind, label, plate } = this.plan
    const key = JSON.stringify([kind, label, plate])
    if (key !== this.tagKey) {
      this.tagKey = key
      this.tag?.removeFromParent()
      this.tag?.element.remove()
      this.tag =
        kind === 'helper' && plate
          ? createPlate(plate.line1, plate.line2, plate.tooltip, 'helper-plate')
          : createLabel(label, kind === 'subagent' ? 'character-label subagent' : 'character-label')
      this.root.add(this.tag)
    }
  }

  private updateBubble() {
    const text = this.leaving ? null : this.pose.bubble
    if (text === this.bubbleText) return
    this.bubbleText = text
    this.bubble?.removeFromParent()
    this.bubble?.element.remove()
    this.bubble = undefined
    if (!text) return
    this.bubble = createLabel(text, text === '!' ? 'bubble alert' : 'bubble')
    this.root.add(this.bubble)
  }

  private placeLabels(posture: Posture) {
    const standing = this.height * this.plan.scale
    const head = posture === 'seated' ? SIT_HEIGHT + SEATED_HEAD * standing : standing
    // The main character's name is on the desk plate: its tag shows only while it is away.
    const tagVisible = !(this.plan.kind === 'main' && posture === 'seated')
    if (this.tag) {
      this.tag.visible = tagVisible
      this.tag.position.set(0, head + LABEL_GAP + (this.plan.tagLift ?? 0), 0)
    }
    this.bubble?.position.set(0, head + LABEL_GAP + (tagVisible ? 0.45 + (this.plan.tagLift ?? 0) : 0), 0)
  }
}
