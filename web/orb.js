// Infinite, 3D Head Scan by Lee Perry-Smith (CC BY 3.0). The scan has a
// 0.04-unit row spacing. Its lip seam sits at y=.44, not at the world origin.
const stride = 20;
function smoothEdge(a, b, x) {
  const t = Math.max(0, Math.min(1, (x-a)/(b-a)));
  return t*t*(3-2*t);
}

// Project the facial landmarks onto the scan once. The WebGL and software
// renderers share these weights so both articulate at the same lip seam.
function preparePortrait(scan) {
  const points = new Float32Array(scan.length / 6 * stride);
  // The original scan contains an inner shell behind the lips and eyes.
  // Cull its points once so the mouth opens into shadow, even in software.
  const frontDepth = new Map();
  function cell(i) {
    return Math.floor(scan[i]/400) + 256*Math.floor(scan[i+1]/400);
  }
  for (let i=0; i<scan.length; i+=6) {
    const key=cell(i);
    frontDepth.set(key,Math.max(scan[i+2],frontDepth.get(key) ?? -Infinity));
  }
  let seed = 1621, j = 0;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  for (let i=0; i<scan.length; i+=6) {
    const x=scan[i]/4096+.09, y=scan[i+1]/4096, z=scan[i+2]/4096;
    const nx=scan[i+3]/4096, ny=scan[i+4]/4096, nz=scan[i+5]/4096;
    const side=Math.abs(x), front=smoothEdge(1.3,1.85,z);
    if (side < 1.32 && y>-.72 && y<3.3 && frontDepth.get(cell(i))/4096-z>.32) continue;
    const seam=.449-.18*x*x;
    const depth=y-seam;
    const jaw=smoothEdge(-1.65,-.46,y)*(1-smoothEdge(.22,.78,y))*
      smoothEdge(.48,1.95,z)*(1-smoothEdge(.74,1.38,side));
    const lip=front*(1-smoothEdge(.1,.56,side))*(1-smoothEdge(.09,.36,Math.abs(depth)));
    // Normals distinguish the two rows that fold back on each other.
    const lower=Math.abs(depth)<.039 ? ny>0 : depth<0;
    const travel=-.134*jaw*(1-lip) + (lower ? -.192 : .038)*lip;
    const edge=front*(1-smoothEdge(.29,.53,side))*(1-smoothEdge(.022,.119,Math.abs(depth)));
    const ex=side-.607, ey=y-1.739-.029*x;
    const eye=front*(1-smoothEdge(.32,1.2,(ex/.37)**2+(ey/.19)**2));
    const iris=eye*(1-smoothEdge(.42,1.12,(ex/.132)**2+(ey/.128)**2));
    const lids=eye*(ey>0 ? -ey : -.36*ey);
    const glint=eye*Math.exp(-(((ex+.041*Math.sign(x))/.073)**2+((ey-.043)/.061)**2));
    const protect=front*(1-smoothEdge(.85,1.42,side))*smoothEdge(-.72,-.2,y)*(1-smoothEdge(2.1,2.95,y));
    const noise=random();
    // Keep the face readable but give even its central points independent motion.
    const freedom=Math.max(1-protect,smoothEdge(.44,1.45,side),smoothEdge(1.96,2.76,y),1-smoothEdge(-.91,.05,y));
    const mobility=(.235+.765*freedom)*(1-.81*Math.max(lip,edge,eye));

    points[j]=x; points[j+1]=y; points[j+2]=z; points[j+3]=noise;
    points[j+4]=nx; points[j+5]=ny; points[j+6]=nz; points[j+7]=1-protect;
    points[j+8]=travel; points[j+9]=lip; points[j+10]=jaw; points[j+11]=edge;
    points[j+12]=lids; points[j+13]=eye; points[j+14]=iris; points[j+15]=glint;
    points[j+16]=random(); points[j+17]=.48+.83*random();
    points[j+18]=random(); points[j+19]=mobility;
    j+=stride;
  }
  return points.subarray(0,j);
}

// Both the 3D scan and the two ribbons pass through the same projected
// field. A protected point can catch light without losing its facial pose.
const pointerShader = `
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
}`;

const portraitVertex = `
attribute vec4 point;
attribute vec4 surface;
attribute vec4 mouth;
attribute vec4 eyes;
attribute vec4 kinetics;
uniform vec2 scale;
uniform vec2 rotation;
uniform float center;
uniform float clock;
uniform float pixelSize;
uniform vec4 sound;
uniform vec3 expression;
uniform vec3 gesture;
uniform vec4 waves;
varying vec3 tint;
varying float opacity;
varying float flare;
${pointerShader}

float bell(float x) {return exp(-x*x);}
float crest(float radius) {
  vec4 distanceToRing = (waves-vec4(radius)) * 2.9;
  return dot(exp(-distanceToRing*distanceToRing),vec4(.88,.63,.47,.35));
}

void main() {
  vec3 p = point.xyz;
  vec3 n = normalize(surface.xyz);
  float seed = point.w;
  float thinking = expression.x;
  float speaking = expression.y;
  float blink = expression.z;
  float level = sound.x;
  float jaw = sound.y;
  float rounding = sound.z;
  float air = sound.w;

  // Jaw hinge, lip closure, rounding, and a small widening for consonants.
  // A breath raises the brows and the cheeks very slightly. Keep their
  // timing independent from the faster jaw and lip articulation.
  float side=abs(p.x);
  float cheek=bell((side-.51)*3.95)*bell((p.y-.47)*4.8)*(1.-surface.w);
  float brow=bell((side-.67)*2.25)*bell((p.y-2.13+.095*p.x*p.x)*5.)*(1.-surface.w);
  float lift=gesture.x;
  float smile=(.035+.039*speaking+.028*lift-.018*thinking-.02*rounding);
  p.y += mouth.x*jaw + eyes.x*blink + smile*cheek;
  p.y += brow*(.058*lift+.055*thinking)*(.9+.18*p.x);
  p.x += eyes.z*gesture.y;
  p.y += eyes.z*gesture.z;
  p.x *= 1.+mouth.y*(air*.10-max(rounding*.39,rounding*.18)+jaw*.04);
  p.z += mouth.y*(rounding*.136+jaw*.044)-mouth.z*jaw*.063;
  float distanceToMouth = length((p.xy-vec2(0.,.44))*vec2(.97,1.06));
  float voiceWave = crest(distanceToMouth) * speaking * smoothstep(.3,.83,distanceToMouth);
  float forehead = bell((p.y-2.45)*1.12);
  float thought = thinking*forehead*(.55+.45*sin(4.1*p.x+2.4*p.y+clock*3.));
  // Different clocks for adjacent points, with a new jump height and
  // azimuth at every landing. Both ends of the flight have zero velocity.
  float movement = surface.w;
  float mobility = kinetics.w;
  float cycle = clock*kinetics.y+kinetics.x;
  float progress = fract(cycle);
  float variation = fract(kinetics.z+floor(cycle)*.618034);
  float spring = smoothstep(0.,.31,progress)*(1.-smoothstep(.31,1.,progress));
  float pitchAngle = kinetics.z*6.283185+floor(cycle)*2.399963+progress*2.85;
  float phase = clock*(2.57+2.29*kinetics.z)+seed*32.;
  float swell = sin(2.95*p.x+1.77*p.y+clock*2.87+1.31*sin(p.z+clock*1.13));
  float eddy = sin(3.25*p.y-1.28*p.x-clock*2.17);
  float charge = .5+.31*swell+.19*eddy;
  float packet = smoothstep(.32,.89,charge);
  float freeFlight = smoothstep(.76,1.,variation);
  float height = .024+.059*variation+.68*mobility*freeFlight*freeFlight*freeFlight;
  float jump = spring*height*mobility*(.53+.9*packet+.55*voiceWave+.65*thought);
  float mote = smoothstep(.032,.4,jump);
  float mask = smoothstep(-3.78,-1.38,p.y);
  float dissolve = (1.-mask)*seed;

  // Drift continues through each landing. Small tangent offsets loosen
  // the horizontal scan rows without displacing the lip seam or the eyes.
  vec3 drift = vec3(sin(phase),cos(phase*.83+kinetics.x*12.),sin(phase*.71+seed*9.));
  vec3 flight = n*(.68+.34*seed)+vec3(.68*cos(pitchAngle)+.16*sign(p.x),
                  .54+.44*sin(pitchAngle)+.27*thought,.33*sin(pitchAngle+.9));
  flight.y *= 1.-.58*smoothstep(2.81,3.8,p.y);
  p += drift*(.004+.018*mobility) + flight*jump;
  // A swell carries neighboring grains together, including between jumps.
  vec3 flow=vec3(.036*eddy,.051*swell+.054*packet,.031*eddy);
  vec3 tangent=flow-n*dot(n,flow);
  p += mobility*(.41+.59*seed)*tangent;
  p += n*mobility*(.012*swell+.008*eddy+.032*voiceWave);
  p.x += dissolve*(seed-.5)*1.24;
  p.y += .023*sin(clock*1.45+.5*p.x)*smoothstep(1.,3.5,-p.y)-dissolve*.44;
  float yaw=rotation.x, pitch=rotation.y;
  mat3 ry=mat3(cos(yaw),0.,-sin(yaw), 0.,1.,0., sin(yaw),0.,cos(yaw));
  mat3 rx=mat3(1.,0.,0., 0.,cos(pitch),sin(pitch), 0.,-sin(pitch),cos(pitch));
  // The neck follows the head while the shoulders stay planted.
  vec3 v = mix(p,rx*ry*p,smoothstep(-2.4,-.46,p.y));
  n = rx*ry*n;
  float perspective=17./(17.-v.z);
  vec2 projected=v.xy*perspective;
  float protect=max(eyes.y,mouth.y);
  float loose=(.03+.1*movement+(.24+.57*movement)*smoothstep(.77,1.,seed))*(1.-protect);
  vec2 light=interact(projected,seed,loose);
  gl_Position=vec4(projected*scale+vec2(0.,center),-v.z*.1,1.);

  // Grazing light picks up the silhouette. Keep the front-facing features
  // legible instead of mixing the far side of the scan into the cheeks.
  float key=max(dot(n,normalize(vec3(-.77,.91,.78))),0.);
  float fill=max(dot(n,normalize(vec3(.97,.25,.14))),0.);
  float rim=pow(1.-max(n.z,0.),2.);
  float face=smoothstep(-.04,.28,n.z);
  float crown=clamp((point.y+1.1)*.23,0.,1.);
  vec3 cool=mix(vec3(.25,.37,.78),vec3(.70,.85,1.),key);
  vec3 lilac=mix(vec3(.62,.47,.96),vec3(.96,.87,1.),key);
  tint=mix(cool,lilac,smoothstep(-1.8,1.4,p.x)*.72+.12*crown);
  tint+=vec3(.24,.08,.23)*fill+vec3(.12,.15,.24)*rim;
  tint=mix(tint,vec3(.77,.51,1.),thought*.86);
  tint=mix(tint,vec3(.42,.94,1.),speaking*(.12+.22*key+.26*voiceWave));
  tint+=vec3(.08,.16,.19)*voiceWave;
  float skin=(.12+.79*key+.13*fill+.35*rim)*(.65+.35*seed);
  float glimmer=spring*(.34+.66*variation);
  float current=.73+.18*packet+.11*glimmer;
  opacity=skin*current*face*mask;
  opacity+=face*mask*(thought*.32+voiceWave*.27+speaking*.05);
  float eyeLight=eyes.w*(1.-blink);
  float sclera=max(0.,eyes.y-eyes.z)*(1.-blink);
  opacity*=1.-.27*eyes.y-.43*eyes.z;
  opacity+=eyeLight*.7+.14*sclera;
  tint+=vec3(.1,.16,.15)*sclera;
  tint+=vec3(.14,.27,.32)*eyeLight;
  tint=mix(tint,vec3(.82,.86,1.),mouth.w*(.45+.24*level));
  opacity*=1.-mouth.w*.23;
  opacity+=mouth.w*(.115+.17*jaw)*smoothstep(-.02,.6,n.z);
  // Each rising crest briefly picks up light, then cools as it falls.
  flare=smoothstep(.54,.96,glimmer)*(.21+mobility*.79)*(.61+.39*packet);
  tint+=vec3(.10,.15,.22)*glimmer*(.32+charge);
  tint=mix(tint,vec3(.79,.95,1.),flare*.49);
  opacity*=.84+.06*sin(phase*1.68)+.19*glimmer;
  opacity+=.083*glimmer*face*mask*mobility;
  opacity=mix(opacity,(.13+.24*glimmer)*face*mask,mote)+.24*flare*face*mask;
  illuminate(light,face*mask*(.78+.22*movement)*(1.-.62*protect));
  gl_PointSize=pixelSize*perspective*(.64+.16*light.y+.44*seed+rim*.16+.1*eyeLight+.23*glimmer-mote*.21+.09*voiceWave)*(1.+1.9*flare);
}`;

const particleFragment = `
precision mediump float;
varying vec3 tint;
varying float opacity;
varying float flare;
void main(){
  vec2 uv=gl_PointCoord*2.-1.;
  float radius=dot(uv,uv);
  if(radius>=1. || opacity<.012) discard;
  float core=1.+1.9*flare;
  float light=1.-smoothstep(.09,1.,radius*core*core);
  light+=flare*.28*(1.-radius)*(1.-radius);
  gl_FragColor=vec4(tint,opacity*light);
}`;

// A second layer of fine points flows outward from the shoulders. Pulses
// propagate down both sides, driven by detected onsets in the spoken audio.
const currentVertex = `
attribute vec4 path;
uniform float clock;
uniform vec2 scale;
uniform float center;
uniform float pixelSize;
uniform vec3 expression;
uniform vec4 waves;
varying vec3 tint;
varying float opacity;
varying float flare;
${pointerShader}

void main(){
  float seed=path.x;
  float side=path.y;
  float band=path.z;
  float scatter=path.w;
  float speaking=expression.y;
  float thinking=expression.x;
  float t=fract(seed+clock*(.035+.014*band));
  float spread=1./scale.x;
  float x=side*mix(1.38,spread+1.,t);
  float clockSide=clock+side*.83;
  vec4 distanceToPulse = (waves-vec4(abs(x)))*1.95;
  float beat=dot(exp(-distanceToPulse*distanceToPulse),vec4(1.,.8,.55,.37))*speaking;
  float sway=.58*sin(5.3*t-clockSide*.89+band*2.8)+.28*cos(9.4*t-clockSide*1.14);
  float bend=sin(8.*t-clockSide*1.16+band*1.6);
  float y=-.63+.55*sin(t*4.3+side*.32)+sway*(.62+speaking*.65)+scatter*(.13+t*.38);
  y+=beat*.49*bend+speaking*.45+.32*band+.14*sin(11.*t+band-clockSide);
  float angle=t*6.28318+clockSide*.58+band*.42;
  float focusX=side*(1.94+(.39+band*.16)*cos(angle)+.26*scatter);
  float focusY=1.75+1.46*sin(angle)+.26*scatter+.32*band+.37*cos(angle*2.);
  float sparkle=.5+.5*sin(seed*1003.+clock*1.7);
  // A few motes separate from the trails and spiral upwards.
  float drift=smoothstep(.38,1.52,abs(scatter));
  y+=drift*(.68+.79*sin(t*9.-clock*.65)+.46*scatter+speaking*.6);
  vec2 position=mix(vec2(x,y),vec2(focusX,focusY),thinking);
  vec2 light=interact(position,fract(seed*347.28),1.);
  gl_Position=vec4(position*scale+vec2(0.,center),.68,1.);
  tint=mix(vec3(.47,.61,1.),vec3(.78,.56,1.),.48+band*.34+side*.14);
  tint=mix(tint,vec3(.36,.91,1.),speaking*(.5+.38*beat));
  tint+=vec3(.15,.11,.16)*beat;
  float edge=smoothstep(.0,.13,t)*(1.-smoothstep(.45,.92,t));
  float softness=.14+.86*exp(-abs(scatter)*1.5)+drift*sparkle*.73;
  float wisps=.18+.12*sin(angle)+.09*sin(angle*3.+clock*1.7);
  opacity=mix(edge*(.27+speaking*.21+.36*beat),wisps,thinking)*softness;
  opacity*=.78+.22*cos(t*54.+clock*2.);
  illuminate(light,softness*mix(edge,1.,thinking));
  flare=0.;
  gl_PointSize=pixelSize*(.45+.26*light.x+.18*light.y+.19*band+.26*softness+.18*beat+drift*.3*sparkle);
}`;

function particleProgram(gl, vertex, attributes, data) {
  const program = gl.createProgram();
  for (const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,particleFragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
  const loc = attributes.map(name=>gl.getAttribLocation(program,name));
  const uniforms = ['scale','rotation','clock','pixelSize','expression','waves','sound','focus','pulse','center','gesture'];
  const u = Object.fromEntries(uniforms.map(name=>[name,gl.getUniformLocation(program,name)]));
  const bytes = 16 * attributes.length;
  return state => {
    const {w,h,r,d,pitch,yaw,time,thinking,speaking,blink,motion,waves,field,center} = state;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    loc.forEach((index,i)=>{
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index,4,gl.FLOAT,false,bytes,i*16);
    });
    gl.uniform2f(u.scale,2*r/w,2*r/h);
    gl.uniform1f(u.center,center);
    gl.uniform1f(u.clock,time);
    gl.uniform1f(u.pixelSize,Math.max(1.65,r*.047)*d);
    gl.uniform3f(u.expression,thinking,speaking,blink);
    gl.uniform4fv(u.waves,waves);
    gl.uniform4fv(u.focus,field.focus);
    gl.uniform4fv(u.pulse,field.pulse);
    if (u.sound) {
      gl.uniform2f(u.rotation,yaw,pitch);
      gl.uniform4f(u.sound,motion.level,motion.open,motion.round,motion.air);
      gl.uniform3fv(u.gesture,state.gesture);
    }
    gl.drawArrays(gl.POINTS,0,data.byteLength/bytes);
  };
}

function gpuPortrait(gl,points) {
  const trails = new Float32Array(7200*4);
  for (let i=0; i<trails.length; i+=4) {
    trails[i] = Math.random();
    trails[i+1] = i%8 ? -1 : 1;
    trails[i+2] = Math.floor(Math.random()*6)/2.5 - 1;
    trails[i+3] = (Math.random()-.5)*(.16+Math.random()**3*4.4);
  }
  const drawTrails = particleProgram(gl,currentVertex,['path'],trails);
  const drawHead = particleProgram(gl,portraitVertex,['point','surface','mouth','eyes','kinetics'],points);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  return state => {
    gl.viewport(0,0,gl.canvas.width,gl.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    drawTrails(state);
    drawHead(state);
  };
}

// Match the vertex shader in the 2D renderer. Write into a reusable object
// instead of allocating one per point. The phase comes from elapsed time so
// a skipped frame never changes the trajectory of the next jump.
function sampleParticle(points,i,time,thought,wave,out) {
  const x=points[i],y=points[i+1],z=points[i+2],seed=points[i+3];
  const nx=points[i+4],ny=points[i+5],nz=points[i+6];
  const start=points[i+16],rate=points[i+17],azimuth=points[i+18],mobility=points[i+19];
  const cycle=time*rate+start,launch=Math.floor(cycle),t=cycle-launch;
  const variation=(azimuth+launch*.618034)%1;
  const spring=smoothEdge(0,.31,t)*(1-smoothEdge(.31,1,t));
  const angle=azimuth*6.283185+launch*2.399963+t*2.85;
  const phase=time*(2.57+2.29*azimuth)+seed*32;
  const swell=Math.sin(2.95*x+1.77*y+time*2.87+1.31*Math.sin(z+time*1.13));
  const eddy=Math.sin(3.25*y-1.28*x-time*2.17);
  const packet=smoothEdge(.32,.89,.5+.31*swell+.19*eddy);
  const high=smoothEdge(.76,1,variation);
  const height=.024+.059*variation+.68*mobility*high*high*high;
  const jump=spring*height*mobility*(.53+.9*packet+.55*wave+.65*thought);
  const drift=.004+.018*mobility,normal=.68+.34*seed;
  const fx=.036*eddy,fy=.051*swell+.054*packet,fz=.031*eddy;
  const flow=mobility*(.41+.59*seed);
  const push=mobility*(.012*swell+.008*eddy+.032*wave)-(nx*fx+ny*fy+nz*fz)*flow;
  const dx=nx*normal+.68*Math.cos(angle)+.16*Math.sign(x);
  const dy=(ny*normal+.54+.44*Math.sin(angle)+.27*thought)*(1-.58*smoothEdge(2.81,3.8,y));
  const dz=nz*normal+.33*Math.sin(angle+.9);
  out.x=drift*Math.sin(phase)+dx*jump+fx*flow+nx*push;
  out.y=drift*Math.cos(phase*.83+start*12)+dy*jump+fy*flow+ny*push;
  out.z=drift*Math.sin(phase*.71+seed*9)+dz*jump+fz*flow+nz*push;
  out.glimmer=spring*(.34+.66*variation);
  out.airborne=smoothEdge(.032,.4,jump);
  out.packet=packet;
}

// Use the same scan and articulation without WebGL. Drop only back-facing
// points and cap the drawing rate on this path.
function softwarePortrait(canvas, points) {
  const ctx=canvas.getContext('2d');
  const shades = blue => Array.from({length:32}, (_,i) =>
    'rgba('+Math.round(115+3.4*i)+','+Math.round((blue?160:130)+2.9*i)+',255,'+(i/32)+')');
  const violet=shades(false), cyan=shades(true);
  const grain={};
  return ({w,h,r,d,yaw,pitch,time,thinking,speaking,blink,motion,field,center,waves,gesture})=>{
    ctx.setTransform(d,0,0,d,0,0);
    ctx.clearRect(0,0,w,h);
    const cy=Math.cos(yaw), sy=Math.sin(yaw), cx=Math.cos(pitch), sx=Math.sin(pitch);
    const middle=h*(1-center)*.5;
    const {focus,pulse}=field;
    const baseSize=Math.max(.98,r*.031);
    for (let i=0; i<points.length; i+=stride) {
      const nx=points[i+4], ny=points[i+5], nz=points[i+6];
      const facing=(nz*cy-nx*sy)*cx+ny*sx;
      if (facing<.025) continue;
      let x=points[i], y=points[i+1], z=points[i+2];
      const seed=points[i+3], free=points[i+7], lip=points[i+9];
      y+=points[i+8]*motion.open+points[i+12]*blink+points[i+14]*gesture[2];
      x+=points[i+14]*gesture[1];
      x*=1+lip*(motion.air*.10-Math.max(motion.round*.39,motion.round*.18)+motion.open*.04);
      z+=lip*(motion.round*.136+motion.open*.044)-points[i+10]*motion.open*.063;
      const scan=thinking*Math.exp(-((y-2.45)**2))*(.55+.45*Math.sin(x*4.1+y*2.4+time*3));
      const ring=speaking>.05?Math.max(0,1-Math.abs(Math.hypot(x,y-.44)-waves[0])*2):0;
      sampleParticle(points,i,time,scan,ring,grain);
      x+=grain.x;
      y+=grain.y;
      z+=grain.z;
      const scale=17/(17-((z*cy-x*sy)*cx+y*sx));
      let px=(x*cy+z*sy)*scale, py=(y*cx-(z*cy-x*sy)*sx)*scale;
      let energy=0;
      if (focus[2] || pulse[3]) {
        const dx=px-focus[0], dy=py-focus[1], power=focus[3];
        const loose=(.03+.1*free+(.24+.57*free)*smoothEdge(.77,1,seed))*(1-Math.max(lip,points[i+13]));
        const influence=focus[2]*Math.max(0,1-(dx*dx+dy*dy)/(1.5+power*1.3)**2)**2;
        const orbit=(.12+power*.48)*influence*(.5+seed);
        const pull=influence*(.085+power*.8)*(.28+.72*seed);
        const sx=px-pulse[0], sy=py-pulse[1], distance=Math.sqrt(sx*sx+sy*sy);
        const front=pulse[3]*Math.max(0,1-Math.abs(distance-pulse[2])*3);
        const push=front*(.13+.25*seed)/Math.max(.15,distance);
        px+=loose*(push*sx-orbit*dy-pull*dx);
        py+=loose*(push*sy+orbit*dx-pull*dy);
        if (power>.01 && influence>.01) {
          const angle=time*(2.6+seed*2.3)+seed*133;
          const spiral=power*influence*loose*seed;
          px+=spiral*.49*Math.cos(angle);
          py+=spiral*(.27*Math.sin(angle)+.19*Math.cos(angle));
        }
        energy=influence*.33+front*.48;
      }
      const light=Math.max(0,-.58*nx+.66*ny+.54*nz);
      const fade=smoothEdge(-3.78,-1.38,y);
      const gain=(.13+.79*light+.2*(1-facing)+.28*scan+ring*.22+energy)*fade*(.7+.3*seed);
      const glint=grain.glimmer;
      const skin=gain*(.81+.20*grain.packet+.17*glint)*(1-.6*points[i+14])+points[i+15]*.55*(1-blink);
      const intensity=skin*(1-grain.airborne)+grain.airborne*(.16+.43*glint)*fade;
      const size=baseSize*(.7+.37*seed+.35*glint-.19*grain.airborne);
      const palette=energy>.1 || glint>.82 || (speaking>.4 && scan<.4) ? cyan : violet;
      ctx.fillStyle=palette[Math.min(31,Math.round(intensity*30))];
      ctx.fillRect(w/2+px*r,middle-py*r,size,size);
    }
  };
}

// Pointer samples are stored in stage coordinates. Project them only at draw
// time, so the field and the scan agree across zoom, resize and display scales.
class PortraitField {
  constructor() {
    this.focus = new Float32Array(4);
    this.pulse = new Float32Array(4);
    this.path = [];
    this.clear();
  }

  clear() {
    this.down = null;
    this.inside = false;
    this.u = this.v = .5;
    this.path.length = 0;
    this.moved = -Infinity;
    this.released = -Infinity;
    this.focus.fill(0);
    this.pulse.fill(0);
  }

  move(u,v,now) {
    this.inside = u>=0 && u<=1 && v>=0 && v<=1;
    if (!this.inside) return;
    this.u=u; this.v=v;
    this.moved=now;
    const last=this.path.at(-1);
    if (!last || now-last.time>.13) this.path.length=0;
    // Coalesce against the previous anchor, not the most recent event.
    // Otherwise 120 Hz mice keep replacing the only sample in the path.
    else if (this.path.length>1 && now-this.path.at(-2).time<.012) this.path.pop();
    this.path.push({u,v,time:now});
    if (this.path.length>52) this.path.shift();
  }

  press(now) {
    this.down=now;
    this.released=-Infinity;
  }

  release(now) {
    if (this.down===null) return;
    if (this.inside) {
      this.released=now;
      this.charge=smoothEdge(0,.75,now-this.down);
      this.originU=this.u;
      this.originV=this.v;
    }
    this.down=null;
  }

  sample(now,dt,w,h,r,center) {
    const focus=this.focus, pulse=this.pulse;
    const active=this.inside;
    focus[0]=(this.u-.5)*w/r;
    focus[1]=((1-center)*.5-this.v)*h/r;
    // Let the portrait take focus again when the mouse rests over the face.
    const resting=this.down===null ? smoothEdge(1.2,3.2,now-this.moved) : 0;
    const intensity=active ? 1-.76*resting : 0;
    focus[2]+=(intensity-focus[2])*(1-Math.exp(-dt*(active?23:10)));
    const target=this.down===null || !active ? 0 : .24+.76*smoothEdge(0,.75,now-this.down);
    focus[3]+=(target-focus[3])*(1-Math.exp(-dt*22));
    if (focus[2]<.002 && !active) focus[2]=0;
    if (focus[3]<.002 && !target) focus[3]=0;
    const age=Math.max(0,now-this.released);
    if (age<1.3) {
      pulse[0]=(this.originU-.5)*w/r;
      pulse[1]=((1-center)*.5-this.originV)*h/r;
      pulse[2]=.1+(4.8+1.6*this.charge)*age*(1-.26*age);
      pulse[3]=(.67+.33*this.charge)*(1-smoothEdge(.04,1.3,age));
    } else pulse[3]=0;
    while (this.path.length && now-this.path[0].time>.44) this.path.shift();
  }

  bind(stage,reduced) {
    let owner=null;
    const reset=()=>{
      const id=owner;
      owner=null;
      this.clear();
      if (id!==null && stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
    };
    const track=(event,now)=>{
      const box=stage.getBoundingClientRect();
      if (box.width && box.height) this.move((event.clientX-box.left)/box.width,(event.clientY-box.top)/box.height,now);
    };
    stage.addEventListener('pointermove',event=>{
      if (reduced.matches || !event.isPrimary || (owner!==null && event.pointerId!==owner)) return;
      if (owner===null && (event.pointerType==='touch' || event.buttons)) return;
      track(event,performance.now()/1000);
    });
    stage.addEventListener('pointerdown',event=>{
      if (reduced.matches || !event.isPrimary || owner!==null || event.button!==0) return;
      const now=performance.now()/1000;
      track(event,now);
      if (!this.inside) return;
      // Keep an in-progress draft focused when the portrait is clicked.
      if (event.pointerType==='mouse') event.preventDefault();
      owner=event.pointerId;
      stage.setPointerCapture(owner);
      this.press(now);
    });
    stage.addEventListener('pointerup',event=>{
      if (event.pointerId!==owner) return;
      const now=performance.now()/1000;
      track(event,now);
      this.release(now);
      owner=null;
      if (event.pointerType!=='mouse') this.inside=false;
    });
    stage.addEventListener('pointerleave',event=>{
      if (event.isPrimary && owner===null) this.inside=false;
    });
    const cancel=event=>{ if (event.pointerId===owner) reset() };
    stage.addEventListener('pointercancel',cancel);
    stage.addEventListener('lostpointercapture',cancel);
    window.addEventListener('blur',reset);
    document.addEventListener('visibilitychange',reset);
    reduced.addEventListener('change',reset);
  }
}

// The fine light filaments are drawn above the points, also in the 2D
// fallback. They share the scene clock; there is no separate animation loop.
function pointerLight(canvas) {
  const ctx=canvas.getContext('2d');
  if (!ctx) return ()=>{};
  const tau=2*Math.PI;
  const ice='142,246,255', violet='184,151,255', white='228,252,255';
  const color=(rgb,a)=>'rgba('+rgb+','+a+')';

  function bloom(x,y,size,rgb,alpha) {
    const gradient=ctx.createRadialGradient(x,y,0,x,y,size);
    gradient.addColorStop(0,color(rgb,alpha));
    gradient.addColorStop(.32,color(rgb,alpha*.36));
    gradient.addColorStop(1,color(rgb,0));
    ctx.fillStyle=gradient;
    ctx.fillRect(x-size,y-size,size*2,size*2);
  }

  function tail(path,time,w,h,power,tone) {
    if (path.length<2) return;
    const end=path.at(-1);
    let distance=0;
    for (let i=1;i<path.length;i++) {
      distance+=Math.hypot((path[i].u-path[i-1].u)*w,(path[i].v-path[i-1].v)*h);
    }
    if (distance<2) return;
    const speed=Math.min(1,distance/Math.max(.01,end.time-path[0].time)/900);
    const gain=Math.min(1,distance/70)*(1-smoothEdge(0,.4,time-end.time));
    ctx.save();
    ctx.lineCap='round';
    ctx.lineJoin='round';
    // A wide transparent core, then two narrower interweaving strands.
    for (let band=0;band<3;band++) {
      ctx.beginPath();
      let x=end.u*w, y=end.v*h;
      ctx.moveTo(x,y);
      for (let i=path.length-2;i>=0;i--) {
        const p=path[i], next=path[i+1];
        const dx=(next.u-p.u)*w, dy=(next.v-p.v)*h;
        const age=Math.max(0,Math.min(1,(time-p.time)/.44));
        const sway=(band===2?-1:1)*Math.sin(17*age+time*3)*(2+7*power+6*speed)*Math.sin(age*Math.PI);
        const step=sway/Math.max(1,Math.hypot(dx,dy));
        const px=p.u*w-dy*step, py=p.v*h+dx*step;
        ctx.quadraticCurveTo(x,y,(x+px)/2,(y+py)/2);
        x=px;y=py;
      }
      ctx.lineTo(x,y);
      const gradient=ctx.createLinearGradient(end.u*w,end.v*h,x,y);
      gradient.addColorStop(0,color(white,.95));
      gradient.addColorStop(.3,color(band===2?violet:tone,.7));
      gradient.addColorStop(1,color(violet,0));
      ctx.strokeStyle=gradient;
      ctx.globalAlpha=gain*(band===0 ? .11 : band===1 ? .94 : .68);
      ctx.lineWidth=band===0 ? 6+power*4+speed*3 : band===1 ? 1.15+speed*.4 : .84;
      ctx.stroke();
    }
    // Fast swipes shed sparks along the normal to the trail.
    ctx.fillStyle=color(tone,.85);
    for (let i=1;i<path.length;i++) {
      const p=path[i], prev=path[i-1];
      const dx=(p.u-prev.u)*w, dy=(p.v-prev.v)*h;
      const age=Math.max(0,(time-p.time)/.44);
      const seed=p.time*1725;
      const drift=(7+25*power)*Math.sin(seed)*age/Math.max(1,Math.hypot(dx,dy));
      ctx.globalAlpha=gain*speed*(1-age);
      const size=1.35+.59*Math.cos(seed);
      ctx.fillRect(p.u*w+drift*dy,p.v*h-drift*dx,size,size);
    }
    ctx.restore();
  }

  function orbit(x,y,size,time,power,alpha,tone) {
    ctx.save();
    ctx.translate(x,y);
    ctx.globalAlpha=alpha;
    bloom(0,0,size*2.7,tone,.16+power*.12);
    bloom(0,0,11+power*9,ice,.68);
    // Tilted, precessing orbits. The near side casts the brightest light.
    for (let i=0;i<2;i++) {
      const dir=i===0?1:-1;
      const theta=dir*(.53+.19*Math.sin(time*1.2+i))+.24*Math.sin(time*.7);
      const phase=dir*time*(i?2.63:3.47)+i;
      const a=size*(i ? .78 : 1), b=a*(.34+.13*Math.sin(time*1.8+i));
      const rgb=i?violet:tone;
      ctx.save();
      ctx.rotate(theta);
      ctx.lineWidth=.8;
      for (let j=0;j<14;j++) {
        const u=phase-j*.37;
        ctx.beginPath();
        ctx.ellipse(0,0,a,b,0,u-.38,u);
        ctx.strokeStyle=color(rgb,(.8-j*.054)*(.72+.26*Math.sin(u)));
        ctx.stroke();
      }
      const px=Math.cos(phase)*a, py=Math.sin(phase)*b;
      bloom(px,py,5.5,rgb,.8);
      ctx.fillStyle=color(white,.99);
      ctx.fillRect(px-1,py-1,2,2);
      ctx.restore();
    }
    // Flecks spiral in from different depths while the button is held.
    const count=28+Math.round(power*90);
    for (let i=0;i<count;i++) {
      const t=(i*.618034+time*(.26+.13*Math.sin(i)))%1;
      const angle=i*2.4+t*4.7+time*.6;
      const radius=size*(.23+(1-t)**2*(2.25+.96*power));
      const px=Math.cos(angle)*radius, py=Math.sin(angle)*radius*(.74+.19*Math.sin(i));
      const s=.75+1.12*t;
      ctx.fillStyle=color(i%3?tone:violet,(.5+.4*power)*Math.sin(t*Math.PI));
      ctx.fillRect(px,py,s,s);
    }
    ctx.fillStyle=color(white,.95);
    ctx.beginPath();ctx.arc(0,0,2.1+power*1.4,0,tau);ctx.fill();
    ctx.restore();
  }

  function wave(x,y,radius,alpha,charge,tone) {
    ctx.save();
    ctx.translate(x,y);
    ctx.globalAlpha=alpha;
    ctx.strokeStyle=color(tone,.13);
    ctx.lineWidth=.8;
    ctx.beginPath();ctx.arc(0,0,radius,0,tau);ctx.stroke();
    for (let i=0;i<4;i++) {
      const a=i*tau/4+radius*.004;
      ctx.beginPath();
      ctx.arc(0,0,radius,a,a+.66);
      ctx.strokeStyle=color(i%2?violet:ice,.43);
      ctx.stroke();
    }
    // Translucent inner edge and small ionized streaks shed by the front.
    const scatter=1-smoothEdge(.1,1,1-alpha);
    const ring=ctx.createRadialGradient(0,0,radius*.62,0,0,radius);
    ring.addColorStop(0,color(violet,0));
    ring.addColorStop(.91,color(tone,.035+.024*charge));
    ring.addColorStop(1,color(ice,.11));
    ctx.fillStyle=ring;
    ctx.beginPath();ctx.arc(0,0,radius,0,tau);ctx.fill();
    ctx.strokeStyle=color(ice,.55*scatter);
    ctx.lineWidth=.8;
    ctx.beginPath();
    for(let i=0;i<34;i++) {
      const a=i*2.4+radius*.00095;
      const d=radius*(.58+.24*Math.cos(i*8.4));
      const length=(8+charge*10)*(.5+.5*Math.sin(i*1.72));
      ctx.moveTo(d*Math.cos(a),d*Math.sin(a));
      ctx.lineTo((d+length)*Math.cos(a),(d+length)*Math.sin(a));
    }
    ctx.stroke();
    // The shock front shares its radius with the illuminated scan points.
    const count=96+Math.round(charge*68);
    for(let i=0;i<count;i++){
      const a=i*2.4, l=radius*(.95+.07*Math.sin(i*27.3));
      const s=1+.64*Math.sin(i);
      ctx.fillStyle=color(i%2?violet:tone,.64+.3*Math.cos(i*12.8));
      ctx.fillRect(Math.cos(a)*l,Math.sin(a)*l,s,s);
    }
    ctx.restore();
  }

  return (field,time,w,h,d,r,center,thinking,speaking)=>{
    const {focus,pulse,path}=field;
    if (!focus[2] && !pulse[3] && !path.length) {
      if (!canvas.hidden) canvas.hidden=true;
      return;
    }
    if (canvas.hidden) canvas.hidden=false;
    if (canvas.width!==Math.round(w*d) || canvas.height!==Math.round(h*d)) {
      canvas.width=Math.round(w*d);
      canvas.height=Math.round(h*d);
    }
    ctx.setTransform(d,0,0,d,0,0);
    ctx.clearRect(0,0,w,h);
    ctx.globalCompositeOperation='lighter';
    const tone=thinking>.5?violet:ice;
    const power=focus[3];
    tail(path,time,w,h,power,tone);
    if (pulse[3]>0) wave(w*.5+pulse[0]*r,h*(1-center)*.5-pulse[1]*r,pulse[2]*r,pulse[3],field.charge,tone);
    if (focus[2]>0) {
      const onFace=1-smoothEdge(.5,1.5,Math.hypot(focus[0],focus[1]-.84));
      const opacity=focus[2]*(1-onFace*(.2+speaking*.36));
      const size=Math.min(18,Math.max(12,.21*r))*(1+power*1.44);
      orbit(field.u*w,field.v*h,size,time,power,opacity,tone);
    }
  };
}

async function drawCore(readMotion) {
  let canvas=document.querySelector('#core');
  const stage=canvas.parentElement;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const response=await fetch('/portrait.bin');
  if (!response.ok) throw Error('数字人形象未能载入');
  const points=preparePortrait(new Int16Array(await response.arrayBuffer()));
  let draw, hardware=false, lost=false;
  function initialize() {
    try {
      const gl=canvas.getContext('webgl',{alpha:true,antialias:false,depth:false});
      if (!gl) throw Error('WebGL unavailable');
      draw=gpuPortrait(gl,points);
      hardware=true;
    } catch (error) {
      console.info('Using software portrait:',error.message);
      const replacement=canvas.cloneNode();
      canvas.replaceWith(replacement);
      canvas=replacement;
      draw=softwarePortrait(canvas,points);
      hardware=false;
    }
  }
  initialize();
  let yaw=-.13, pitch=0, last=0, frame=0;
  let visible=true, speaking=0, thinking=0, lastPeak=-1, lastLevel=0;
  let quietSince=0, accentAt=-5, accent=0;
  const gesture=new Float32Array(3);
  const field=new PortraitField();
  const drawLight=pointerLight(stage.querySelector('#pointerLight'));
  field.bind(stage,reduced);
  const waves = new Float32Array([-20,-20,-20,-20]);
  const launched = [-20,-20,-20,-20];
  const radius = (w,h)=>Math.min(h*.129,w*.134);
  const center=-.171;

  function schedule() {
    if (!frame && visible && !document.hidden && !lost) frame=requestAnimationFrame(render);
  }
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    lost=true;
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    lost=false;
    initialize();
    schedule();
  });
  function render(ms) {
    frame=0;
    if (!visible || document.hidden || lost) return;
    const still=reduced.matches;
    const state=stage.dataset.state;
    const talking=state==='speaking';
    const waiting=state==='thinking';
    const interval=hardware ? 16 : 50;
    if (!still && ms-last < interval-.5) { schedule(); return }
    const dt=Math.max(0,Math.min(.1,(ms-last)/1000));
    last=ms;
    const w=canvas.clientWidth, h=canvas.clientHeight;
    const d=Math.min(devicePixelRatio,2);
    if (!w || !h) return;
    if (canvas.width!==Math.round(w*d) || canvas.height!==Math.round(h*d)) {
      canvas.width=Math.round(w*d);
      canvas.height=Math.round(h*d);
    }
    const time=still?0:ms/1000;
    const r=radius(w,h);
    field.sample(time,dt,w,h,r,center);
    const [fx,fy,attention,charge]=field.focus;
    const lookX=Math.tanh(fx*.52)*attention;
    const lookY=Math.tanh((fy-1.88)*.55)*attention;
    const touched=Math.max(0,time-field.released);
    const response=touched<.85?Math.sin(touched*8.5)*Math.exp(-touched*3.6):0;
    const motion=talking && !still ? readMotion() : silentMotion;
    const ease=1-Math.exp(-dt*5.1);
    speaking=still?Number(talking):speaking+(Number(talking)-speaking)*ease;
    thinking=still?Number(waiting):thinking+(Number(waiting)-thinking)*ease;
    // Only a new syllable launches a pulse. Sustained vowels carry the jaw
    // without repeatedly shaking the head or the whole particle field.
    if (motion.level>.27 && motion.level-lastLevel>.095 && time-lastPeak>.19) {
      lastPeak=time;
      launched.unshift(time);
      launched.pop();
    }
    if (motion.level>.14) {
      if (time-quietSince>.22 && time-accentAt>.65) accentAt=time;
      quietSince=time;
    }
    lastLevel=motion.level;
    for (let i=0; i<waves.length; i++) waves[i]=(time-launched[i])*5.65;
    const beat=time-lastPeak;
    const breath=time-accentAt;
    const nod=beat<.5 ? Math.sin(beat*9.5)*Math.exp(-beat*5.3)*.019 : 0;
    const emphasis=breath<1.1 ? Math.sin(breath*6.1)*Math.exp(-breath*2.9) : 0;
    accent+=((breath<.33 && talking ? 1 : 0)-accent)*ease;
    gesture[0]=still?0:accent+(1-accent)*(.32*charge+.55*Math.max(0,response));
    const glance=.025*Math.tanh(4*Math.sin(time*1.7+.65*Math.sin(time*.58)));
    gesture[1]=still?0:glance*(1-.62*speaking)*(1-attention)-.043*thinking+.066*lookX;
    gesture[2]=still?0:.034*thinking-.012*Math.cos(time*1.4)+.038*lookY;
    const attending=document.activeElement?.id==='message';
    const gaze=attending?-.045:-.13;
    const turn=gaze*(1-speaking)*(1-attention)+lookX*(.239-.105*speaking)+.036*Math.sin(time*.64)+.033*thinking;
    const tilt=-lookY*(.102-.044*speaking)+response*.061;
    yaw+=(turn-yaw)*ease;
    pitch+=(tilt+.062*thinking-.009*speaking+nod+.075*emphasis+.012*Math.sin(time*1.1)-pitch)*ease;
    const blinkAge=(time%10.8);
    const blink=still?0:Math.max(0,1-Math.min(Math.abs(blinkAge-3.48),Math.abs(blinkAge-9.2),Math.abs(touched-.13))/.113);
    draw({w,h,d,r,center,yaw:still?-.11:yaw,pitch:still?0:pitch,
      time,thinking,speaking,blink,motion,field,waves,gesture});
    drawLight(field,time,w,h,d,r,center,thinking,speaking);
    if (!still) schedule();
  }
  new MutationObserver(schedule).observe(stage,{attributes:true,attributeFilter:['data-state']});
  new ResizeObserver(schedule).observe(stage);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;schedule()}).observe(stage);
  reduced.addEventListener('change',schedule);
  document.addEventListener('visibilitychange',schedule);
  schedule();
}

// Sample the outgoing caption's glyphs at their wrapped DOM positions.
class CaptionDust {
  constructor(canvas){
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d');
    this.mask=document.createElement('canvas');
    this.ink=this.mask.getContext('2d',{willReadFrequently:true});
    this.reduced=matchMedia('(prefers-reduced-motion: reduce)');
  }
  clear(){
    cancelAnimationFrame(this.frame);
    this.canvas.hidden=true;
  }
  dissolve(line){
    this.clear();
    if(!this.ctx || !this.ink || this.reduced.matches || !line.firstChild)return;
    const box=line.getBoundingClientRect();
    if(!box.width || !box.height)return;
    const w=Math.ceil(box.width), h=Math.ceil(box.height);
    this.mask.width=w;this.mask.height=h;
    const style=getComputedStyle(line), ink=this.ink;
    ink.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
    ink.textBaseline='middle';
    const range=document.createRange();
    const walker=document.createTreeWalker(line,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){
      const node=walker.currentNode;
      let index=0;
      for(const glyph of node.data){
        range.setStart(node,index);
        index+=glyph.length;
        range.setEnd(node,index);
        if(!glyph.trim())continue;
        const rect=range.getBoundingClientRect();
        ink.fillText(glyph,rect.left-box.left,rect.top-box.top+rect.height*.5);
      }
    }
    const pixels=ink.getImageData(0,0,w,h).data, dots=[];
    for(let y=1;y<h;y+=2)for(let x=1;x<w;x+=2){
      if(pixels[(y*w+x)*4+3]<72)continue;
      const drift=(x/w-.5)*42;
      dots.push({x,y,dx:drift+Math.random()*29-11,dy:16+Math.random()*30,size:.65+Math.random()*1.1});
    }
    if(!dots.length)return;
    const canvas=this.canvas, ctx=this.ctx;
    canvas.style.top=(line.offsetTop-48)+'px';
    canvas.style.left=line.offsetLeft+'px';
    canvas.width=w;canvas.height=h+48;canvas.hidden=false;
    const start=performance.now(), stride=Math.max(1,Math.ceil(dots.length/490));
    const paint=now=>{
      const t=Math.max(0,(now-start)/480);
      if(t>=1 || this.reduced.matches){this.clear();return}
      ctx.clearRect(0,0,w,h+48);
      ctx.fillStyle='rgba(167,224,255,'+(1-t)*.8+')';
      for(let i=0;i<dots.length;i+=stride){
        const dot=dots[i];
        ctx.fillRect(dot.x+dot.dx*t*t,dot.y+48-dot.dy*Math.sqrt(t),dot.size,dot.size);
      }
      this.frame=requestAnimationFrame(paint);
    };
    this.frame=requestAnimationFrame(paint);
  }
}
