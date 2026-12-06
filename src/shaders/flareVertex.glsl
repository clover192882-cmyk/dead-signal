// The lens flare is one mesh of small quads, one per part (glow, streak, ring, ghosts), so only the pixels
// each part covers are drawn. Each quad's place and size come from per-vertex data that never changes;
// only the sun's screen position (uSun) changes each frame.
attribute vec4 partA; // x: distance along the line from the sun through the screen centre (0 = on the sun, 1 = the far side)
                      // y, z: half width and half height, in screen units (the screen is 2 units tall)
                      // w: kind (0 glow, 1 streak, 2 sun ring, 3 ghost disc, 4 ghost ring)
attribute vec4 partB; // x, y, z: tint, w: strength of this part

uniform vec2 uSun;    // the sun on screen, with x already multiplied by the aspect ratio
uniform float uAspect;

varying vec2 vCorner; // -1..1 across this quad
varying float vKind;
varying vec4 vTint;

void main() {
  vec2 axis = -uSun;
  vec2 centre = uSun + axis * partA.x;
  vec2 p = centre + position.xy * partA.yz;
  gl_Position = vec4(p.x / uAspect, p.y, 0.0, 1.0);
  vCorner = position.xy;
  vKind = partA.w;
  vTint = partB;
}
