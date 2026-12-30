varying vec3 vExit, vRay;

void main() {
  vec4 seen = modelViewMatrix * vec4(position, 1.0);
  vec3 axis = modelViewMatrix[0].xyz;
  vRay = transpose(mat3(modelViewMatrix)) * seen.xyz / dot(axis, axis);
  vExit = position;
  gl_Position = projectionMatrix * seen;
}
