import { defineConfig } from 'vite'
import glsl from 'vite-plugin-glsl'

// https://vite.dev/config/
export default defineConfig({
  // Relative addresses, so the built game works from any folder (GitHub Pages serves it at /<repo>/).
  base: './',
  plugins: [glsl()],
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
})
