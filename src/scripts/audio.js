// Small synthesized sound effects (no audio files). The audio context can only start after the first
// click or key press, so every call is silently ignored until then.
let context = null
let noiseBuffer = null
let master = null // one gain in front of the speakers: every effect plays through it (the Sound settings)
let volume = 1 // 0..1, the master volume the player chose
let muted = false
let ambientGain = null
let ambientSource = null
let ambientPlaying = false

function ctx() {
  if (!context) {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) return null
    context = new Context()
    master = context.createGain()
    master.gain.value = muted ? 0 : volume
    master.connect(context.destination)
    noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate)
    const data = noiseBuffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  if (context.state === 'suspended') context.resume()
  return context.state === 'running' ? context : null
}

function noise(c, { duration, freq, q = 1, type = 'lowpass', gain, volume, sweepTo }) {
  const src = c.createBufferSource()
  src.buffer = noiseBuffer
  const filter = c.createBiquadFilter()
  filter.type = type
  filter.frequency.setValueAtTime(freq, c.currentTime)
  if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, c.currentTime + duration)
  filter.Q.value = q
  const amp = c.createGain()
  amp.gain.setValueAtTime(gain * volume, c.currentTime)
  amp.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration)
  src.connect(filter).connect(amp).connect(master)
  src.start(c.currentTime, Math.random() * 0.5)
  src.stop(c.currentTime + duration)
}

function tone(c, { freq, to, duration, type = 'sawtooth', gain, volume }) {
  const osc = c.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(freq, c.currentTime)
  osc.frequency.exponentialRampToValueAtTime(to, c.currentTime + duration)
  const amp = c.createGain()
  amp.gain.setValueAtTime(gain * volume, c.currentTime)
  amp.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration)
  osc.connect(amp).connect(master)
  osc.start()
  osc.stop(c.currentTime + duration)
}

// Build the audio context on the first click or key press, so the first shot does not pay for it
// (creating it took over 150 ms, a visible hitch in the middle of a fight).
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => ctx(), { once: true })

// The master volume (0..1) and mute switch, set from the Settings window. Safe to call before the audio
// context exists (the first click or key press builds it): the values are used when it is built.
export function setMasterVolume(value) {
  volume = Math.min(1, Math.max(0, value))
  if (master) master.gain.value = muted ? 0 : volume
}

export function setMuted(on) {
  muted = on
  if (master) master.gain.value = muted ? 0 : volume
}

function startAmbient(c) {
  if (!ambientSource) {
    ambientGain = c.createGain()
    ambientGain.gain.value = 0
    ambientGain.connect(master)

    // Filtered, slowly shifting noise makes a soft wind-like city bed without musical tones.
    const wind = c.createBufferSource()
    wind.buffer = noiseBuffer
    wind.loop = true
    const lowPass = c.createBiquadFilter()
    lowPass.type = 'lowpass'
    lowPass.frequency.value = 300
    lowPass.Q.value = 0.55
    const drift = c.createOscillator()
    const driftDepth = c.createGain()
    drift.type = 'sine'
    drift.frequency.value = 0.035
    driftDepth.gain.value = 170
    drift.connect(driftDepth).connect(lowPass.frequency)
    wind.connect(lowPass).connect(ambientGain)
    wind.start()
    drift.start()

    const air = c.createBufferSource()
    air.buffer = noiseBuffer
    air.loop = true
    const highPass = c.createBiquadFilter()
    highPass.type = 'highpass'
    highPass.frequency.value = 850
    const softTop = c.createBiquadFilter()
    softTop.type = 'lowpass'
    softTop.frequency.value = 2200
    const airGain = c.createGain()
    airGain.gain.value = 0.018
    air.connect(highPass).connect(softTop).connect(airGain).connect(ambientGain)
    air.start()
    ambientSource = wind
  }
  ambientGain.gain.cancelScheduledValues(c.currentTime)
  ambientGain.gain.setTargetAtTime(0.11, c.currentTime, 1.8)
}

// The gameplay ambience is environmental noise only: no melody or synth chords.
export function setAmbientPlaying(playing) {
  ambientPlaying = !!playing
  if (ambientPlaying) {
    const c = ctx()
    if (c) startAmbient(c)
    else if (context?.state === 'suspended') context.resume().then(() => {
      if (ambientPlaying) startAmbient(context)
    }).catch(() => {})
  } else if (ambientGain && context) {
    ambientGain.gain.cancelScheduledValues(context.currentTime)
    ambientGain.gain.setTargetAtTime(0, context.currentTime, 0.5)
  }
}

export const sound = {
  // power 0..1: pistols are small and sharp, shotguns and rifles are loud and deep.
  shot(power = 0.5, volume = 1) {
    const c = ctx()
    if (!c) return
    noise(c, { duration: 0.12 + power * 0.2, freq: 5000 - power * 2500, sweepTo: 300, gain: 0.7, volume })
    tone(c, { freq: 160 - power * 70, to: 40, duration: 0.14 + power * 0.1, type: 'triangle', gain: 0.8, volume })
  },
  click(volume = 1) {
    const c = ctx()
    if (c) noise(c, { duration: 0.03, freq: 2500, type: 'highpass', gain: 0.25, volume })
  },
  reload(volume = 1) {
    const c = ctx()
    if (!c) return
    noise(c, { duration: 0.05, freq: 1800, type: 'bandpass', q: 4, gain: 0.4, volume })
    setTimeout(() => { const d = ctx(); if (d) noise(d, { duration: 0.07, freq: 900, type: 'bandpass', q: 3, gain: 0.5, volume }) }, 450)
  },
  swing(volume = 1) {
    const c = ctx()
    if (c) noise(c, { duration: 0.22, freq: 600, sweepTo: 2600, type: 'bandpass', q: 1.2, gain: 0.35, volume })
  },
  hit(volume = 1) {
    const c = ctx()
    if (!c) return
    noise(c, { duration: 0.09, freq: 700, gain: 0.7, volume })
    tone(c, { freq: 120, to: 50, duration: 0.1, type: 'sine', gain: 0.6, volume })
  },
  groan(pitch = 1, volume = 1) {
    const c = ctx()
    if (c) tone(c, { freq: 95 * pitch, to: 55 * pitch, duration: 0.8, type: 'sawtooth', gain: 0.12, volume })
  },
  hurt(volume = 1) {
    const c = ctx()
    if (!c) return
    noise(c, { duration: 0.15, freq: 400, gain: 0.8, volume })
    tone(c, { freq: 90, to: 45, duration: 0.2, type: 'sine', gain: 0.7, volume })
  },
}
