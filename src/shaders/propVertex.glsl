// Props: cars (also drawn instanced), chests. Real normals, so the lighting follows the shape.
#include <fog_pars_vertex>

varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vPaint;
varying vec2 vUv;

void main() {
  mat4 model = modelMatrix;
  #ifdef USE_INSTANCING
  model = modelMatrix * instanceMatrix;
  #endif
  vec4 world = model * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalW = mat3(model) * normal; // props are only scaled evenly, so the normal needs no inverse transpose
  #ifdef USE_COLOR
  vPaint = color.rgb;
  #else
  vPaint = vec3(1.0);
  #endif
  vUv = uv;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
