varying vec3 vRay;
uniform sampler2D chart;
uniform float extent;
uniform vec3 sunlight;

void main() {
  vec3 ray = normalize(vRay);
  if (extent > 0.) {
    vec2 uv = ray.xy / (max(0.001, -ray.z) * extent);
    vec3 ink = texture2D(chart, uv * .5 + .5).rgb;
    if (ray.z >= 0.) ink = vec3(.018,.021,.032);
    gl_FragColor = vec4(pow(ink, vec3(2.05)), 1.);
    return;
  }
  float day = smoothstep(-.31, .06, sunlight.y);
  float nearSun = max(0., dot(ray, sunlight));
  float air = exp(-4.5 * max(ray.y,0.));
  vec3 sky = vec3(.004,.008,.025) + day * mix(vec3(.015,.081,.20), vec3(.62,.44,.43), air);
  sky += vec3(1.,.28,.07) * day * air * pow(nearSun,6.) * 2.;
  sky += (1. - smoothstep(.003,.0056,length(ray-sunlight))) * vec3(8.,6.,4.);
  float longitude = atan(ray.x,-ray.z);
  // Stylised, low ridges of the island, clear of the line of sight to Saturn.
  float ridge = .013 + .008*sin(longitude*18.) + .005*sin(longitude*41.) + .002*sin(longitude*107.);
  ridge += .07 * exp(-pow(abs((longitude+.60)*6.),1.4));
  vec3 hills = mix(vec3(.001,.002,.006), vec3(.017,.018,.036), day);
  sky = mix(hills, sky, smoothstep(ridge-.001, ridge+.001,ray.y));
  float front = -.022 + .031*sin(longitude*7.+.7) + .008*sin(longitude*24.) + .002*sin(longitude*88.);
  sky *= .20 + .80*smoothstep(front-.001,front+.001,ray.y);
  gl_FragColor = vec4(sky, 1.);
}
