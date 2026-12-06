import { MathUtils, Vector3 } from 'three'
import config from '../configs/player.json'
import { createCharacter } from './character.js'

// The player owns the character model and drives the camera.
// position is where the feet are. yaw turns left/right, pitch looks up/down.
//   first person: the camera sits at eye level, a bit in front of the eyes. The
//                 body is visible when you look down; the head is hidden, because
//                 the camera is right in front of it.
//   third person: the camera floats behind the player and the whole model is shown.
//
// Animation (see animate): the legs and arms swing in proportion to the distance actually walked, not
// to the keys held, so pushing against a wall does not make the character run on the spot. The same
// walk phase drives the first-person view bob, and sprinting widens the field of view.
export class Player {
  constructor(camera, skin) {
    this.camera = camera
    this.position = new Vector3()
    this.velocity = new Vector3()
    this.onGround = false
    this.blocked = false // ran into a wall during the last move
    this.knock = new Vector3() // blocks per second the player is being pushed (x, z); added in the controls
    this.flinch = 0 // 1 right after being hit, fading: a short jolt of the camera
    this.flinchRoll = 1
    this.lastHurt = { x: 0, z: 0, time: -1e9 } // where the last hit came from, and when (performance.now())
    this.thirdPerson = false
    this.yaw = 0
    this.pitch = 0
    this.sprinting = false // set by the controls; widens the field of view
    this.inWater = false // set by the controls when floating/swimming in water
    this.bobScale = 1 // multiplies the first-person view bob; a setting (settings.js)

    const { root, head, upper, limbs, hand } = createCharacter(skin)
    this.character = root
    this.hand = hand // the right fist: weapons are mounted here
    this.weapon = null
    this.stance = null // 'gun' keeps the arms raised, 'melee' holds the weapon out, null is empty hands
    this.stanceBlend = 0
    this.swingDuration = config.animation.swingTime
    this.head = head
    this.upper = upper
    this.limbs = limbs

    this.walkPhase = 0 // radians; 2 pi is one full leg cycle (two steps)
    this.walkBlend = 0 // 0 standing, 1 walking: fades the pose in and out
    this.sprintBlend = 0 // 0 walking pace, 1 sprinting: eases the stride and the field of view
    this.swimPhase = 0 // radians; 2 pi is one full arm stroke cycle
    this.swimBlend = 0 // 0 on land, 1 floating/swimming in water
    this.swimMoveBlend = 0 // 0 treading water, 1 swimming horizontally
    this.swimPitch = 0 // forward body tilt while swimming
    this.swimOffsetY = 0 // lifts the horizontal swimmer to the water surface
    this.swimBack = 0 // shifts the horizontal swimmer back so shoulders stay under the camera
    this.clock = 0
    this.lastX = 0
    this.lastZ = 0
    this.baseFov = config.fov // the field of view the player chose (Settings), before the sprint boost
    this.fov = config.fov
    this.airBlend = 0 // 0 on the ground, 1 in the air
    this.airTime = 0 // seconds since the feet last touched the ground
    this.landDip = 0 // blocks the body sinks after landing from a fall, then recovers
    this.wasOnGround = false
    this.prevVy = 0
    this.bodyBounce = 0 // blocks the model rises or sinks while walking
    this.cameraKick = 0 // radians the first-person view is kicked up by a shot
    // Attacks: shoot() and swing() start the poses below (see animate).
    this.recoil = 0 // 1 right after a shot, fading out
    this.aimTimer = 0 // seconds the arms stay raised after a shot
    this.aimBlend = 0
    this.swingT = 1 // 0..1 progress of a melee swing, 1 = not swinging
    this.punchT = 1 // 0..1 progress of a fist jab, 1 = not punching
    this.punchDuration = 0.34
    this.punchSide = 1 // 1 = right fist, -1 = left fist

    camera.rotation.order = 'YXZ'
    this.character.rotation.order = 'YXZ'
    this.reset()
  }

  // Back to the start: standing at the spawn point, facing the same way.
  reset() {
    this.position.set(...config.startPosition)
    this.velocity.set(0, 0, 0)
    this.thirdPerson = false
    this.yaw = 0
    this.pitch = 0
    this.stopMotion()
  }

  // Forget the walk pose and where the player was, so teleporting does not look like a sprint.
  stopMotion() {
    this.walkPhase = 0
    this.walkBlend = 0
    this.sprintBlend = 0
    this.inWater = false
    this.swimPhase = 0
    this.swimBlend = 0
    this.swimMoveBlend = 0
    this.swimPitch = 0
    this.swimOffsetY = 0
    this.swimBack = 0
    this.airBlend = 0
    this.airTime = 0
    this.landDip = 0
    this.recoil = 0
    this.aimTimer = 0
    this.aimBlend = 0
    this.swingT = 1
    this.punchT = 1
    this.knock.set(0, 0, 0)
    this.flinch = 0
    this.prevVy = 0
    this.lastX = this.position.x
    this.lastZ = this.position.z
    this.fov = this.baseFov
  }

  toggleView() {
    this.thirdPerson = !this.thirdPerson
  }

  // The player was hit from (fromX, fromZ): push away from there at `strength` blocks per second and jolt
  // the camera.
  hurt(fromX, fromZ, strength = 5) {
    const dx = this.position.x - fromX, dz = this.position.z - fromZ
    const length = Math.hypot(dx, dz) || 1
    this.knock.x += (dx / length) * strength
    this.knock.z += (dz / length) * strength
    this.flinch = 1
    this.flinchRoll = Math.random() < 0.5 ? -1 : 1
    this.lastHurt = { x: fromX, z: fromZ, time: performance.now() }
  }

  // Fire a shot: the arms come up to aim and the body kicks back. (The weapon itself decides when.)
  shoot() {
    this.recoil = config.animation.recoilKick
    this.aimTimer = config.animation.aimHold
  }

  // Start a melee swing: wind up over the shoulder, strike, recover. duration is in seconds.
  swing(duration = config.animation.swingTime) {
    if (this.swingT >= 1) { this.swingT = 0; this.swingDuration = duration }
  }

  // Start a fist jab with the right (side = 1) or left (side = -1) hand. duration is in seconds.
  punch(side = 1, duration = 0.34) {
    if (this.punchT >= 1) { this.punchT = 0; this.punchSide = side; this.punchDuration = duration }
  }

  // Puts a weapon model (see weapons.js) in the right hand, or empties the hand when model is null.
  // stance is 'gun' or 'melee'.
  holdWeapon(model, stance) {
    if (this.weapon) this.hand.remove(this.weapon)
    this.weapon = model
    this.stance = model ? stance : null
    if (model) {
      this.hand.add(model)
      this.hand.rotation.set(model.userData.hold ?? 0, 0, 0)
    }
  }

  // Walk cycle, body motion, attack poses and field of view for this frame. dt is in seconds.
  animate(dt) {
    const anim = config.animation
    const ease = (rate) => 1 - Math.exp(-rate * dt)
    const smooth = (t) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c) }
    const { rightLeg, leftLeg, rightArm, leftArm } = this.limbs

    // How far the player really moved this frame (ignoring a teleport).
    const moved = Math.hypot(this.position.x - this.lastX, this.position.z - this.lastZ)
    this.lastX = this.position.x
    this.lastZ = this.position.z
    const moving = dt > 0 && moved < 2 && moved / dt > 0.3 && this.knock.lengthSq() < 4 // not while being thrown back
    const walking = !this.inWater && moving
    const swimming = this.inWater && moving

    // The walk phase advances with the distance walked, so the legs, the body bounce and the view bob all keep
    // the same rhythm and slow down with the player. The stride (blocks per full leg cycle) grows a little
    // when sprinting, but the speed grows more (sprintMultiplier), so the cadence is slow for a walk and
    // quicker, but not frantic, for a sprint (see strideLength and sprintStrideLength in player.json).
    this.sprintBlend += ((this.sprinting ? 1 : 0) - this.sprintBlend) * ease(anim.blendRate * 0.5)
    const stride = MathUtils.lerp(anim.strideLength, anim.sprintStrideLength, this.sprintBlend)
    if (walking) this.walkPhase = (this.walkPhase + (moved / stride) * Math.PI * 2) % (Math.PI * 200)
    if (swimming) this.swimPhase = (this.swimPhase + (moved / config.swim.strideLength) * Math.PI * 2) % (Math.PI * 200)
    this.walkBlend += ((walking ? 1 : 0) - this.walkBlend) * ease(anim.blendRate)
    this.swimBlend += ((this.inWater ? 1 : 0) - this.swimBlend) * ease(10)
    this.swimMoveBlend += ((swimming ? 1 : 0) - this.swimMoveBlend) * ease(8)
    this.clock += dt

    // Airborne pose, and a dip when landing from a fall (prevVy is last frame's vertical speed, because
    // the physics has already zeroed it on the frame the player lands).
    // Airborne only after a few frames without ground: at very high frame rates a standing player's
    // tiny fall step can miss the ground for one frame, which must not flicker the pose.
    this.airTime = (this.onGround || this.inWater) ? 0 : this.airTime + dt
    const air = this.airTime > 0.07
    this.airBlend += ((air ? 1 : 0) - this.airBlend) * ease(14)
    if (this.inWater) this.prevVy = 0
    else if (this.onGround && !this.wasOnGround && this.prevVy < -7) this.landDip = Math.min(anim.landDipMax, -this.prevVy * anim.landDipPerSpeed)
    this.wasOnGround = this.onGround
    if (!this.inWater) this.prevVy = this.velocity.y
    this.landDip *= Math.exp(-9 * dt)

    // Legs swing opposite to each other, each arm with the opposite leg. Standing still, the arms
    // sway slowly. The model faces +z, so a positive rotation about x swings a limb backwards (and
    // leans the upper body forwards). Arms hang with a slight outward angle (z), not straight down.
    const swing = MathUtils.lerp(anim.limbSwingWalk, anim.limbSwingSprint, this.sprintBlend) * this.walkBlend
    const step = Math.sin(this.walkPhase)
    const sway = Math.sin(this.clock * 1.6) * anim.idleSway * (1 - this.walkBlend)
    const grounded = 1 - this.airBlend
    const jump = this.airBlend
    const dryRightLegX = step * swing * grounded + 0.55 * jump
    const dryLeftLegX = -step * swing * grounded - 0.3 * jump
    const dryRightArmX = (-step * swing * anim.armSwing + sway) * grounded - 0.35 * jump
    const dryLeftArmX = (step * swing * anim.armSwing - sway) * grounded - 0.35 * jump
    const dryRightArmZ = -(0.05 + Math.abs(sway) * 0.5) - 0.55 * jump
    const dryLeftArmZ = 0.05 + Math.abs(sway) * 0.5 + 0.55 * jump

    // Water pose: treading water with gentle sculling when idle, blending into a horizontal front crawl
    // (alternating arm sweep + flutter kick) when swimming forward.
    const treadClock = this.clock * 3.0
    const treadLeg = Math.sin(treadClock) * 0.32
    const treadArmX = -0.35 + Math.cos(treadClock * 0.9) * 0.22
    const treadArmZ = 0.45 + Math.sin(treadClock * 0.9) * 0.2
    const sp = this.swimPhase
    const flutter = Math.sin(sp * 2) * 0.45
    const crawlRightArmX = -1.2 - 1.45 * Math.cos(sp)
    const crawlLeftArmX = -1.2 - 1.45 * Math.cos(sp + Math.PI)
    const crawlRightArmZ = -(0.25 + 0.65 * Math.max(0, -Math.sin(sp)))
    const crawlLeftArmZ = 0.25 + 0.65 * Math.max(0, -Math.sin(sp + Math.PI))
    const sm = this.swimMoveBlend
    const waterRightLegX = MathUtils.lerp(treadLeg, flutter, sm)
    const waterLeftLegX = MathUtils.lerp(-treadLeg, -flutter, sm)
    const waterRightArmX = MathUtils.lerp(treadArmX, crawlRightArmX, sm)
    const waterLeftArmX = MathUtils.lerp(treadArmX, crawlLeftArmX, sm)
    const waterRightArmZ = MathUtils.lerp(-treadArmZ, crawlRightArmZ, sm)
    const waterLeftArmZ = MathUtils.lerp(treadArmZ, crawlLeftArmZ, sm)

    const sw = this.swimBlend
    rightLeg.rotation.x = MathUtils.lerp(dryRightLegX, waterRightLegX, sw)
    leftLeg.rotation.x = MathUtils.lerp(dryLeftLegX, waterLeftLegX, sw)
    rightArm.rotation.x = MathUtils.lerp(dryRightArmX, waterRightArmX, sw)
    leftArm.rotation.x = MathUtils.lerp(dryLeftArmX, waterLeftArmX, sw)
    rightArm.rotation.z = MathUtils.lerp(dryRightArmZ, waterRightArmZ, sw)
    leftArm.rotation.z = MathUtils.lerp(dryLeftArmZ, waterLeftArmZ, sw)

    // Upper body: leans into a sprint, twists against the hips, and counter-rotates the head.
    // In water the whole body tilts horizontally when swimming (`swimPitch`) and rolls gently with strokes.
    const dryLean = this.walkBlend * (0.04 + anim.sprintLean * this.sprintBlend) + 0.1 * jump
    const dryTwist = step * anim.torsoTwist * (swing / anim.limbSwingWalk) * grounded * this.walkBlend
    this.upper.rotation.x = MathUtils.lerp(dryLean, 0.08 * (1 - sm), sw)
    this.upper.rotation.y = MathUtils.lerp(dryTwist, Math.sin(sp) * 0.22 * sm, sw)
    this.swimPitch = config.swim.pitch * sw * sm
    this.swimOffsetY = config.swim.lift * sw * sm
    this.swimBack = config.swim.backOffset * sw * sm

    // Rise and fall twice per leg cycle (highest as the legs cross), sink on landing, or bob gently in water.
    const dryBounce = Math.cos(this.walkPhase * 2) * anim.bounce * this.walkBlend * (1 + this.sprintBlend * 0.6) * grounded - this.landDip * 0.6
    const waterBounce = (Math.sin(this.clock * 2.2) * 0.04 * (1 - sm) + Math.cos(sp * 2) * 0.03 * sm) * sw
    this.bodyBounce = MathUtils.lerp(dryBounce, waterBounce, sw)

    // Holding a melee weapon keeps the right arm out in front a little; a gun keeps both arms raised.
    this.stanceBlend += ((this.stance === 'melee' ? 1 : 0) - this.stanceBlend) * ease(10)
    rightArm.rotation.x -= 0.75 * this.stanceBlend * grounded * (1 - sw)
    rightArm.rotation.z -= 0.12 * this.stanceBlend * (1 - sw)

    // Aiming: both arms come up to point where the player looks, converging on a two-handed grip,
    // and kick on each shot. The torso eases back with the recoil.
    this.recoil *= Math.exp(-14 * dt)
    if (this.aimTimer > 0) this.aimTimer -= dt
    this.aimBlend += (((this.aimTimer > 0 || this.stance === 'gun') ? 1 : 0) - this.aimBlend) * ease(16)
    if (this.aimBlend > 0.001) {
      const aim = this.aimBlend
      const raise = -(Math.PI / 2 + this.pitch * 0.9) - this.upper.rotation.x - this.swimPitch
      rightArm.rotation.x = MathUtils.lerp(rightArm.rotation.x, raise - this.recoil * 0.28, aim)
      leftArm.rotation.x = MathUtils.lerp(leftArm.rotation.x, raise + 0.06 - this.recoil * 0.22, aim)
      rightArm.rotation.z = MathUtils.lerp(rightArm.rotation.z, 0.16, aim)
      leftArm.rotation.z = MathUtils.lerp(leftArm.rotation.z, -0.3, aim)
      this.upper.rotation.x -= aim * this.recoil * 0.07
    }

    // Melee swing of the right arm: wind up over the shoulder (0 - 0.3), strike (0.3 - 0.55), recover.
    if (this.swingT < 1) {
      this.swingT = Math.min(1, this.swingT + dt / this.swingDuration)
      const t = this.swingT
      const arm = t < 0.3 ? -2.7 * smooth(t / 0.3) : t < 0.55 ? MathUtils.lerp(-2.7, -0.5, smooth((t - 0.3) / 0.25)) : MathUtils.lerp(-0.5, 0, smooth((t - 0.55) / 0.45))
      const twist = t < 0.3 ? -0.4 * smooth(t / 0.3) : MathUtils.lerp(-0.4, 0.5, smooth((t - 0.3) / 0.3)) * (1 - smooth((t - 0.6) / 0.4))
      const w = smooth(t / 0.12) * smooth((1 - t) / 0.18)
      rightArm.rotation.x = MathUtils.lerp(rightArm.rotation.x, arm - this.upper.rotation.x, w)
      this.upper.rotation.y += twist * w
      this.upper.rotation.x += 0.18 * w * smooth((t - 0.3) / 0.25)
    }

    // Fist jab: the arm pulls back a little, shoots out along the line of sight, then returns. The other
    // arm comes up as a guard, and the shoulders turn into the punch.
    if (this.punchT < 1) {
      this.punchT = Math.min(1, this.punchT + dt / this.punchDuration)
      const t = this.punchT
      const v = t < 0.15 ? -0.3 * smooth(t / 0.15) : t < 0.4 ? MathUtils.lerp(-0.3, 1, smooth((t - 0.15) / 0.25)) : MathUtils.lerp(1, 0, smooth((t - 0.4) / 0.6))
      const out = Math.max(v, 0)
      const fist = this.punchSide > 0 ? rightArm : leftArm
      const guard = this.punchSide > 0 ? leftArm : rightArm
      const reach = -(Math.PI / 2 + this.pitch * 0.85) - this.upper.rotation.x - this.swimPitch
      fist.rotation.x += (reach - fist.rotation.x) * out + Math.max(-v, 0) * 0.5
      fist.rotation.z += (-this.punchSide * 0.08 - fist.rotation.z) * out
      const up = smooth(t / 0.15) * smooth((1 - t) / 0.2)
      guard.rotation.x += (-1.15 - guard.rotation.x) * up * 0.7
      guard.rotation.z += (this.punchSide * 0.25 - guard.rotation.z) * up * 0.5
      this.upper.rotation.y += this.punchSide * 0.34 * out
      this.upper.rotation.x += 0.09 * out
    }

    // The head looks where the player looks, whatever the body is doing.
    this.head.rotation.x = -this.pitch - this.upper.rotation.x - this.swimPitch
    this.head.rotation.y = -this.upper.rotation.y * 0.6
    this.flinch *= Math.exp(-8 * dt)
    this.cameraKick = this.recoil * 0.022 - this.flinch * 0.04

    // Field of view widens while sprinting and eases back afterwards.
    const targetFov = this.baseFov + config.sprintFovBoost * this.sprintBlend
    const camera = this.camera
    this.fov += (targetFov - this.fov) * ease(config.fovSmoothing)
    if (Math.abs(camera.fov - this.fov) > 0.01) {
      camera.fov = this.fov
      camera.updateProjectionMatrix()
    }
  }

  // Call once per frame, after the controls have moved the player.
  update(dt = 1 / 60) {
    this.animate(dt)
    const { position, yaw, pitch, camera } = this

    // The model faces +z, the camera looks down -z at yaw 0, so turn it half a circle.
    this.character.position.set(
      position.x + Math.sin(yaw) * this.swimBack,
      position.y + this.bodyBounce + this.swimOffsetY,
      position.z + Math.cos(yaw) * this.swimBack,
    )
    this.character.rotation.set(this.swimPitch, yaw + Math.PI, 0)
    this.head.visible = this.thirdPerson

    const cosPitch = Math.cos(pitch)
    const lookX = -Math.sin(yaw) * cosPitch
    const lookY = Math.sin(pitch)
    const lookZ = -Math.cos(yaw) * cosPitch
    const eyeY = position.y + config.eyeHeight

    let roll = 0
    if (this.thirdPerson) {
      const distance = config.thirdPersonDistance
      camera.position.set(position.x - lookX * distance, eyeY - lookY * distance, position.z - lookZ * distance)
    } else {
      const forward = config.cameraForwardOffset
      camera.position.set(position.x - Math.sin(yaw) * forward, eyeY, position.z - Math.cos(yaw) * forward)
      // First-person view bob: the eye dips at each footfall (twice per leg cycle), drifts side to
      // side once per cycle and tilts a little. It fades with the walk and grows when sprinting.
      const bob = config.viewBob
      camera.position.y -= this.landDip // the view drops when landing from a fall
      const strength = bob.amount * this.bobScale * this.walkBlend * (1 + bob.sprintBoost * this.sprintBlend)
      if (strength > 0) {
        const side = Math.sin(this.walkPhase) * bob.sway * strength
        camera.position.x += Math.cos(yaw) * side
        camera.position.z -= Math.sin(yaw) * side
        camera.position.y += Math.cos(this.walkPhase * 2) * bob.vertical * strength
        roll = Math.sin(this.walkPhase) * bob.roll * strength
      }
      if (this.swimBlend > 0.001) {
        const swimBob = bob.amount * this.bobScale * this.swimBlend
        camera.position.y += (Math.sin(this.clock * 2.2) * 0.025 * (1 - this.swimMoveBlend) + Math.cos(this.swimPhase * 2) * 0.02 * this.swimMoveBlend) * swimBob
        roll += Math.sin(this.swimPhase) * 0.018 * this.swimMoveBlend * swimBob
      }
    }
    camera.rotation.set(pitch + this.cameraKick, yaw, roll + this.flinch * this.flinchRoll * 0.05)
  }
}
