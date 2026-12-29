varying vec3 vCloud;
varying vec4 vColor;

void main() {
  float r = dot(vCloud.xy, vCloud.xy);
  if (r > 1.0) discard;
  float folds = noise(vCloud * 2.3) + 0.42 * noise(vCloud * 6.7);
  float opacity = (1.0 - smoothstep(0.05, 1.0, r)) * max(0.0, 0.72 + 0.64 * folds);
  gl_FragColor = vColor * vec4(vec3(1.0 + 0.22 * folds - 0.32 * r), opacity);
}
