varying vec2 p;
uniform float span;

void main() {
  vec2 q = vec2(abs(p.x) - span, p.y);
  float r = length(q);
  vec2 a = abs(p);
  float aa = max(fwidth(r),.001);
  float cover = smoothstep(.99-aa,.99+aa,r);
  float rim = smoothstep(.81,1.,r);
  float ring = 1.-smoothstep(.001,.001+aa,abs(r-.963));
  vec3 frame = vec3(.001,.003,.006) + vec3(.065,.14,.18)*ring;
  float opacity = mix(.58*rim,1.,cover);

  // A cut-out centre keeps the object being examined in plain view.
  vec2 xy = vec2(max(a.x,a.y), min(a.x,a.y));
  float dash = 1. - smoothstep(.001,.001+aa,xy.y);
  float tick = 1. - smoothstep(.001,.001+aa,abs(mod(xy.x+.045,.09)-.045));
  float marks = max(dash,tick*(1.-smoothstep(.016,.016+aa,xy.y)));
  marks *= smoothstep(.022,.022+aa,xy.x)*(1.-smoothstep(.27,.27+aa,xy.x));
  if (opacity+marks < .001) discard;
  gl_FragColor = vec4(mix(frame,vec3(1.05,.56,.14),marks),max(opacity,marks*.92));
}
