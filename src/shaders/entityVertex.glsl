// Entities (the player's character, zombies): textured models that are not blocks. Their geometry has
// no normals, so the fragment shader works out each face's facing from the world position.
#include <fog_pars_vertex>

varying vec2 vUv;
varying vec3 vWorld;

void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
