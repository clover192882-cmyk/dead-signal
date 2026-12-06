varying vec3 vDir;

void main() {
  vDir = position; // the dome is centred on the camera, so its vertex position is the view direction
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // z = w puts the sky on the far plane: it is drawn last and only where no terrain is in front, so
  // the GPU skips every pixel the terrain already covers.
  gl_Position = clip.xyww;
}
