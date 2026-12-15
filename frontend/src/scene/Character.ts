import { AnimationClip, AnimationMixer, AnimationUtils, CylinderGeometry, LoopPingPong, Group, Mesh, MeshBasicMaterial, Quaternion, RingGeometry, SkinnedMesh, Vector3, type Bone, type Object3D } from 'three'
import type { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import type { ActorState } from '../api/types'
import { clipLayers, poseFor, resolveClip, typesWithHands, type Anim, type ClipLayer, type Pose, type Posture } from './animations'
import type { CharacterName, CharacterTemplate, OfficeAssets } from './assets'
import { lighten, SUBAGENT_LIGHTEN, type CharacterPlan } from './characterPlan'
import { createLabel, createTag } from './labels'
import { KEYBOARD_SHARE, SEAT_DISTANCE, SIT_FORWARD, SIT_HEIGHT, type OfficeLayout, type Point } from './layout'
import { planRoute, type ShelfSpots } from './paths'
import { StateSmoother } from './stateSmoother'
import { armJoints, findArm, poseArm, type Arm } from './typingPose'

/** What characters share: models, the room plan, the library spots and a redraw request. */
export interface CharacterContext {
  assets: OfficeAssets
  layout: OfficeLayout
  shelves: ShelfSpots
  invalidate(): void
}

/** Walking speed (scene units per second); longer walks are faster so that none takes over MAX_WALK_SECONDS. */
const WALK_SPEED = 1.5
const MAX_WALK_SECONDS = 4
/** Above this speed the character runs (the walk clip, faster). */
const RUN_ABOVE = 3.6
/** How far the walk clip carries a model per second (metres at scale 1): the clip is sped up to match the real speed. */
const WALK_CLIP_SPEED = 1.0
/** How fast characters turn to the direction they want to face (exponential rate, 1/s). */
const TURN_RATE = 12
/** Top of the head of a seated character, as a fraction of the standing height (the clip lowers the hips itself). */
const SEATED_HEAD = 0.8
const LABEL_GAP = 0.25
/** How far a raised hand reaches above the head, as a share of the standing height (the bubble goes above it). */
const RAISED_HAND = 0.22
/** Used until the model is loaded (a Rocketbox avatar is about this tall in metres). */
const DEFAULT_HEIGHT = 1.75
/** The ring on the floor in the user's colour (inner and outer radius, scaled with the character). */
const RING_RADII = [0.3, 0.4] as const
const ringGeometry = new RingGeometry(RING_RADII[0], RING_RADII[1], 40).rotateX(-Math.PI / 2)
/**
 * Invisible column the pointer is tested against (hover shows the character's details): unit height
 * standing on y = 0, scaled to the character's current height. Never drawn, but still hit by rays.
 */
const hitGeometry = new CylinderGeometry(0.3, 0.3, 1, 8).translate(0, 0.5, 0)
const hitMaterial = new MeshBasicMaterial({ visible: false })
/**
 * Typing: the fingers tap in turn (Hz); the hands reach for the keyboard in `reachSeconds`. The wrists
 * are `side` from its middle, `behind` it (towards the person) and `above` the desk top.
 */
const TYPING = { hz: 2.6, reachSeconds: 0.3, side: 0.13, behind: 0.15, above: 0.07 } as const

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

/** Frame rate of the Rocketbox clips (for cutting a part out of one). */
const CLIP_FPS = 30

/** Clips restricted to some bones (so seated and standing clips combine), cached per source clip. */
const layerClips = new WeakMap<AnimationClip, Map<string, AnimationClip>>()

function layerClip(clip: AnimationClip, layer: ClipLayer): AnimationClip {
  if (!layer.except && !layer.only && !layer.range) return clip
  const key = `${layer.except?.join(',') ?? ''}|${layer.only?.join(',') ?? ''}|${layer.range?.join('-') ?? ''}`
  let byKey = layerClips.get(clip)
  if (!byKey) layerClips.set(clip, (byKey = new Map()))
  let filtered = byKey.get(key)
  if (!filtered) {
    const bone = (track: { name: string }) => track.name.split('.')[0]
    const tracks = clip.tracks.filter(t => (!layer.only || layer.only.includes(bone(t))) && !layer.except?.includes(bone(t)))
    filtered = new AnimationClip(`${clip.name}|${key}`, clip.duration, tracks)
    if (layer.range) {
      const [from, to] = layer.range.map(t => Math.round(t * CLIP_FPS))
      filtered = AnimationUtils.subclip(filtered, filtered.name, from, to, CLIP_FPS)
    }
    byKey.set(key, filtered)
  }
  return filtered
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
 * clips (falling back to idle when the model lacks one), shows a bubble ("…" thinking, "?"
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
  private readonly ring: Mesh<RingGeometry, MeshBasicMaterial>
  private ringColor = ''
  private arms: Arm[] = []
  /** The bones the typing pose turns, with their rotation as the clip left it (restored before each mixer update). */
  private armBases: { bone: Bone; base: Quaternion }[] = []
  private typing = false
  /** How far the hands are on their way from the clip's pose (0) to the keyboard (1). */
  private handsOn = 0
  /** What the pointer is tested against; `hovered` keeps the details shown while it is over it. */
  readonly hitArea = new Mesh(hitGeometry, hitMaterial)
  private hovered = false

  constructor(ctx: CharacterContext, plan: CharacterPlan) {
    this.ctx = ctx
    this.plan = plan
    this.smoother = new StateSmoother(plan.state, 0)
    this.shown = plan.state
    this.root.add(this.body)
    this.body.scale.setScalar(plan.scale)
    this.ring = new Mesh(ringGeometry, new MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false }))
    this.ring.position.y = 0.01
    this.ring.scale.setScalar(plan.scale)
    this.ring.renderOrder = 1
    this.root.add(this.ring)
    this.hitArea.userData.character = this
    this.root.add(this.hitArea)
    this.applyColor()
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

  /** Typing: the quick hand movement needs a higher frame rate than the slow clips. */
  get lively(): boolean {
    return this.typing || this.handsOn > 0
  }

  get moving(): boolean {
    return this.path.length > 0 || Math.abs(angleTo(this.yaw, this.targetYaw)) > 0.01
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
    if (previous.color !== plan.color || previous.tint !== plan.tint) this.applyColor()
    if (previous.scale !== plan.scale) {
      this.body.scale.setScalar(plan.scale)
      this.ring.scale.setScalar(plan.scale)
    }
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
    this.animate()
    // The mixer may leave constant tracks alone, so the arms go back to the clip's pose before it runs.
    for (const { bone, base } of this.armBases) bone.quaternion.copy(base)
    this.mixer?.update(dt)
    for (const { bone, base } of this.armBases) base.copy(bone.quaternion)
    this.moveHands(dt)
  }

  dispose(): void {
    this.disposed = true
    this.ctx.shelves.release(this.token)
    this.mixer?.stopAllAction()
    if (this.model) this.mixer?.uncacheRoot(this.model)
    this.ring.material.dispose()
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
      if (!(o as Bone).isBone) return
      const bone = o as Bone
      this.rest.push({ bone, position: bone.position.clone(), quaternion: bone.quaternion.clone(), scale: bone.scale.clone() })
    })
    this.arms = (['L', 'R'] as const).map(side => findArm(this.model!, side)).filter(arm => arm !== undefined)
    this.armBases = this.arms.flatMap(armJoints).map(bone => ({ bone, base: bone.quaternion.clone() }))
    this.mixer = new AnimationMixer(this.model)
    this.layersKey = ''
    this.handsOn = this.typing ? 1 : 0
    this.ctx.invalidate()
  }

  /** The ring under the character in the user's colour (lighter for subagents). */
  private applyColor() {
    const color = this.plan.tint === 'light' ? lighten(this.plan.color, SUBAGENT_LIGHTEN) : this.plan.color
    if (color === this.ringColor) return
    this.ringColor = color
    this.ring.material.color.set(color)
    this.ctx.invalidate()
  }

  private posture(): Posture {
    if (this.path.length) return this.speed > RUN_ABOVE ? 'running' : 'walking'
    return this.place === 'home' && this.plan.seated && !this.leaving ? 'seated' : 'standing'
  }

  private animate() {
    const posture = this.posture()
    let anim: Anim = this.pose.anim
    // Browsing happens at the shelf only; on the way there or back the character just stands/walks.
    if (anim === 'browse' && this.place !== 'shelf') anim = 'leanBack'
    if (this.place === 'shelf' && posture === 'standing') anim = 'browse'
    if (this.leaving) anim = 'leanBack'

    const layers = clipLayers(anim, posture)
    this.typing = typesWithHands(anim, posture)
    this.body.position.y = posture === 'seated' ? SIT_HEIGHT : 0
    this.placeLabels(posture)
    if (this.mixer) {
      const moving = posture === 'walking' || posture === 'running'
      this.mixer.timeScale = moving ? this.speed / (WALK_CLIP_SPEED * this.plan.scale) : 1
    }

    const key = JSON.stringify(layers)
    if (key === this.layersKey || !this.mixer || !this.template) return
    this.layersKey = key
    this.play(layers)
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
      const action = mixer.clipAction(layerClip(clip, name === layer.clip ? layer : { clip: name }))
      if (name === layer.clip && layer.range) action.setLoop(LoopPingPong, Infinity)
      action.reset().play()
    }
  }


  /** Typing: after the mixer wrote the seated pose, the arms reach for the keyboard and the fingers tap in turn. */
  private moveHands(dt: number) {
    // Standing up takes the hands off at once; a pause in typing puts them back gradually.
    if (this.posture() !== 'seated') this.handsOn = 0
    else this.handsOn = Math.min(1, Math.max(0, this.handsOn + (this.typing ? dt : -dt) / TYPING.reachSeconds))
    if (!this.handsOn) return
    const desk = this.ctx.assets.furniture.desk.size
    const target = {
      side: TYPING.side,
      height: desk.y + TYPING.above,
      ahead: SEAT_DISTANCE - SIT_FORWARD - desk.z * KEYBOARD_SHARE - TYPING.behind,
    }
    for (const arm of this.arms) {
      const phase = arm.side === 'L' ? 0 : Math.PI
      const tap = Math.max(0, Math.sin(this.clock * 0.001 * TYPING.hz * 2 * Math.PI + phase))
      poseArm(arm, this.root, target, tap, this.handsOn)
    }
  }

  // --- labels -----------------------------------------------------------------------------------

  private updateTag() {
    const { kind, name, label, plate } = this.plan
    const key = JSON.stringify([kind, name, label, plate])
    if (key !== this.tagKey) {
      this.tagKey = key
      this.tag?.removeFromParent()
      this.tag?.element.remove()
      // Only the name is always shown; the session (helper) or the owner (subagent) on hover.
      const details = kind === 'helper' && plate ? plate.tooltip.split('\n') : kind === 'subagent' ? [label] : []
      this.tag = createTag(name, details, kind === 'subagent' ? 'character-label subagent' : 'character-label')
      this.tag.element.classList.toggle('hovered', this.hovered)
      this.root.add(this.tag)
    }
  }

  /** Main character (its details are on the desk plate) or not. */
  get kind(): CharacterPlan['kind'] {
    return this.plan.kind
  }

  /** Pointer over the character: its tag shows the details, as when the pointer is over the tag. */
  setHovered(on: boolean) {
    this.hovered = on
    this.tag?.element.classList.toggle('hovered', on)
  }

  private updateBubble() {
    const text = this.leaving ? null : this.pose.bubble
    if (text === this.bubbleText) return
    this.bubbleText = text
    this.bubble?.removeFromParent()
    this.bubble?.element.remove()
    this.bubble = undefined
    if (!text) return
    this.bubble = createLabel(text, text === '?' ? 'bubble alert' : 'bubble')
    this.root.add(this.bubble)
  }

  private placeLabels(posture: Posture) {
    const standing = this.height * this.plan.scale
    const head = posture === 'seated' ? SIT_HEIGHT + SEATED_HEAD * standing : standing
    // The main character's name is on the desk plate: its tag shows only while it is away.
    const tagVisible = !(this.plan.kind === 'main' && posture === 'seated')
    this.hitArea.scale.set(this.plan.scale, head, this.plan.scale)
    if (this.tag) {
      this.tag.visible = tagVisible
      this.tag.position.set(0, head + LABEL_GAP + (this.plan.tagLift ?? 0), 0)
    }
    // A raised hand reaches above the head: the bubble goes over the hand, not onto it.
    const handUp = this.pose.anim === 'raiseHand' && (posture === 'seated' || posture === 'standing') ? RAISED_HAND * standing : 0
    this.bubble?.position.set(0, head + LABEL_GAP + Math.max(handUp, tagVisible ? 0.45 + (this.plan.tagLift ?? 0) : 0), 0)
  }
}
