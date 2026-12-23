/* Virtual Lightbox inference engine. Copyright 2026 Jude St. John. AGPL-3.0-or-later. */
/* Minimal CPU inference for the exported U2-Net-p graph */
function f16toF32(u16){const o=new Float32Array(u16.length);
  for(let i=0;i<u16.length;i++){const h=u16[i],s=h&0x8000?-1:1,e=(h>>10)&31,f=h&1023;
    o[i]=e===0?s*f*5.960464477539063e-8:e===31?(f?NaN:s*Infinity):s*Math.pow(2,e-15)*(1+f/1024);}return o;}
async function runNet(graph,W,input,tick){
  const T=new Map(),uses=new Map();T.set(0,input);
  for(const nd of graph.nodes)for(const i of nd.i)uses.set(i,(uses.get(i)||0)+1);
  const rel=id=>{const u=uses.get(id)-1;uses.set(id,u);if(u===0)T.delete(id);};
  let n=0,last=Date.now();
  for(const nd of graph.nodes){
    const x=T.get(nd.i[0]);let y;
    if(nd.op==='C')y=conv(x,nd,W);
    else if(nd.op==='R'){if(uses.get(nd.i[0])===1){const d=x.d;for(let i=0;i<d.length;i++)if(d[i]<0)d[i]=0;y=x;}
      else{const d=new Float32Array(x.d.length);for(let i=0;i<d.length;i++)d[i]=x.d[i]>0?x.d[i]:0;y={c:x.c,h:x.h,w:x.w,d};}}
    else if(nd.op==='P')y=pool(x);
    else if(nd.op==='U')y=resize(x,nd.h,nd.w);
    else if(nd.op==='K'){const parts=nd.i.map(i=>T.get(i)),c=parts.reduce((a,p)=>a+p.c,0),d=new Float32Array(c*x.h*x.w);let o=0;
      for(const p of parts){d.set(p.d,o);o+=p.d.length;}y={c,h:x.h,w:x.w,d};}
    else if(nd.op==='A'){const b=T.get(nd.i[1]),d=new Float32Array(x.d.length);for(let i=0;i<d.length;i++)d[i]=x.d[i]+b.d[i];y={c:x.c,h:x.h,w:x.w,d};}
    else if(nd.op==='S'){const d=new Float32Array(x.d.length);for(let i=0;i<d.length;i++)d[i]=1/(1+Math.exp(-x.d[i]));y={c:x.c,h:x.h,w:x.w,d};}
    for(const i of nd.i)rel(i);T.set(nd.o,y);n++;
    if(tick&&Date.now()-last>60){last=Date.now();await tick(n/graph.nodes.length);}
  }
  return T.get(graph.out);
}
function conv(x,nd,W){
  const ic=x.c,H=x.h,Wd=x.w,oc=nd.oc,k=nd.k,dl=nd.d,p=nd.p,OH=H+2*p-dl*(k-1),OW=Wd+2*p-dl*(k-1);
  const PH=H+2*p,PW=Wd+2*p,plane=PH*PW;let src=x.d;
  if(p){src=new Float32Array(ic*plane);for(let c=0;c<ic;c++)for(let yy=0;yy<H;yy++)src.set(x.d.subarray((c*H+yy)*Wd,(c*H+yy+1)*Wd),c*plane+(yy+p)*PW+p);}
  const out=new Float32Array(oc*OH*OW),os=OH*OW,kk=k*k,st=ic*kk,acc=new Float32Array(8*OW);
  for(let o=0;o<oc;o+=8){const n=Math.min(8,oc-o);
    for(let yy=0;yy<OH;yy++){
      for(let j=0;j<8;j++){const bv=j<n?W[nd.b+o+j]:0;acc.fill(bv,j*OW,(j+1)*OW);}
      for(let c=0;c<ic;c++)for(let ky=0;ky<k;ky++){const rowb=c*plane+(yy+ky*dl)*PW;
        for(let kx=0;kx<k;kx++){const wi=nd.w+o*st+c*kk+ky*k+kx,s=rowb+kx*dl;
          const w0=W[wi],w1=n>1?W[wi+st]:0,w2=n>2?W[wi+2*st]:0,w3=n>3?W[wi+3*st]:0,w4=n>4?W[wi+4*st]:0,w5=n>5?W[wi+5*st]:0,w6=n>6?W[wi+6*st]:0,w7=n>7?W[wi+7*st]:0;
          for(let xx=0;xx<OW;xx++){const v=src[s+xx];acc[xx]+=w0*v;acc[OW+xx]+=w1*v;acc[2*OW+xx]+=w2*v;acc[3*OW+xx]+=w3*v;acc[4*OW+xx]+=w4*v;acc[5*OW+xx]+=w5*v;acc[6*OW+xx]+=w6*v;acc[7*OW+xx]+=w7*v;}}}
      for(let j=0;j<n;j++)out.set(acc.subarray(j*OW,(j+1)*OW),(o+j)*os+yy*OW);
    }}
  return{c:oc,h:OH,w:OW,d:out};
}

function pool(x){const{c,h,w}=x,OH=Math.ceil(h/2),OW=Math.ceil(w/2),d=new Float32Array(c*OH*OW);
  for(let ch=0;ch<c;ch++)for(let y=0;y<OH;y++)for(let xx=0;xx<OW;xx++){let m=-Infinity;
    for(let dy=0;dy<2;dy++){const yy=2*y+dy;if(yy>=h)continue;for(let dx=0;dx<2;dx++){const xq=2*xx+dx;if(xq>=w)continue;const v=x.d[(ch*h+yy)*w+xq];if(v>m)m=v;}}
    d[(ch*OH+y)*OW+xx]=m;}
  return{c,h:OH,w:OW,d};}
function resize(x,OH,OW){const{c,h,w}=x,d=new Float32Array(c*OH*OW),sy=h/OH,sx=w/OW;
  const ix0=new Int32Array(OW),ix1=new Int32Array(OW),fx=new Float32Array(OW);
  for(let xx=0;xx<OW;xx++){let f=OW>1?(xx+0.5)*sx-0.5:0;if(f<0)f=0;const a=Math.min(w-1,Math.floor(f));ix0[xx]=a;ix1[xx]=Math.min(w-1,a+1);fx[xx]=f-a;}
  for(let ch=0;ch<c;ch++)for(let y=0;y<OH;y++){let f=OH>1?(y+0.5)*sy-0.5:0;if(f<0)f=0;const a=Math.min(h-1,Math.floor(f)),b=Math.min(h-1,a+1),ty=f-a;
    const ra=(ch*h+a)*w,rb=(ch*h+b)*w,ro=(ch*OH+y)*OW;
    for(let xx=0;xx<OW;xx++){const t=fx[xx],top=x.d[ra+ix0[xx]]*(1-t)+x.d[ra+ix1[xx]]*t,bot=x.d[rb+ix0[xx]]*(1-t)+x.d[rb+ix1[xx]]*t;d[ro+xx]=top*(1-ty)+bot*ty;}}
  return{c,h:OH,w:OW,d};}

/* WebGL implementation of the exported graph (GLSL ES 1.00; works on WebGL1 + float textures or WebGL2) */
function makeGpuNet(gl,isGL2,graph,W){
  const MAXT=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const vs='attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  const quad=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const progs=new Map();
  function prog(key,fsBody){if(progs.has(key))return progs.get(key);
    const sh=(t,s)=>{const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw new Error('shader: '+gl.getShaderInfoLog(o));return o;};
    const p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,vs));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,HEAD+fsBody));
    gl.bindAttribLocation(p,0,'a');gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error('link: '+gl.getProgramInfoLog(p));
    const u={};const n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);for(let i=0;i<n;i++){const a=gl.getActiveUniform(p,i);u[a.name]=gl.getUniformLocation(p,a.name);}
    const r={p,u};progs.set(key,r);return r;}
  const HEAD=`precision highp float;
uniform vec3 OD;uniform float OG;
vec4 tex(sampler2D s,vec2 S,vec3 D,float g,float x,float y){float c=floor((g+0.5)/D.z);float tx=g-c*D.z;return texture2D(s,(vec2(tx*D.x+x,c*D.y+y)+0.5)/S);}
void dec(out float ox,out float oy,out float og){vec2 p=floor(gl_FragCoord.xy);float gx=floor((p.x+0.5)/OD.x),gy=floor((p.y+0.5)/OD.y);ox=p.x-gx*OD.x;oy=p.y-gy*OD.y;og=gy*OD.z+gx;}
`;
  function newTensor(c,h,w,data){
    const g=Math.ceil(c/4),cols=Math.ceil(Math.sqrt(g*h/w)),rows=Math.ceil(g/cols),TW=w*cols,TH=h*rows;
    if(TW>MAXT||TH>MAXT)throw new Error('texture too large');
    const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
    for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);
    gl.texImage2D(gl.TEXTURE_2D,0,isGL2?gl.RGBA32F:gl.RGBA,TW,TH,0,gl.RGBA,gl.FLOAT,data||null);
    return{c,h,w,g,cols,rows,TW,TH,tex:t,fb:null};
  }
  function fbo(t){if(!t.fb){t.fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,t.fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t.tex,0);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('float render target unsupported');}
    else gl.bindFramebuffer(gl.FRAMEBUFFER,t.fb);}
  function free(t){gl.deleteTexture(t.tex);if(t.fb)gl.deleteFramebuffer(t.fb);}
  function bindIn(P,name,unit,t){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t.tex);gl.uniform1i(P.u[name],unit);
    if(P.u[name+'S'])gl.uniform2f(P.u[name+'S'],t.TW,t.TH);if(P.u[name+'D'])gl.uniform3f(P.u[name+'D'],t.w,t.h,t.cols);}
  function draw(P,out){fbo(out);gl.viewport(0,0,out.TW,out.TH);gl.useProgram(P.p);
    gl.uniform3f(P.u.OD,out.w,out.h,out.cols);gl.uniform1f(P.u.OG,out.g);
    gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);}
  // pre-pack conv weights
  const wtex=new Map();
  function convWeights(nd){if(wtex.has(nd))return wtex.get(nd);
    const ic4=Math.ceil(nd.ic/4),oc4=Math.ceil(nd.oc/4),kk=nd.k*nd.k,WW=ic4*kk*4+1,d=new Float32Array(WW*oc4*4);
    for(let og=0;og<oc4;og++){for(let ig=0;ig<ic4;ig++)for(let t=0;t<kk;t++)for(let j=0;j<4;j++)for(let m=0;m<4;m++){
        const oc=4*og+j,ic=4*ig+m;if(oc>=nd.oc||ic>=nd.ic)continue;
        d[((og*WW)+(ig*kk+t)*4+j)*4+m]=W[nd.w+(oc*nd.ic+ic)*kk+t];}
      for(let j=0;j<4;j++)if(4*og+j<nd.oc)d[((og*WW)+WW-1)*4+j]=W[nd.b+4*og+j];}
    const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
    for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);
    gl.texImage2D(gl.TEXTURE_2D,0,isGL2?gl.RGBA32F:gl.RGBA,WW,oc4,0,gl.RGBA,gl.FLOAT,d);
    const r={t,WW,oc4};wtex.set(nd,r);return r;}
  function convProg(ic4,k,dl,p,relu){
    return prog(`c${ic4}_${k}_${dl}_${p}_${relu}`,`uniform sampler2D X;uniform vec2 XS;uniform vec3 XD;uniform sampler2D Wt;uniform vec2 WS;
void main(){float ox,oy,og;dec(ox,oy,og);if(og>=OG){gl_FragColor=vec4(0.);return;}
float wy=(og+0.5)/WS.y;vec4 acc=texture2D(Wt,vec2((WS.x-0.5)/WS.x,wy));
for(int ig=0;ig<${ic4};ig++){for(int ky=0;ky<${k};ky++){for(int kx=0;kx<${k};kx++){
float ix=ox+float(kx*${dl}-${p}),iy=oy+float(ky*${dl}-${p});
if(ix<0.||iy<0.||ix>XD.x-0.5||iy>XD.y-0.5)continue;
vec4 v=tex(X,XS,XD,float(ig),ix,iy);float wx=float(((ig*${k}+ky)*${k}+kx)*4);
acc.x+=dot(texture2D(Wt,vec2((wx+0.5)/WS.x,wy)),v);acc.y+=dot(texture2D(Wt,vec2((wx+1.5)/WS.x,wy)),v);
acc.z+=dot(texture2D(Wt,vec2((wx+2.5)/WS.x,wy)),v);acc.w+=dot(texture2D(Wt,vec2((wx+3.5)/WS.x,wy)),v);}}}
${relu?'acc=max(acc,vec4(0.));':''}gl_FragColor=acc;}`);}
  const poolP=()=>prog('pool',`uniform sampler2D X;uniform vec2 XS;uniform vec3 XD;
void main(){float ox,oy,og;dec(ox,oy,og);if(og>=OG){gl_FragColor=vec4(0.);return;}
float x=2.*ox,y=2.*oy,x1=min(x+1.,XD.x-1.),y1=min(y+1.,XD.y-1.);
gl_FragColor=max(max(tex(X,XS,XD,og,x,y),tex(X,XS,XD,og,x1,y)),max(tex(X,XS,XD,og,x,y1),tex(X,XS,XD,og,x1,y1)));}`);
  const upP=()=>prog('up',`uniform sampler2D X;uniform vec2 XS;uniform vec3 XD;
void main(){float ox,oy,og;dec(ox,oy,og);if(og>=OG){gl_FragColor=vec4(0.);return;}
float fx=OD.x>1.?max((ox+0.5)*XD.x/OD.x-0.5,0.):0.,fy=OD.y>1.?max((oy+0.5)*XD.y/OD.y-0.5,0.):0.;
float x0=min(floor(fx),XD.x-1.),y0=min(floor(fy),XD.y-1.),x1=min(x0+1.,XD.x-1.),y1=min(y0+1.,XD.y-1.),tx=fx-x0,ty=fy-y0;
gl_FragColor=mix(mix(tex(X,XS,XD,og,x0,y0),tex(X,XS,XD,og,x1,y0),tx),mix(tex(X,XS,XD,og,x0,y1),tex(X,XS,XD,og,x1,y1),tx),ty);}`);
  const addP=()=>prog('add',`uniform sampler2D X;uniform vec2 XS;uniform vec3 XD;uniform sampler2D Y;uniform vec2 YS;uniform vec3 YD;
void main(){float ox,oy,og;dec(ox,oy,og);if(og>=OG){gl_FragColor=vec4(0.);return;}gl_FragColor=tex(X,XS,XD,og,ox,oy)+tex(Y,YS,YD,og,ox,oy);}`);
  const catP=()=>prog('cat',`uniform sampler2D X;uniform vec2 XS;uniform vec3 XD;uniform sampler2D Y;uniform vec2 YS;uniform vec3 YD;uniform float XG;
void main(){float ox,oy,og;dec(ox,oy,og);if(og>=OG){gl_FragColor=vec4(0.);return;}
gl_FragColor=og<XG?tex(X,XS,XD,og,ox,oy):tex(Y,YS,YD,og-XG,ox,oy);}`);
  // plan: fuse conv+relu; tail (final concat, conv, sigmoid) on CPU
  const nodes=graph.nodes,prodBy=new Map(),uses=new Map();nodes.forEach(n=>{prodBy.set(n.o,n);n.i.forEach(i=>uses.set(i,(uses.get(i)||0)+1));});
  const sig=prodBy.get(graph.out),fconv=prodBy.get(sig.i[0]),fcat=prodBy.get(fconv.i[0]),tail=new Set([sig,fconv,fcat]);
  const plan=[],alias=new Map();
  for(const n of nodes){if(tail.has(n))continue;
    if(n.op==='R'){const src=prodBy.get(n.i[0]);if(src.op==='C'&&uses.get(n.i[0])===1){src.relu=1;alias.set(n.o,n.i[0]);continue;}}
    plan.push(n);}
  const rid=id=>alias.has(id)?rid(alias.get(id)):id;
  return{async run(input,S,tick){
    // input: Float32Array CHW 3xSxS ; graph resize dims scaled by S/320
    const sc=S/320,T=new Map(),cnt=new Map();
    for(const n of plan)for(const i of n.i){const r=rid(i);cnt.set(r,(cnt.get(r)||0)+1);}
    for(const i of fcat.i){const r=rid(i);cnt.set(r,(cnt.get(r)||0)+1);}
    const packed=new Float32Array(S*S*4);for(let i=0;i<S*S;i++){packed[4*i]=input[i];packed[4*i+1]=input[S*S+i];packed[4*i+2]=input[2*S*S+i];}
    T.set(0,newTensor(3,S,S,packed));
    const rel=id=>{const r=rid(id),u=cnt.get(r)-1;cnt.set(r,u);if(u===0){free(T.get(r));T.delete(r);}};
    let k=0,last=Date.now();
    for(const n of plan){const x=T.get(rid(n.i[0]));let y,P;
      if(n.op==='C'){const wt=convWeights(n);y=newTensor(n.oc,x.h+2*n.p-n.d*(n.k-1),x.w+2*n.p-n.d*(n.k-1));P=convProg(Math.ceil(n.ic/4),n.k,n.d,n.p,n.relu?1:0);
        gl.useProgram(P.p);bindIn(P,'X',0,x);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,wt.t);gl.uniform1i(P.u.Wt,1);gl.uniform2f(P.u.WS,wt.WW,wt.oc4);}
      else if(n.op==='R')throw new Error('unfused relu');
      else if(n.op==='P'){y=newTensor(x.c,Math.ceil(x.h/2),Math.ceil(x.w/2));P=poolP();gl.useProgram(P.p);bindIn(P,'X',0,x);}
      else if(n.op==='U'){y=newTensor(x.c,Math.round(n.h*sc),Math.round(n.w*sc));P=upP();gl.useProgram(P.p);bindIn(P,'X',0,x);}
      else if(n.op==='A'){y=newTensor(x.c,x.h,x.w);P=addP();gl.useProgram(P.p);bindIn(P,'X',0,x);bindIn(P,'Y',1,T.get(rid(n.i[1])));}
      else if(n.op==='K'){if(n.i.length!==2||x.c%4)throw new Error('concat layout');const b=T.get(rid(n.i[1]));y=newTensor(x.c+b.c,x.h,x.w);P=catP();
        gl.useProgram(P.p);bindIn(P,'X',0,x);bindIn(P,'Y',1,b);gl.uniform1f(P.u.XG,x.g);}
      else throw new Error('op '+n.op);
      draw(P,y);n.i.forEach(rel);T.set(n.o,y);k++;
      if(tick&&Date.now()-last>50){gl.finish();last=Date.now();await tick(k/plan.length);}
    }
    // read side maps, finish on CPU
    const sides=fcat.i.map(i=>{const t=T.get(rid(i));fbo(t);const buf=new Float32Array(t.TW*t.TH*4);gl.readPixels(0,0,t.TW,t.TH,gl.RGBA,gl.FLOAT,buf);
      const d=new Float32Array(t.w*t.h);for(let q=0;q<d.length;q++)d[q]=buf[4*q];return d;});
    for(const [,t] of T)free(t);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    const N=sides[0].length,out=new Float32Array(N);
    for(let q=0;q<N;q++){let s=W[fconv.b];for(let c=0;c<sides.length;c++)s+=W[fconv.w+c]*sides[c][q];out[q]=1/(1+Math.exp(-s));}
    return{c:1,h:S,w:S,d:out};
  }};
}


/* Model setup and execution */
let NET=null;
/* Model weights come embedded (single-file build) or from ./model/ (website build) */
async function loadWeights(){
  const ge=document.getElementById('net-graph'),we=document.getElementById('net-w');
  if(ge&&we){const bin=atob(we.textContent.trim()),u8=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
    return{g:JSON.parse(ge.textContent),W:f16toF32(new Uint16Array(u8.buffer))};}
  const base=(window.LIGHTBOX_BASE||'')+'model/',v='?v='+((window.LIGHTBOX_CONFIG||{}).v||'');
  const[g,buf]=await Promise.all([fetch(base+'u2netp.graph.json'+v).then(r=>{if(!r.ok)throw new Error('model graph '+r.status);return r.json();}),
    fetch(base+'u2netp.f16.bin'+v).then(r=>{if(!r.ok)throw new Error('model weights '+r.status);return r.arrayBuffer();})]);
  return{g,W:f16toF32(new Uint16Array(buf))};
}
function scaledGraph(g,S){const c=JSON.parse(JSON.stringify(g)),k=S/320;c.nodes.forEach(n=>{if(n.op==='U'){n.h=Math.round(n.h*k);n.w=Math.round(n.w*k);}});return c;}
async function getNet(makeGL){
  if(NET)return NET;const{g,W}=await loadWeights();
  try{const ctx=makeGL&&makeGL();if(ctx){const gpu=makeGpuNet(ctx.gl,ctx.isGL2,g,W);
      const probe=await gpu.run(new Float32Array(3*64*64).fill(0.3),64);
      if(probe.d.every(Number.isFinite)){NET={kind:'gpu',S:320,run:(x,S,t)=>gpu.run(x,S,t)};return NET;}}}
  catch(e){console.warn('GPU path unavailable:',e&&e.message);}
  const cg=scaledGraph(g,256);NET={kind:'cpu',S:256,run:(x,S,t)=>runNet(cg,W,{c:3,h:S,w:S,d:x},t)};return NET;
}
async function runModel(src,net,tick){
  const S=net.S,c=mk(S,S),x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(src.proc,0,0,S,S);
  const d=x.getImageData(0,0,S,S).data,inp=new Float32Array(3*S*S);let mx=1;
  for(let j=0;j<d.length;j+=4)mx=Math.max(mx,d[j],d[j+1],d[j+2]);
  const mean=[0.485,0.456,0.406],std=[0.229,0.224,0.225];
  for(let i=0;i<S*S;i++)for(let ch=0;ch<3;ch++)inp[ch*S*S+i]=(d[4*i+ch]/mx-mean[ch])/std[ch];
  const y=await net.run(inp,S,tick);let lo=Infinity,hi=-Infinity;
  for(const v of y.d){if(v<lo)lo=v;if(v>hi)hi=v;}const n=new Float32Array(y.d.length),rg=Math.max(hi-lo,1e-6);
  for(let i=0;i<n.length;i++)n[i]=(y.d[i]-lo)/rg;
  src.prob=bilinear(n,S,S,src.W,src.H);return src.prob;
}

