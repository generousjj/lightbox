// Exercise the actual editor selection, events and export paths without a browser
// or inference model. DOM/canvas doubles isolate the photo state and control logic.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const R=p=>path.join(__dirname,'..',p),delay=ms=>new Promise(r=>setTimeout(r,ms));
class Element{
  constructor(){this.listeners={};this.style={};this.dataset={};this.children=[];this.value='';this.width=2;this.height=2;this.classList={toggle(){},add(){},remove(){}};}
  addEventListener(t,fn){(this.listeners[t]??=[]).push(fn);}
  emit(t,value){this.value=value;for(const fn of this.listeners[t]||[])fn({target:this});}
  setAttribute(k,v){this[k]=v;}
  append(...nodes){this.children.push(...nodes);}
  getContext(){return{createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),drawImage(){},putImageData(){},beginPath(){},arc(){},fill(){},stroke(){}};}
}
const nodes=new Map(),q=s=>{if(!nodes.has(s))nodes.set(s,new Element());return nodes.get(s);};
const manifest=JSON.parse(fs.readFileSync(R('examples/examples.json'),'utf8')).map(e=>({...e,uri:e.file,resultUri:e.result}));
const store=new Map([['vlb-stage4',JSON.stringify({backdrop:'white',refl:100})]]);
class FakeImage{
  set src(v){this.naturalWidth=2;this.naturalHeight=2;setTimeout(()=>this.onload(),v==='slow.jpg'?35:1);}
}
const ctx=vm.createContext({
  console,performance,setTimeout,clearTimeout,Uint8Array,Uint8ClampedArray,Float32Array,Image:FakeImage,
  requestAnimationFrame:fn=>setTimeout(fn,0),matchMedia:()=>({matches:true}),
  window:{addEventListener(){},scrollTo(){}},
  localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
  document:{querySelector:q,querySelectorAll:()=>[],createElement:()=>new Element(),addEventListener(){},
    getElementById:id=>id==='examples-data'?{textContent:JSON.stringify(manifest)}:null}
});
const run=s=>vm.runInContext(s,ctx);
run(fs.readFileSync(R('src/js/core.js'),'utf8'));
run(`
  // Stubs keep this test focused on app.js rather than image processing.
  scaleTo=(c,size)=>({...c,scaledTo:size});
  readSource=(c,name)=>({name,W:2,H:2,N:4,prob:null});
  computeAlpha=src=>new Float32Array(src.N).fill(1);
  buildObject=(src,alpha,hi,set)=>({name:src.name,cut:{...set}});
  composite=(obj,stage)=>({width:2,height:2,obj,stage:{...stage}});
  cropCanvas=(c,crop)=>({...c,crop:{...crop}});
  async function getNet(){return {};}
  async function runModel(src){await new Promise(r=>setTimeout(r,12));src.prob=new Float32Array(src.N).fill(1);}
`);
run(fs.readFileSync(R('src/js/app.js'),'utf8'));
const current=()=>run('item()'),control=(s,v,t='input')=>q('#'+s).emit(t,v);
async function ready(){
  for(let i=0;i<200;i++){
    if(run('!!(item()&&st.src&&st.alpha&&!st.busy)'))return;
    await delay(5);
  }
  throw new Error('Editor never became ready');
}
(async()=>{
  await delay(10);
  assert.equal(run('st.stage.backdrop'),'black','old global cache must not leak into a new photo');
  run("addItem('A','a.jpg');addItem('B','b.jpg');select(0)");await ready();
  control('reflMode','mirror','change');control('refl',83);control('frame','4:5','change');
  control('size','1024','change');control('sens',14);
  run('item().crop={x:0.1,y:0.1,w:0.7,h:0.7}');
  const a=current(),aStage={...a.stage};
  await run('select(1)');await ready();
  assert.equal(current().stage.reflMode,'none');assert.equal(current().set.sens,0);
  assert.equal(q('#reflMode').value,'none');
  control('frame','16:9','change');control('size','512','change');control('reflMode','water','change');control('refl',29);
  assert(a.crop,'changing B frame must not clear A crop');
  await run('select(0)');await ready();
  assert.deepEqual({...current().stage},aStage);assert.equal(q('#reflMode').value,'mirror');assert.equal(q('#sens').value,14);
  assert.equal(store.has('vlb-new-photo-stage'),false,'photo edits must not contaminate blank defaults');
  // Batch path uses each photo's own stage, crop, cutout and export size.
  const outA=await run('renderFull(st.items[0])'),outB=await run('renderFull(st.items[1])');
  assert.equal(outA.stage.reflMode,'mirror');assert.equal(outA.scaledTo,1024);assert.equal(outA.obj.cut.sens,14);assert(outA.crop);
  assert.equal(outB.stage.reflMode,'water');assert.equal(outB.scaledTo,512);assert.equal(outB.obj.cut.sens,0);assert.equal(outB.crop,undefined);
  run('openExample(1)');await ready();
  assert.equal(current().name,manifest[1].title);assert.equal(current().stage.reflMode,'glossy');assert.equal(current().stage.refl,manifest[1].preview.refl);
  assert.equal(current().stage.light,'soft');assert.equal(current().stage.frame,'1:1');assert.equal(current().stage.size,'native');
  control('reflMode','glossy','change');control('refl',76);
  run('openExample(0)');await ready();
  // the first example's own preset is applied (read from the manifest, so retuning an example doesn't break this)
  assert.equal(current().stage.reflMode,manifest[0].preview.reflMode);assert.equal(current().stage.wAmp,manifest[0].preview.wAmp);assert.equal(current().stage.frame,manifest[0].preview.frame);
  run('openExample(1)');await ready();
  assert.equal(current().stage.reflMode,'glossy');assert.equal(current().stage.refl,76);
  // A stale decode cannot overwrite a later selection or change its settings.
  run("addItem('Slow','slow.jpg');select(st.items.length-1);select(0)");await ready();await delay(50);
  assert.equal(current(),a);assert.equal(run('st.src.name'),'A');assert.equal(q('#reflMode').value,'mirror');
  run('removeItem(0)');await ready();assert.equal(current().name,'B');assert.equal(current().stage.reflMode,'water');
  run('while(st.items.length)removeItem(st.items.length-1)');
  assert.equal(run('st.stage.reflMode'),'none');
  console.log('PASS photo history: independent controls/crops, per-photo export, example presets and reopening, rapid switching, removal');
})().catch(e=>{console.error(e);process.exitCode=1;});
