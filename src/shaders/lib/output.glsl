// Shared by every shader that draws textured geometry (blocks and entities), so
// they cut out transparent pixels and convert colours the same way and cannot drift apart.

const float ALPHA_CUTOFF = 0.5;

// Writes a texture sample as the final pixel colour. Transparent pixels are discarded, unless the
// material defines NO_ALPHA_TEST: a shader that can discard stops the GPU from rejecting hidden
// surfaces early, so materials whose textures are fully opaque should skip the test.
void writeColor(vec4 texel, float opacity) {
  #ifndef NO_ALPHA_TEST
  if (texel.a < ALPHA_CUTOFF) discard;
  #endif
  gl_FragColor = vec4(texel.rgb, opacity);
  #include <colorspace_fragment>
}

void writeColor(vec4 texel) {
  writeColor(texel, 1.0);
}
