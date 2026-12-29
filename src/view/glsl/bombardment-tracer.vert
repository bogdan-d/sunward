attribute vec4 aHead, aTrail;
uniform vec2 uViewport;
uniform float uFace;
varying vec3 vAt;
varying vec2 vEvent;

void main() {
  vec4 head = projectionMatrix * modelViewMatrix * vec4(aHead.xyz, 1.0);
  vec4 trail = projectionMatrix * modelViewMatrix * vec4(aTrail.xyz, 1.0);
  if (head.w <= uFace) {
    gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
    return;
  }
  // Measure the wake in this eye. Bound the streak even when flying through the swarm.
  vec2 stepPx = trail.w > uFace ? 0.5 * uViewport * (trail.xy / trail.w - head.xy / head.w) : vec2(0.0);
  float span = length(stepPx);
  vec2 along = span > 0.001 ? stepPx / span : vec2(1.0, 0.0);
  float size = aTrail.w < 0.0 ? 3.2 + 2.8 * abs(aHead.w) : 11.0 + 25.0 * aTrail.w;
  float extent = min(5.0, span / size);
  float x = position.x + 0.5 * (1.0 + position.x) * extent;
  vec2 offset = x * along + position.y * vec2(-along.y, along.x);
  gl_Position = head;
  gl_Position.xy += offset * 2.0 * size * head.w / uViewport;
  vAt = vec3(x, position.y, extent);
  vEvent = vec2(aHead.w, aTrail.w);
}
