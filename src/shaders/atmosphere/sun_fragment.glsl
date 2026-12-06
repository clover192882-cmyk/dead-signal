// Bake pass: one pixel holding the sunlight (HDR irradiance) that reaches the observer's height, read back
// to the CPU and used as the terrain's sun colour.
#include "./lib/uniforms.glsl"
#include "./lib/atmosphere_parameters.glsl"
#include "./lib/atmosphere_lighting.glsl"

varying vec2 vUv;

void main() {
  vec3 position = vec3(0.0, uCameraPosition.y, 0.0);
  gl_FragColor = vec4(getSunIrradiance(position), 1.0);
}
