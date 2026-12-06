// Props are lit exactly like the terrain: the same sun, baked sky light, haze and grade (lib/look.glsl),
// so a car or a chest belongs to the scene instead of looking pasted on.
#include ./lib/look.glsl;

uniform sampler2D uMap; // only read when the material defines PROP_MAP

#include <fog_pars_fragment>

varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vPaint;
varying vec2 vUv;

void main() {
  vec3 base = vPaint;
  #ifdef PROP_MAP
  base *= texture2D(uMap, vUv).rgb;
  #endif

  vec3 n = normalize(vNormalW);
  vec3 colour = base * surfaceLight(n);

  // Same dust and edge-of-world fade as the terrain.
  vec3 toCamera = cameraPosition - vWorld;
  float dist = length(toCamera);
  vec3 horizon = horizonColor(-toCamera / max(dist, 1e-4));
  colour = mix(colour, horizon, hazeAmount(dist, vWorld.y));
  colour = mix(colour, horizon, smoothstep(fogNear, fogFar, vFogDepth));

  gl_FragColor = vec4(grade(colour), 1.0);
  #include <colorspace_fragment>
}
