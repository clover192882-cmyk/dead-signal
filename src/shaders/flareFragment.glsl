// One part of the sun's lens flare. Everything is analytic (a few exp and smoothstep, no texture, no loops).
// Each quad fades to nothing before its edge, so no quad outline ever shows.
uniform float uVisible;  // 0..1: how much of the flare shows (off screen, behind the camera or hidden: 0)
uniform vec3 uColour;    // the sun's colour, brightest channel = 1
uniform vec4 uMix;       // x glow, y streak, z ghosts, w sun ring: how strong each kind is

varying vec2 vCorner;
varying float vKind;
varying vec4 vTint;

void main() {
  float r = length(vCorner);
  float edge = 1.0 - smoothstep(0.62, 1.0, r); // radial fade to zero at the quad's edge
  float amount;
  vec3 tint = vTint.rgb;
  float kind = vKind;

  if (kind < 0.5) {
    // Glow: a tight core and a wider soft halo (this quad's half size is 0.75 screen units).
    float d = r * 0.75;
    amount = (exp(-d * 9.0) * 0.9 + exp(-d * 2.6) * 0.35) * edge * uMix.x;
    tint *= uColour;
  } else if (kind < 1.5) {
    // Streak: a long thin line through the sun, sideways (half size 1.5 by 0.16).
    vec2 v = vCorner * vec2(1.5, 0.16);
    amount = exp(-abs(v.y) * 38.0) * exp(-abs(v.x) * 2.2) * (1.0 - smoothstep(0.7, 1.0, abs(vCorner.x))) * (1.0 - smoothstep(0.7, 1.0, abs(vCorner.y))) * uMix.y;
    tint *= uColour;
  } else if (kind < 2.5) {
    // Ring around the sun.
    amount = smoothstep(0.1, 0.0, abs(r - 0.82)) * edge * 0.55 * uMix.w;
    tint *= uColour;
  } else if (kind < 3.5) {
    // Ghost disc: the sun's image reflected inside the lens.
    amount = (1.0 - smoothstep(0.55, 1.0, r)) * uMix.z;
  } else {
    // Ghost ring.
    amount = smoothstep(0.13, 0.0, abs(r - 0.78)) * edge * uMix.z;
  }

  gl_FragColor = vec4(tint * (amount * vTint.w * uVisible), 1.0);
  #include <colorspace_fragment>
}
