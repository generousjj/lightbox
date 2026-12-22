// Reflective floor geometry regressions. No browser or model weights needed.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { floorLine } = new Function(
  fs.readFileSync(path.join(__dirname, '../src/js/core.js'), 'utf8') +
  '\nreturn { floorLine };'
)();

function silhouette(w,h,bottom,mode) {
  const rgba = new Uint8ClampedArray(w*h*4);
  for(let x=0;x<w;x++){
    const yb=bottom(x);
    if(yb<0)continue;
    for(let y=0;y<=Math.min(h-1,Math.round(yb));y++)rgba[4*(y*w+x)+3]=255;
  }
  return floorLine(rgba,w,h,mode);
}
function assertAttached(fl,start,end,tol){
  for(let x=start;x<=end;x++){
    assert(fl.yf[x]>=fl.yb[x], 'floor must not cross into opaque silhouette');
    assert(fl.yf[x]-fl.yb[x]<=tol, `floating reflection at column ${x}: ${fl.yf[x]-fl.yb[x]} px`);
  }
}
for(const scale of [0.5,1,2]){
  const w=Math.round(600*scale),h=Math.round(434*scale),cx=327;
  // Phone-like footprint: a lower foreground cord competes with a receding
  // base edge, whose feet/rounded corner interrupt an otherwise straight run.
  const base=x=>{
    if(x<cx){
      if(x<135)return 395-0.007*(x-60)**2;
      return 430-0.49*(cx-x);
    }
    const d=x-cx;
    return 431-0.70*d+Math.min(12,0.60*d)+3*Math.sin(d/12)+2*Math.sin(d/4);
  };
  for(const reverse of [false,true]){
    const fl=silhouette(w,h,x=>scale*base((reverse?w-1-x:x)/scale));
    const peak=fl.yb.indexOf(Math.max(...fl.yb)),margin=Math.ceil(0.075*w);
    assertAttached(fl,reverse?0:peak+margin,reverse?peak-margin:w-1,Math.max(2,4.5*scale));
  }
}
// A round object's sides are not contact edges. Preserve its nearly flat
// extrapolation, and don't paste a reflection against the curved side.
const round=silhouette(600,600,x=>300+299*Math.sqrt(Math.max(0,1-((x-299.5)/300)**2)));
assert(round.yf[25]-round.yb[25]>70);
assert(round.yf[574]-round.yb[574]>70);
assertAttached(round,290,310,2);
// Also preserve simple flat-based input and empty/degenerate masks.
const flat=silhouette(100,80,()=>75);
assertAttached(flat,0,99,0);
assert.equal(silhouette(10,10,()=>-1),null);
const single=silhouette(10,10,x=>x===5?9:-1);
assertAttached(single,5,5,0);
// Contour mode may sit a hair inside the silhouette (the object is drawn over its reflection), but not detach.
function assertAttachedC(fl,start,end,tol,h){
  for(let x=start;x<=end;x++){
    assert(fl.yf[x]>=fl.yb[x]-Math.max(2,0.01*h)-1e-6,'contour floor sits too far inside the silhouette');
    assert(fl.yf[x]-fl.yb[x]<=tol,`contour floor detached at column ${x}: ${fl.yf[x]-fl.yb[x]} px`);
  }
}
// Contour mode follows the visible bottom edge, including a concave kink (a raised base corner between a
// low foreground cord and the front foot) and short steep steps (feet), which a plane fit cannot represent.
for(const scale of [0.5,1,2]){
  const w=Math.round(800*scale),h=Math.round(600*scale);
  const phone=x=>{
    if(x<180)return 560+0.03*(x-90)*(x-90)/90;      // cord loop resting in front
    if(x<300)return 545;                              // raised base corner
    if(x<440)return 545+0.36*(x-300);                 // base edge down to the front
    if(x<460)return 595+1.2*(x-440);                  // short steep foot step
    if(x<500)return 619;                              // front foot
    return 619-0.62*(x-500);                          // receding right edge
  };
  for(const reverse of [false,true]){
    const fl=silhouette(w,h,x=>{const X=(reverse?w-1-x:x)/scale;return X<20||X>780?-1:scale*phone(X);},'contour');
    const at=X=>reverse?w-1-Math.round(X*scale):Math.round(X*scale);
    for(const X of [100,240,370,480,600,700]){const x=at(X);
      assertAttachedC(fl,x,x,Math.max(3,8*scale),h);}
  }
}
// Round sides are still not followed in contour mode.
const roundC=silhouette(600,600,x=>300+299*Math.sqrt(Math.max(0,1-((x-299.5)/300)**2)),'contour');
assert(roundC.yf[25]-roundC.yb[25]>40,'contour floor should not climb a round side');
assertAttachedC(roundC,290,310,2,600);
assertAttachedC(silhouette(100,80,()=>75,'contour'),0,99,0,80);
console.log('PASS floor geometry (contour): kinked phone-like base with feet, mirrored and scaled, round, flat');
console.log('PASS floor geometry: oblique noisy bases, mirrored and scaled, round, flat, empty, single-column');
