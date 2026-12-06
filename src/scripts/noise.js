// Seeded 2D value noise. Same seed and coordinates always give the same value,
// so the world is identical on every run and every chunk agrees on its borders.

// Hash of an integer grid point to a number in [0, 1).
export function hash2(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

const smooth = (t) => t * t * (3 - 2 * t)

// Smooth noise in [0, 1), varying over about 1 unit.
function valueNoise(x, z, seed) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = smooth(x - ix)
  const fz = smooth(z - iz)
  const a = hash2(ix, iz, seed)
  const b = hash2(ix + 1, iz, seed)
  const c = hash2(ix, iz + 1, seed)
  const d = hash2(ix + 1, iz + 1, seed)
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz
}

// Layered noise in [0, 1): each octave is twice as fine and half as strong.
export function fbm(x, z, seed, octaves) {
  let total = 0
  let amplitude = 1
  let sum = 0
  let frequency = 1
  for (let i = 0; i < octaves; i++) {
    total += valueNoise(x * frequency, z * frequency, seed + i * 101) * amplitude
    sum += amplitude
    amplitude *= 0.5
    frequency *= 2
  }
  return total / sum
}
