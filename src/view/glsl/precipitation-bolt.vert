attribute vec4 aStart,aEnd;
varying vec3 vArc;
varying float vPower;

void main() {
  vec3 start = (modelViewMatrix * vec4(aStart.xyz,1.)).xyz;
  vec3 end = (modelViewMatrix * vec4(aEnd.xyz,1.)).xyz;
  vec3 view = normalize(-start-end);
  vec3 across = normalize(cross(normalize(end-start),view) + vec3(1e-6));
  vec3 along = cross(view,across);
  float span = dot(end-start,along)*.5;
  float width = length(modelViewMatrix[0].xyz)*aEnd.w;
  vec3 point = position.y < 0. ? start : end;
  point += (across*position.x + along*position.y)*width;
  gl_Position = projectionMatrix*vec4(point,1.);
  // Extend the glow beyond the joint so adjacent strokes meet even at sharp bends.
  vArc = vec3(position.x,position.y*(span/width+1.),span/width);
  vPower = aStart.w;
}
