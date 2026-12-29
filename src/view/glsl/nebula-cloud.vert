attribute vec4 aCloud;
attribute vec3 aTint;
varying vec3 vExit, vRay, vTint;
varying vec4 vCloud;

void main() {
  vec4 seen = modelViewMatrix * vec4(aCloud.xyz + aCloud.w * position, 1.0);
  vec3 axis = modelViewMatrix[0].xyz;
  // From this eye to the back wall, in cloud radii, even under a scaled parent.
  vRay = transpose(mat3(modelViewMatrix)) * seen.xyz / (dot(axis, axis) * aCloud.w);
  vExit = position;
  vCloud = aCloud;
  vTint = aTint;
  gl_Position = projectionMatrix * seen;
}
