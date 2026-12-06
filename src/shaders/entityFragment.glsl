// Entities are lit and faded exactly like the terrain: the same sun, baked sky light, haze, scene fog and
// grade (lib/look.glsl). A zombie far away therefore fades into the haze the same way a hill does, instead
// of staying crisp and fully lit against it.
#include ./lib/look.glsl;

uniform sampler2D uSkin;
uniform vec2 uTexels; // texels across and down the whole texture (64x32 for the character skin)

#include <fog_pars_fragment>

varying vec2 vUv;
varying vec3 vWorld;

const float ALPHA_CUTOFF = 0.5;

void main() {
  // Snap to the centre of a texel so a lookup never lands on a texel edge.
  vec2 uv = (floor(clamp(vUv, 0.0, 0.99999) * uTexels) + 0.5) / uTexels;
  vec4 texel = texture2D(uSkin, uv);
  if (texel.a < ALPHA_CUTOFF) discard;

  // The model has no normals and every face is flat, so its facing comes from the slope of the world
  // position across the screen (the same trick the terrain shader uses), flipped to face the camera.
  vec3 toCamera = cameraPosition - vWorld;
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  n *= sign(dot(n, toCamera));

  vec3 colour = texel.rgb * surfaceLight(n);

  // Dust in the air, thicker near the ground, then the edge of the loaded area fades into the horizon.
  float dist = length(toCamera);
  vec3 horizon = horizonColor(-toCamera / max(dist, 1e-4));
  colour = mix(colour, horizon, hazeAmount(dist, vWorld.y));
  colour = mix(colour, horizon, smoothstep(fogNear, fogFar, vFogDepth));

  gl_FragColor = vec4(grade(colour), 1.0);
  #include <colorspace_fragment>
}
