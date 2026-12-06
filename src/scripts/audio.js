// Small synthesized sound effects (no audio files). The audio context can only start after the first
// click or key press, so every call is silently ignored until then.
let context = null
let noiseBuffer = null
let master = null // one gain in front of the speakers: every effect plays through it (the Sound settings)
let volume = 1 // 0..1, the master volume the player chose
let muted = false
let musicGain = null
let musicTimer = null
let musicPlaying = false
let musicBar = 0

const MUSIC_CHORDS = [
  [110, 130.81, 164.81], // A minor
  [87.31, 110, 130.81],  // F major
  [130.81, 164.81, 196], // C major
  [98, 130.81, 146.83],  // Gsus
]
const MUSIC_NOTES = [440, 392, 329.63, 392, 293.66, 329.63, 261.63, 329.63]

function ctx() {
  if (!context) {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) return null
    context = new Context()
    master = context.createGain()
    master.gain.value = muted ? 0 : volume
    master.connect(context.destination)
    musicGain = context.createGain()
    musicGain.gain.value = 0
    musicGain.connect(master)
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

function playMusicNote(c, frequency, start, duration, gain, type = 'sine') {
  const oscillator = c.createOscillator()
  const envelope = c.createGain()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(frequency, start)
  envelope.gain.setValueAtTime(0.0001, start)
  envelope.gain.linearRampToValueAtTime(gain, start + Math.min(1.2, duration * 0.35))
  envelope.gain.setValueAtTime(gain, start + duration * 0.65)
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  oscillator.connect(envelope).connect(musicGain)
  oscillator.start(start)
  oscillator.stop(start + duration + 0.02)
}

function scheduleMusicBar(c) {
  if (!musicPlaying || c.state !== 'running') return
  const start = c.currentTime + 0.08
  const chord = MUSIC_CHORDS[musicBar % MUSIC_CHORDS.length]
  // Slow, soft minor-key pads with a few distant notes: tense and spacious under the game's combat sounds.
  for (const [i, frequency] of chord.entries()) {
    playMusicNote(c, frequency, start, 7.6, i === 0 ? 0.055 : 0.027, 'triangle')
    playMusicNote(c, frequency * 2.002, start + 0.15, 7.2, 0.009, 'sine')
  }
  const note = MUSIC_NOTES[(musicBar * 3 + Math.floor(musicBar / 2)) % MUSIC_NOTES.length]
  playMusicNote(c, note, start + 2.4, 2.8, 0.018, 'sine')
  musicBar++
}

function startMusic() {
  const c = ctx()
  if (!c) {
    if (context?.state === 'suspended') context.resume().then(() => { if (musicPlaying) startMusic() }).catch(() => {})
    return
  }
  musicGain.gain.cancelScheduledValues(c.currentTime)
  musicGain.gain.setTargetAtTime(0.17, c.currentTime, 1.4)
  scheduleMusicBar(c)
  musicTimer = window.setInterval(() => scheduleMusicBar(context), 8000)
}

// Called by the menu when gameplay starts or pauses. Audio remains behind the shared master volume/mute.
export function setMusicPlaying(playing) {
  musicPlaying = !!playing
  if (musicTimer !== null) { window.clearInterval(musicTimer); musicTimer = null }
  if (musicPlaying) {
    startMusic()
  } else if (musicGain && context) {
    musicGain.gain.cancelScheduledValues(context.currentTime)
    musicGain.gain.setTargetAtTime(0, context.currentTime, 0.45)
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
