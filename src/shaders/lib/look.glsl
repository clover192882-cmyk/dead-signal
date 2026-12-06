// The look of the world, shared by the sky dome and the voxel shaders. All the heavy atmosphere maths
// (p1's scattering, multiple scattering and sky-view) is done once at load by scripts/atmosphere.js;
// what is left per pixel is a few texture fetches and multiplies.
//
// Cost notes (this runs for every pixel): no loops here. Terrain lighting is one dot product and
// a blend of six baked ambient colours; the haze colour is one texture fetch from the baked sky;
// the haze amount is one exp(); the grade is one exp() and a few multiplies.

uniform vec3 uSunDir;
uniform vec2 uSunAz; // the sun's direction on the ground plane, normalised
uniform vec3 uSunColor; // sunlight on a surface facing the sun, already divided by pi
uniform vec3 uSunDisc; // the sun's own brightness (HDR), baked; the wide haze glow is a fraction of it
uniform vec4 uSunGlow; // z = strength of the wide haze glow (x, y, w were for the sky's own flare, now removed)
uniform vec3 uAmbient[6]; // sky light on faces looking +x, -x, +y, -y, +z, -z, already divided by pi
uniform sampler2D uSkyViewRadiance; // the baked sky: x = angle from the sun's side, y = elevation
uniform vec2 uSkyViewSize;
uniform float uHazeDensity;
uniform float uHazeGlow;
uniform float uHazeBase;
uniform float uHazeFalloff;
uniform float uExposure;
uniform float uSaturation;
uniform vec3 uTint;

const float LOOK_PI = 3.14159265359;

// Where direction d falls in the baked sky. The sky is symmetric around the sun's vertical plane, so the
// horizontal angle is only measured from the sun's side (0..pi); elevation is square-root spaced
// (the same mapping p1's sky-view bake uses).
vec2 skyViewUv(vec3 d) {
  float flat_ = length(d.xz);
  float azimuthCos = flat_ > 1e-4 ? dot(d.xz / flat_, uSunAz) : 1.0;
  vec2 angles = vec2(acos(clamp(azimuthCos, -1.0, 1.0)) / LOOK_PI, sqrt(asin(clamp(d.y, 0.0, 1.0)) / (0.5 * LOOK_PI)));
  return (angles * (uSkyViewSize - 1.0) + 0.5) / uSkyViewSize;
}

// The sun's wide scatter: sunlight spread through the haze over a large patch of sky around the sun
// (about 40 degrees across). `towardSun` is cos(angle between the view direction and the sun). One exp().
// It is part of the horizon colour below, so terrain and props fade into a haze that glows towards the sun.
vec3 sunWideGlow(float towardSun) {
  return uSunDisc * (uSunGlow.z * exp(-(1.0 - towardSun) * 4.0));
}

// The colour of the air at the horizon in the direction of d (its height is ignored): the same colour
// the sky dome has there, so distant terrain fades into it with no seam. Looking towards the sun the
// haze also glows (forward scattering).
vec3 horizonColor(vec3 d) {
  float flat_ = length(d.xz);
  float azimuthCos = flat_ > 1e-4 ? dot(d.xz / flat_, uSunAz) : 1.0;
  vec2 uv = vec2((acos(clamp(azimuthCos, -1.0, 1.0)) / LOOK_PI * (uSkyViewSize.x - 1.0) + 0.5) / uSkyViewSize.x, 0.5 / uSkyViewSize.y);
  return texture2D(uSkyViewRadiance, uv).rgb * uHazeGlow + sunWideGlow(dot(d, uSunDir));
}

// Light on a surface with unit normal n: the sun, plus the baked sky light. Faces are axis-aligned, so n*n
// is 1 on one axis and 0 on the others and picks that face's ambient colour; a slanted normal blends.
vec3 surfaceLight(vec3 n) {
  vec3 w = n * n;
  vec3 ambient = w.x * uAmbient[n.x > 0.0 ? 0 : 1] + w.y * uAmbient[n.y > 0.0 ? 2 : 3] + w.z * uAmbient[n.z > 0.0 ? 4 : 5];
  return uSunColor * max(dot(n, uSunDir), 0.0) + ambient;
}

// Fraction of the way to the horizon colour: dust hangs close to the ground, so it is thicker low down.
float hazeAmount(float dist, float worldY) {
  float low = exp(-max(worldY - uHazeBase, 0.0) * uHazeFalloff);
  return 1.0 - exp(-uHazeDensity * dist * low);
}

// Final look: soft highlight roll-off, drained colour, a sickly warm cast.
vec3 grade(vec3 c) {
  c = vec3(1.0) - exp(-max(c, vec3(0.0)) * uExposure);
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return mix(vec3(luma), c, uSaturation) * uTint;
}
