attribute float tile;

#include <fog_pars_vertex>

varying vec2 vUv;
varying float vTile;
varying vec3 vWorld;

void main() {
  vUv = uv;
  vTile = tile;
  vWorld = position; // chunk vertices are already in world coordinates (see chunkBatches.js)
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
