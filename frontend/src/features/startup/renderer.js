// Procedural renderer shared by the local website and the Windows app window.
export function playIntro(canvas, onDone) {
  const ctx = canvas.getContext('2d');
  if (!ctx) { onDone(); return () => {}; }
  let frame;
  function scheduleFrame() { frame = requestAnimationFrame(draw); }
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const glyphs = '01:;=+*#%@XYZ7/<>[]';
  const clamp = v => Math.max(0, Math.min(1,v));
  function ease(a,b,x){const u=clamp((x-a)/(b-a));return u*u*(3-2*u);}
  function noise(i){let n=Math.imul(i^0x51ed,0x45d9f3b);n=Math.imul(n^(n>>>16),0x45d9f3b);return ((n^(n>>>16))>>>0)/4294967296;}
  function bump(x,y,w,h){return Math.exp(-((x/w)**2+(y/h)**2));}
  let width=0,height=0,titlePoints=[],epoch,last=-100;
  let cell=8;
  function size(){
    width=innerWidth;height=innerHeight;
    const ratio=Math.min(devicePixelRatio||1,1.5);
    canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    cell=Math.max(5,Math.ceil(Math.sqrt(width*height/19000)));
    // Sample the silhouette once. Each illuminated point becomes a changing character.
    const mask=document.createElement('canvas');
    mask.width=390;mask.height=74;
    const pen=mask.getContext('2d');pen.font='900 72px Helvetica, Arial, sans-serif';
    pen.textAlign='center';pen.textBaseline='middle';pen.fillText('ALTERIS',195,39);
    const pixels=pen.getImageData(0,0,390,74).data;
    titlePoints=[];
    for(let y=1;y<74;y+=2)for(let x=1;x<390;x+=2){
      if(pixels[(y*390+x)*4+3]>120)titlePoints.push({x:x-195,y:y-37,seed:noise(x+390*y)});
    }
  }
  // Sample the lids and iris directly on the same character grid as the face.
  function eyeInk(u,v,opening,t,side){
    if(Math.abs(u)>1.06||Math.abs(v)>.65)return null;
    const arch=Math.max(0,1-u*u);
    const seam=.045-.085*u+.065*arch;
    const top=seam-.45*opening*arch,bottom=seam+.19*opening*arch;
    const lid=Math.abs(v-top);
    if(lid<.070 && arch>0)return {light:.65+.15*(1-lid/.070),marks:'=~-'};
    if(v<top||v>bottom||arch<=0)return null;
    const ix=u-(-.22+.245*ease(.68,1.18,t))*side,iy=v+.028;
    const r=Math.hypot(ix,iy),angle=Math.atan2(iy,ix);
    let light=.70-.13*Math.abs(u)+.08*(v-top)/(bottom-top+.001),marks='=+#';
    if(r<.38){
      const fiber=.5+.5*Math.cos(27*angle+1.2*Math.sin(9*angle)+r*12);
      light=.23+.40*fiber+.12*ease(.12,.34,r);
      if(r>.332)light*=.48;
      marks='/|:+X';
    }
    if(r<.198-.050*ease(1.68,2.48,t)){light=.055;marks='.: ';}
    const gleam=bump(ix+.12*side,iy+.12,.064,.052);
    if(gleam>.25){light+=gleam*.95;marks='+*#';}
    return {light:clamp(light),marks};
  }
  function rain(t,alpha){
    ctx.font='10px monospace';
    for(let i=0;i<width/17;i++){
      const x=i*17, speed=18+noise(i)*40,head=(t*speed+noise(i+210)*height*2)%(height+200);
      for(let j=0;j<12;j++){
        const y=head-j*13;if(y<0||y>height)continue;
        ctx.fillStyle='rgba(50,156,221,'+alpha*(1-j/12)*(j===0?.49:.21)+')';
        ctx.fillText(glyphs[Math.floor(noise(i*317+j*3+Math.floor(t*2))*glyphs.length)],x,y);
      }
    }
  }
  // Sculpt a shallow relief in face coordinates and bake its lighting once.
  const headProfile=[[-1.04,.15],[-.98,.42],[-.86,.60],[-.61,.685],[-.30,.69],
    [-.02,.67],[.15,.65],[.37,.59],[.57,.56],[.76,.39],[.89,.22],[.925,.08]];
  // Shared tangents keep the silhouette smooth through the jaw and temples.
  const profileSlope=headProfile.map(([y,w],i,points)=>{
    const before=points[Math.max(0,i-1)],after=points[Math.min(points.length-1,i+1)];
    if((w-before[1])*(after[1]-w)<0)return 0;
    return (after[1]-before[1])/(after[0]-before[0]);
  });
  function halfWidth(y){
    for(let i=1;i<headProfile.length;i++){
      const [lo,w]=headProfile[i-1],[hi,next]=headProfile[i];
      if(y>=lo&&y<=hi){
        const span=hi-lo,u=(y-lo)/span,v=1-u;
        return w*v*v*(1+2*u)+next*u*u*(3-2*u)
          +span*(profileSlope[i-1]*u*v*v-profileSlope[i]*u*u*v);
      }
    }
    return 0;
  }
  function relief(x,y,w){
    const a=Math.abs(x),u=a-.283;
    const nose=.15-.068*ease(-.23,.02,y)+.055*ease(.08,.24,y);
    const mouth=y-.453+.024*Math.pow(Math.min(1,a/.225),2);
    return .42*Math.sqrt(Math.max(0,1-(x/w)**2))
      +.10*bump(x,y+.57,.52,.45)
      -.12*bump(u,y+.183,.19,.11)
      +.115*bump(u,y+.315-.028*Math.cos(u*12),.215,.071)
      +.108*bump(a-.415,y-.055+.29*(a-.415),.195,.125)
      -.056*bump(a-.40,y-.29,.12,.16)
      +.215*bump(x,y-.052,nose,.28)+.14*bump(x,y-.198,.102,.085)
      +.063*bump(a-.100,y-.214,.050,.047)-.072*bump(a-.086,y-.24,.037,.018)
      +.044*bump(x,y-.393,.205,.075)-.025*bump(x,y-.325,.032,.05)
      -.045*bump(x,mouth,.198,.014)+.053*bump(x,mouth-.041,.174,.041)
      +.097*bump(x,y-.675,.245,.105);
  }
  const atlasWidth=357,atlasHeight=365,atlas=new Float32Array(atlasWidth*atlasHeight);
  function bakePortrait(){
    for(let j=0;j<atlasHeight;j++){
      const y=j/185-1.04,w=halfWidth(y);
      for(let i=0;i<atlasWidth;i++){
        const x=(i-178)/185,a=Math.abs(x);
        if(!w||a>=w)continue;
        const d=.004,dx=(relief(x+d,y,w)-relief(x-d,y,w))/(2*d);
        const dy=(relief(x,y+d,halfWidth(y+d)||w)-relief(x,y-d,halfWidth(y-d)||w))/(2*d);
        const norm=Math.hypot(dx,dy,1),nx=-dx/norm,ny=-dy/norm,nz=1/norm;
        const diffuse=Math.max(0,-.69*nx-.53*ny+.49*nz);
        const reflection=Math.pow(Math.max(0,-.42*nx-.27*ny+.864*nz),10);
        let ink=.080+.52*diffuse+.28*reflection+.23*Math.max(0,nx)**3;
        // Recessed joins between the machined forehead, cheek and jaw plates.
        const cheek=a-(.55-.27*clamp((y-.07)/.38));
        const jaw=y-(.53+.59*(.52-a));
        const crown=y-(-.64+.18*Math.max(0,a-.15));
        for(const [dist,mask] of [[cheek,ease(.04,.11,y)*(1-ease(.41,.51,y))],
          [jaw,ease(.19,.35,a)*(1-ease(.59,.68,a))],
          [crown,ease(.28,.48,a)]]){
          ink+=mask*(-.19*Math.exp(-Math.pow(dist/.021,2))+.15*Math.exp(-Math.pow((dist-.026)/.021,2)));
        }
        if(a>.55&&y>-.40&&y<-.15)ink*=.66+.18*Math.cos((y+.35*x)*104);
        atlas[j*atlasWidth+i]=clamp(ink)+.001;
      }
    }
  }
  function eyelidOpening(t){
    const first=ease(1.05,1.18,t)-ease(1.28,1.52,t);
    const second=ease(1.78,1.91,t)-ease(2.00,2.27,t);
    return ease(.08,.73,t)*(1-first-second);
  }
  function face(t){
    const zoom=ease(2.85,6.1,t),end=Math.min(width*.48,height*.39),eyeWidth=.177;
    const scale=end*Math.pow(Math.max(3,Math.min(width*.41,height*.65)/(eyeWidth*end)),1-zoom);
    const centerX=width*.5+.283*(1-zoom)*scale,centerY=height*.48+.177*(1-zoom)*scale;
    const opening=eyelidOpening(t);
    const step=Math.max(2.6,cell*(1-.46*zoom)),dy=step*1.38,tick=Math.floor(t*6);
    ctx.font=step*1.57+'px monospace';ctx.textBaseline='middle';
    for(let row=Math.max(0,Math.floor((centerY-1.06*scale)/dy));row*dy<Math.min(height,centerY+1.34*scale);row++){
      const py=row*dy,y=(py-centerY)/scale,j=Math.round((y+1.04)*185);
      for(let col=Math.max(0,Math.floor((centerX-1.22*scale)/step));col*step<Math.min(width,centerX+1.22*scale);col++){
        const px=col*step,x=(px-centerX)/scale,a=Math.abs(x),i=Math.round(x*185+178);
        let light=i>=0&&i<atlasWidth&&j>=0&&j<atlasHeight?atlas[j*atlasWidth+i]:0;
        let marks='';
        if(!light){
          const ear=Math.hypot((a-.653)/.083,(y+.026)/.181);
          if(ear<1)light=.19+.37*Math.exp(-Math.pow((ear-.73)/.12,2));
          else if(y>.59&&y<1.34&&a<.29+.025*Math.cos(y*10)){
            light=.13+.13*(1-a/.32)+.17*Math.pow(Math.max(0,Math.cos(y*69)),4);
          }else if(y>1.01&&y<1.34&&a<(y-1.01)*3+.24){
            light=.13+.24*Math.exp(-Math.pow((y-1.02-a*.3)/.047,2));
          }else continue;
        }
        const ex=(a-.283)/eyeWidth,ey=(y+.177)/eyeWidth;
        if(Math.abs(ex)<1.07&&Math.abs(ey)<.66){
          const eye=eyeInk(ex,ey,opening,t,Math.sign(x));if(eye){light=eye.light;marks=eye.marks;}
        }
        const seed=row*9829+col*53,shade=clamp(light*(.96+.04*noise(seed)));
        if(!marks)marks=shade>.78?'#@M':shade>.58?'8H%':shade>.42?'xX+':shade>.26?':=+':shade>.15?'.:;':'.. ';
        const mark=marks[Math.floor(noise(seed+Math.floor(tick*(.2+.6*noise(seed+17))))*marks.length)];
        ctx.fillStyle='rgb('+Math.round(4+186*shade**1.5)+','+Math.round(12+222*shade)+','+Math.min(255,Math.round(26+241*shade))+')';
        ctx.fillText(mark,px,py);
      }
    }
  }
  if (!reduce) bakePortrait();
  function word(t){
    const scale=Math.min(width*.94/340,height*.26/60,4.2);
    ctx.font=Math.max(2.1,2.45*scale)+'px monospace';ctx.textBaseline='middle';
    const phase=ease(7.2,8.7,t);
    for(const p of titlePoints){
      const local=clamp(phase*1.9-p.seed*.72-(p.x+195)/1100);
      if(local<=0)continue;
      const dy=(1-local)**2*(p.seed-.5)*height*.85;
      const x=width*.5+p.x*scale,y=height*.49+p.y*scale+dy;
      const lum=.50+.50*noise(Math.floor(t*6*p.seed)+Math.floor(p.seed*32000));
      ctx.fillStyle='rgba('+Math.round(lum*178)+','+Math.round(131+lum*90)+',255,'+local+')';
      ctx.fillText(glyphs[Math.floor((t*(3+8*p.seed)+p.seed*87)%glyphs.length)],x,y);
    }
  }

  function draw(now){
    if(document.hidden){scheduleFrame();return;}
    if(epoch===undefined)epoch=now;
    const t=(now-epoch)/1000;
    if(now-last<30){requestAnimationFrame(draw);return;}last=now;
    if(width!==innerWidth||height!==innerHeight)size();
    if(t>=(reduce?1.5:11.6)){onDone();return;}
    ctx.fillStyle='#020711';ctx.fillRect(0,0,width,height);
    if(reduce){word(9.4);requestAnimationFrame(draw);return;}
    rain(t,.80);
    if(t<7.95){ctx.save();ctx.globalAlpha=1-ease(7.05,7.95,t);face(t);ctx.restore();}
    if(t>7.2)word(t);
    if(t>10.65){canvas.style.opacity=String(1-ease(10.65,11.6,t));}
    requestAnimationFrame(draw);
  }
  let hiddenSince=null;
  function visibilityChanged(){
    if(document.hidden)hiddenSince=performance.now();
    else if(hiddenSince!==null){if(epoch!==undefined)epoch+=performance.now()-hiddenSince;hiddenSince=null;}
  }
  document.addEventListener('visibilitychange', visibilityChanged);
  scheduleFrame();
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange', visibilityChanged);
  };
}
