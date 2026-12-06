// The address of a file in public/ (textures, models, images). It starts from the site's base address, not
// from "/", so the game also works when it is hosted in a sub-folder (GitHub Pages serves it at /<repo>/).
// vite.config.js sets base to './', which makes this relative to the page.
export const asset = (path) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`
