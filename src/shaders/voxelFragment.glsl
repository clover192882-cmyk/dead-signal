#include ./lib/look.glsl;

uniform sampler2D uAtlas;
uniform vec2 uAtlasSize; // columns, rows
uniform float uOpacity;

#include <fog_pars_fragment>

varying vec2 vUv;
varying float vTile;
varying vec3 vWorld;

const float TEXELS = 16.0; // block textures are 16x16
const float ALPHA_CUTOFF = 0.5;

void main() {
  // vUv counts blocks, so a merged quad repeats the tile.
  // Snap to the centre of a texel so a lookup never lands on a tile edge.
  vec2 local = (floor(fract(vUv) * TEXELS) + 0.5) / TEXELS;
  float column = floor(mod(vTile + 0.5, uAtlasSize.x));
  float row = floor((vTile + 0.5) / uAtlasSize.x);
  vec2 atlasUv = vec2(
    (column + local.x) / uAtlasSize.x,
    1.0 - (row + 1.0 - local.y) / uAtlasSize.y
  );

  vec4 texel = texture2D(uAtlas, atlasUv);
  // Opaque materials define NO_ALPHA_TEST: a shader that can discard stops the GPU from rejecting
  // hidden surfaces early, so materials whose textures are fully opaque skip the test.
  #ifndef NO_ALPHA_TEST
  if (texel.a < ALPHA_CUTOFF) discard;
  #endif

  // Blocks carry no normals, and every face is flat, so its facing comes from the slope of the
  // position across the screen. Flipped to face the camera, so two-sided plants light correctly.
  vec3 toCamera = cameraPosition - vWorld;
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  n *= sign(dot(n, toCamera));

  vec3 colour = texel.rgb * surfaceLight(n);

  // Dust in the air, thicker near the ground, then the edge of the loaded area fades into the horizon
  // colour, so chunks never pop in against a clear sky.
  float dist = length(toCamera);
  vec3 horizon = horizonColor(-toCamera / max(dist, 1e-4));
  colour = mix(colour, horizon, hazeAmount(dist, vWorld.y));
  colour = mix(colour, horizon, smoothstep(fogNear, fogFar, vFogDepth));

  gl_FragColor = vec4(grade(colour), uOpacity);
  #include <colorspace_fragment>
}
