varying vec2 p;
uniform vec3 sun;
uniform bool reflections;

void main() {
  // A rounded opening, with a deeper lip under the chin.
  vec2 q = p - vec2(0.,.012);
  float r = sqrt(length(q*q));
  float d = r - .988;
  float aa = max(fwidth(d),.0007);
  float edge = smoothstep(-aa,aa,d);
  float side = abs(q.x);
  float corner = min(side,abs(q.y));

  vec3 rim = vec3(.003,.006,.011);
  float trim = smoothstep(.015,.019,d) * (1.-smoothstep(.049,.052,d));
  float sheen = .45 + .42*cos(11.*corner + q.y);
  rim += vec3(.044,.075,.105)*trim*(sheen+.35);
  rim += vec3(.25,.36,.4)*(1.-smoothstep(.001,.002+aa,abs(d-.017)));
  rim += vec3(.08,.14,.18)*(1.-smoothstep(0.,.007,abs(d-.002)));
  float band = smoothstep(.32,.33,corner)*(1.-smoothstep(.64,.65,corner));
  rim += vec3(.05,.68,.94)*band*(1.-smoothstep(.001,.002+aa,abs(d-.032)));
  rim += vec3(.92,.33,.06)*smoothstep(.69,.7,corner)*(1.-smoothstep(.73,.74,corner))*(1.-smoothstep(.002,.003+aa,abs(d-.032)));

  vec3 glass = vec3(.002,.012,.024);
  float opacity = .28*smoothstep(.87,.994,r);
  if (reflections) {
    // Broad glints run along the glass as the visor turns with respect to the light.
    float lit = max(0.,dot(vec3(p*.56,-.52),sun));
    float arc = abs(r - .931 - .034*p.y - .012*p.x);
    float gleam = lit*lit*(1.-smoothstep(.001,.032,arc));
    gleam += .09*(1.-smoothstep(.0,.008,abs(arc-.04)))*smoothstep(.48,.88,corner);
    glass += vec3(.26,.43,.58)*gleam;
    opacity += .29*gleam;
  }
  gl_FragColor = vec4(mix(glass,rim,edge), mix(opacity,1.,edge));
}
