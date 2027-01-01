precision mediump float;
varying vec3 tint;
varying float opacity;
varying float flare;
varying vec3 streak;
void main(){
  vec2 uv=gl_PointCoord*2.-1.;
  if(streak.z>1.) {
    uv=vec2(dot(uv,streak.xy),dot(uv,vec2(-streak.y,streak.x))*streak.z);
  }
  float radius=dot(uv,uv);
  if(radius>=1. || opacity<.012) discard;
  float core=1.+1.9*flare;
  float light=1.-smoothstep(.09,1.,radius*core*core);
  light+=flare*.28*(1.-radius)*(1.-radius);
  gl_FragColor=vec4(tint,opacity*light);
}
