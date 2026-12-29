varying vec3 vAt;
varying vec2 vEvent;

void main() {
  float r2 = dot(vAt.xy, vAt.xy);
  if (vEvent.y >= 0.0) {
    float age = vEvent.y;
    float ring = (sqrt(r2) - 0.76) * 17.0;
    float pulse = exp(-ring * ring) + 4.0 * exp(-5.0 * r2 - 7.0 * age);
    gl_FragColor = vec4(vec3(2.4, 0.64, 0.13) * pulse * (1.0 - age), 1.0);
    return;
  }
  // Amber in transit, turquoise for a pass and hot orange on an impact course.
  float alert = abs(vEvent.x);
  vec3 tint = mix(vec3(1.0, 0.56, 0.17), vEvent.x < 0.0 ? vec3(1.0, 0.15, 0.035) : vec3(0.08, 0.90, 1.0), alert);
  float core = exp(-9.0 * r2);
  float wake = exp(-17.0 * vAt.y * vAt.y) * smoothstep(0.0, 0.22, vAt.x);
  wake *= 1.0 - smoothstep(0.0, vAt.z + 0.5, vAt.x);
  vec3 light = tint * (0.9 * core + 0.32 * wake + 0.10 * exp(-4.0 * r2)) + 0.20 * core;
  gl_FragColor = vec4(light * (1.0 + 2.5 * alert), 1.0);
}
