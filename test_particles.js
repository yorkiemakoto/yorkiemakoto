// Freeze the camera, expression, sound and pointer. These assertions describe
// actual particle travel, independent of a change in lighting or head pose.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(__dirname+'/web/orb.js','utf8');
const {preparePortrait,sampleParticle,stride} = vm.runInNewContext(
  source+'\n;({preparePortrait,sampleParticle,stride})'
);
const bytes = fs.readFileSync(__dirname+'/web/portrait.bin');
const points = preparePortrait(new Int16Array(bytes.buffer,bytes.byteOffset,bytes.length/2));

function sample(i,t,thought=0,wave=0) {
  const result={};
  sampleParticle(points,i,t,thought,wave,result);
  return result;
}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

test('idle motion covers the face, silhouette and shoulders at every sampled time',()=>{
  const areas={features:[],cheek:[],silhouette:[],shoulders:[]};
  for(let i=0;i<points.length;i+=stride){
    if(points[i+6]<.25)continue;
    const x=Math.abs(points[i]),y=points[i+1];
    if(points[i+13]>.9||points[i+11]>.9)areas.features.push(i);
    else if(y< -1.5)areas.shoulders.push(i);
    else if(x>1.34||y>2.5)areas.silhouette.push(i);
    else if(y>.85&&y<1.35&&x>.5&&x<.92)areas.cheek.push(i);
  }
  for(const time of [0,.33,1.74,5,32.7]){
    const median={};
    for(const [area,ids] of Object.entries(areas)){
      const travel=ids.map(i=>distance(sample(i,time),sample(i,time+.1))).sort((a,b)=>a-b);
      assert.ok(travel.length>100);
      median[area]=travel[travel.length>>1];
    }
    assert.ok(median.cheek>.005);
    assert.ok(median.features>0 && median.features<median.cheek*.5);
    assert.ok(median.silhouette>median.cheek && median.shoulders>median.cheek);
  }
});

test('landings are continuous and the next flight has a different trajectory',()=>{
  for(let i=0;i<points.length;i+=stride*109){
    const period=1/points[i+17],landing=(1-points[i+16])*period;
    const left=sample(i,landing-.00001),right=sample(i,landing+.00001);
    assert.ok(distance(left,right)<.0001);
    assert.ok(left.glimmer<.00001 && right.glimmer<.00001);
    const first=sample(i,landing+.31*period),second=sample(i,landing+1.31*period);
    assert.ok(Math.abs(first.glimmer-second.glimmer)>.15);
    assert.ok(distance(first,second)>.00001);
  }
});

test('a thought or spoken beat increases lift without changing the simulation clock',()=>{
  const i=Array.from({length:points.length/stride},(_,n)=>n*stride)
    .find(i=>points[i+19]>.95 && points[i+6]>.5 && points[i+1]>2);
  const time=(1.31-points[i+16])/points[i+17];
  const idle=sample(i,time);
  assert.ok(distance(idle,sample(i,time,1,0))>.001);
  assert.ok(distance(idle,sample(i,time,0,1))>.001);
  sample(i,time+4);
  assert.deepEqual(sample(i,time),idle);
});
