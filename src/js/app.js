'use strict';
/* Virtual Lightbox UI. Apache-2.0. */
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const CFG=window.LIGHTBOX_CONFIG||{};
const IS_ARTIFACT=!!(window.claude&&window.claude.use);
const st={items:[],cur:-1,src:null,alpha:null,obj:null,base:null,view:'box',tool:null,
  stage:Object.assign({},STAGE_DEF),busy:false,pending:false,cropMode:false,markMsg:'',nextId:1};
let lastSet=Object.assign({},DEF);
try{const s=JSON.parse(localStorage.getItem('vlb-stage4')||'null');if(s&&typeof s==='object')Object.assign(st.stage,s);}catch(e){}
const view=$('#view'),vctx=view.getContext('2d'),stageEl=$('#stage');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const status=t=>{$('#status').textContent=t||'';};
const item=()=>st.items[st.cur]||null;
const curSet=()=>item()?item().set:lastSet;
const toU8=f=>{const u=new Uint8Array(f.length);for(let i=0;i<f.length;i++)u[i]=Math.round(f[i]*255);return u;};
const fromU8=u=>{const f=new Float32Array(u.length);for(let i=0;i<u.length;i++)f[i]=u[i]/255;return f;};
function makeGL(){const c=document.createElement('canvas');
  let gl=c.getContext('webgl2',{antialias:false,premultipliedAlpha:false});
  if(gl&&gl.getExtension('EXT_color_buffer_float'))return{gl,isGL2:true};
  gl=document.createElement('canvas').getContext('webgl',{antialias:false});
  if(gl&&gl.getExtension('OES_texture_float')){gl.getExtension('WEBGL_color_buffer_float');return{gl,isGL2:false};}
  return null;}

/* ---------- project links ---------- */
if(CFG.repo){const a=document.createElement('a');a.href=CFG.repo;a.textContent='Source on GitHub';a.rel='noopener';$('#toplinks').append(a);}

/* ---------- controls ---------- */
const HELP={
  model:'A small trained segmentation network finds the main object in any photo, then its outline is snapped to your pixels.',
  auto:'Fits color models for object and backdrop to this photo, starting from the frame edges.',
  dark:'Keeps everything brighter or more colorful than the backdrop. For photos shot on black fabric.',
  key:'Removes the backdrop color sampled from the photo’s edges. For a solid colored sheet that isn’t in your object.',
  plate:'Compares with a second photo of the same scene without the object. The camera must not move between shots.'
};
function syncControls(){
  const s=curSet(),g=st.stage,it=item();
  $$('#method button').forEach(b=>b.setAttribute('aria-checked',b.dataset.m===s.method));
  $('#mhelp').textContent=HELP[s.method];
  $('#plateRow').hidden=s.method!=='plate';
  $('#plateName').textContent=it&&it.plateRef?'Empty-scene photo added':'Needed for this method';
  $('#shadowRow').hidden=!(s.method==='key'||s.method==='plate');
  $('#despillRow').hidden=s.method!=='key';
  for(const k of['sens','shadow','snap','shrink','feather','glassAmt'])$('#'+k).value=s[k];
  for(const k of['despill','fill','stray','clean','glass'])$('#'+k).checked=!!s[k];$('#smart').checked=s.smart!==false;
  $('#glassRow').hidden=!s.glass;
  $$('#backdrop button').forEach(b=>b.setAttribute('aria-checked',b.dataset.b===g.backdrop));
  $('#grad').checked=g.grad;for(const k of['glow','refl','pad'])$('#'+k).value=g[k];
  $('#frame').value=g.frame;$('#size').value=g.size;$('#reflMode').value=g.reflMode||'none';
  $('#reflRow').hidden=!g.reflMode||g.reflMode==='none';
  $('#floorLab').textContent=g.backdrop==='white'?'Floor shadow':'Floor glow';
  stageEl.style.background=g.backdrop==='white'?'#fff':'#000';
  $('#save').disabled=!it;$('#saveAll').hidden=st.items.length<2;$('#saveAll').textContent=`Save all ${st.items.length} as ZIP`;
  $('#cropReset').disabled=!(it&&it.crop);$('#cropBtn').textContent=st.cropMode?'Done cropping':'Crop';
  $('#cropBtn').setAttribute('aria-pressed',st.cropMode);
  outputs();
}
function outputs(){
  const s=curSet(),g=st.stage;
  $('#o-sens').textContent=s.sens>0?'+'+s.sens:s.sens;$('#o-shadow').textContent=s.shadow+'%';$('#o-glassAmt').textContent=s.glassAmt+'%';
  $('#o-snap').textContent=s.snap||'Off';$('#o-shrink').textContent=s.shrink?s.shrink+' px':'Off';$('#o-feather').textContent=s.feather?s.feather+' px':'Off';
  $('#o-glow').textContent=g.glow?g.glow+'%':'Off';$('#o-refl').textContent=g.refl+'%';$('#o-pad').textContent=g.pad+'%';
  $('#o-brush').textContent=$('#brush').value+' px';
}
function setCut(k,v){curSet()[k]=v;lastSet=Object.assign({},curSet());}
$$('#method button').forEach(b=>b.addEventListener('click',()=>{setCut('method',b.dataset.m);syncControls();schedule();}));
for(const k of['sens','shadow','snap','shrink','feather','glassAmt'])$('#'+k).addEventListener('input',e=>{setCut(k,+e.target.value);outputs();schedule(140);});
for(const k of['despill','fill','stray','clean','glass','smart'])$('#'+k).addEventListener('change',e=>{setCut(k,e.target.checked);syncControls();schedule();});
$$('#backdrop button').forEach(b=>b.addEventListener('click',()=>{st.stage.backdrop=b.dataset.b;syncControls();stageChanged();}));
for(const k of['glow','refl','pad'])$('#'+k).addEventListener('input',e=>{st.stage[k]=+e.target.value;outputs();stageChanged();});
$('#grad').addEventListener('change',e=>{st.stage.grad=e.target.checked;stageChanged();});
$('#reflMode').addEventListener('change',e=>{st.stage.reflMode=e.target.value;syncControls();stageChanged();});
$('#frame').addEventListener('change',e=>{st.stage.frame=e.target.value;let n=0;st.items.forEach(it=>{if(it.crop){it.crop=null;n++;}});
  syncControls();stageChanged();if(n)status('Crops reset for the new frame shape');});
$('#size').addEventListener('change',e=>{st.stage.size=e.target.value;saveStage();});
$('#brush').addEventListener('input',outputs);
function saveStage(){try{localStorage.setItem('vlb-stage4',JSON.stringify(st.stage));}catch(e){}}
let stageRaf=0;
function stageChanged(){saveStage();if(stageRaf)return;stageRaf=requestAnimationFrame(()=>{stageRaf=0;if(st.view==='box')render();});}

/* ---------- tools & views ---------- */
function pickTool(t){
  st.tool=st.tool===t?null:t;if(st.tool&&st.cropMode)toggleCrop(false);
  $$('#tools button').forEach(x=>x.setAttribute('aria-pressed',x.dataset.t===st.tool));
  if(st.tool&&st.view!=='photo')setView('photo');else{updateHint();stageEl.classList.toggle('painting',!!st.tool&&st.view==='photo');}
}
$$('#tools button').forEach(b=>b.addEventListener('click',()=>pickTool(b.dataset.t)));
$$('.tab').forEach(t=>t.addEventListener('click',()=>setView(t.dataset.view)));
function setView(v){
  st.view=v;if(v!=='box'&&st.cropMode)toggleCrop(false);
  $$('.tab').forEach(t=>t.setAttribute('aria-selected',t.dataset.view===v));
  stageEl.classList.toggle('painting',!!st.tool&&v==='photo');updateHint();render();
}
function updateHint(){
  let h;
  if(!item())h='';
  else if(st.cropMode)h='Drag the box or its corners to crop. Press C or Done cropping when you’re finished.';
  else if(st.obj&&st.obj.empty&&st.view==='box')h='Nothing was detected as the object. Paint Keep marks on it in Photo view.';
  else h={box:'This is the image you’ll save. Pick Keep or Remove to fix the cutout.',mask:'White is kept, black is removed, grey is a soft edge.',
    photo:st.tool?'Paint roughly to keep (amber) or remove (blue). When you lift, marks snap to edges; dimmed areas are removed.':'Dimmed areas will be removed. Pick Keep or Remove to paint corrections.'}[st.view];
  $('#hint').textContent=h;
}

/* ---------- rendering ---------- */
function render(){
  const it=item();$('#empty').hidden=!!it;view.style.visibility=it?'visible':'hidden';
  if(!it||!st.src||!st.alpha){placeCrop();return;}
  const s=st.src;
  if(st.view==='box'){
    const out=composite(st.obj,st.stage,null);st.base=out;
    const shown=!st.cropMode&&it.crop?cropCanvas(out,it.crop):out;
    view.width=shown.width;view.height=shown.height;vctx.drawImage(shown,0,0);
    view.setAttribute('aria-label','Lightbox preview of '+it.name);
  }else{
    view.width=s.W;view.height=s.H;const img=vctx.createImageData(s.W,s.H),d=img.data,src=s.data,a=st.alpha,k=it.strokes;
    if(st.view==='mask'){for(let i=0,j=0;i<s.N;i++,j+=4){const v=a[i]*255;d[j]=d[j+1]=d[j+2]=v;d[j+3]=255;}}
    else{const e=!drawing&&s.eff&&s.eff.length===s.N?s.eff:null;
      for(let i=0,j=0;i<s.N;i++,j+=4){const m=(1-a[i])*0.72;let r=src[j]*(1-m)+18*m,g=src[j+1]*(1-m)+42*m,b=src[j+2]*(1-m)+96*m;
        const t=e?e[i]:k[i],w=e?(t?0.3:0)+(k[i]&&!t?0.1:0):0.28,c=t||k[i];
        if(w&&c===1){r=r*(1-w)+227*w;g=g*(1-w)+154*w;b=b*(1-w)+46*w;}else if(w&&c===2){r=r*(1-w)+59*w;g=g*(1-w)+123*w;b=b*(1-w)+224*w;}
        d[j]=r;d[j+1]=g;d[j+2]=b;d[j+3]=255;}}
    vctx.putImageData(img,0,0);
    view.setAttribute('aria-label',(st.view==='mask'?'Cutout mask of ':'Photo with cutout overlay: ')+it.name);
  }
  placeCrop();updateHint();
}
let timer=0;
function schedule(ms=40){clearTimeout(timer);timer=setTimeout(recompute,ms);}
async function recompute(){
  const it=item();if(!it||!st.src)return;if(st.busy){st.pending=true;return;}
  st.busy=true;await wait(10);
  try{
    const src=st.src;
    if(it.set.method==='model'&&!src.prob){
      status('Loading model…');const net=await getNet(makeGL);
      await runModel(src,net,async f=>{status(`Finding the object… ${Math.round(f*100)}%`);await wait(0);});
      it.prob=toU8(src.prob);
      if(src!==st.src){st.busy=false;schedule(0);return;}
    }
    const t0=performance.now();
    st.alpha=computeAlpha(src,it.strokes,it.set);st.obj=buildObject(src,st.alpha,false,it.set);render();
    const ms=Math.round(performance.now()-t0);status(st.markMsg?`${st.markMsg} (${ms} ms)`:'Ready');st.markMsg='';
  }catch(e){console.error(e);status('That didn’t work. Try another cutout method under Advanced.');}
  st.busy=false;if(st.pending){st.pending=false;schedule(0);}
}

/* ---------- painting ---------- */
const undo=[];
function pushUndo(){const it=item();if(!it)return;undo.push(it.strokes.slice());if(undo.length>25)undo.shift();$('#undoMark').disabled=false;}
function doUndo(){const it=item(),u=undo.pop();if(it&&u&&u.length===it.strokes.length){it.strokes=u;st.markMsg='Mark undone';schedule(0);}$('#undoMark').disabled=!undo.length;}
$('#undoMark').addEventListener('click',doUndo);
$('#clearMarks').addEventListener('click',()=>{const it=item();if(it){pushUndo();it.strokes.fill(0);st.markMsg='Marks cleared';schedule(0);}});
let drawing=false,last=null,paintRaf=0;
function pt(e){const r=view.getBoundingClientRect();return{x:(e.clientX-r.left)/r.width*view.width,y:(e.clientY-r.top)/r.height*view.height,s:view.width/r.width};}
function stamp(a,b){
  const s=st.src,K=item().strokes,val=st.tool==='keep'?1:st.tool==='remove'?2:0,rad=Math.max(1,(+$('#brush').value)/2*b.s);
  const dist=Math.hypot(b.x-a.x,b.y-a.y),steps=Math.max(1,Math.ceil(dist/(rad*0.4)));
  for(let n=0;n<=steps;n++){const cx=a.x+(b.x-a.x)*n/steps,cy=a.y+(b.y-a.y)*n/steps;
    const x0=Math.max(0,Math.floor(cx-rad)),x1=Math.min(s.W-1,Math.ceil(cx+rad)),y0=Math.max(0,Math.floor(cy-rad)),y1=Math.min(s.H-1,Math.ceil(cy+rad));
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if((x-cx)**2+(y-cy)**2<=rad*rad)K[y*s.W+x]=val;}
}
view.addEventListener('pointerdown',e=>{if(st.view!=='photo'||!st.tool||!st.src||!st.alpha)return;e.preventDefault();try{view.setPointerCapture(e.pointerId);}catch(_){}
  pushUndo();drawing=true;last=pt(e);stamp(last,last);queuePaint();});
view.addEventListener('pointermove',e=>{if(!drawing)return;const p=pt(e);stamp(last,p);last=p;queuePaint();});
const endPaint=()=>{if(!drawing)return;drawing=false;st.markMsg=st.tool==='erase'?'Marks erased':'Marks applied';schedule(0);};
view.addEventListener('pointerup',endPaint);view.addEventListener('pointercancel',endPaint);window.addEventListener('pointerup',endPaint);view.addEventListener('lostpointercapture',endPaint);
function queuePaint(){if(paintRaf)return;paintRaf=requestAnimationFrame(()=>{paintRaf=0;render();});}

/* ---------- crop ---------- */
const cropEl=$('#crop');
function aspect(){return{fit:0,'1:1':1,'4:5':0.8,'3:2':1.5,'16:9':16/9}[st.stage.frame]||0;}
function toggleCrop(on){
  const it=item();if(!it)return;st.cropMode=on===undefined?!st.cropMode:on;
  if(st.cropMode){if(st.tool)pickTool(st.tool);if(!it.crop)it.crop={x:0,y:0,w:1,h:1};if(st.view!=='box'){setView('box');}}
  else if(it.crop&&it.crop.w>0.995&&it.crop.h>0.995)it.crop=null;
  syncControls();render();
}
$('#cropBtn').addEventListener('click',()=>toggleCrop());
$('#cropReset').addEventListener('click',()=>{const it=item();if(!it)return;it.crop=st.cropMode?{x:0,y:0,w:1,h:1}:null;syncControls();render();});
function placeCrop(){
  const it=item();if(!st.cropMode||st.view!=='box'||!it||!it.crop){cropEl.hidden=true;return;}
  cropEl.hidden=false;const r=it.crop,vr=view.getBoundingClientRect(),sr=stageEl.getBoundingClientRect();
  cropEl.style.left=(vr.left-sr.left+r.x*vr.width)+'px';cropEl.style.top=(vr.top-sr.top+r.y*vr.height)+'px';
  cropEl.style.width=(r.w*vr.width)+'px';cropEl.style.height=(r.h*vr.height)+'px';
}
let drag=null;
const cl=(v,a,b)=>Math.max(a,Math.min(b,v));
cropEl.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();drag={hd:e.target.dataset.h||'move',x:e.clientX,y:e.clientY,r:Object.assign({},item().crop),vr:view.getBoundingClientRect()};
  try{cropEl.setPointerCapture(e.pointerId);}catch(_){}});
cropEl.addEventListener('pointermove',e=>{
  if(!drag)return;const dx=(e.clientX-drag.x)/drag.vr.width,dy=(e.clientY-drag.y)/drag.vr.height,r=drag.r,hd=drag.hd;
  let x0=r.x,y0=r.y,x1=r.x+r.w,y1=r.y+r.h;
  if(hd==='move'){const w=r.w,h=r.h;x0=cl(r.x+dx,0,1-w);y0=cl(r.y+dy,0,1-h);x1=x0+w;y1=y0+h;}
  else{const m=0.04;
    if(hd.includes('w'))x0=cl(x0+dx,0,x1-m);if(hd.includes('e'))x1=cl(x1+dx,x0+m,1);
    if(hd.includes('n'))y0=cl(y0+dy,0,y1-m);if(hd.includes('s'))y1=cl(y1+dy,y0+m,1);
    const ar=aspect();
    if(ar&&st.base){const CW=st.base.width,CH=st.base.height;let wpx=(x1-x0)*CW,hpx=wpx/ar;
      const maxH=(hd.includes('n')?y1:1-y0)*CH;if(hpx>maxH){hpx=maxH;wpx=hpx*ar;}
      if(hd.includes('w'))x0=x1-wpx/CW;else x1=x0+wpx/CW;
      if(hd.includes('n'))y0=y1-hpx/CH;else y1=y0+hpx/CH;}}
  item().crop={x:x0,y:y0,w:x1-x0,h:y1-y0};placeCrop();
});
const endDrag=()=>{if(drag){drag=null;syncControls();}};
cropEl.addEventListener('pointerup',endDrag);cropEl.addEventListener('pointercancel',endDrag);
window.addEventListener('resize',placeCrop);

/* ---------- photos ---------- */
function decodeImage(ref){
  return new Promise((res,rej)=>{const url=typeof ref==='string'?ref:URL.createObjectURL(ref),im=new Image();
    im.onload=()=>{const c=mk(im.naturalWidth,im.naturalHeight);c.getContext('2d').drawImage(im,0,0);if(typeof ref!=='string')URL.revokeObjectURL(url);res(c);};
    im.onerror=()=>{if(typeof ref!=='string')URL.revokeObjectURL(url);rej(new Error('decode'));};im.src=url;});
}
function addItem(name,ref,set){
  const it={id:st.nextId++,name,ref,set:Object.assign({},DEF,set||lastSet),strokes:null,prob:null,crop:null,thumb:null,plateRef:null};
  st.items.push(it);
  decodeImage(ref).then(c=>{it.thumb=scaleTo(c,200);renderStrip();}).catch(()=>{});
  return st.items.length-1;
}
async function addFiles(files){
  const imgs=[...files].filter(f=>f&&f.type&&f.type.startsWith('image/'));
  if(!imgs.length){status('Those files aren’t images. Choose JPG, PNG or WebP photos.');return;}
  const first=st.items.length;imgs.forEach(f=>addItem(f.name||'Pasted image',f));
  renderStrip();await select(first);
}
async function select(i){
  if(i<0||i>=st.items.length)return;
  if(st.cropMode)toggleCrop(false);
  st.cur=i;st.src=null;st.alpha=null;st.obj=null;undo.length=0;$('#undoMark').disabled=true;$('#fallback').hidden=true;
  const it=item();renderStrip();syncControls();render();status('Opening…');
  let c;try{c=await decodeImage(it.ref);}catch(e){status('This file couldn’t be opened. Export it as JPG or PNG and try again.');return;}
  if(st.cur!==i)return;
  const src=readSource(c,it.name,1000,true);
  if(it.prob&&it.prob.length===src.N)src.prob=fromU8(it.prob);
  if(!it.strokes||it.strokes.length!==src.N)it.strokes=new Uint8Array(src.N);
  if(it.plateRef){try{attachPlate(src,await decodeImage(it.plateRef));}catch(e){}}
  if(st.cur!==i)return;
  st.src=src;syncControls();schedule(0);
}
function removeItem(i){
  st.items.splice(i,1);
  if(!st.items.length){st.cur=-1;st.src=null;st.alpha=null;st.obj=null;renderStrip();syncControls();render();status('');return;}
  if(i<st.cur)st.cur--;else if(i===st.cur)select(Math.min(i,st.items.length-1));
  renderStrip();syncControls();
}
function renderStrip(){
  const el=$('#strip');el.hidden=!st.items.length;el.textContent='';
  st.items.forEach((it,i)=>{
    const tile=document.createElement('div');tile.className='tile';
    const b=document.createElement('button');b.className='pick';b.setAttribute('aria-current',i===st.cur);b.setAttribute('aria-label',`Photo ${i+1}: ${it.name}`);
    if(it.thumb)b.append(it.thumb);b.addEventListener('click',()=>{if(i!==st.cur)select(i);});
    const x=document.createElement('button');x.className='rm';x.textContent='×';x.setAttribute('aria-label',`Remove ${it.name}`);x.addEventListener('click',()=>removeItem(i));
    tile.append(b,x);el.append(tile);});
  const add=document.createElement('label');add.className='addtile';add.textContent='+ Add';
  const inp=document.createElement('input');inp.type='file';inp.accept='image/*';inp.multiple=true;inp.hidden=true;
  inp.addEventListener('change',e=>{addFiles(e.target.files);});add.append(inp);el.append(add);
}
$('#fileEmpty').addEventListener('change',e=>{addFiles(e.target.files);e.target.value='';});
$('#plateFile').addEventListener('change',async e=>{
  const f=e.target.files[0],it=item();e.target.value='';if(!f||!it||!st.src)return;
  try{const c=await decodeImage(f);it.plateRef=f;attachPlate(st.src,c);syncControls();
    if(Math.abs(st.src.W/st.src.H-c.width/c.height)/(st.src.W/st.src.H)>0.03)status('The empty-scene photo has a different shape; results may be off.');schedule(0);}
  catch(err){status('This file couldn’t be opened. Export it as JPG or PNG and try again.');}
});
['dragenter','dragover'].forEach(t=>stageEl.addEventListener(t,e=>{e.preventDefault();stageEl.classList.add('dragging');}));
['dragleave','drop'].forEach(t=>stageEl.addEventListener(t,e=>{e.preventDefault();stageEl.classList.remove('dragging');}));
stageEl.addEventListener('drop',e=>{if(e.dataTransfer&&e.dataTransfer.files.length)addFiles(e.dataTransfer.files);});
document.addEventListener('paste',e=>{const fs=[...(e.clipboardData&&e.clipboardData.files||[])];if(fs.length)addFiles(fs);});

/* ---------- keyboard ---------- */
document.addEventListener('keydown',e=>{
  if(e.target.closest&&e.target.closest('input,select,textarea'))return;const k=e.key.toLowerCase();
  if((e.metaKey||e.ctrlKey)&&k==='z'){e.preventDefault();doUndo();return;}
  if(e.metaKey||e.ctrlKey||e.altKey||!item())return;
  if(k==='k')pickTool('keep');else if(k==='x')pickTool('remove');else if(k==='e')pickTool('erase');
  else if(k==='escape'){if(st.cropMode)toggleCrop(false);else if(st.tool)pickTool(st.tool);}
  else if(k==='['||k===']'){const b=$('#brush');b.value=cl(+b.value+(k===']'?4:-4),4,80);outputs();}
  else if(k==='c')toggleCrop();else if(k==='1')setView('box');else if(k==='2')setView('photo');else if(k==='3')setView('mask');
  else if(k==='arrowright'&&st.cur<st.items.length-1)select(st.cur+1);else if(k==='arrowleft'&&st.cur>0)select(st.cur-1);
});

/* ---------- saving ---------- */
const downloadsP=IS_ARTIFACT?Promise.race([window.claude.use('downloads').catch(()=>null),wait(8000).then(()=>null)]):Promise.resolve(null);
async function saveFile(name,blob,fallback){
  if(IS_ARTIFACT){const d=await downloadsP;
    if(d){try{await d.save({filename:name,data:blob});return'saved';}catch(e){if(e&&e.code==='declined')return'declined';}}
    if(fallback){$('#fbimg').src=fallback.toDataURL('image/png');$('#fallback').hidden=false;return'shown';}
    return'unavailable';}
  const a=document.createElement('a'),u=URL.createObjectURL(blob);a.href=u;a.download=name;document.body.append(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(u);a.remove();},4000);return'saved';
}
const pngName=it=>(it.name||'photo').replace(/\.[^.]+$/,'').replace(/[^\w\- ]+/g,'').trim().replace(/\s+/g,'-')+'-lightbox.png';
const canvasBlob=c=>new Promise(r=>c.toBlob(r,'image/png'));
const blobBytes=b=>b.arrayBuffer?b.arrayBuffer().then(x=>new Uint8Array(x)):new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(new Uint8Array(fr.result));fr.onerror=rej;fr.readAsArrayBuffer(b);});
async function renderFull(it){
  let src,alpha;
  if(it===item()&&st.src&&st.alpha){src=st.src;alpha=st.alpha;}
  else{const c=await decodeImage(it.ref);src=readSource(c,it.name,1000,true);
    if(it.prob&&it.prob.length===src.N)src.prob=fromU8(it.prob);
    else if(it.set.method==='model'){const net=await getNet(makeGL);await runModel(src,net,async()=>{await wait(0);});it.prob=toU8(src.prob);}
    if(!it.strokes||it.strokes.length!==src.N)it.strokes=new Uint8Array(src.N);
    if(it.plateRef)attachPlate(src,await decodeImage(it.plateRef));
    alpha=computeAlpha(src,it.strokes,it.set);}
  let out=composite(buildObject(src,alpha,true,it.set),st.stage,null);
  if(it.crop)out=cropCanvas(out,it.crop);
  if(st.stage.size!=='native')out=scaleTo(out,+st.stage.size);
  return out;
}
$('#save').addEventListener('click',async()=>{
  const it=item();if(!it||!st.alpha)return;const btn=$('#save');btn.disabled=true;status('Rendering full size…');await wait(20);
  try{const out=await renderFull(it),r=await saveFile(pngName(it),await canvasBlob(out),out);
    status(r==='saved'?`Saved ${out.width}×${out.height} PNG`:r==='shown'?'Your PNG is below the Save button':r==='declined'?'':'Saving isn’t available in this view');}
  catch(e){console.error(e);status('Saving failed. Try a smaller size.');}
  btn.disabled=false;
});
$('#saveAll').addEventListener('click',async()=>{
  const btn=$('#saveAll');btn.disabled=true;const files=[],used=new Set();
  try{for(let i=0;i<st.items.length;i++){status(`Rendering ${i+1} of ${st.items.length}…`);await wait(20);
      const it=st.items[i],out=await renderFull(it),b=await canvasBlob(out);let n=pngName(it),k=2;while(used.has(n))n=pngName(it).replace(/\.png$/,`-${k++}.png`);used.add(n);
      files.push({name:n,data:await blobBytes(b)});}
    const r=await saveFile('lightbox-photos.zip',zipStore(files),null);
    status(r==='saved'?`Saved ${files.length} photos as a ZIP`:r==='declined'?'':'Saving isn’t available in this view');}
  catch(e){console.error(e);status('Saving failed. Try a smaller size.');}
  btn.disabled=false;
});

/* ---------- examples ---------- */
async function loadExamples(){
  const el=document.getElementById('examples-data');
  if(el)return JSON.parse(el.textContent).map(e=>Object.assign(e,{ref:e.uri}));
  try{const base=window.LIGHTBOX_BASE||'',r=await fetch(base+'examples/examples.json');return(await r.json()).map(e=>Object.assign(e,{ref:base+'examples/'+e.file}));}
  catch(e){return[];}
}
let EXAMPLES=[];
function openExample(i){const ex=EXAMPLES[i];const at=st.items.findIndex(it=>it.ref===ex.ref);
  if(at>=0)select(at);else{const n=addItem(ex.title,ex.ref,Object.assign({},DEF,ex.set));renderStrip();select(n);}
  window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}
async function buildExamples(){
  EXAMPLES=await loadExamples();const grid=$('#ex'),tries=$('#tries');
  if(!EXAMPLES.length){$('.examples').hidden=true;return;}
  const cards=EXAMPLES.map((ex,i)=>{
    const t=document.createElement('button');t.type='button';t.setAttribute('aria-label',`Try example: ${ex.title}`);const im=document.createElement('img');im.src=ex.ref;im.alt='';t.append(im);
    t.addEventListener('click',()=>openExample(i));tries.append(t);
    const btn=document.createElement('button');btn.className='ex';btn.type='button';btn.setAttribute('aria-label',`Open example: ${ex.title}`);
    const pair=document.createElement('div');pair.className='pair';const a=document.createElement('div'),b=document.createElement('div');pair.append(a,b);
    const ai=document.createElement('img');ai.src=ex.ref;ai.alt='';ai.style.cssText='width:100%;height:100%;object-fit:cover';a.append(ai);
    const h=document.createElement('h3');h.textContent=ex.title;const p=document.createElement('p');p.textContent=ex.credit;
    btn.append(pair,h,p);grid.append(btn);btn.addEventListener('click',()=>openExample(i));return b;});
  await wait(400);while(st.busy)await wait(200);
  const net=await getNet(makeGL);
  for(let i=0;i<EXAMPLES.length;i++){
    while(st.busy)await wait(200);
    try{const ex=EXAMPLES[i],src=readSource(await decodeImage(ex.ref),ex.title,560,false),set=Object.assign({},DEF,ex.set);
      await runModel(src,net,async()=>{await wait(0);});
      const al=computeAlpha(src,new Uint8Array(src.N),set),bg=i===1?'white':'black';
      const out=composite(buildObject(src,al,false,set),Object.assign({},STAGE_DEF,{frame:'1:1',glow:40,backdrop:bg,reflMode:i===0?'glossy':'none',refl:50}),520);
      cards[i].style.background=bg==='white'?'#fff':'#000';cards[i].append(out);}catch(e){console.warn(e);}
    await wait(30);
  }
}

syncControls();render();buildExamples();
