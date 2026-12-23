
'use strict';
/* Virtual Lightbox core: segmentation post-processing, matting, compositing. Copyright 2026 Jude St. John. AGPL-3.0-or-later. */
/* ===== Core image pipeline (no generative models) ===== */
function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function mk(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
function scaleTo(src,maxLong){
  const sw=src.width,sh=src.height,s=Math.min(1,maxLong/Math.max(sw,sh));
  let cur=src,cw=sw,ch=sh;const tw=Math.max(1,Math.round(sw*s)),th=Math.max(1,Math.round(sh*s));
  while(cw/2>tw){const nw=Math.round(cw/2),nh=Math.round(ch/2),c=mk(nw,nh),x=c.getContext('2d');x.drawImage(cur,0,0,nw,nh);cur=c;cw=nw;ch=nh;}
  const c=mk(tw,th),x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(cur,0,0,tw,th);return c;
}
const LIN=new Float32Array(256);for(let i=0;i<256;i++){const c=i/255;LIN[i]=c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4);}
function fLab(t){return t>0.008856?Math.cbrt(t):7.787*t+16/116;}
function labArrays(d,N){
  const L=new Float32Array(N),A=new Float32Array(N),B=new Float32Array(N);
  for(let i=0,j=0;i<N;i++,j+=4){const r=LIN[d[j]],g=LIN[d[j+1]],b=LIN[d[j+2]];
    const fx=fLab((0.4124*r+0.3576*g+0.1805*b)/0.95047),fy=fLab(0.2126*r+0.7152*g+0.0722*b),fz=fLab((0.0193*r+0.1192*g+0.9505*b)/1.08883);
    L[i]=116*fy-16;A[i]=500*(fx-fy);B[i]=200*(fy-fz);}
  return{L,A,B};
}
function readSource(canvas,name,procMax,keepFull){
  const proc=scaleTo(canvas,procMax),W=proc.width,H=proc.height,N=W*H;
  const data=proc.getContext('2d').getImageData(0,0,W,H).data;
  const R=new Float32Array(N),G=new Float32Array(N),B=new Float32Array(N),gray=new Float32Array(N);
  for(let i=0,j=0;i<N;i++,j+=4){const r=data[j]/255,g=data[j+1]/255,b=data[j+2]/255;R[i]=r;G[i]=g;B[i]=b;gray[i]=0.299*r+0.587*g+0.114*b;}
  return{name,W,H,N,proc,data,R,G,B,gray,lab:labArrays(data,N),full:keepFull?scaleTo(canvas,2000):null,plate:null,prob:null};
}
function attachPlate(src,img){
  const c=mk(src.W,src.H),x=c.getContext('2d');x.drawImage(img,0,0,src.W,src.H);
  src.plate=labArrays(x.getImageData(0,0,src.W,src.H).data,src.N);
}
function boxBlur(src,W,H,r){
  const N=W*H,out=new Float32Array(N);if(r<1){out.set(src);return out;}
  const tmp=new Float32Array(N),d=2*r+1;
  for(let y=0;y<H;y++){const o=y*W;let s=0;
    for(let i=-r;i<=r;i++)s+=src[o+(i<0?0:i>=W?W-1:i)];
    for(let x=0;x<W;x++){tmp[o+x]=s/d;let a=x+r+1;if(a>=W)a=W-1;let b=x-r;if(b<0)b=0;s+=src[o+a]-src[o+b];}}
  for(let x=0;x<W;x++){let s=0;
    for(let i=-r;i<=r;i++)s+=tmp[(i<0?0:i>=H?H-1:i)*W+x];
    for(let y=0;y<H;y++){out[y*W+x]=s/d;let a=y+r+1;if(a>=H)a=H-1;let b=y-r;if(b<0)b=0;s+=tmp[a*W+x]-tmp[b*W+x];}}
  return out;
}
function guidedGray(I,p,W,H,r,eps){
  const N=W*H,mI=boxBlur(I,W,H,r),mP=boxBlur(p,W,H,r),t=new Float32Array(N),u=new Float32Array(N);
  for(let i=0;i<N;i++){t[i]=I[i]*p[i];u[i]=I[i]*I[i];}
  const mIp=boxBlur(t,W,H,r),mII=boxBlur(u,W,H,r);
  for(let i=0;i<N;i++){const a=(mIp[i]-mI[i]*mP[i])/(mII[i]-mI[i]*mI[i]+eps);t[i]=a;u[i]=mP[i]-a*mI[i];}
  const mA=boxBlur(t,W,H,r),mB=boxBlur(u,W,H,r),q=new Float32Array(N);
  for(let i=0;i<N;i++)q[i]=mA[i]*I[i]+mB[i];return q;
}
function guidedColor(src,p,r,eps){
  const{W,H,N,R,G,B}=src,bb=a=>boxBlur(a,W,H,r);
  const prod=(x,y)=>{const o=new Float32Array(N);for(let i=0;i<N;i++)o[i]=x[i]*y[i];return bb(o);};
  const mr=bb(R),mg=bb(G),mb=bb(B),mp=bb(p),mrp=prod(R,p),mgp=prod(G,p),mbp=prod(B,p);
  const rr=prod(R,R),rg=prod(R,G),rb=prod(R,B),gg=prod(G,G),gb=prod(G,B),bq=prod(B,B);
  const ar=new Float32Array(N),ag=new Float32Array(N),ab=new Float32Array(N),b0=new Float32Array(N);
  for(let i=0;i<N;i++){
    const Mr=mr[i],Mg=mg[i],Mb=mb[i],Mp=mp[i],cr=mrp[i]-Mr*Mp,cg=mgp[i]-Mg*Mp,cb=mbp[i]-Mb*Mp;
    const a11=rr[i]-Mr*Mr+eps,a12=rg[i]-Mr*Mg,a13=rb[i]-Mr*Mb,a22=gg[i]-Mg*Mg+eps,a23=gb[i]-Mg*Mb,a33=bq[i]-Mb*Mb+eps;
    const i11=a22*a33-a23*a23,i12=a13*a23-a12*a33,i13=a12*a23-a13*a22,i22=a11*a33-a13*a13,i23=a12*a13-a11*a23,i33=a11*a22-a12*a12;
    const det=a11*i11+a12*i12+a13*i13;
    const x=(i11*cr+i12*cg+i13*cb)/det,y=(i12*cr+i22*cg+i23*cb)/det,z=(i13*cr+i23*cg+i33*cb)/det;
    ar[i]=x;ag[i]=y;ab[i]=z;b0[i]=Mp-x*Mr-y*Mg-z*Mb;}
  const Ar=bb(ar),Ag=bb(ag),Ab=bb(ab),B0=bb(b0),q=new Float32Array(N);
  for(let i=0;i<N;i++)q[i]=Ar[i]*R[i]+Ag[i]*G[i]+Ab[i]*B[i]+B0[i];return q;
}
function otsu(v){
  const N=v.length,step=Math.max(1,Math.floor(N/20000)),s=[];for(let i=0;i<N;i+=step)s.push(v[i]);s.sort((a,b)=>a-b);
  const lo=s[Math.floor(s.length*0.01)],hi=s[Math.min(s.length-1,Math.floor(s.length*0.99))];
  if(!(hi-lo>1e-6))return{thr:lo,lo,hi:lo+1};
  const h=new Float64Array(256),sc=255/(hi-lo);
  for(const val of s){let k=(val-lo)*sc|0;if(k<0)k=0;if(k>255)k=255;h[k]++;}
  const n=s.length;let sum=0;for(let k=0;k<256;k++)sum+=k*h[k];
  let sB=0,wB=0,best=-1,bt=128;
  for(let k=0;k<256;k++){wB+=h[k];if(!wB)continue;const wF=n-wB;if(!wF)break;sB+=k*h[k];const d=sB/wB-(sum-sB)/wF,bv=wB*wF*d*d;if(bv>best){best=bv;bt=k;}}
  return{thr:lo+(bt+0.5)/sc,lo,hi};
}
function borderMask(W,H){const band=Math.max(3,Math.round(Math.min(W,H)*0.03)),m=new Uint8Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(x<band||y<band||x>=W-band||y>=H-band)m[y*W+x]=1;return m;}
function pickIdx(N,pred,max){
  let n=0;for(let i=0;i<N;i++)if(pred(i))n++;
  const step=Math.max(1,n/max),out=new Int32Array(Math.min(n,Math.ceil(n/step)+1));let c=0,acc=0,k=0;
  for(let i=0;i<N;i++)if(pred(i)){if(k>=acc&&c<out.length){out[c++]=i;acc+=step;}k++;}
  return out.subarray(0,c);
}
/* Gaussian mixture (k-means++ init, diagonal covariance) fit to Lab samples */
function fitGMM(lab,idx,K,rnd){
  const n=idx.length;K=Math.max(1,Math.min(K,n));const{L,A,B}=lab,X=new Float32Array(n*3);
  for(let j=0;j<n;j++){const i=idx[j];X[3*j]=L[i];X[3*j+1]=A[i];X[3*j+2]=B[i];}
  const C=new Float32Array(K*3),D=new Float32Array(n).fill(Infinity);
  const f=(rnd()*n)|0;C[0]=X[3*f];C[1]=X[3*f+1];C[2]=X[3*f+2];
  for(let k=1;k<K;k++){let tot=0;
    for(let j=0;j<n;j++){const a=X[3*j]-C[3*k-3],b=X[3*j+1]-C[3*k-2],c=X[3*j+2]-C[3*k-1],d=a*a+b*b+c*c;if(d<D[j])D[j]=d;tot+=D[j];}
    let r=rnd()*tot,p=n-1;for(let j=0;j<n;j++){r-=D[j];if(r<=0){p=j;break;}}
    C[3*k]=X[3*p];C[3*k+1]=X[3*p+1];C[3*k+2]=X[3*p+2];}
  const asg=new Int32Array(n),S=new Float64Array(K*3),cnt=new Float64Array(K);
  for(let it=0;it<8;it++){S.fill(0);cnt.fill(0);
    for(let j=0;j<n;j++){let bk=0,bd=Infinity;for(let k=0;k<K;k++){const a=X[3*j]-C[3*k],b=X[3*j+1]-C[3*k+1],c=X[3*j+2]-C[3*k+2],d=a*a+b*b+c*c;if(d<bd){bd=d;bk=k;}}
      asg[j]=bk;cnt[bk]++;S[3*bk]+=X[3*j];S[3*bk+1]+=X[3*j+1];S[3*bk+2]+=X[3*j+2];}
    for(let k=0;k<K;k++)if(cnt[k]){C[3*k]=S[3*k]/cnt[k];C[3*k+1]=S[3*k+1]/cnt[k];C[3*k+2]=S[3*k+2]/cnt[k];}}
  const V=new Float64Array(K*3);
  for(let j=0;j<n;j++){const k=asg[j];for(let d=0;d<3;d++){const e=X[3*j+d]-C[3*k+d];V[3*k+d]+=e*e;}}
  const iv=new Float32Array(K*3),ln=new Float32Array(K);
  for(let k=0;k<K;k++){const c=Math.max(cnt[k],1),w=Math.max(cnt[k],0.5)/n;let s=Math.log(w);
    for(let d=0;d<3;d++){const v=Math.max(V[3*k+d]/c,6);iv[3*k+d]=1/v;s-=0.5*Math.log(2*Math.PI*v);}ln[k]=s;}
  return{K,mu:C,iv,ln};
}
function gmmEval(g,lab,out){
  const{L,A,B}=lab,{K,mu,iv,ln}=g,t=new Float64Array(K);
  for(let i=0;i<out.length;i++){let m=-Infinity;
    for(let k=0;k<K;k++){const a=L[i]-mu[3*k],b=A[i]-mu[3*k+1],c=B[i]-mu[3*k+2];
      const v=ln[k]-0.5*(a*a*iv[3*k]+b*b*iv[3*k+1]+c*c*iv[3*k+2]);t[k]=v;if(v>m)m=v;}
    let s=0;for(let k=0;k<K;k++)s+=Math.exp(t[k]-m);out[i]=m+Math.log(s);}
}
function scoreAuto(src,strokes,set){
  const{W,H,N,lab}=src,border=borderMask(W,H),rnd=rng(1234);
  let gb=fitGMM(lab,pickIdx(N,i=>border[i]||strokes[i]===2,4000),5,rnd);
  const lb=new Float32Array(N),lf=new Float32Array(N);gmmEval(gb,lab,lb);
  for(let i=0;i<N;i++)if(lb[i]<-80)lb[i]=-80;
  const thr=otsu(lb).thr,label=new Uint8Array(N);
  for(let i=0;i<N;i++)label[i]=strokes[i]===1?1:(border[i]||strokes[i]===2)?0:(lb[i]<thr?1:0);
  let S=new Float32Array(N);
  for(let it=0;it<5;it++){
    const fi=pickIdx(N,i=>label[i]===1,4000);if(fi.length<30)break;
    const gf=fitGMM(lab,fi,5,rnd);gb=fitGMM(lab,pickIdx(N,i=>label[i]===0,5000),6,rnd);
    gmmEval(gf,lab,lf);gmmEval(gb,lab,lb);
    for(let i=0;i<N;i++){let d=lf[i]-lb[i];S[i]=d>40?40:d<-40?-40:d;}
    S=boxBlur(S,W,H,1);
    for(let i=0;i<N;i++)label[i]=strokes[i]===1?1:(border[i]||strokes[i]===2)?0:(S[i]>0?1:0);
  }
  for(let i=0;i<N;i++)S[i]=S[i]/3-set.sens/10;
  return S;
}
function fromThreshold(v,set){
  const o=otsu(v),range=o.hi-o.lo,thr=o.thr+set.sens/50*0.25*range,soft=Math.max(range*0.04,1e-6),S=new Float32Array(v.length);
  for(let i=0;i<v.length;i++)S[i]=(v[i]-thr)/soft;return S;
}
function keyColor(src){
  const{N,lab,data}=src,b=borderMask(src.W,src.H),idx=pickIdx(N,i=>b[i]===1,20000);
  const med=arr=>{const a=Float32Array.from(idx,i=>arr[i]).sort();return a[a.length>>1];};
  const rgb=[0,1,2].map(c=>{const a=Float32Array.from(idx,i=>data[4*i+c]).sort();return a[a.length>>1];});
  return{L:med(lab.L),A:med(lab.A),B:med(lab.B),dom:rgb.indexOf(Math.max(...rgb)),rgb};
}
function scoreDark(src,set){const{L,A,B}=src.lab,v=new Float32Array(src.N);
  for(let i=0;i<src.N;i++)v[i]=L[i]+0.9*Math.sqrt(A[i]*A[i]+B[i]*B[i]);
  return fromThreshold(boxBlur(v,src.W,src.H,1),set);}
function scoreKey(src,set){
  const k=keyColor(src);src.key=k;const{L,A,B}=src.lab,wL=1-0.92*set.shadow/100,v=new Float32Array(src.N);
  for(let i=0;i<src.N;i++){const a=A[i]-k.A,b=B[i]-k.B,l=(L[i]-k.L)*wL;v[i]=Math.sqrt(a*a+b*b+l*l);}
  return fromThreshold(boxBlur(v,src.W,src.H,1),set);
}
function scorePlate(src,set){
  const{L,A,B}=src.lab,P=src.plate,wL=1-0.92*set.shadow/100,v=new Float32Array(src.N);
  for(let i=0;i<src.N;i++){const a=A[i]-P.A[i],b=B[i]-P.B[i],l=(L[i]-P.L[i])*wL;v[i]=Math.sqrt(a*a+b*b+l*l);}
  return fromThreshold(boxBlur(v,src.W,src.H,1),set);
}
/* Restore enclosed holes the model believed were object (dark eyes, screws) that edge snapping pulled out;
   keep holes the model saw as background (real openings like gear holes or a coiled cord's gaps). */
function restoreHoles(al,P0,strokes,W,H){
  const N=W*H,T=0.9,seen=new Uint8Array(N),q=new Int32Array(N);let h=0,t=0;   // regions below T not reachable from outside = enclosed patches
  const push=i=>{if(!seen[i]&&al[i]<T){seen[i]=1;q[t++]=i;}};
  for(let x=0;x<W;x++){push(x);push((H-1)*W+x);}for(let y=0;y<H;y++){push(y*W);push(y*W+W-1);}
  for(let i=0;i<N;i++)if(strokes[i]===2)push(i);
  while(h<t){const i=q[h++],x=i%W;if(x>0)push(i-1);if(x<W-1)push(i+1);if(i>=W)push(i-W);if(i<N-W)push(i+W);}
  let obj=0;for(let i=0;i<N;i++)if(al[i]>=0.5)obj++;
  const lab=new Int32Array(N);let n=0;
  for(let s0=0;s0<N;s0++){if(seen[s0]||al[s0]>=T||lab[s0])continue;n++;let hh=0,tt=0,sum=0;q[tt++]=s0;lab[s0]=n;
    while(hh<tt){const i=q[hh++],x=i%W;sum+=P0[i];
      for(const j of[x>0?i-1:-1,x<W-1?i+1:-1,i>=W?i-W:-1,i<N-W?i+W:-1])if(j>=0&&!lab[j]&&!seen[j]&&al[j]<T){lab[j]=n;q[tt++]=j;}}
    const area=tt,mean=sum/area;
    if(mean>0.4||(area<0.0015*obj&&mean>0.15))for(let k=0;k<tt;k++)al[q[k]]=1;}
}
function fillHoles(al,strokes,W,H){
  const N=W*H,seen=new Uint8Array(N),q=new Int32Array(N);let h=0,t=0;
  const push=i=>{if(!seen[i]&&al[i]<0.5){seen[i]=1;q[t++]=i;}};
  for(let x=0;x<W;x++){push(x);push((H-1)*W+x);}for(let y=0;y<H;y++){push(y*W);push(y*W+W-1);}
  for(let i=0;i<N;i++)if(strokes[i]===2)push(i);
  while(h<t){const i=q[h++],x=i%W;if(x>0)push(i-1);if(x<W-1)push(i+1);if(i>=W)push(i-W);if(i<N-W)push(i+W);}
  for(let i=0;i<N;i++)if(al[i]<0.5&&!seen[i])al[i]=1;
}
function removeStray(al,W,H,frac,strokes){
  const N=W*H,lab=new Int32Array(N),q=new Int32Array(N),sizes=[0];let n=0;
  for(let s=0;s<N;s++){if(al[s]<0.5||lab[s])continue;n++;let h=0,t=0;q[t++]=s;lab[s]=n;
    while(h<t){const i=q[h++],x=i%W;
      if(x>0&&!lab[i-1]&&al[i-1]>=0.5){lab[i-1]=n;q[t++]=i-1;}
      if(x<W-1&&!lab[i+1]&&al[i+1]>=0.5){lab[i+1]=n;q[t++]=i+1;}
      if(i>=W&&!lab[i-W]&&al[i-W]>=0.5){lab[i-W]=n;q[t++]=i-W;}
      if(i<N-W&&!lab[i+W]&&al[i+W]>=0.5){lab[i+W]=n;q[t++]=i+W;}}
    sizes.push(t);}
  if(!n)return;const big=Math.max(...sizes),keep=sizes.map(s=>s>=big*frac);
  if(strokes)for(let i=0;i<N;i++)if(strokes[i]===1&&lab[i])keep[lab[i]]=true;
  const K=new Float32Array(N);for(let i=0;i<N;i++)K[i]=lab[i]&&keep[lab[i]]?1:0;
  const D=boxBlur(K,W,H,3);for(let i=0;i<N;i++)al[i]*=Math.min(1,D[i]*4);
}
function minFilter(a,W,H,r){
  const t=new Float32Array(W*H),o=new Float32Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){let m=1;for(let k=-r;k<=r;k++){const xx=x+k<0?0:x+k>=W?W-1:x+k,v=a[y*W+xx];if(v<m)m=v;}t[y*W+x]=m;}
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){let m=1;for(let k=-r;k<=r;k++){const yy=y+k<0?0:y+k>=H?H-1:y+k,v=t[yy*W+x];if(v<m)m=v;}o[y*W+x]=m;}
  return o;
}
/* Smart brush: strokes are hints. Each mark learns the colors it was painted over, spreads along an
   edge-weighted (geodesic) distance through similar colors, and drops brushed pixels that look like the other side. */
function labGradient(src){
  if(src._grad)return src._grad;const{W,H,N,lab:{L,A,B}}=src,g=new Float32Array(N);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x,xl=x>0?i-1:i,xr=x<W-1?i+1:i,yu=y>0?i-W:i,yd=y<H-1?i+W:i;
    const dl=L[xr]-L[xl],da=A[xr]-A[xl],db=B[xr]-B[xl],el=L[yd]-L[yu],ea=A[yd]-A[yu],eb=B[yd]-B[yu];
    g[i]=Math.sqrt(dl*dl+da*da+db*db+el*el+ea*ea+eb*eb)/2;}
  const smp=[];for(let i=0;i<N;i+=7)smp.push(g[i]);smp.sort((a,b)=>a-b);const p95=Math.max(1,smp[Math.floor(smp.length*0.95)]);
  const c=new Float32Array(N);for(let i=0;i<N;i++){const v=Math.min(3,g[i]/p95);c[i]=1+30*v*v;}
  return src._grad=c;
}
function geodesic(cost,W,H,seed,maxD){
  const N=W*H,D=new Float32Array(N).fill(1e9),R2=Math.SQRT2;for(let i=0;i<N;i++)if(seed[i])D[i]=0;
  for(let it=0;it<3;it++){
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;let d=D[i];const c=cost[i];
      if(x>0){const v=D[i-1]+(c+cost[i-1])*0.5;if(v<d)d=v;}
      if(y>0){const v=D[i-W]+(c+cost[i-W])*0.5;if(v<d)d=v;
        if(x>0){const u=D[i-W-1]+(c+cost[i-W-1])*0.5*R2;if(u<d)d=u;}
        if(x<W-1){const u=D[i-W+1]+(c+cost[i-W+1])*0.5*R2;if(u<d)d=u;}}
      D[i]=d;}
    for(let y=H-1;y>=0;y--)for(let x=W-1;x>=0;x--){const i=y*W+x;let d=D[i];const c=cost[i];
      if(x<W-1){const v=D[i+1]+(c+cost[i+1])*0.5;if(v<d)d=v;}
      if(y<H-1){const v=D[i+W]+(c+cost[i+W])*0.5;if(v<d)d=v;
        if(x<W-1){const u=D[i+W+1]+(c+cost[i+W+1])*0.5*R2;if(u<d)d=u;}
        if(x>0){const u=D[i+W-1]+(c+cost[i+W-1])*0.5*R2;if(u<d)d=u;}}
      D[i]=d;}}
  for(let i=0;i<N;i++)if(D[i]>maxD)D[i]=1e9;return D;
}
function smartMarks(src,strokes,P0){
  const{W,H,N,lab}=src,cost=labGradient(src),out=new Uint8Array(N),best=new Float32Array(N).fill(-1e9),rnd=rng(77),maxD=0.08*Math.max(W,H);
  const exact=Lb=>{   // no color difference to follow: snap the stroke to nearby edges (grow from its core by edge-weighted distance)
    const ins=new Float32Array(N);for(let i=0;i<N;i++)ins[i]=strokes[i]===Lb?0:1;
    const dIn=geodesic(new Float32Array(N).fill(1),W,H,ins,1e8);let r=0;for(let i=0;i<N;i++)if(strokes[i]===Lb&&dIn[i]>r)r=dIn[i];
    const core=new Uint8Array(N);for(let i=0;i<N;i++)core[i]=strokes[i]===Lb&&dIn[i]>=0.45*r?1:0;
    const D=geodesic(cost,W,H,core,1.15*r);
    for(let i=0;i<N;i++)if(D[i]<1e8&&best[i]<1e8){out[i]=Lb;best[i]=1e9;}};
  const ll=(g,L,A,B)=>{let m=-Infinity;const t=[];for(let k=0;k<g.K;k++){const a=L-g.mu[3*k],b=A-g.mu[3*k+1],c=B-g.mu[3*k+2],v=g.ln[k]-0.5*(a*a*g.iv[3*k]+b*b*g.iv[3*k+1]+c*c*g.iv[3*k+2]);t.push(v);if(v>m)m=v;}
    let s=0;for(const v of t)s+=Math.exp(v-m);return m+Math.log(s);};
  for(const Lb of[1,2]){
    let x0=W,y0=H,x1=-1,y1=-1,n=0;
    for(let i=0;i<N;i++)if(strokes[i]===Lb){n++;const x=i%W,y=(i/W)|0;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
    if(n<4)continue;
    const m=Math.ceil(maxD);x0=Math.max(0,x0-m);y0=Math.max(0,y0-m);x1=Math.min(W-1,x1+m);y1=Math.min(H-1,y1+m);
    const bw=x1-x0+1,bh=y1-y0+1,inBox=i=>{const x=i%W,y=(i/W)|0;return x>=x0&&x<=x1&&y>=y0&&y<=y1;};
    const other=Lb===1?(i=>P0[i]<0.35):(i=>P0[i]>0.65);
    // sample the other side only across edges / away from the stroke, so a missed part connected to the stroke isn't counted as "other"
    const c0=new Float32Array(bw*bh),s0=new Uint8Array(bw*bh);
    for(let y=0;y<bh;y++)for(let x=0;x<bw;x++){const i=(y+y0)*W+x+x0,j=y*bw+x;c0[j]=cost[i];s0[j]=strokes[i]===Lb?1:0;}
    const D0=geodesic(c0,bw,bh,s0,1e8),far=i=>{const x=i%W-x0,y=((i/W)|0)-y0;return D0[y*bw+x]>0.4*maxD;};
    let opp=pickIdx(N,i=>strokes[i]===3-Lb||(strokes[i]!==Lb&&inBox(i)&&other(i)&&far(i)),5000);
    if(opp.length<40)opp=pickIdx(N,i=>strokes[i]!==Lb&&other(i),5000);
    if(opp.length<40){exact(Lb);continue;}
    const gL=fitGMM(lab,pickIdx(N,i=>strokes[i]===Lb,3000),4,rnd),gO=fitGMM(lab,opp,5,rnd);
    // drop painted colors that are already typical of the other side (brush spilling over an edge)
    const ol=Array.from(opp,i=>ll(gO,lab.L[i],lab.A[i],lab.B[i])).sort((a,b)=>a-b),tau=ol[Math.floor(ol.length*0.25)];
    let keepW=0;for(let k=0;k<gL.K;k++){if(ll(gO,gL.mu[3*k],gL.mu[3*k+1],gL.mu[3*k+2])>tau)gL.ln[k]=-Infinity;else keepW+=Math.exp(gL.ln[k]);}
    if(keepW<=0){exact(Lb);continue;}   // painted colors match the other side: nothing to follow, use the exact pixels
    const sub={L:new Float32Array(bw*bh),A:new Float32Array(bw*bh),B:new Float32Array(bw*bh)},bc=new Float32Array(bw*bh),seed=new Uint8Array(bw*bh),llr=new Float32Array(bw*bh),bO=new Float32Array(bw*bh);
    for(let y=0;y<bh;y++)for(let x=0;x<bw;x++){const i=(y+y0)*W+x+x0,j=y*bw+x;sub.L[j]=lab.L[i];sub.A[j]=lab.A[i];sub.B[j]=lab.B[i];}
    gmmEval(gL,sub,llr);gmmEval(gO,sub,bO);
    let pos=0;
    for(let y=0;y<bh;y++)for(let x=0;x<bw;x++){const j=y*bw+x,i=(y+y0)*W+x+x0;llr[j]-=bO[j];
      bc[j]=llr[j]>0?cost[i]:1e7;if(strokes[i]===Lb&&llr[j]>0){seed[j]=1;pos++;}}
    if(pos<0.15*n){exact(Lb);continue;}
    const D=geodesic(bc,bw,bh,seed,maxD),hit=new Float32Array(bw*bh);
    for(let j=0;j<bw*bh;j++){const i=((j/bw)|0)+y0;const ii=i*W+(j%bw)+x0;hit[j]=D[j]<1e8&&(llr[j]>1||(strokes[ii]===Lb&&llr[j]>0))?1:0;}
    const sm=boxBlur(hit,bw,bh,1);   // tidy speckle: majority of 3x3
    for(let y=0;y<bh;y++)for(let x=0;x<bw;x++){const j=y*bw+x,i=(y+y0)*W+x+x0;
      if(sm[j]>0.5){const sc=llr[j]-D[j]/maxD*2;if(sc>best[i]){best[i]=sc;out[i]=Lb;}}}
  }
  return out;
}
function computeAlpha(src,strokes,set){
  const{W,H,N}=src,k=Math.max(W,H)/900;let S;
  if(set.method==='dark')S=scoreDark(src,set);
  else if(set.method==='key')S=scoreKey(src,set);
  else if(set.method==='plate'&&src.plate)S=scorePlate(src,set);
  else if(set.method==='model'&&src.prob){S=new Float32Array(N);const o=set.sens/8;
    for(let i=0;i<N;i++){let p=src.prob[i];p=p<1e-4?1e-4:p>0.9999?0.9999:p;S[i]=Math.log(p/(1-p))-o;}}
  else S=scoreAuto(src,strokes,set);
  let any=false;for(let i=0;i<N;i++)if(strokes[i]){any=true;break;}
  if(any&&set.smart!==false){const P0=new Float32Array(N);for(let i=0;i<N;i++)P0[i]=1/(1+Math.exp(-Math.max(-30,Math.min(30,S[i]))));strokes=smartMarks(src,strokes,P0);}
  src.eff=any?strokes:null;
  let P=new Float32Array(N);
  for(let i=0;i<N;i++){let s=strokes[i]===1?12:strokes[i]===2?-12:S[i];if(s>30)s=30;if(s<-30)s=-30;P[i]=1/(1+Math.exp(-s));}
  const P0=P,snap=Math.round(set.snap*k);if(snap>0)P=guidedColor(src,P,snap,2e-3);
  let al=new Float32Array(N);
  for(let i=0;i<N;i++){let a=strokes[i]===1?1:strokes[i]===2?0:(P[i]-0.5)*2.2+0.5;al[i]=a<0?0:a>1?1:a;}
  if(set.fill)fillHoles(al,strokes,W,H);else if(!set.glass)restoreHoles(al,P0,strokes,W,H);
  if(set.stray)removeStray(al,W,H,0.12,strokes);
  src.glass=null;
  if(set.glass){const hull=convexHullMask(al,W,H,Math.max(2,Math.round(4*k)));
    if(hull){const valid=new Float32Array(N);for(let i=0;i<N;i++)valid[i]=al[i]<0.05&&hull[i]<0.5?1:0;
      const bg=rowBackdrop(src.data,W,H,hull,valid,pushPull(src.data,W,H,valid)),rem=new Float32Array(N),floor=noiseFloor(src.data,W,H,hull,valid);
      for(let i=0;i<N;i++)rem[i]=strokes[i]===2?1:0;
      src.glass={hull,bg,rem,floor};glassPass(src.data,al,W,H,hull,bg,rem,150-set.glassAmt,false,floor);}}
  const sh=Math.round(set.shrink*k);if(sh>0)al=minFilter(al,W,H,sh);
  for(let i=0;i<N;i++){if(strokes[i]===1)al[i]=1;else if(strokes[i]===2)al[i]=0;}
  const fe=Math.round(set.feather*k);if(fe>0){al=boxBlur(al,W,H,fe);al=boxBlur(al,W,H,Math.max(1,fe>>1));}
  return al;
}
function bilinear(a,W,H,W2,H2){
  const o=new Float32Array(W2*H2),sx=W/W2,sy=H/H2;
  for(let y=0;y<H2;y++){let fy=(y+0.5)*sy-0.5;if(fy<0)fy=0;const y0=Math.min(H-1,fy|0),y1=Math.min(H-1,y0+1),ty=fy-y0;
    for(let x=0;x<W2;x++){let fx=(x+0.5)*sx-0.5;if(fx<0)fx=0;const x0=Math.min(W-1,fx|0),x1=Math.min(W-1,x0+1),tx=fx-x0;
      o[y*W2+x]=(a[y0*W+x0]*(1-tx)+a[y0*W+x1]*tx)*(1-ty)+(a[y1*W+x0]*(1-tx)+a[y1*W+x1]*tx)*ty;}}
  return o;
}
/* Glass / see-through parts: convex outline + estimated backdrop behind the object + unmixing */
function convexHullMask(al,W,H,r){
  const pts=[];for(let y=0;y<H;y++){let l=-1,rr=-1;for(let x=0;x<W;x++)if(al[y*W+x]>=0.5){if(l<0)l=x;rr=x;}if(l>=0){pts.push([l,y]);if(rr!==l)pts.push([rr,y]);}}
  if(pts.length<3)return null;pts.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]),lo=[],up=[];
  for(const q of pts){while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],q)<=0)lo.pop();lo.push(q);}
  for(let i=pts.length-1;i>=0;i--){const q=pts[i];while(up.length>=2&&cr(up[up.length-2],up[up.length-1],q)<=0)up.pop();up.push(q);}
  const hull=lo.slice(0,-1).concat(up.slice(0,-1)),m=new Float32Array(W*H);
  for(let y=0;y<H;y++){let x0=Infinity,x1=-Infinity;
    for(let i=0;i<hull.length;i++){const a=hull[i],b=hull[(i+1)%hull.length];
      if((a[1]<=y&&b[1]>=y)||(b[1]<=y&&a[1]>=y)){if(a[1]===b[1]){x0=Math.min(x0,a[0],b[0]);x1=Math.max(x1,a[0],b[0]);}
        else{const x=a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]);x0=Math.min(x0,x);x1=Math.max(x1,x);}}}
    if(x0<=x1)for(let x=Math.max(0,Math.floor(x0));x<=Math.min(W-1,Math.ceil(x1));x++)m[y*W+x]=1;}
  if(r>0){const b=boxBlur(m,W,H,r);for(let i=0;i<m.length;i++)m[i]=b[i]>0.001?1:0;}
  return m;
}
function pushPull(d,W,H,valid){
  const lv=[];let w=W,h=H,c=new Float32Array(3*W*H),wt=new Float32Array(W*H);
  for(let i=0;i<W*H;i++){const v=valid[i];wt[i]=v;c[3*i]=d[4*i]*v;c[3*i+1]=d[4*i+1]*v;c[3*i+2]=d[4*i+2]*v;}
  lv.push({w,h,c,wt});
  while(w>2&&h>2){const w2=Math.ceil(w/2),h2=Math.ceil(h/2),c2=new Float32Array(3*w2*h2),t2=new Float32Array(w2*h2);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,o=(y>>1)*w2+(x>>1);t2[o]+=wt[i];c2[3*o]+=c[3*i];c2[3*o+1]+=c[3*i+1];c2[3*o+2]+=c[3*i+2];}
    w=w2;h=h2;c=c2;wt=t2;lv.push({w,h,c,wt});}
  let top=lv[lv.length-1],tot=[0,0,0],tw=0;for(let i=0;i<top.w*top.h;i++){tw+=top.wt[i];for(let k=0;k<3;k++)tot[k]+=top.c[3*i+k];}
  let est=new Float32Array(3*top.w*top.h);for(let i=0;i<top.w*top.h;i++)for(let k=0;k<3;k++)est[3*i+k]=top.wt[i]>0?top.c[3*i+k]/top.wt[i]:(tw?tot[k]/tw:0);
  for(let l=lv.length-2;l>=0;l--){const L=lv[l],U=lv[l+1],e=new Float32Array(3*L.w*L.h);
    for(let y=0;y<L.h;y++){let fy=(y+0.5)/2-0.5;if(fy<0)fy=0;const y0=Math.min(U.h-1,fy|0),y1=Math.min(U.h-1,y0+1),ty=fy-y0;
      for(let x=0;x<L.w;x++){let fx=(x+0.5)/2-0.5;if(fx<0)fx=0;const x0=Math.min(U.w-1,fx|0),x1=Math.min(U.w-1,x0+1),tx=fx-x0,i=y*L.w+x,f=Math.min(1,L.wt[i]);
        for(let k=0;k<3;k++){const cv=(est[3*(y0*U.w+x0)+k]*(1-tx)+est[3*(y0*U.w+x1)+k]*tx)*(1-ty)+(est[3*(y1*U.w+x0)+k]*(1-tx)+est[3*(y1*U.w+x1)+k]*tx)*ty;
          e[3*i+k]=L.wt[i]>0?(L.c[3*i+k]/L.wt[i])*f+cv*(1-f):cv;}}}
    est=e;}
  const R=new Float32Array(W*H),G=new Float32Array(W*H),B=new Float32Array(W*H);for(let i=0;i<W*H;i++){R[i]=est[3*i];G[i]=est[3*i+1];B[i]=est[3*i+2];}
  return[R,G,B];
}
function rowBackdrop(d,W,H,hull,valid,pp){
  const R=Float32Array.from(pp[0]),G=Float32Array.from(pp[1]),B=Float32Array.from(pp[2]),win=10;
  const side=(y,x,dir)=>{let n=0,r=0,g=0,b=0;for(;x>=0&&x<W&&n<win;x+=dir){const i=y*W+x;if(valid[i]){r+=d[4*i];g+=d[4*i+1];b+=d[4*i+2];n++;}}return n?[r/n,g/n,b/n]:null;};
  for(let y=0;y<H;y++){let x0=-1,x1=-1;for(let x=0;x<W;x++)if(hull[y*W+x]>=0.5){if(x0<0)x0=x;x1=x;}
    if(x0<0)continue;const L=side(y,x0-1,-1),Rt=side(y,x1+1,1);if(!L||!Rt)continue;
    for(let x=x0;x<=x1;x++){const t=x1>x0?(x-x0)/(x1-x0):0.5,i=y*W+x;R[i]=L[0]*(1-t)+Rt[0]*t;G[i]=L[1]*(1-t)+Rt[1]*t;B[i]=L[2]*(1-t)+Rt[2]*t;}}
  const out=[R,G,B].map(ch=>{const b=boxBlur(ch,W,H,3);for(let i=0;i<W*H;i++)if(hull[i]<0.5)b[i]=ch[i];return b;});
  return out;
}
function noiseFloor(d,W,H,hull,valid){
  const N=W*H,band=boxBlur(hull,W,H,Math.max(4,Math.round(Math.max(W,H)*0.05))),sm=[0,1,2].map(c=>{const a=new Float32Array(N);for(let i=0;i<N;i++)a[i]=d[4*i+c]*valid[i];return boxBlur(a,W,H,4);}),vw=boxBlur(valid,W,H,4),res=[];
  for(let i=0;i<N;i+=2){if(!valid[i]||band[i]<0.001||hull[i]>=0.5||vw[i]<0.5)continue;let s=0;for(let c=0;c<3;c++){const e=d[4*i+c]-sm[c][i]/vw[i];s+=e*e;}res.push(Math.sqrt(s));}
  if(res.length<50)return 12;res.sort((a,b)=>a-b);return Math.max(8,res[Math.floor(res.length*0.97)]*1.15);
}
function glassPass(d,a,W,H,hull,bg,remove,T,unmix,floor){
  const N=W*H,skip=new Uint8Array(N),[bR,bG,bB]=bg;let dist=new Float32Array(N);
  for(let i=0,j=0;i<N;i++,j+=4){if(hull[i]<0.5)continue;const dr=d[j]-bR[i],dg=d[j+1]-bG[i],db=d[j+2]-bB[i];dist[i]=Math.sqrt(dr*dr+dg*dg+db*db);}
  const sm=boxBlur(dist,W,H,1);for(let i=0;i<N;i++)dist[i]=Math.min(dist[i],sm[i]*1.6);
  for(let i=0,j=0;i<N;i++,j+=4){if(hull[i]<0.5||(remove&&remove[i]>0.5))continue;
    let ga=(dist[i]-floor)/T;ga=ga<0?0:ga>1?1:ga*Math.sqrt(ga);
    if(ga<=a[i])continue;a[i]=ga;
    if(unmix&&ga<0.97&&ga>0.003){const k=1-ga;for(let c=0;c<3;c++){const bv=c===0?bR[i]:c===1?bG[i]:bB[i];let f=(d[j+c]-k*bv)/ga;d[j+c]=f<0?0:f>255?255:f;}}
    skip[i]=1;}
  return skip;
}
/* Fine-detail matting in a band around the outline: per pixel, local foreground color F (from nearby solid object)
   and background color B (from nearby backdrop); alpha = projection of the pixel's color onto the F-B line,
   trusted in proportion to how different F and B are. Strand colors are then unmixed from B. */
function fineMatte(d,a,W,H,r,strength){
  const N=W*H,edge=new Float32Array(N);for(let i=0;i<N;i++)edge[i]=a[i]>0.03&&a[i]<0.97?1:0;
  const band=boxBlur(boxBlur(edge,W,H,r),W,H,r);
  const fg=new Float32Array(N),bg=new Float32Array(N),ch=[0,1,2].map(()=>[new Float32Array(N),new Float32Array(N)]);
  for(let i=0,j=0;i<N;i++,j+=4){const f=a[i]>0.97?1:0,b=a[i]<0.03?1:0;fg[i]=f;bg[i]=b;for(let c=0;c<3;c++){ch[c][0][i]=d[j+c]*f;ch[c][1][i]=d[j+c]*b;}}
  const rr=Math.max(2,Math.round(r*1.5)),bl=x=>boxBlur(boxBlur(x,W,H,rr),W,H,rr),FW=bl(fg),BW=bl(bg),FC=ch.map(c=>bl(c[0])),BC=ch.map(c=>bl(c[1]));
  // how textured the backdrop is near each pixel: a busy backdrop makes the local color estimate unreliable
  const sq=new Float32Array(N);for(let i=0,j=0;i<N;i++,j+=4)sq[i]=bg[i]*(d[j]*d[j]+d[j+1]*d[j+1]+d[j+2]*d[j+2]);const BQ=bl(sq);
  // pass 1: projected alpha and its confidence for every band pixel
  const AL=new Float32Array(N),CF=new Float32Array(N),TX=new Float32Array(N),Fs=new Float32Array(3*N),Bs=new Float32Array(3*N);
  for(let i=0,j=0;i<N;i++,j+=4){AL[i]=a[i];if(band[i]<0.001||FW[i]<0.02||BW[i]<0.02)continue;
    const F=[0,1,2].map(c=>FC[c][i]/FW[i]),B=[0,1,2].map(c=>BC[c][i]/BW[i]),D=[F[0]-B[0],F[1]-B[1],F[2]-B[2]],dd=D[0]*D[0]+D[1]*D[1]+D[2]*D[2];
    for(let c=0;c<3;c++){Fs[3*i+c]=F[c];Bs[3*i+c]=B[c];}
    if(dd<300)continue;
    let al=((d[j]-B[0])*D[0]+(d[j+1]-B[1])*D[1]+(d[j+2]-B[2])*D[2])/dd;AL[i]=al<0?0:al>1?1:al;
    const bvar=Math.max(0,BQ[i]/BW[i]-(B[0]*B[0]+B[1]*B[1]+B[2]*B[2]));
    CF[i]=Math.min(1,band[i]*3)*dd/(dd+2500)*strength;TX[i]=Math.exp(-bvar/350);}
  const ALs=boxBlur(AL,W,H,1),skip=new Uint8Array(N);   // light smoothing so texture noise doesn't speckle
  // pass 2: blend; growing coverage outward needs a confident strand (backdrop texture gives faint values),
  // removing backdrop that the coarse mask kept is always allowed
  for(let i=0,j=0;i<N;i++,j+=4){if(!CF[i])continue;
    const al=0.5*AL[i]+0.5*ALs[i];if(al>a[i]&&al<0.35)continue;
    const na=a[i]+(al-a[i])*CF[i]*(al>a[i]?TX[i]:1);   /* grow outward only over a smooth backdrop */a[i]=na<0.02?0:na>1?1:na;
    const F=[Fs[3*i],Fs[3*i+1],Fs[3*i+2]],B=[Bs[3*i],Bs[3*i+1],Bs[3*i+2]];
    if(a[i]>0.02&&a[i]<0.98){for(let c=0;c<3;c++){const u=(d[j+c]-(1-a[i])*B[c])/a[i];d[j+c]=Math.max(0,Math.min(255,0.5*u+0.5*F[c]));}skip[i]=1;}}
  return skip;
}

/* Edge color decontamination: semi-transparent edge pixels take the color of nearby solid object pixels */
function cleanEdges(d,a,W,H,r,skip){
  const N=W*H,m=new Float32Array(N),cr=new Float32Array(N),cg=new Float32Array(N),cb=new Float32Array(N);
  for(let i=0,j=0;i<N;i++,j+=4){const s=a[i]>0.97?1:0;m[i]=s;cr[i]=d[j]*s;cg[i]=d[j+1]*s;cb[i]=d[j+2]*s;}
  const bl=x=>boxBlur(boxBlur(x,W,H,r),W,H,r),M=bl(m),Rr=bl(cr),Gg=bl(cg),Bb=bl(cb);
  for(let i=0,j=0;i<N;i++,j+=4){const av=a[i];if(av>=0.97||av<0.004||M[i]<0.002||(skip&&skip[i]))continue;
    const w=av*av,k=(1-w)/M[i];d[j]=d[j]*w+Rr[i]*k;d[j+1]=d[j+1]*w+Gg[i]*k;d[j+2]=d[j+2]*w+Bb[i]*k;}
}
function buildObject(src,alpha,hi,set){
  let img=src.proc,W2=src.W,H2=src.H,a=alpha;
  if(hi&&src.full&&src.full.width>src.W){
    img=src.full;W2=img.width;H2=img.height;a=bilinear(alpha,src.W,src.H,W2,H2);
  }
  const c=mk(W2,H2),x=c.getContext('2d');x.drawImage(img,0,0);
  const id=x.getImageData(0,0,W2,H2),d=id.data,N=W2*H2;
  if(a!==alpha){
    const gray=new Float32Array(N);for(let i=0,j=0;i<N;i++,j+=4)gray[i]=(0.299*d[j]+0.587*d[j+1]+0.114*d[j+2])/255;
    const r=Math.max(2,Math.round(W2/src.W*1.5)),q=guidedGray(gray,a,W2,H2,r,1e-3);
    for(let i=0;i<N;i++){const lowEdge=a[i]<0.02||a[i]>0.98;let v=lowEdge?a[i]:(q[i]-0.5)*1.1+0.5;a[i]=v<0?0:v>1?1:v;}
  }
  let skip=null;
  if(set.glass&&src.glass){let{hull,bg,rem}=src.glass;
    if(W2!==src.W){hull=bilinear(hull,src.W,src.H,W2,H2);bg=bg.map(ch=>bilinear(ch,src.W,src.H,W2,H2));rem=bilinear(rem,src.W,src.H,W2,H2);}
    if(a===alpha)a=Float32Array.from(alpha);
    skip=glassPass(d,a,W2,H2,hull,bg,rem,150-set.glassAmt,true,src.glass.floor);}
  if(set.fine){const sk=fineMatte(d,a,W2,H2,Math.max(2,Math.round(0.008*Math.max(W2,H2))),1);if(skip){for(let i=0;i<sk.length;i++)skip[i]=skip[i]||sk[i];}else skip=sk;}
  if(set.clean)cleanEdges(d,a,W2,H2,Math.max(3,Math.round(6*W2/1000)),skip);
  const ds=set.method==='key'&&set.despill&&src.key?src.key.dom:-1;
  let x0=W2,y0=H2,x1=-1,y1=-1;
  for(let y=0,i=0;y<H2;y++)for(let xx=0;xx<W2;xx++,i++){const j=4*i,av=a[i];
    if(ds>=0){const o1=(ds+1)%3,o2=(ds+2)%3,lim=Math.max(d[j+o1],d[j+o2]);if(d[j+ds]>lim)d[j+ds]=lim;}
    d[j+3]=Math.round(av*255);if(av>0.05){if(xx<x0)x0=xx;if(xx>x1)x1=xx;if(y<y0)y0=y;if(y>y1)y1=y;}}
  x.putImageData(id,0,0);
  const empty=x1<0;if(empty){x0=0;y0=0;x1=W2-1;y1=H2-1;}
  return{canvas:c,bbox:{x0,y0,x1,y1},empty};
}
/* ---------- Smart lighting: 2.5D relighting from an estimated surface ---------- */
/* Height field: the silhouette inflated from its distance transform (round profile, smoothed),
   plus fine relief from the photo's own luminance detail. Normals come from its gradient. */
function objectGeometry(d,w,h,round){round=round==null?0.35:round;
  const N=w*h,a=new Float32Array(N);for(let i=0;i<N;i++)a[i]=d[4*i+3]/255;
  const g=Math.min(1,480/Math.max(w,h)),ws=Math.max(2,Math.round(w*g)),hs=Math.max(2,Math.round(h*g));
  const out=new Uint8Array(ws*hs);for(let y=0;y<hs;y++)for(let x=0;x<ws;x++){const sx=Math.min(w-1,Math.floor((x+0.5)/g)),sy=Math.min(h-1,Math.floor((y+0.5)/g));out[y*ws+x]=a[sy*w+sx]<0.5?1:0;}
  for(let x=0;x<ws;x++){out[x]=1;out[(hs-1)*ws+x]=1;}for(let y=0;y<hs;y++){out[y*ws]=1;out[y*ws+ws-1]=1;}
  const dt=geodesic(new Float32Array(ws*hs).fill(1),ws,hs,out,1e8);let dmax=1;for(let i=0;i<ws*hs;i++)if(!out[i]&&dt[i]>dmax)dmax=dt[i];
  const bev=Math.max(2,dmax*(0.12+0.88*round));   // rounded slab: curved within 'bev' of the outline, flat inside (round=1: full dome)
  let hsm=new Float32Array(ws*hs);for(let i=0;i<ws*hs;i++){if(out[i])continue;const u=Math.min(1,dt[i]/bev);hsm[i]=Math.sqrt(Math.max(0,1-(1-u)*(1-u)))*(bev/dmax);}
  const rb=Math.max(1,Math.round(0.02*Math.max(ws,hs)));hsm=boxBlur(boxBlur(hsm,ws,hs,rb),ws,hs,rb);
  const H=bilinear(hsm,ws,hs,w,h),Y=new Float32Array(N);for(let i=0,j=0;i<N;i++,j+=4)Y[i]=(0.299*d[j]+0.587*d[j+1]+0.114*d[j+2])/255;
  const rd=Math.max(2,Math.round(0.008*Math.max(w,h))),Yb=boxBlur(boxBlur(Y,w,h,rd),w,h,rd),Ys=boxBlur(Y,w,h,Math.max(1,Math.round(rd/3))),hp=new Float32Array(N);for(let i=0;i<N;i++)hp[i]=(Ys[i]-Yb[i])*a[i];
  const rao=Math.max(2,Math.round(0.03*Math.max(w,h))),Hb=boxBlur(boxBlur(H,w,h,rao),w,h,rao);
  const nx=new Float32Array(N),ny=new Float32Array(N),nz=new Float32Array(N),ao=new Float32Array(N),kb=dmax/g*1.1,kd=0.7;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,xl=x>0?i-1:i,xr=x<w-1?i+1:i,yu=y>0?i-w:i,yd=y<h-1?i+w:i;
    const gx=(H[xr]-H[xl])*0.5*kb+(hp[xr]-hp[xl])*0.5*kd*Math.max(w,h)/100,gy=(H[yd]-H[yu])*0.5*kb+(hp[yd]-hp[yu])*0.5*kd*Math.max(w,h)/100;
    const l=Math.sqrt(gx*gx+gy*gy+1);nx[i]=-gx/l;ny[i]=-gy/l;nz[i]=1/l;
    ao[i]=Math.max(0,Math.min(1,1-2.2*Math.max(0,Hb[i]-H[i])-1.5*Math.max(0,-hp[i])));}
  return{w,h,a,nx,ny,nz,ao};
}
function lightVec(az,el){const A=az*Math.PI/180,E=el*Math.PI/180;return[Math.cos(E)*Math.cos(A),-Math.cos(E)*Math.sin(A),Math.sin(E)];}
function lightColor(warm){const t=warm/100;return t>=0?[1,1-0.16*t,1-0.33*t]:[1+0.22*t,1+0.12*t,1];}
const LIGHT_PRESETS={
  soft:{lAz:135,lEl:55,lStr:45,lSoft:70,lSpec:10,lRim:0,lWarm:0,lDepth:35},
  top:{lAz:90,lEl:68,lStr:60,lSoft:45,lSpec:18,lRim:0,lWarm:0,lDepth:50},
  side:{lAz:170,lEl:22,lStr:80,lSoft:25,lSpec:18,lRim:0,lWarm:0,lDepth:45},
  dramatic:{lAz:150,lEl:28,lStr:100,lSoft:8,lSpec:32,lRim:30,lWarm:10,lDepth:60},
  rim:{lAz:90,lEl:12,lStr:30,lSoft:40,lSpec:8,lRim:85,lWarm:-15,lDepth:40}};
function shadeObject(d,G,st){
  const N=G.w*G.h,L=lightVec(st.lAz,st.lEl),Hv=(()=>{const x=L[0],y=L[1],z=L[2]+1,l=Math.hypot(x,y,z);return[x/l,y/l,z/l];})();
  const str=st.lStr/100,wrap=0.15+0.85*st.lSoft/100,amb=0.18+0.32*st.lSoft/100,spec=st.lSpec/100,sh=6+90*(1-st.lSoft/100),rim=st.lRim/100,dep=st.lDepth/100,col=lightColor(st.lWarm);
  const S=new Float32Array(N);let sum=0,n=0;
  for(let i=0;i<N;i++){if(G.a[i]<0.02)continue;const nl=G.nx[i]*L[0]+G.ny[i]*L[1]+G.nz[i]*L[2],df=Math.max(0,(nl+wrap)/(1+wrap));
    const s=(amb+(1-amb)*df)*(1-dep+dep*G.ao[i]);S[i]=s;if(G.a[i]>0.5){sum+=s;n++;}}
  const mean=n?sum/n:1;
  for(let i=0,j=0;i<N;i++,j+=4){const av=G.a[i];if(av<0.02)continue;
    const f=1+str*(S[i]/mean-1),nh=Math.max(0,G.nx[i]*Hv[0]+G.ny[i]*Hv[1]+G.nz[i]*Hv[2]),sp=spec*Math.pow(nh,sh)*1.2*str;
    const ed=Math.pow(Math.max(0,1-G.nz[i]),2.2),side=0.35+0.65*Math.max(0,-(G.nx[i]*L[0]+G.ny[i]*L[1])/Math.max(1e-3,Math.hypot(L[0],L[1]))),rm=rim*ed*side*1.4;
    for(let c=0;c<3;c++){const tint=1+str*0.6*(col[c]-1);d[j+c]=Math.max(0,Math.min(255,d[j+c]*f*tint+(sp+rm)*255*col[c]));}}
}
function depthCanvas(obj,round){
  const{canvas:oc,bbox:{x0,y0,x1,y1}}=obj,w=x1-x0+1,h=y1-y0+1,c=mk(w,h),x=c.getContext('2d');x.drawImage(oc,x0,y0,w,h,0,0,w,h);
  const id=x.getImageData(0,0,w,h),G=objectGeometry(id.data,w,h,round);
  for(let i=0;i<w*h;i++){const j=4*i;id.data[j]=(G.nx[i]*0.5+0.5)*255*G.ao[i];id.data[j+1]=(-G.ny[i]*0.5+0.5)*255*G.ao[i];id.data[j+2]=(G.nz[i]*0.5+0.5)*255*G.ao[i];id.data[j+3]=G.a[i]*255;}
  x.putImageData(id,0,0);return c;
}
/* Find a long, approximately straight receding base edge in the raw alpha contour.
   Unlike a chord on the convex hull, this fit tolerates feet, rounded corners and
   small silhouette errors. Three independent slopes distinguish a planar edge
   from the progressively steeper contour of a round object. Require support for
   most of the side so unrelated protrusions (e.g. a cord) do not create a crease. */
function recedingEdge(yb,p0,dir,limit,wObj,h){
  const maxLen=Math.abs(limit-p0[0]),minLen=Math.max(12,Math.ceil(0.16*wObj),Math.ceil(0.65*maxLen));
  if(maxLen<minLen)return null;
  const step=Math.max(1,Math.round(0.015*wObj)),tol=Math.max(2,Math.min(0.014*wObj,0.025*h));
  // Regression in outward distance, using the actual silhouette rather than hull vertices.
  const fit=(a,b)=>{
    let n=0,sx=0,sy=0,sxx=0,sxy=0;
    for(let i=a;i<=b;i++){const y=yb[p0[0]+dir*i];if(y<0)continue;
      n++;sx+=i;sy+=y;sxx+=i*i;sxy+=i*y;}
    const den=n*sxx-sx*sx;if(n<0.9*(b-a+1)||den<=0)return null;
    const slope=(n*sxy-sx*sy)/den;return{slope,intercept:(sy-slope*sx)/n,n};
  };
  for(let len=maxLen;len>=minLen;len=Math.max(minLen,len-step)){
    const f=fit(0,len);
    if(f&&f.slope<=-0.28&&f.slope>=-1.35&&Math.abs(f.intercept-p0[1])<=Math.max(3,0.04*h+1.5)){
      const k=Math.floor(len/3),m=Math.floor(2*len/3),parts=[fit(0,k),fit(k,m),fit(m,len)];
      if(parts.every(Boolean)){
        const slopes=parts.map(p=>p.slope);
        let supported=0;
        for(let i=0;i<=len;i++){const y=yb[p0[0]+dir*i];if(y>=0&&Math.abs(y-f.intercept-f.slope*i)<=tol)supported++;}
        const curved=slopes[0]-slopes[1]>0.08&&slopes[1]-slopes[2]>0.08&&slopes[0]-slopes[2]>0.2;
        if(!curved&&Math.max(...slopes)-Math.min(...slopes)<=0.34+4/len&&Math.max(...slopes)<-0.12&&supported>=0.9*f.n)
          return{...f,len};
      }
    }
    if(len===minLen)break;
  }
  return null;
}
/* Contour floor: shadow and reflection follow the object's visible bottom edge segment by segment
   (e.g. a cord in front, a base corner, a receding base edge), instead of one plane-like edge per side.
   Narrow upward gaps (between feet, under a cord loop) are bridged; steep parts such as a round object's
   sides are not followed, and the floor continues nearly flat there. */
function contourFloor(yb,x0,x1,w,h){
  const n=x1-x0+1,wObj=Math.max(1,x1-x0);if(n<2)return null;
  const f=new Float32Array(n);let prev=-1;
  for(let i=0;i<n;i++){const y=yb[x0+i];if(y>=0){if(prev>=0&&i-prev>1)for(let k=prev+1;k<i;k++)f[k]=f[prev]+(y-f[prev])*(k-prev)/(i-prev);f[i]=y;prev=i;}}
  if(prev<0)return null;
  for(let i=0;i<n&&yb[x0+i]<0;i++)f[i]=f[n-1];   // (edge columns are always opaque, but stay safe)
  const r=Math.max(2,Math.round(0.05*wObj)),run=(a,mx)=>{const o=new Float32Array(n);for(let i=0;i<n;i++){let v=a[i];
    for(let k=Math.max(0,i-r);k<=Math.min(n-1,i+r);k++)v=mx?Math.max(v,a[k]):Math.min(v,a[k]);o[i]=v;}return o;};
  const g=run(run(f,true),false);   // closing: fills narrow upward excursions of the bottom edge
  const tol=Math.max(1.5,0.012*Math.max(wObj,0.6*h)),keep=new Uint8Array(n);keep[0]=keep[n-1]=1;
  const dp=(a,b)=>{let m=-1,md=tol;for(let i=a+1;i<b;i++){const yl=g[a]+(g[b]-g[a])*(i-a)/(b-a),d=Math.abs(g[i]-yl);if(d>md){md=d;m=i;}}
    if(m>=0){keep[m]=1;dp(a,m);dp(m,b);}};
  dp(0,n-1);
  const V=[];for(let i=0;i<n;i++)if(keep[i])V.push([i,g[i]]);
  // Decide how far the floor may follow the contour from its lowest point using the slope averaged over 5% of the
  // object's width: feet and small steps average out at any output size, while a round object's side stays steep
  // and stops it. Beyond the stop the floor continues nearly flat.
  let lo=0;for(let i=1;i<n;i++)if(g[i]>g[lo])lo=i;
  const win=Math.max(3,Math.round(0.05*wObj)),SMAX=1.3;
  const stopAt=dir=>{for(let i=lo;i>=0&&i<n;i+=dir){const j=i+dir*win;if(j<0||j>=n)return dir<0?0:n-1;if(Math.abs((g[j]-g[i])/win)>SMAX)return i;}return dir<0?0:n-1;};
  const sL=stopAt(-1),sR=stopAt(1);
  const poly=i=>{let k=0;while(k<V.length-2&&V[k+1][0]<i)k++;const p0=V[k],p1=V[k+1];return p0[1]+(p1[1]-p0[1])*(i-p0[0])/Math.max(1,p1[0]-p0[0]);};
  const ext=(i,dir)=>{const j=Math.max(0,Math.min(n-1,i-dir*win));return Math.max(-0.25,Math.min(0.25,(poly(i)-poly(j))/Math.max(1,Math.abs(i-j))));};
  const eL=ext(sL,-1),eR=ext(sR,1),yL=poly(sL),yR=poly(sR),yf=new Float32Array(w);
  for(let x=0;x<w;x++){const i=x-x0;let y;
    if(i<sL)y=yL+(sL-i)*eL;else if(i>sR)y=yR+(i-sR)*eR;else y=poly(i);
    yf[x]=y;}
  for(let i=sL;i<=sR;i++)if(g[i]>yf[x0+i])yf[x0+i]=g[i];
  // Fill with the closed contour (bridged bottom edge) where it sits lower than the simplified line, then smooth:
  // following every foot bump or edge pixel makes the mirror axis jump between columns and slices the reflection.
  // The object is drawn over its reflection, so the smoothed line may sit a hair inside the silhouette.
  const sr=Math.max(2,Math.round(0.012*w)),sm=boxBlur(boxBlur(yf,w,1,sr),w,1,sr);
  for(let x=0;x<w;x++)yf[x]=yb[x]>=0?Math.max(yb[x]-Math.max(2,0.01*h),sm[x]):sm[x];
  return yf;
}
/* Shadows, modeled the way shadow editors do it: one type at a time with Opacity, Blur, Direction and Distance/Length.
   soft: a contact shadow hugging the bottom contour; drop: the silhouette offset and blurred;
   cast: the silhouette laid along the floor in a direction, softer and fainter with distance.
   Direction: 0° right, 90° toward the viewer (down), 180° left, 270° behind (up). */
function shadowSpec(stage){
  let t=stage.shType;
  if(!t)t=(stage.glow??35)>0?((stage.sLen??0)>0?'cast':'soft'):'none';   // looks saved before shadow types existed
  return{type:t,opacity:(stage.shOpacity??Math.min(100,Math.round((stage.glow??35)*1.3)))/100,blur:(stage.shBlur??stage.sSoft??40)/100,
    size:(stage.shSize??stage.sSize??40)/100,dist:(stage.shDist??20)/100,len:(stage.shLen??stage.sLen??40)/100,
    angle:stage.shAngle??(stage.sDir!=null?(360-stage.sDir)%360:15),match:stage.shMatch!==false,color:stage.shColor||''};
}
function shadowLayer(od,ow,oh,fl,sp,col){
  const M=Math.max(ow,oh),gs=Math.min(1,380/M);
  const r=Math.max(1,Math.round((0.004+0.06*sp.blur)*M*gs)),r2=Math.round(r*3+(sp.type==='cast'?(0.04+0.08*sp.len)*M*gs:0));
  const maxPad=Math.round(1.25*M*gs);
  const pad=sp.type==='cast'?maxPad:Math.min(maxPad,Math.ceil(r2*2+(sp.type==='drop'?sp.dist*0.3*M*gs:(0.03+0.17*sp.size)*ow*gs)+8));
  const gw=Math.round(ow*gs)+2*pad,gh=Math.round(oh*gs)+2*pad;
  const A=new Float32Array(gw*gh),D=new Float32Array(gw*gh),th=sp.angle*Math.PI/180,ca=Math.cos(th),sa=Math.sin(th);
  const put=(X,Y,a,d)=>{X=Math.round(X*gs)+pad;Y=Math.round(Y*gs)+pad;if(X<0||Y<0||X>=gw||Y>=gh)return;const k=Y*gw+X;if(a>A[k]){A[k]=a;D[k]=d;}};
  const step=Math.max(1,Math.floor(0.7/gs));
  if(sp.type==='drop'){const d=sp.dist*0.3*M;
    for(let y=0;y<oh;y+=step)for(let x=0;x<ow;x+=step){const a=od[4*(y*ow+x)+3]/255;if(a>0.02)put(x+ca*d,y+sa*d,a,0);}}
  else if(sp.type==='cast'){const L=sp.len*1.6;
    for(let y=0;y<oh;y+=step)for(let x=fl.x0;x<=fl.x1;x+=step){const a=od[4*(y*ow+x)+3]/255;if(a<0.3)continue;
      const h=Math.max(0,fl.yf[x]-y),l=h*L;put(x+ca*l,fl.yf[x]+sa*l*0.45,a,Math.min(1,h/oh));}}
  else{const depth=(0.03+0.17*sp.size)*ow,xc=(fl.x0+fl.x1)/2,hw=Math.max(1,(fl.x1-fl.x0)/2);   // soft: rounded footprint + contact line
    for(let x=fl.x0;x<=fl.x1;x+=step){if(fl.yb[x]<0)continue;const u=(x-xc)/hw,dk=depth*Math.sqrt(Math.max(0,1-u*u));
      for(let t=-0.85*dk;t<=0.35*dk;t+=Math.max(1,1/gs))put(x,fl.yf[x]+t,0.6,Math.min(1,Math.abs(t)/Math.max(1,depth)));
      put(x,fl.yf[x],1,0);}}
  const B1=blur3(A,gw,gh,r),B2=blur3(A,gw,gh,r2);
  const Dn1=blur3(D,gw,gh,r),Dn=blur3(D,gw,gh,r2),c=mk(gw,gh),x=c.getContext('2d'),id=x.createImageData(gw,gh);
  for(let i=0;i<gw*gh;i++){const d2=B2[i]>1e-5?Dn[i]/B2[i]:0,d1=B1[i]>1e-5?Dn1[i]/B1[i]:d2,k=Math.min(1,B1[i]/(B2[i]+1e-5)),d=Math.min(1,d1*k+d2*(1-k)),v=B1[i]*(1-d)+B2[i]*d,
      fade=sp.type==='cast'?Math.pow(1-d,2.2):sp.type==='soft'?1-0.6*d:1;
    id.data[4*i]=col[0];id.data[4*i+1]=col[1];id.data[4*i+2]=col[2];id.data[4*i+3]=Math.round(Math.min(1,v*1.25)*fade*sp.opacity*255);}
  x.putImageData(id,0,0);return{canvas:c,dx:-pad/gs,dy:-pad/gs,w:gw/gs,h:gh/gs};
}
/* Floor line: the lower convex envelope of the object's bottom contour (where it would touch the ground) */
function floorLine(d,w,h,mode){
  const yb=new Float32Array(w).fill(-1);let ymax=-1,x0=-1,x1=-1;
  for(let x=0;x<w;x++){for(let y=h-1;y>=0;y--)if(d[4*(y*w+x)+3]>128){yb[x]=y;break;}if(yb[x]>=0){if(x0<0)x0=x;x1=x;if(yb[x]>ymax)ymax=yb[x];}}
  if(x0<0)return null;
  if(mode==='contour'){const yfC=contourFloor(yb,x0,x1,w,h);if(yfC)return{yb,yf:yfC,x0,x1};}
  const thr=ymax-0.35*h,pts=[];for(let x=x0;x<=x1;x++)if(yb[x]>=thr)pts.push([x,yb[x]]);
  const hull=[];for(const p of pts){while(hull.length>=2){const a=hull[hull.length-2],b=hull[hull.length-1];if((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])>=0)hull.pop();else break;}hull.push(p);}
  // Preserve the conservative hull-based estimate for rounded or ambiguous silhouettes.
  const lo=hull.reduce((m,p,i)=>p[1]>hull[m][1]?i:m,0),wObj=Math.max(1,x1-x0),EDGE=0.12*wObj,TOL=Math.max(1.5,0.006*wObj);
  const straight=(a,b)=>{const dx=b[0]-a[0];if(!dx)return true;const s0=Math.min(a[0],b[0]),s1=Math.max(a[0],b[0]);
    for(let x=s0;x<=s1;x++){if(yb[x]<0)continue;const yl=a[1]+(b[1]-a[1])*(x-a[0])/dx;if(Math.abs(yb[x]-yl)>TOL)return false;}return true;};
  const walk=dir=>{const p0=hull[lo];let best=-1;
    for(let i=lo+dir;i>=0&&i<hull.length;i+=dir){const q=hull[i],sl=Math.abs((q[1]-p0[1])/Math.max(1,Math.abs(q[0]-p0[0])));if(sl>1.2)break;if(straight(p0,q))best=i;else break;}
    if(best>=0&&Math.abs(hull[best][0]-p0[0])>=EDGE){const q=hull[best];return{chain:[p0,q],slope:(q[1]-p0[1])/Math.max(1,Math.abs(q[0]-p0[0]))};}
    const chain=[p0];for(let i=lo+dir;i>=0&&i<hull.length;i+=dir){const a=chain[chain.length-1],q=hull[i];if(Math.abs((q[1]-a[1])/Math.max(1,Math.abs(q[0]-a[0])))>0.6)break;chain.push(q);}
    const e=chain[chain.length-1],dx=Math.abs(e[0]-p0[0]);return{chain,slope:dx>2?Math.max(-0.25,Math.min(0.25,(e[1]-p0[1])/dx)):0};};
  const Lw=walk(-1),Rw=walk(1),pl=Lw.chain.slice().reverse().concat(Rw.chain.slice(1));
  const yf=new Float32Array(w);let k=0;
  for(let x=0;x<w;x++){
    if(x<=pl[0][0])yf[x]=pl[0][1]+(pl[0][0]-x)*Lw.slope;
    else if(x>=pl[pl.length-1][0])yf[x]=pl[pl.length-1][1]+(x-pl[pl.length-1][0])*Rw.slope;
    else{while(pl[k+1][0]<x)k++;const a=pl[k],b=pl[k+1];yf[x]=a[1]+(b[1]-a[1])*(x-a[0])/Math.max(1,b[0]-a[0]);}
    if(yb[x]>=0&&yf[x]<yb[x])yf[x]=yb[x];}
  // A long oblique edge can sit far above a shallow hull extrapolation, especially
  // when a cable or a foot changes the global hull. Refine only its supported span.
  const p0=hull[lo],contactTol=Math.max(1,0.006*wObj),join=Math.max(2,Math.round(0.06*wObj));
  for(const dir of [-1,1]){
    const edge=recedingEdge(yb,p0,dir,dir<0?x0:x1,wObj,h);
    if(!edge)continue;
    const available=Math.abs((dir<0?x0:x1)-p0[0]);
    for(let i=0;i<=Math.min(available,edge.len+join);i++){
      const x=p0[0]+dir*i,y=yb[x];
      if(y<0)continue;
      // Use the straight fit as a guide, but limit the separation from the real
      // base. Blend the ends so fitting one side never creates an abrupt seam.
      const target=Math.max(y,Math.min(y+contactTol,edge.intercept+edge.slope*i));
      const blend=Math.min(1,i/join,Math.max(0,(edge.len+join-i)/join));
      yf[x]=Math.max(y,yf[x]+(target-yf[x])*blend);
    }
  }
  return{yb,yf,x0,x1};
}
function blur3(a,W,H,r){return boxBlur(boxBlur(boxBlur(a,W,H,r),W,H,r),W,H,r);}
/* Backdrop color: black, white, or any custom color. Light backdrops get a tinted floor shadow, dark ones a glow. */
function backdropInfo(stage){
  if(stage.backdrop==='transparent')return{hex:null,transparent:true,rgb:[255,255,255],light:true,stops:null,floorCol:[0,0,0]};   // PNG with alpha; shadows stay dark
  const hex=stage.backdrop==='white'?'#ffffff':stage.backdrop==='custom'?(/^#[0-9a-f]{6}$/i.test(stage.bgColor||'')?stage.bgColor:'#e8e2d6'):'#000000';
  const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)),lum=0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2],light=lum>140;
  const mix=(t,c)=>rgb.map((v,k)=>Math.round(v+(c[k]-v)*t)),css=c=>`rgb(${c[0]},${c[1]},${c[2]})`;
  let stops;
  if(stage.backdrop==='white')stops=['#ffffff','#f4f4f4','#dedede'];
  else if(stage.backdrop!=='custom')stops=['#262626','#0c0c0c','#000'];
  else stops=light?[css(mix(0.35,[255,255,255])),hex,css(mix(0.14,[0,0,0]))]:[css(mix(0.18,[255,255,255])),hex,css(mix(0.35,[0,0,0]))];
  const floorCol=light?mix(0.75,[0,0,0]):mix(0.65,[255,255,255]);
  return{hex,rgb,light,stops,floorCol};
}
/* Cast shadow: each object pixel is projected onto the floor away from the light (heights measured from the floor
   line), foreshortened since the floor recedes; it softens and fades with distance. */
/* Reflection about the floor line, per column: glossy (blur grows with distance), mirror, or water (ripples) */
function reflection(od,ow,oh,fl,mode,strength,R,white,wp){
  const LH=Math.ceil(oh+R),N=ow*LH,P=new Float32Array(N*4),T=new Float32Array(N);wp=wp||{};
  const W_={size:0.004+0.04*((wp.wSize??50)/100),amp:0.0004+0.016*((wp.wAmp??50)/100),spread:4*((wp.wSpread??50)/100),chop:(wp.wChop??30)/100,
    phase:0,dark:wp.wColor==='dark'?0.6:1,tint:wp.wColor==='blue'?[0.78,0.92,1.08]:wp.wColor==='dark'?[0.85,0.95,1.05]:[1,1,1]};
  const water=mode==='water',fadeP=mode==='mirror'?0.9:1.6;
  for(let x=fl.x0;x<=fl.x1;x++){const yf=fl.yf[x];
    for(let r=0;r<R;r++){const ty=Math.round(yf+r);if(ty<0||ty>=LH)continue;const t=r/R;
      let sx=x,sy=yf-r,shade=1;
      if(water){const lam=W_.size*oh*(1+W_.spread*t),ph=r/lam+W_.phase,xs=W_.chop*0.02,wv=Math.sin(ph*6.283+x*xs*0.3);
        sx=Math.round(x+W_.amp*ow*(0.15+0.85*t)*(wv+W_.chop*0.6*Math.sin(ph*13.7+x*xs+1.7)));
        sy=yf-r*(1-0.1*t)+W_.amp*oh*0.15*t*Math.sin(ph*6.283*0.5+x*xs*0.5);const band=Math.max(0,Math.sin(ph*6.283+1.3));shade=(white?0.97-0.1*band:0.85-0.14*band)*W_.dark;}
      sx=Math.max(0,Math.min(ow-1,sx));if(sy<0||sy>oh-1)continue;
      /* sample between the two nearest rows: the mirror axis is fractional and varies per column */
      const y0i=Math.floor(sy),y1i=Math.min(oh-1,y0i+1),fy=sy-y0i,j0=4*(y0i*ow+sx),j1=4*(y1i*ow+sx);
      const a0=od[j0+3]*(1-fy),a1=od[j1+3]*fy,sa=(a0+a1)/255;if(sa<=0)continue;
      const smp=c=>(od[j0+c]*a0+od[j1+c]*a1)/Math.max(1e-6,a0+a1),j=-1;
      const f=strength*Math.pow(1-t,fadeP)*sa,o=ty*ow+x;
      const tn=water?W_.tint:[1,1,1];P[4*o]=smp(0)*shade*tn[0]*f;P[4*o+1]=smp(1)*shade*tn[1]*f;P[4*o+2]=Math.min(255,smp(2)*shade*tn[2])*f;P[4*o+3]=f;T[o]=t;}}
  if(mode!=='mirror'){const r0=Math.max(1,Math.round((water?0.006:0.012)*ow)),ch=[0,1,2,3].map(c=>{const a=new Float32Array(N);for(let i=0;i<N;i++)a[i]=P[4*i+c];return boxBlur(boxBlur(a,ow,LH,r0),ow,LH,r0);});
    for(let i=0;i<N;i++){const m=Math.min(1,T[i]*1.4+(water?0.25:0.15));for(let c=0;c<4;c++)P[4*i+c]=P[4*i+c]*(1-m)+ch[c][i]*m;}}
  const c=mk(ow,LH),x=c.getContext('2d'),id=x.createImageData(ow,LH),D=id.data;
  for(let i=0;i<N;i++){const a=P[4*i+3];if(a<=0.001)continue;D[4*i]=P[4*i]/a;D[4*i+1]=P[4*i+1]/a;D[4*i+2]=P[4*i+2]/a;D[4*i+3]=Math.min(255,a*255);}
  x.putImageData(id,0,0);return c;
}
function composite(obj,stage,target){
  const{canvas:oc,bbox:{x0,y0,x1,y1}}=obj,w=x1-x0+1,h=y1-y0+1;
  const reflOn=stage.reflMode&&stage.reflMode!=='none'&&stage.refl>0,Rr=0.55;
  const litC=stage.light&&stage.light!=='none',lvC=litC?lightVec(stage.lAz,stage.lEl):null,SP0=shadowSpec(stage);
  if(SP0.type==='cast'&&SP0.match&&lvC)SP0.angle=(Math.atan2(-lvC[1],-lvC[0])*180/Math.PI+360)%360;   // follow the light
  const shOn=SP0.type!=='none'&&SP0.opacity>0,sth=SP0.angle*Math.PI/180,blurM=(0.004+0.06*SP0.blur)*3*Math.max(w,h);
  const reach=!shOn?0:SP0.type==='cast'?SP0.len*1.6*h*0.8:SP0.type==='drop'?SP0.dist*0.3*Math.max(w,h):0;
  const extL=shOn?reach*Math.max(0,-Math.cos(sth))+(SP0.type==='drop'?blurM:0):0,extR=shOn?reach*Math.max(0,Math.cos(sth))+(SP0.type==='drop'?blurM:0):0;
  const down=shOn?(SP0.type==='soft'?(0.06+0.08*SP0.size)*h+blurM*0.5:reach*Math.max(0,Math.sin(sth))*(SP0.type==='cast'?0.45:1)+blurM*0.6):0;
  const below=Math.max(reflOn?h*Rr*0.8:0,down),contentH=h+below,pad=stage.pad/100*Math.max(w,h);
  let cw=w+extL+extR+2*pad,ch=contentH+2*pad;
  const ar={fit:0,'1:1':1,'4:5':0.8,'3:2':1.5,'16:9':16/9}[stage.frame]||0;
  if(ar){if(cw/ch>ar)ch=cw/ar;else cw=ch*ar;}
  const s=target?target/Math.max(cw,ch):1;
  const out=mk(Math.max(1,Math.round(cw*s)),Math.max(1,Math.round(ch*s))),ctx=out.getContext('2d');
  const ow=Math.max(1,Math.round(w*s)),oh=Math.max(1,Math.round(h*s)),ox=Math.round((out.width-(w+extL+extR)*s)/2+extL*s),oy=Math.round((out.height-contentH*s)/2),cx=out.width/2;
  const BD=backdropInfo(stage),white=BD.light;
  if(!BD.transparent){ctx.fillStyle=BD.hex;ctx.fillRect(0,0,out.width,out.height);}
  if(stage.grad&&!BD.transparent){const gy=oy+oh*0.45,R=Math.max(out.width,out.height)*0.75;
    const g=ctx.createRadialGradient(cx,gy,0,cx,gy,R);
    g.addColorStop(0,BD.stops[0]);g.addColorStop(0.55,BD.stops[1]);g.addColorStop(1,BD.stops[2]);
    ctx.fillStyle=g;ctx.fillRect(0,0,out.width,out.height);out._grad={cx,cy:gy,R,stops:BD.stops};}
  out._bg=BD.transparent?null:BD.hex;
  const so=mk(ow,oh),sx=so.getContext('2d');sx.imageSmoothingQuality='high';sx.drawImage(oc,x0,y0,w,h,0,0,ow,oh);
  const lit=stage.light&&stage.light!=='none';
  if(lit){const id=sx.getImageData(0,0,ow,oh),key=ow+'x'+oh;
    const rnd_=(stage.lRound??35)/100,gk=key+'/'+rnd_;if(!obj._geo||obj._geo.key!==gk){obj._geo=objectGeometry(sx.getImageData(0,0,ow,oh).data,ow,oh,rnd_);obj._geo.key=gk;}
    shadeObject(id.data,obj._geo,stage);sx.putImageData(id,0,0);}
  if(shOn||reflOn){const od=sx.getImageData(0,0,ow,oh).data,fm=stage.floorMode||'contour',fk=`${ow}x${oh}/${fm}`;
    if(!obj._floor||obj._floor.key!==fk){const fl=floorLine(od,ow,oh,fm);obj._floor={key:fk,fl};}
    const fl=obj._floor.fl;
    if(fl){
      if(shOn){const autoCol=white?(stage.backdrop==='custom'?BD.floorCol:[0,0,0]):(stage.backdrop==='custom'?BD.floorCol:[255,255,255]);
        const col=SP0.color?[1,3,5].map(i=>parseInt(SP0.color.slice(i,i+2),16)):autoCol,sp=Object.assign({},SP0,{opacity:SP0.opacity*(white||SP0.color?1:0.6)});
        const sk=`${fk}/${sp.type}/${sp.opacity.toFixed(4)}/${sp.blur.toFixed(4)}/${sp.size.toFixed(4)}/${sp.dist.toFixed(4)}/${sp.len.toFixed(4)}/${sp.angle.toFixed(3)}/${col.join(',')}`;
        if(!obj._shadow||obj._shadow.key!==sk)obj._shadow={key:sk,S:shadowLayer(od,ow,oh,fl,sp,col)};
        const S=obj._shadow.S;
        ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(S.canvas,ox+S.dx*(ow/ow),oy+S.dy,S.w,S.h);ctx.restore();}
      if(reflOn)ctx.drawImage(reflection(od,ow,oh,fl,stage.reflMode,(stage.reflMode==='water'?0.75:0.55)*stage.refl/100,Math.round(oh*Rr),white,stage),ox,oy);}}
  ctx.drawImage(so,ox,oy);
  return out;
}

const DEF={fine:false,smart:true,method:'model',sens:0,shadow:60,despill:true,snap:6,shrink:0,feather:1,fill:false,stray:true,clean:true,glass:false,glassAmt:60};
const STAGE_DEF={backdrop:'black',bgColor:'#e8e2d6',grad:false,glow:35,floorMode:'contour',reflMode:'none',refl:50,pad:14,frame:'fit',size:'native',
  light:'none',lRound:35,lAz:135,lEl:55,lStr:45,lSoft:70,lSpec:10,lRim:0,lWarm:0,lDepth:35,wSize:50,wAmp:50,wSpread:50,wChop:30,wColor:'clear'};

/* Crop a canvas by a normalized rectangle {x,y,w,h} */
function cropCanvas(c,r){const x=Math.round(r.x*c.width),y=Math.round(r.y*c.height),w=Math.max(1,Math.round(r.w*c.width)),h=Math.max(1,Math.round(r.h*c.height));
  const o=mk(w,h);o.getContext('2d').drawImage(c,x,y,w,h,0,0,w,h);return o;}
/* Minimal ZIP writer (store method; PNGs are already compressed) */
const CRC_T=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(u8){let c=0xFFFFFFFF;for(let i=0;i<u8.length;i++)c=CRC_T[(c^u8[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0;}
function zipStore(files){
  const enc=new TextEncoder(),parts=[],central=[];let off=0;const d=new Date();
  const dt=((d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1))&0xFFFF,dd=(((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate())&0xFFFF;
  for(const f of files){const name=enc.encode(f.name),crc=crc32(f.data),sz=f.data.length;
    const lh=new DataView(new ArrayBuffer(30));lh.setUint32(0,0x04034b50,true);lh.setUint16(4,20,true);lh.setUint16(6,0x0800,true);lh.setUint16(8,0,true);
    lh.setUint16(10,dt,true);lh.setUint16(12,dd,true);lh.setUint32(14,crc,true);lh.setUint32(18,sz,true);lh.setUint32(22,sz,true);lh.setUint16(26,name.length,true);lh.setUint16(28,0,true);
    parts.push(lh.buffer,name,f.data);
    const ch=new DataView(new ArrayBuffer(46));ch.setUint32(0,0x02014b50,true);ch.setUint16(4,20,true);ch.setUint16(6,20,true);ch.setUint16(8,0x0800,true);ch.setUint16(10,0,true);
    ch.setUint16(12,dt,true);ch.setUint16(14,dd,true);ch.setUint32(16,crc,true);ch.setUint32(20,sz,true);ch.setUint32(24,sz,true);ch.setUint16(28,name.length,true);
    ch.setUint32(42,off,true);central.push(ch.buffer,name);off+=30+name.length+sz;}
  const cdSize=central.reduce((a,b)=>a+(b.byteLength||b.length),0),end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);end.setUint32(12,cdSize,true);end.setUint32(16,off,true);
  return new Blob([...parts,...central,end.buffer],{type:'application/zip'});
}
