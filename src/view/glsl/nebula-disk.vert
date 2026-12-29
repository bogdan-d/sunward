varying vec3 vDust;
varying float vHeight;

void main() {
  // Wrap the upper and lower scattering surfaces around a thin, darker midplane.
  float a = 6.2831853 * uv.x, fold = 6.2831853 * uv.y;
  vec2 dir = vec2(cos(a), sin(a));
  float r = 0.54 - 0.46 * cos(fold);
  float warp = 0.026 * sin(2.0 * a + 5.0 * r);
  vHeight = sin(fold);
  vDust = vec3(dir * r, (0.085 * vHeight + warp) * r);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vDust.xzy, 1.0);
}
