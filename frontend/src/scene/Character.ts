import { AnimationClip, AnimationMixer, AnimationUtils, LoopPingPong, Group, Mesh, MeshBasicMaterial, Quaternion, RingGeometry, SkinnedMesh, Vector3, type Bone, type Object3D } from 'three'
import type { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import { clipLayers, poseFor, resolveClip, typesWithHands, type Act, type Anim, type ClipLayer, type Pose, type Posture } from './animations'
import type { CharacterName, CharacterTemplate, OfficeAssets } from './assets'
import { lighten, SUBAGENT_LIGHTEN, type CharacterPlan } from './characterPlan'
import { handTarget, paperLift, type Body, type Gesture } from './gestures'
import { idleAct, spreadOf } from './idleRoutine'
import { createLabel } from './labels'
import { KEYBOARD_SHARE, SEAT_DISTANCE, SIT_FORWARD, SIT_HEIGHT, type OfficeLayout, type Point } from './layout'
import { planRoute, type SpotPool } from './paths'
import { createHeld, createPapers, propFor, type Prop } from './props'
import { StateSmoother } from './stateSmoother'
import { armJoints, findArm, poseArm, type Arm, type HandTarget } from './typingPose'

/** What characters share: models, the room plan, the library spots and a redraw request. */
export interface CharacterContext {
  assets: OfficeAssets
  layout: OfficeLayout
  shelves: SpotPool
  coffee: SpotPool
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
/** How far a raised hand reaches above the head, as a share of the standing height (the labels go above it). */
const RAISED_HAND = 0.22
/** Used until the model is loaded (a Rocketbox avatar is about this tall in metres). */
const DEFAULT_HEIGHT = 1.75
/** The ring on the floor in the user's colour (inner and outer radius, scaled with the character). */
const RING_RADII = [0.3, 0.4] as const
const ringGeometry = new RingGeometry(RING_RADII[0], RING_RADII[1], 40).rotateX(-Math.PI / 2)
/** The hands take this long from the clip's pose to a gesture, and change from one gesture to another at HAND_RATE (1/s). */
const REACH_SECONDS = 0.3
const HAND_RATE = 10
/** The wrists are this far behind the keyboard (towards the person). */
const WRIST_BEHIND = 0.15
/** Papers being tidied stand this far ahead of the wrists, with this height (half of it) above the desk. */
const PAPERS = { ahead: 0.1, half: 0.14 } as const

/** Signals (something just happened): the bubble, its style and the gesture, shown for `ms`. */
const SIGNALS: Readonly<Record<string, { bubble: string; className: string; ms: number; gesture?: Gesture }>> = {
  toolFailed: { bubble: '!', className: 'bubble error', ms: 2500 },
  turnDone: { bubble: '✓', className: 'bubble done', ms: 4000 },
  taskDone: { bubble: '★', className: 'bubble done', ms: 2500, gesture: 'cheer' },
}
/** Someone stopped by an error or a limit spreads their hands for this long, then rests. */
const SHRUG_MS = 3500
/** A subagent that has come to its spot listens to its owner for this long before it starts. */
const BRIEFING_MS = 3000

type Place = 'home' | 'shelf' | 'kitchen' | 'door'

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
  const range = layer.range ?? layer.share?.map(s => s * clip.duration)
  if (!layer.except && !layer.only && !range) return clip
  const key = `${layer.except?.join(',') ?? ''}|${layer.only?.join(',') ?? ''}|${range?.join('-') ?? ''}`
  let byKey = layerClips.get(clip)
  if (!byKey) layerClips.set(clip, (byKey = new Map()))
  let filtered = byKey.get(key)
  if (!filtered) {
    const bone = (track: { name: string }) => track.name.split('.')[0]
    const tracks = clip.tracks.filter(t => (!layer.only || layer.only.includes(bone(t))) && !layer.except?.includes(bone(t)))
    filtered = new AnimationClip(`${clip.name}|${key}`, clip.duration, tracks)
    if (range) {
      const [from, to] = range.map(t => Math.round(t * CLIP_FPS))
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
 * waiting, or what just happened) and a name tag. With nothing to do it goes for a coffee and yawns
 * (idleRoutine). The model loads on demand; until then (or if it fails) only the labels show.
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
  private shown: Act
  /** Since when the character has nothing to do (undefined while it has). */
  private idleSince?: number
  private readonly spread: number
  private signal?: { bubble: string; className: string; until: number; gesture?: Gesture }
  private shrugUntil = 0
  /** A new subagent gets its task: on its way to its spot, then listening until the given time. */
  private briefing?: 'coming' | number
  /** Set by the scene: one of this character's subagents is listening to it. */
  talking = false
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
  private bubbleText: string | null = null
  private readonly ring: Mesh<RingGeometry, MeshBasicMaterial>
  private ringColor = ''
  private arms: Arm[] = []
  /** The bones the typing pose turns, with their rotation as the clip left it (restored before each mixer update). */
  private armBases: { bone: Bone; base: Quaternion }[] = []
  private gesture?: Gesture
  /** How far the hands are on their way from the clip's pose (0) to the gesture (1), and where each of them is. */
  private handsOn = 0
  private readonly hands = new Map<Arm, HandTarget>()
  private prop?: { kind: Prop; object: Object3D }

  constructor(ctx: CharacterContext, plan: CharacterPlan) {
    this.ctx = ctx
    this.plan = plan
    this.smoother = new StateSmoother(plan.look, 0)
    this.shown = plan.look
    this.spread = spreadOf(plan.id)
    if (plan.look === 'idle') this.idleSince = 0
    this.root.add(this.body)
    this.body.scale.setScalar(plan.scale)
    this.ring = new Mesh(ringGeometry, new MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false }))
    this.ring.position.y = 0.01
    this.ring.scale.setScalar(plan.scale)
    this.ring.renderOrder = 1
    this.root.add(this.ring)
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

  /** Walking or turning: the scene renders at full rate while any character moves. */
  /** A smoothed state change is due without a new store event (the scene keeps animating briskly). */
  get pending(): boolean {
    return this.smoother.nextChangeAt() !== undefined
  }

  /** Gestures: the quick hand movement needs a higher frame rate than the slow clips. */
  get lively(): boolean {
    return this.gesture !== undefined || this.handsOn > 0
  }

  /** The session whose character is telling this one its task right now. */
  get briefedBy(): string | undefined {
    return typeof this.briefing === 'number' ? this.plan.owner : undefined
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
    // First to its own spot to hear what to do, even when the work (e.g. reading) has already begun.
    if (this.plan.owner) {
      this.briefing = 'coming'
      this.refreshState()
    }
    this.goTo(this.targetFor())
  }

  /** Walks out through the door, then calls onDone (the caller disposes the character). */
  leave(onDone: () => void): void {
    this.leaving = true
    this.briefing = undefined
    this.ctx.shelves.release(this.token)
    this.ctx.coffee.release(this.token)
    this.updateBubble()
    this.updateTag()
    this.goTo({ point: this.ctx.layout.door, facing: this.yaw, place: 'door' }, onDone)
  }

  update(plan: CharacterPlan): void {
    const previous = this.plan
    this.plan = plan
    this.smoother.observe(plan.look, this.clock)
    if (plan.signalSeq > previous.signalSeq) this.showSignal(plan.signal)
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
    this.ctx.coffee.release(this.token)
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
    if (this.signal && this.clock >= this.signal.until) this.signal = undefined
    const act = this.currentAct()
    const before = this.shown
    const wasAt = this.pose.at
    this.shown = act
    this.updateBubble()
    if (act === before) return false
    if (act === 'blocked') this.shrugUntil = this.clock + SHRUG_MS
    this.ctx.invalidate()
    if (this.pose.at === wasAt) return false
    this.goTo(this.targetFor())
    return true
  }

  /** The smoothed look, or what fills it: idling (coffee, yawning) and the talk with a new subagent. */
  private currentAct(): Act {
    const look = this.smoother.current(this.clock)
    if (typeof this.briefing === 'number' && this.clock >= this.briefing) this.briefing = undefined
    if (look !== 'idle') this.idleSince = undefined
    if (this.briefing !== undefined && look !== 'waiting') return this.briefing === 'coming' ? 'thinking' : 'listen'
    if (look === 'thinking' && this.talking) return 'talk'
    if (look !== 'idle' || this.plan.kind === 'subagent') return look
    this.idleSince ??= this.clock
    const act = idleAct(this.clock - this.idleSince, this.spread)
    return act === 'coffee' && !this.ctx.coffee.hasFree(this.token) ? 'idle' : act
  }

  private showSignal(name: string | null) {
    const signal = name !== null && Object.hasOwn(SIGNALS, name) ? SIGNALS[name] : undefined
    if (signal) this.signal = { ...signal, until: this.clock + signal.ms }
  }

  /** Home, or the free library shelf spot nearest to `near` while browsing, or one in the coffee corner. */
  private targetFor(near: Point = this.position()): Target {
    const { shelves, coffee } = this.ctx
    const at = this.pose.at
    if (at !== 'shelf') shelves.release(this.token)
    if (at !== 'kitchen') coffee.release(this.token)
    if (at !== 'desk') {
      const spot = (at === 'shelf' ? shelves : coffee).reserve(this.token, near)
      return { point: spot.position, facing: spot.facing, place: at }
    }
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
    if (this.briefing === 'coming' && target.place === 'home') this.briefing = this.clock + BRIEFING_MS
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
    this.handsOn = this.gesture ? 1 : 0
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
    if (anim === 'drink' && this.place !== 'kitchen') anim = 'leanBack'
    if (this.leaving) anim = 'leanBack'

    const layers = clipLayers(anim, posture)
    this.gesture = this.gestureFor(anim, posture)
    this.holdProp(posture)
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
      if (name === layer.clip && (layer.range || layer.share)) action.setLoop(LoopPingPong, Infinity)
      action.reset().play()
    }
  }

  private gestureFor(anim: Anim, posture: Posture): Gesture | undefined {
    if (posture === 'walking' || posture === 'running' || this.leaving) return undefined
    // Asking for a decision comes first: the raised hand stays up.
    if (this.signal?.gesture && anim !== 'raiseHand') return this.signal.gesture
    if (this.shown === 'blocked' && this.clock < this.shrugUntil) return 'shrug'
    if (anim === 'tidy' && posture === 'seated') return 'tidy'
    return typesWithHands(anim, posture) ? 'type' : undefined
  }

  /** The top of the head above the floor. */
  private headHeight(posture: Posture): number {
    const standing = this.height * this.plan.scale
    return posture === 'seated' ? SIT_HEIGHT + SEATED_HEAD * standing : standing
  }

  private bodySizes(posture: Posture): Body {
    const desk = this.ctx.assets.furniture.desk.size
    return {
      head: this.headHeight(posture),
      standing: this.height * this.plan.scale,
      deskTop: desk.y,
      keyboard: SEAT_DISTANCE - SIT_FORWARD - desk.z * KEYBOARD_SHARE - WRIST_BEHIND,
    }
  }

  /** After the mixer wrote the clip's pose, the arms go to where the gesture wants the hands. */
  private moveHands(dt: number) {
    const posture = this.posture()
    const { gesture } = this
    // Walking off ends a gesture at once; otherwise the hands go back gradually.
    if (posture === 'walking' || posture === 'running') this.handsOn = 0
    else this.handsOn = Math.min(1, Math.max(0, this.handsOn + (gesture ? dt : -dt) / REACH_SECONDS))
    if (!this.handsOn) {
      this.hands.clear()
      return
    }
    const seconds = this.clock * 0.001
    const body = this.bodySizes(posture)
    for (const arm of this.arms) {
      const wanted = gesture && handTarget(gesture, arm.side, seconds, body)
      let at = this.hands.get(arm)
      if (wanted) {
        // From one gesture to another the hands move, they do not jump.
        const share = at ? 1 - Math.exp(-HAND_RATE * dt) : 1
        const from = at ?? wanted.target
        const mix = (key: 'side' | 'height' | 'ahead') => from[key] + (wanted.target[key] - from[key]) * share
        at = { side: mix('side'), height: mix('height'), ahead: mix('ahead'), palm: wanted.target.palm }
        this.hands.set(arm, at)
      }
      if (at) poseArm(arm, this.root, at, wanted?.tap ?? 0, this.handsOn)
    }
    if (this.prop?.kind === 'papers')
      this.prop.object.position.set(0, body.deskTop + PAPERS.half + paperLift(seconds), body.keyboard + PAPERS.ahead)
  }

  /** The phone, cup or papers that belong to what the character does (nothing on the way there). */
  private holdProp(posture: Posture) {
    let kind = posture === 'walking' || posture === 'running' || this.leaving ? undefined : propFor(this.shown)
    if (kind === 'papers' && posture !== 'seated') kind = undefined
    if (kind === this.prop?.kind) return
    this.prop?.object.removeFromParent()
    this.prop = undefined
    if (!kind) return
    if (kind === 'papers') {
      this.prop = { kind, object: createPapers() }
      this.root.add(this.prop.object)
      return
    }
    const arm = this.arms.find(a => a.side === 'R')
    if (!arm) return
    this.prop = { kind, object: createHeld(kind, arm) }
    arm.hand.add(this.prop.object)
  }

  // --- labels -----------------------------------------------------------------------------------

  private updateTag() {
    const { kind, name } = this.plan
    const key = JSON.stringify([kind, name])
    if (key !== this.tagKey) {
      this.tagKey = key
      this.tag?.removeFromParent()
      this.tag?.element.remove()
      // Only the name (a subagent: its type); what the session works on is deliberately never shown.
      this.tag = createLabel(name, kind === 'subagent' ? 'character-label subagent' : 'character-label')
      this.root.add(this.tag)
    }
  }

  private updateBubble() {
    // What just happened replaces the usual bubble, except the question that waits for an answer.
    const usual = this.pose.bubble
    const signal = usual === '?' ? undefined : this.signal
    const text = this.leaving ? null : (signal?.bubble ?? usual)
    if (text === this.bubbleText) return
    this.bubbleText = text
    this.bubble?.removeFromParent()
    this.bubble?.element.remove()
    this.bubble = undefined
    if (!text) return
    this.bubble = createLabel(text, signal?.className ?? (text === '?' ? 'bubble alert' : 'bubble'))
    this.root.add(this.bubble)
  }

  private placeLabels(posture: Posture) {
    const standing = this.height * this.plan.scale
    const head = this.headHeight(posture)
    // A raised hand reaches above the head: the name and the bubble go over it, not onto it.
    const handsUp = this.pose.anim === 'raiseHand' || this.gesture === 'cheer'
    const handUp = handsUp && (posture === 'seated' || posture === 'standing') ? RAISED_HAND * standing : 0
    const tag = head + LABEL_GAP + handUp + (this.plan.tagLift ?? 0)
    this.tag?.position.set(0, tag, 0)
    // Same point: the stylesheet lifts the bubble above the name by a fixed distance at every zoom.
    this.bubble?.position.set(0, tag, 0)
  }
}
