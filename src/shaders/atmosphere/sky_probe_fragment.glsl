// Bake pass: the clear-sky radiance of the whole upper hemisphere (azimuth across, elevation up), using
// p1's scattering integrator. It is only used to project the sky onto 9 spherical-harmonic coefficients
// (atmosphere_irradiance_fragment.glsl), which become the terrain's ambient light. It runs at load and
// when the sun moves, never per frame.
varying vec2 vUv;
#include "./lib/atmosphere.glsl"

void main() {
  float azimuth = (vUv.x - 0.5) * (2.0 * PI);
  float elevation = vUv.y * (0.5 * PI);
  vec3 ray = vec3(cos(elevation) * cos(azimuth), sin(elevation), cos(elevation) * sin(azimuth));
  vec3 origin = vec3(0.0, PLANET_RADIUS + max(uCameraPosition.y * uWorldToMeters, 1.0), 0.0);
  vec3 sun = normalize(uSunDirection);
  gl_FragColor = vec4(computeAtmosphericScattering(origin, ray, sun, uSunIntensity), 1.0);
}
