uniform vec4 focus;
uniform vec4 pulse;
vec2 interact(inout vec2 position,float seed,float loose) {
  float glow=0., wave=0.;
  if (focus.z>0.) {
    vec2 delta=position-focus.xy;
    float d2=dot(delta,delta);
    float power=focus.w;
    float reach=1.5+power*1.3;
    float falloff=max(0.,1.-d2/(reach*reach));
    float field=focus.z*falloff*falloff;
    float nearCore=exp(-d2*4.);
    float orbit=(.12+power*.48)*field*(.5+seed);
    float pull=field*(.085+power*.8)*(.28+.72*seed);
    vec2 tangent=vec2(-delta.y,delta.x);
    position+=loose*(orbit*tangent-pull*delta);
    if (power>.01 && field>.01) {
      // A few free points circle the focus instead of sticking to the
      // pointer when the hand stops. Their angular speed varies with depth.
      float theta=clock*(2.6+seed*2.3)+seed*133.;
      float spiral=power*field*loose*seed;
      position+=spiral*vec2(.49*cos(theta),.27*sin(theta)+.19*cos(theta));
    }
    glow=field*(.43+nearCore*.48+power*.19);
  }
  if (pulse.w>0.) {
    vec2 delta=position-pulse.xy;
    float d=length(delta);
    float s=(d-pulse.z)*4.;
    float front=exp(-s*s);
    float wake=exp(-pow(abs(s+1.65),2.));
    wave=(front+.38*wake)*pulse.w;
    position+=delta/max(.15,d)*loose*(.13+.25*seed)*(front-.62*wake)*pulse.w;
  }
  return vec2(glow,wave);
}
void illuminate(vec2 light,float strength) {
  float glow=light.x*strength;
  float wave=light.y*strength;
  tint=mix(tint,vec3(.41,.89,1.),min(.84,glow*.87));
  tint=mix(tint,vec3(.66,.84,1.),wave*.56);
  tint+=vec3(.27,.34,.39)*glow+vec3(.34,.28,.43)*wave;
  opacity+=.34*glow+.58*wave;
}
