'use strict';
/* Virtual Lightbox UI. Copyright 2026 Jude St. John. AGPL-3.0-or-later. */
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const CFG=window.LIGHTBOX_CONFIG||{};
const IS_ARTIFACT=!!(window.claude&&window.claude.use);
const TOUCH=matchMedia('(pointer:coarse)').matches,CAN_SHARE=typeof navigator!=='undefined'&&!!navigator.share;
// The blank editor is a template for newly uploaded photos, not the last edited photo.
const newStage=Object.assign({},STAGE_DEF),newSet=Object.assign({},DEF);
const st={items:[],cur:-1,src:null,alpha:null,obj:null,base:null,view:'box',tool:null,
  stage:newStage,busy:false,pending:false,cropMode:false,markMsg:'',nextId:1,selection:0};
const LKEYS=['lStr','lSoft','lSpec','lRim','lWarm','lDepth','lRound'],WKEYS=['wSize','wAmp','wSpread','wChop'];
try{const s=JSON.parse(localStorage.getItem('vlb-new-photo-stage')||'null');if(s&&typeof s==='object')Object.assign(newStage,s);}catch(e){}
const view=$('#view'),vctx=view.getContext('2d'),stageEl=$('#stage');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const status=t=>{$('#status').textContent=t||'';};
const item=()=>st.items[st.cur]||null;
const curSet=()=>item()?item().set:newSet;
const toU8=f=>{const u=new Uint8Array(f.length);for(let i=0;i<f.length;i++)u[i]=Math.round(f[i]*255);return u;};
const fromU8=u=>{const f=new Float32Array(u.length);for(let i=0;i<u.length;i++)f[i]=u[i]/255;return f;};
function makeGL(){const c=document.createElement('canvas');
  let gl=c.getContext('webgl2',{antialias:false,premultipliedAlpha:false});
  if(gl&&gl.getExtension('EXT_color_buffer_float'))return{gl,isGL2:true};
  gl=document.createElement('canvas').getContext('webgl',{antialias:false});
  if(gl&&gl.getExtension('OES_texture_float')){gl.getExtension('WEBGL_color_buffer_float');return{gl,isGL2:false};}
  return null;}

/* ---------- project links ---------- */
if(CFG.repo){const a=document.createElement('a');a.href=CFG.repo;a.target='_blank';a.rel='noopener noreferrer';a.setAttribute('aria-label','Source code on GitHub (opens in a new tab)');
  a.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg><span>Source on GitHub</span>';
  $('#toplinks').append(a);}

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
  for(const k of['despill','fill','stray','clean','glass','fine'])$('#'+k).checked=!!s[k];$('#smart').checked=s.smart!==false;
  $('#glassRow').hidden=!s.glass;
  $$('#backdrop button').forEach(b=>b.setAttribute('aria-checked',b.dataset.b===g.backdrop));
  $('#grad').checked=g.grad;for(const k of['refl','pad'])$('#'+k).value=g[k];shadowUI(g);
  $('#frame').value=g.frame;$('#size').value=g.size;$('#reflMode').value=g.reflMode||'none';$('#floorMode').value=g.floorMode||'contour';
  $('#reflRow').hidden=!g.reflMode||g.reflMode==='none';$('#waterRow').hidden=g.reflMode!=='water';$('#wColor').value=g.wColor||'clear';
  $('#light').value=g.light||'none';$('#lightRow').hidden=!g.light||g.light==='none';
  for(const k of LKEYS.concat(WKEYS))$('#'+k).value=g[k];drawPad();
  const BD=backdropInfo(g);stageEl.style.background=BD.transparent?CHECKER:g.grad?BD.stops[2]:BD.hex;$('#grad').disabled=!!BD.transparent;$('#transpNote').hidden=!BD.transparent;
  $('#colorRow').hidden=g.backdrop!=='custom';$('#bgColor').value=g.bgColor||'#e8e2d6';
  $$('#swatches button').forEach(b=>b.setAttribute('aria-pressed',g.backdrop==='custom'&&b.dataset.c===(g.bgColor||'').toLowerCase()));
  $('#save').disabled=!it;$('#saveAll').hidden=st.items.length<2;$('#saveAll').textContent=TOUCH&&CAN_SHARE?`Save all ${st.items.length}`:`Save all ${st.items.length} as ZIP`;
  $('#cropReset').disabled=!(it&&it.crop);$('#cropBtn').textContent=st.cropMode?'Done cropping':'Crop';
  $('#cropBtn').setAttribute('aria-pressed',st.cropMode);
  outputs();
}
function outputs(){
  const s=curSet(),g=st.stage;
  $('#o-sens').textContent=s.sens>0?'+'+s.sens:s.sens;$('#o-shadow').textContent=s.shadow+'%';$('#o-glassAmt').textContent=s.glassAmt+'%';
  $('#o-snap').textContent=s.snap||'Off';$('#o-shrink').textContent=s.shrink?s.shrink+' px':'Off';$('#o-feather').textContent=s.feather?s.feather+' px':'Off';
  shadowOutputs(g);
  $('#o-brush').textContent=$('#brush').value+' px';
  for(const k of LKEYS.concat(WKEYS))$('#o-'+k).textContent=k==='lWarm'?(g[k]>0?'+'+g[k]:g[k]):g[k]+'%';
}
function setCut(k,v){curSet()[k]=v;}
$$('#method button').forEach(b=>b.addEventListener('click',()=>{setCut('method',b.dataset.m);syncControls();schedule();}));
for(const k of['sens','shadow','snap','shrink','feather','glassAmt'])$('#'+k).addEventListener('input',e=>{setCut(k,+e.target.value);outputs();schedule(140);});
for(const k of['despill','fill','stray','clean','glass','smart','fine'])$('#'+k).addEventListener('change',e=>{setCut(k,e.target.checked);syncControls();schedule();});
$$('#backdrop button').forEach(b=>b.addEventListener('click',()=>{st.stage.backdrop=b.dataset.b;syncControls();stageChanged();}));
$$('#swatches button').forEach(b=>b.addEventListener('click',()=>{st.stage.backdrop='custom';st.stage.bgColor=b.dataset.c;syncControls();stageChanged();}));
$('#bgColor').addEventListener('input',e=>{st.stage.backdrop='custom';st.stage.bgColor=e.target.value.toLowerCase();syncControls();stageChanged();});
for(const k of['refl','pad'])$('#'+k).addEventListener('input',e=>{st.stage[k]=+e.target.value;outputs();stageChanged();});
/* shadow (Light tool): one type at a time, only the controls that type uses */
const SH_KEYS=['shOpacity','shBlur','shSize','shDist','shLen','shAngle'];
function shadowFull(g){const sp=shadowSpec(g);return{shType:sp.type,shOpacity:Math.round(sp.opacity*100),shBlur:Math.round(sp.blur*100),shSize:Math.round(sp.size*100),
  shDist:Math.round(sp.dist*100),shLen:Math.round(sp.len*100),shAngle:Math.round(sp.angle),shMatch:sp.match,shColor:sp.color};}
function ensureShadow(){if(st.stage.shType==null)Object.assign(st.stage,shadowFull(st.stage));}   // pin values once edited
function shadowOutputs(g){const f=shadowFull(g);
  for(const k of['shOpacity','shBlur','shSize','shDist','shLen'])$('#o-'+k).textContent=f[k]+'%';
  $('#o-shAngle').innerHTML=`<span class="dirarrow" style="transform:rotate(${f.shAngle}deg)">→</span> ${f.shAngle}°`;}
function shadowUI(g){const f=shadowFull(g),lit=g.light&&g.light!=='none';
  $$('#shType button').forEach(b=>b.setAttribute('aria-checked',b.dataset.t===f.shType));
  $('#shControls').hidden=f.shType==='none';
  $$('#shControls [data-for]').forEach(el=>{el.hidden=!el.dataset.for.split(' ').includes(f.shType);});
  $('#shMatchRow').hidden=f.shType!=='cast'||!lit;$('#shMatch').checked=f.shMatch;
  if(f.shType==='cast'&&lit&&f.shMatch)$('#shAngleRow').hidden=true;
  for(const k of SH_KEYS)$('#'+k).value=f[k];
  const auto=!f.shColor;$('#shAuto').checked=auto;$('#shColor').disabled=auto;if(!auto)$('#shColor').value=f.shColor;}
$$('#shType button').forEach(b=>b.addEventListener('click',()=>{ensureShadow();st.stage.shType=b.dataset.t;syncControls();stageChanged();}));
for(const k of SH_KEYS)$('#'+k).addEventListener('input',e=>{ensureShadow();st.stage[k]=+e.target.value;outputs();stageChanged();});
$('#shMatch').addEventListener('change',e=>{ensureShadow();st.stage.shMatch=e.target.checked;syncControls();stageChanged();});
$('#shAuto').addEventListener('change',e=>{ensureShadow();st.stage.shColor=e.target.checked?'':($('#shColor').value||'#000000');syncControls();stageChanged();});
$('#shColor').addEventListener('input',e=>{ensureShadow();st.stage.shColor=e.target.value;$('#shAuto').checked=false;stageChanged();});
$('#grad').addEventListener('change',e=>{st.stage.grad=e.target.checked;stageChanged();});
$('#reflMode').addEventListener('change',e=>{st.stage.reflMode=e.target.value;syncControls();stageChanged();});
$('#floorMode').addEventListener('change',e=>{st.stage.floorMode=e.target.value;stageChanged();});
$('#wColor').addEventListener('change',e=>{st.stage.wColor=e.target.value;stageChanged();});
for(const k of WKEYS)$('#'+k).addEventListener('input',e=>{st.stage[k]=+e.target.value;outputs();stageChanged();});
$('#light').addEventListener('change',e=>{const v=e.target.value;st.stage.light=v;if(LIGHT_PRESETS[v])Object.assign(st.stage,LIGHT_PRESETS[v]);syncControls();stageChanged();});
for(const k of LKEYS)$('#'+k).addEventListener('input',e=>{st.stage[k]=+e.target.value;if(k!=='lRound'&&st.stage.light!=='custom'){st.stage.light='custom';$('#light').value='custom';}outputs();drawPad();stageChanged();});
/* light pad: a sphere lit with the same model; drag to aim */
const pad=$('#lightPad'),pctx=pad.getContext('2d');
function drawPad(){const g=st.stage,S=pad.width,R=S/2-2,img=pctx.createImageData(S,S),L=lightVec(g.lAz,g.lEl),col=lightColor(g.lWarm),wrap=0.15+0.85*g.lSoft/100,amb=0.18+0.32*g.lSoft/100;
  const Hx=L[0],Hy=L[1],Hz=L[2]+1,hl=Math.hypot(Hx,Hy,Hz),sh=6+90*(1-g.lSoft/100);
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){const u=(x+0.5-S/2)/R,v=(y+0.5-S/2)/R,r2=u*u+v*v,j=4*(y*S+x);if(r2>1){img.data[j+3]=0;continue;}
    const nz=Math.sqrt(1-r2),df=Math.max(0,(u*L[0]+v*L[1]+nz*L[2]+wrap)/(1+wrap)),sp=(g.lSpec/100)*Math.pow(Math.max(0,(u*Hx+v*Hy+nz*Hz)/hl),sh),rm=(g.lRim/100)*Math.pow(1-nz,2.2);
    const b=(amb+(1-amb)*df)*150;for(let c=0;c<3;c++)img.data[j+c]=Math.min(255,b*col[c]+(sp+rm)*255*col[c]);img.data[j+3]=255;}
  pctx.putImageData(img,0,0);const rr=(1-g.lEl/90)*R,px=S/2+rr*Math.cos(g.lAz*Math.PI/180),py=S/2-rr*Math.sin(g.lAz*Math.PI/180);
  pctx.beginPath();pctx.arc(px,py,7,0,Math.PI*2);pctx.fillStyle='#fff';pctx.fill();pctx.lineWidth=2;pctx.strokeStyle='#e8a14a';pctx.stroke();
  pad.setAttribute('aria-valuetext',`Light from ${Math.round(g.lAz)} degrees, ${Math.round(g.lEl)} degrees up`);}
let padDrag=false;
const lightLiveEl=$('#lightLive');
function aim(e){const r=pad.getBoundingClientRect(),R=r.width/2-2,dx=e.clientX-r.left-r.width/2,dy=e.clientY-r.top-r.height/2,d=Math.min(1,Math.hypot(dx,dy)/R);
  st.stage.lAz=(Math.atan2(-dy,dx)*180/Math.PI+360)%360;st.stage.lEl=90*(1-d);if(st.stage.light!=='custom'){st.stage.light='custom';$('#light').value='custom';}drawPad();if(!lightLiveEl||lightLiveEl.checked)stageChanged();}
function endPadDrag(){if(!padDrag)return;padDrag=false;if(lightLiveEl&&!lightLiveEl.checked)stageChanged();}
pad.addEventListener('pointerdown',e=>{e.preventDefault();padDrag=true;try{pad.setPointerCapture(e.pointerId);}catch(_){}aim(e);});
pad.addEventListener('pointermove',e=>{if(padDrag)aim(e);});pad.addEventListener('pointerup',endPadDrag);pad.addEventListener('pointercancel',endPadDrag);
pad.addEventListener('keydown',e=>{const g=st.stage,k=e.key;if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(k))return;e.preventDefault();
  if(k==='ArrowLeft')g.lAz=(g.lAz+10)%360;if(k==='ArrowRight')g.lAz=(g.lAz+350)%360;if(k==='ArrowUp')g.lEl=Math.min(90,g.lEl+5);if(k==='ArrowDown')g.lEl=Math.max(0,g.lEl-5);
  if(g.light!=='custom'){g.light='custom';$('#light').value='custom';}drawPad();stageChanged();});
$('#frame').addEventListener('change',e=>{const it=item(),hadCrop=!!(it&&it.crop);st.stage.frame=e.target.value;
  if(hadCrop)it.crop=st.cropMode?{x:0,y:0,w:1,h:1}:null;
  syncControls();stageChanged();if(hadCrop)status('Crop reset for the new frame shape');});
$('#size').addEventListener('change',e=>{st.stage.size=e.target.value;saveStage();});
$('#brush').addEventListener('input',outputs);
// An active photo owns its stage object; editing it already saves its settings.
// Only explicitly configured blank-editor defaults persist for future imports.
function saveStage(){if(!item())try{localStorage.setItem('vlb-new-photo-stage',JSON.stringify(newStage));}catch(e){}}
let stageRaf=0;
function stageChanged(){saveStage();if(stageRaf)return;stageRaf=requestAnimationFrame(()=>{stageRaf=0;if(st.view==='box'||st.view==='depth')render();});}

/* ---------- tools & views ---------- */
const TOOL_NAMES={fix:'Fix',cutout:'Cutout',backdrop:'Backdrop',light:'Light',reflect:'Reflection',frame:'Frame'};
let activeTool='backdrop';
function setTool(t){
  if(!TOOL_NAMES[t])return;const prev=activeTool;activeTool=t;
  $$('.railbtn').forEach(b=>b.setAttribute('aria-selected',b.dataset.tool===t));
  $$('.tool').forEach(sec=>{sec.hidden=sec.dataset.tool!==t;});
  $('#toolTitle').textContent=TOOL_NAMES[t];
  if(t==='fix'){if(item()&&st.view==='box')setView('photo');}          // see what you paint
  else{if(st.tool)pickTool(st.tool);if(prev==='fix'&&st.view==='photo')setView('box');}
  if(t!=='frame'&&st.cropMode)toggleCrop(false);
  updateHint();
}
$$('.railbtn').forEach(b=>b.addEventListener('click',()=>setTool(b.dataset.tool)));
function pickTool(t){
  st.tool=st.tool===t?null:t;if(st.tool&&st.cropMode)toggleCrop(false);
  if(st.tool&&activeTool!=='fix')setTool('fix');
  $$('#tools button').forEach(x=>x.setAttribute('aria-pressed',x.dataset.t===st.tool));
  if(st.tool&&st.view!=='photo')setView('photo');else{updateHint();stageEl.classList.toggle('painting',!!st.tool&&st.view==='photo');}
}
$$('#tools button').forEach(b=>b.addEventListener('click',()=>pickTool(b.dataset.t)));
$$('.tab').forEach(t=>t.addEventListener('click',()=>setView(t.dataset.view)));
function setView(v){
  if(v!=='box'&&!item())return;
  st.view=v;if(v!=='box'&&st.cropMode)toggleCrop(false);
  $$('.tab').forEach(t=>t.setAttribute('aria-selected',t.dataset.view===v));
  stageEl.classList.toggle('painting',!!st.tool&&v==='photo');updateHint();render();
}
function updateHint(){
  let h;
  if(!item())h='Open a photo to start. Settings you pick now apply when it opens.';
  else if(st.cropMode)h='Drag the box or its corners to crop. Press C or Done cropping when you’re finished.';
  else if(st.obj&&st.obj.empty&&st.view==='box')h='Nothing was detected as the object. Paint Keep marks on it in Photo view.';
  else if(activeTool==='fix'||st.view!=='box')h={box:'Pick Keep or Remove, then paint on the photo.',mask:'White is kept, black is removed, grey is a soft edge.',
    depth:'The surface smart lighting uses: color shows which way each point faces. Roundness changes how domed it is.',
    photo:st.tool?'Paint roughly to keep (amber) or remove (blue). When you lift, marks snap to edges; dimmed areas are removed.':'Dimmed areas will be removed. Pick Keep or Remove to paint corrections.'}[st.view];
  else h={cutout:'How the object is separated from its background.',backdrop:'The lightbox color and light falloff.',
    light:'Relight the object, set its shadow and floor contact. The Depth view shows the surface lighting uses.',reflect:'A floor reflection under the object.',
    frame:'Shape, margin and crop of the saved image.'}[activeTool]||'';
  $('#hint').textContent=h;
}

/* ---------- rendering ---------- */
function render(){
  const it=item();$('#empty').hidden=!!it;view.style.visibility=it&&st.src&&st.alpha?'visible':'hidden';
  $$('.tab').forEach(t=>{if(t.dataset.view!=='box'){t.disabled=!it;t.title=it?'':'Open a photo first';}});
  if(!it&&st.view!=='box'){st.view='box';$$('.tab').forEach(t=>t.setAttribute('aria-selected',t.dataset.view==='box'));stageEl.classList.remove('painting');}
  if(!it||!st.src||!st.alpha){placeCrop();return;}
  const s=st.src;
  if(st.view==='box'){
    const out=composite(st.obj,st.stage,null);st.base=out;
    const shown=!st.cropMode&&it.crop?cropCanvas(out,it.crop):out;
    view.width=shown.width;view.height=shown.height;vctx.drawImage(shown,0,0);
    { /* letterbox bands: continue the backdrop (including its light falloff) behind the image, aligned to it */
      const hasLayout=typeof stageEl.getBoundingClientRect==='function'&&typeof view.getBoundingClientRect==='function';
      const sr=hasLayout?stageEl.getBoundingClientRect():null,vr=hasLayout?view.getBoundingClientRect():null,k=vr?vr.width/Math.max(1,shown.width):1,G=out._grad;
      if(G&&vr&&vr.width){const offX=(!st.cropMode&&it.crop?it.crop.x*out.width:0),offY=(!st.cropMode&&it.crop?it.crop.y*out.height:0);
        const x=vr.left-sr.left+(G.cx-offX)*k,y=vr.top-sr.top+(G.cy-offY)*k,R=G.R*k;
        stageEl.style.background=`radial-gradient(circle ${R.toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px, ${G.stops[0]} 0%, ${G.stops[1]} 55%, ${G.stops[2]} 100%)`;}
      else stageEl.style.background=out._bg||CHECKER;}
    view.setAttribute('aria-label','Lightbox preview of '+it.name);
  }else if(st.view==='depth'){
    const dc=depthCanvas(st.obj,(st.stage.lRound??35)/100);view.width=dc.width;view.height=dc.height;vctx.fillStyle='#000';vctx.fillRect(0,0,dc.width,dc.height);vctx.drawImage(dc,0,0);
    view.setAttribute('aria-label','Estimated surface (normal map) of '+it.name);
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
  const it=item(),src=st.src;if(!it||!src)return;if(st.busy){st.pending=true;return;}
  st.busy=true;await wait(10);
  const active=()=>it===item()&&src===st.src;
  try{
    if(!active())return;
    if(it.set.method==='model'&&!src.prob){
      status('Loading model…');const net=await getNet(makeGL);
      await runModel(src,net,async f=>{if(active())status(`Finding the object… ${Math.round(f*100)}%`);await wait(0);});
      it.prob=toU8(src.prob);
      if(!active())return;
    }
    const t0=performance.now();
    st.alpha=computeAlpha(src,it.strokes,it.set);st.obj=buildObject(src,st.alpha,false,it.set);render();
    const ms=Math.round(performance.now()-t0);status(st.markMsg?`${st.markMsg} (${ms} ms)`:'Ready');st.markMsg='';
  }catch(e){console.error(e);if(active())status('That didn’t work. Try another cutout method under Advanced.');}
  finally{st.busy=false;if(st.pending){st.pending=false;schedule(0);}}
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
function addItem(name,ref,set,stage){
  const it={id:st.nextId++,name,ref,set:Object.assign({},DEF,set||newSet),stage:Object.assign({},STAGE_DEF,stage||newStage),
    strokes:null,prob:null,crop:null,thumb:null,plateRef:null};
  st.items.push(it);
  decodeImage(ref).then(c=>{it.thumb=scaleTo(c,200);renderStrip();}).catch(()=>{});
  return st.items.length-1;
}
/* HEIC/HEIF (iPhone photos): Safari decodes them natively. Other browsers get a one-time, on-demand converter
   (heic-to 1.6.7, a current libheif build, loaded from jsDelivr with an integrity hash) that turns them into JPEGs locally. */
const HEIC_URL='https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/iife/heic-to.js',HEIC_SRI='sha384-f0j56i/85T2+bZ9Y5sSaw7lvxHImEr3LuncAm2tNkfvJdhfcNBPj7ES//QWvXCYC';
const isHeic=f=>/\.(heic|heif)$/i.test(f&&f.name||'')||/image\/hei[cf]/i.test(f&&f.type||'');
let heicP=null;
function loadHeic(){
  if(window.HeicTo)return Promise.resolve(window.HeicTo);
  if(!heicP)heicP=new Promise((res,rej)=>{const sc=document.createElement('script');sc.src=HEIC_URL;sc.integrity=HEIC_SRI;sc.crossOrigin='anonymous';
    sc.onload=()=>window.HeicTo?res(window.HeicTo):rej(new Error('converter missing'));sc.onerror=()=>{heicP=null;rej(new Error('converter failed to load'));};document.head.append(sc);});
  return heicP;
}
async function normalizeFile(f){
  if(!isHeic(f))return f;
  try{await decodeImage(f);return f;}catch(e){}                       // the browser can decode it itself
  status('Converting HEIC photo…');
  try{const conv=await loadHeic(),out=await conv({blob:f,type:'image/jpeg',quality:0.92}),b=Array.isArray(out)?out[0]:out;
    return new File([b],(f.name||'photo.heic').replace(/\.(heic|heif)$/i,'')+'.jpg',{type:'image/jpeg'});}
  catch(e){console.warn('HEIC conversion failed:',e);return null;}
}
async function addFiles(files){
  const picked=[...files].filter(f=>f&&((f.type&&f.type.startsWith('image/'))||isHeic(f)));
  if(!picked.length){status('Those files aren’t images. Choose JPG, PNG, WebP or HEIC photos.');return;}
  const imgs=[];for(const f of picked){const n=await normalizeFile(f);if(n)imgs.push(n);
    else status(IS_ARTIFACT?`${f.name}: HEIC can’t be converted inside this preview. Open it on lightbox.judestjohn.com or in Safari, or export it as JPEG.`
      :`Couldn’t convert ${f.name}. Export it as JPEG on your device and try again.`);}
  if(!imgs.length)return;
  const first=st.items.length;imgs.forEach(f=>addItem(f.name||'Pasted image',f));
  renderStrip();await select(first);
}
async function select(i){
  if(i<0||i>=st.items.length)return;
  if(st.cropMode)toggleCrop(false);
  // Check identity and a selection token, not just an index: indices may change
  // while an image is decoding, or the user may switch away and back quickly.
  const selection=++st.selection,it=st.items[i],active=()=>selection===st.selection&&it===item();
  clearTimeout(timer);st.pending=false;drawing=false;drag=null;st.markMsg='';
  st.cur=i;st.stage=it.stage;st.src=null;st.alpha=null;st.obj=null;st.base=null;
  undo.length=0;$('#undoMark').disabled=true;$('#fallback').hidden=true;
  renderStrip();syncControls();render();status('Opening…');
  let c;try{c=await decodeImage(it.ref);}catch(e){if(active())status('This file couldn’t be opened. Export it as JPG or PNG and try again.');return;}
  if(!active())return;
  const src=readSource(c,it.name,1000,true);
  if(it.prob&&it.prob.length===src.N)src.prob=fromU8(it.prob);
  if(!it.strokes||it.strokes.length!==src.N)it.strokes=new Uint8Array(src.N);
  if(it.plateRef){try{attachPlate(src,await decodeImage(it.plateRef));}catch(e){}}
  if(!active())return;
  st.src=src;syncControls();schedule(0);
}
function removeItem(i){
  if(i===st.cur&&st.cropMode)toggleCrop(false);
  st.items.splice(i,1);
  if(!st.items.length){st.selection++;clearTimeout(timer);st.pending=false;drawing=false;drag=null;st.cur=-1;st.stage=newStage;st.src=null;st.alpha=null;st.obj=null;st.base=null;
    renderStrip();syncControls();render();status('');return;}
  if(i<st.cur)st.cur--;else if(i===st.cur){st.cur=-1;select(Math.min(i,st.items.length-1));}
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
  const inp=document.createElement('input');inp.type='file';inp.accept='image/*,.heic,.heif';inp.multiple=true;inp.hidden=true;
  inp.addEventListener('change',e=>{addFiles(e.target.files);});add.append(inp);el.append(add);
}
$('#fileEmpty').addEventListener('change',e=>{addFiles(e.target.files);e.target.value='';});
$('#plateFile').addEventListener('change',async e=>{
  const it=item(),src=st.src;let f=e.target.files[0];e.target.value='';if(!f||!it||!src)return;
  f=await normalizeFile(f);if(!f){status('Couldn’t convert that HEIC photo. Export it as JPEG and try again.');return;}
  try{const c=await decodeImage(f);it.plateRef=f;if(it!==item()||!st.src)return;const current=st.src;attachPlate(current,c);syncControls();
    if(Math.abs(current.W/current.H-c.width/c.height)/(current.W/current.H)>0.03)status('The empty-scene photo has a different shape; results may be off.');schedule(0);}
  catch(err){if(it===item())status('This file couldn’t be opened. Export it as JPG or PNG and try again.');}
});
let dragDepth=0;const hasFiles=e=>e.dataTransfer&&[...(e.dataTransfer.types||[])].includes('Files');
stageEl.addEventListener('dragenter',e=>{if(!hasFiles(e))return;e.preventDefault();dragDepth++;stageEl.classList.add('dragging');});
stageEl.addEventListener('dragover',e=>{if(!hasFiles(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy';});
stageEl.addEventListener('dragleave',e=>{if(!hasFiles(e))return;dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)stageEl.classList.remove('dragging');});
stageEl.addEventListener('drop',e=>{e.preventDefault();dragDepth=0;stageEl.classList.remove('dragging');});
window.addEventListener('dragend',()=>{dragDepth=0;stageEl.classList.remove('dragging');});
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
  else if(k==='c')toggleCrop();else if(k==='1')setView('box');else if(k==='2')setView('photo');else if(k==='3')setView('mask');else if(k==='4')setView('depth');
  else if(k==='arrowright'&&st.cur<st.items.length-1)select(st.cur+1);else if(k==='arrowleft'&&st.cur>0)select(st.cur-1);
});

/* ---------- saving ---------- */
const downloadsP=IS_ARTIFACT?Promise.race([window.claude.use('downloads').catch(()=>null),wait(8000).then(()=>null)]):Promise.resolve(null);
/* Phones and tablets: hand files to the share sheet, whose "Save Image" puts them in the photo library.
   Safari only opens it shortly after a tap; if a long render used that up, offer a one-tap button with the file ready. */
const shareable=files=>{try{return!!(TOUCH&&navigator.share&&navigator.canShare&&navigator.canShare({files}));}catch(e){return false;}};
let pendingShare=null;
async function shareFiles(files){
  try{await navigator.share({files});$('#sharebox').hidden=true;pendingShare=null;return'saved';}
  catch(e){if(e&&e.name==='AbortError'){$('#sharebox').hidden=true;pendingShare=null;return'declined';}
    if(e&&e.name==='NotAllowedError'){pendingShare=files;$('#sharebox').hidden=false;return'needs-tap';}throw e;}
}
$('#shareNow').addEventListener('click',async()=>{if(!pendingShare)return;const n=pendingShare.length,r=await shareFiles(pendingShare);
  status(r==='saved'?(n>1?`Shared ${n} images`:'Shared'):r==='declined'?'':'');});
async function saveFile(name,blob,fallback){
  if(!IS_ARTIFACT){const f=new File([blob],name,{type:blob.type||'image/png'});if(shareable([f]))return shareFiles([f]);}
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
  const stage=Object.assign({},it.stage),cut=Object.assign({},it.set),crop=it.crop&&Object.assign({},it.crop);
  let src;
  if(it===item()&&st.src)src=st.src;
  else{const c=await decodeImage(it.ref);src=readSource(c,it.name,1000,true);
    if(it.prob&&it.prob.length===src.N)src.prob=fromU8(it.prob);
    if(it.plateRef)attachPlate(src,await decodeImage(it.plateRef));}
  if(!src.prob&&cut.method==='model'){const net=await getNet(makeGL);await runModel(src,net,async()=>{await wait(0);});it.prob=toU8(src.prob);}
  if(!it.strokes||it.strokes.length!==src.N)it.strokes=new Uint8Array(src.N);
  const alpha=computeAlpha(src,it.strokes,cut);
  let out=composite(buildObject(src,alpha,true,cut),stage,null);
  if(crop)out=cropCanvas(out,crop);
  if(stage.size!=='native')out=scaleTo(out,+stage.size);
  return out;
}
$('#save').addEventListener('click',async()=>{
  const it=item();if(!it||!st.alpha)return;const btn=$('#save');btn.disabled=true;status('Rendering full size…');await wait(20);
  try{const out=await renderFull(it),r=await saveFile(pngName(it),await canvasBlob(out),out);
    status(r==='saved'?`Saved ${out.width}×${out.height} PNG`:r==='needs-tap'?'Ready: tap Save to Photos below':r==='shown'?'Your PNG is below the Save button':r==='declined'?'':'Saving isn’t available in this view');}
  catch(e){console.error(e);status('Saving failed. Try a smaller size.');}
  btn.disabled=false;
});
$('#saveAll').addEventListener('click',async()=>{
  const btn=$('#saveAll');btn.disabled=true;const files=[],used=new Set();
  try{for(let i=0;i<st.items.length;i++){status(`Rendering ${i+1} of ${st.items.length}…`);await wait(20);
      const it=st.items[i],out=await renderFull(it),b=await canvasBlob(out);let n=pngName(it),k=2;while(used.has(n))n=pngName(it).replace(/\.png$/,`-${k++}.png`);used.add(n);
      files.push({name:n,data:await blobBytes(b)});}
    const asFiles=files.map(f=>new File([f.data],f.name,{type:'image/png'}));
    if(!IS_ARTIFACT&&shareable(asFiles)){const r=await shareFiles(asFiles);
      status(r==='saved'?`Shared ${files.length} images`:r==='needs-tap'?`Ready: tap Save to Photos below`:'');}
    else{const r=await saveFile('lightbox-photos.zip',zipStore(files),null);
      status(r==='saved'?`Saved ${files.length} photos as a ZIP`:r==='declined'?'':'Saving isn’t available in this view');}}
  catch(e){console.error(e);status('Saving failed. Try a smaller size.');}
  btn.disabled=false;
});

/* ---------- examples ---------- */
async function loadExamples(){
  const el=document.getElementById('examples-data');
  if(el)return JSON.parse(el.textContent).map(e=>Object.assign(e,{ref:e.uri,resultRef:e.resultUri||null}));
  try{const base=window.LIGHTBOX_BASE||'',v='?v='+(CFG.v||''),r=await fetch(base+'examples/examples.json'+v);
    return(await r.json()).map(e=>Object.assign(e,{ref:base+'examples/'+e.file+v,resultRef:e.result?base+'examples/'+e.result+v:null}));}
  catch(e){return[];}
}
const CHECKER='repeating-conic-gradient(#d6d6d6 0 25%, #ffffff 0 50%) 0 0/18px 18px';
let EXAMPLES=[];
/* an example's original photo: fills its tile by default; 'contain' shows the whole photo with padding on a background */
const beforeStyle=ex=>ex.beforeFit==='contain'?`width:100%;height:100%;object-fit:contain;box-sizing:border-box;padding:${ex.beforePad??0}%`:'width:100%;height:100%;object-fit:cover';
const link=(href,text)=>{const a=document.createElement('a');a.href=href;a.textContent=text;a.rel='noopener';a.target='_blank';return a;};
function creditInto(el,e){el.append('“');el.append(link(e.source,e.origTitle||e.title));el.append('” by ');el.append(link(e.authorUrl,e.author));el.append(', ');el.append(link(e.licenseUrl,e.license));}
function openExample(i){const ex=EXAMPLES[i];if(!ex)return;
  // First open uses the example's own complete preset; reopening an edited
  // example selects its existing history entry without overwriting the edits.
  const at=st.items.findIndex(it=>it.ref===ex.ref);
  const n=at>=0?at:addItem(ex.title,ex.ref,Object.assign({},DEF,ex.set),Object.assign({},STAGE_DEF,{frame:'1:1'},ex.preview));
  if(at<0&&ex.crop)st.items[n].crop=Object.assign({},ex.crop);
  if(n!==st.cur)select(n);
  setView('box');
  window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}
async function buildExamples(){
  EXAMPLES=await loadExamples();const grid=$('#ex'),tries=$('#tries');
  const cr=$('#credits');cr.textContent='';if(EXAMPLES.length){cr.append('Example photos: ');EXAMPLES.forEach((e,i)=>{if(i)cr.append('; ');creditInto(cr,e);});cr.append('. Shown cut out and relit by this tool.');}
  if(!EXAMPLES.length){$('.examples').hidden=true;return;}
  const cards=EXAMPLES.map((ex,i)=>{
    const t=document.createElement('button');t.type='button';t.setAttribute('aria-label',`Try example: ${ex.title}`);const im=document.createElement('img');im.src=ex.ref;im.alt='';im.style.cssText=beforeStyle(ex);if(ex.beforeBg)t.style.background=ex.beforeBg;t.append(im);
    t.addEventListener('click',()=>openExample(i));tries.append(t);
    const card=document.createElement('div');card.className='ex';
    const btn=document.createElement('button');btn.className='ex-open';btn.type='button';btn.setAttribute('aria-label',`Open example: ${ex.title}`);
    const pair=document.createElement('div');pair.className='pair';const a=document.createElement('div'),b=document.createElement('div');pair.append(a,b);
    const ai=document.createElement('img');ai.src=ex.ref;ai.alt='';ai.style.cssText=beforeStyle(ex);if(ex.beforeBg)a.style.background=ex.beforeBg;a.append(ai);
    const h=document.createElement('h3');h.textContent=ex.title;const p=document.createElement('p');p.className='credit';creditInto(p,ex);
    btn.append(pair,h);card.append(btn,p);grid.append(card);btn.addEventListener('click',()=>openExample(i));return b;});
  EXAMPLES.forEach((ex,i)=>{if(!ex.resultRef)return;const look=Object.assign({},STAGE_DEF,ex.preview||{}),im=document.createElement('img');
    im.src=ex.resultRef;im.alt=`${ex.title} as a lightbox shot`;im.style.cssText=`width:100%;height:100%;object-fit:${ex.resultFit==='cover'?'cover':'contain'}`;
    cards[i].style.background=backdropInfo(look).hex||CHECKER;cards[i].append(im);});
  if(EXAMPLES.every(ex=>ex.resultRef))return;   // all pre-rendered: the model isn't needed until a photo is opened
  await wait(400);while(st.busy)await wait(200);
  const net=await getNet(makeGL);
  for(let i=0;i<EXAMPLES.length;i++){
    if(EXAMPLES[i].resultRef)continue;
    while(st.busy)await wait(200);
    try{const ex=EXAMPLES[i],src=readSource(await decodeImage(ex.ref),ex.title,820,false),set=Object.assign({},DEF,ex.set);
      await runModel(src,net,async()=>{await wait(0);});
      const al=computeAlpha(src,new Uint8Array(src.N),set),look=Object.assign({},STAGE_DEF,{frame:'1:1'},ex.preview||{});
      const out=composite(buildObject(src,al,false,set),look,520);
      cards[i].style.background=backdropInfo(look).hex||CHECKER;cards[i].append(out);}catch(e){console.warn(e);}
    await wait(30);
  }
}

setTool('backdrop');syncControls();render();buildExamples();
