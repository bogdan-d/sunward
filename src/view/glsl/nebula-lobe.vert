uniform float uLayer;
varying vec3 vGas, vNormal, vView;

void main() {
  // A fast polar wind and a narrow waist. The last, rounder shell fills the central cavity.
  float y = position.y, pinch = 1.0 - 0.39 * uLayer;
  float width = mix(0.82, 0.19 + 0.76 * y * y, pinch);
  vec3 p = vec3(position.x * width, y, position.z * width);
  vec3 n = vec3(position.x, y * (width - 1.52 * pinch * (1.0 - y * y)), position.z);
  float crests = sin(29.0 * y + 3.4 * position.x + uLayer);
  float folds = noise(4.0 * position + 5.1 * uLayer);
  p *= 1.0 + 0.096 * folds + 0.021 * crests;
  vec4 seen = modelViewMatrix * vec4(p, 1.0);
  vGas = position;
  vNormal = normalize(normalMatrix * n);
  vView = seen.xyz / length(modelViewMatrix[0].xyz);
  gl_Position = projectionMatrix * seen;
}
