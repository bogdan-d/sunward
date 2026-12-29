attribute vec4 aHead, aWake;
varying vec3 vAt;
varying vec3 vLight;

void main() {
  vec3 head = (modelViewMatrix * vec4(aHead.xyz, 1.0)).xyz;
  vec3 eye = toEye(head);
  float range = length(eye), power = 0.52 + 0.48 * aHead.w;
  // Keep the coma visible from across the train. Limit its angular extent when flying through it.
  float width = min(0.12 * range, max(0.085, 0.03 * range / projectionMatrix[1][1]) * power);
  vec3 wake = aWake.xyz * smoothstep(0.0, 0.9, range);
  vec3 facing = normalize(eye + vec3(1e-12));
  vec3 across = normalize(cross(facing, wake) + vec3(1e-10));
  vec3 along = cross(across, facing);
  float s = max(0.0, position.x);
  vec3 p = aHead.xyz + wake * s + width * (position.x * along + position.y * across);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  vAt = vec3(position.x + s * dot(wake, along) / max(width, 1e-6), position.y, s);
  float visible = clearOfJupiter(aHead.xyz, eye) * smoothstep(0.01, 0.08, range);
  visible *= 1.0 - smoothstep(95.0, 180.0, range / projectionMatrix[1][1]);
  float day = clearOfJupiter(aHead.xyz, uSun * 100.0);
  vLight = vec3(visible * power, day, 1.0 - smoothstep(0.0, 35.0, aWake.w));
}
