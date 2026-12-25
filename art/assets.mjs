import sharp from 'sharp';
import fs from 'node:fs';
let seed=7777;function rand(){return ((seed=Math.imul(seed,16807)>>>0)%1000000)/1000000}
const star=(x,y,r,c='white')=>`<path transform="translate(${x} ${y}) scale(${r/50})" fill="${c}" d="M0 -50 Q5 -5 50 0Q5 5 0 50Q-5 5 -50 0 Q-5 -5 0 -50"/>`;
const stop=(arr)=>arr.map((s,i)=>`<stop offset="${i/(arr.length-1)}" stop-color="${s}"/>`).join('');
const grad=(id,colors,dir='x1="0" y1="0" x2="0" y2="1"')=>`<linearGradient id="${id}" ${dir}>${stop(colors)}</linearGradient>`;
const svg=(w,h,s)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${s}</svg>`;
const logo=svg(1024,1024,`<defs>${grad('base',['#a699ff','#7356ef','#5333c8'],'x1=".18" x2=".9" y1="0" y2="1"')}${grad('fold',['#fff','#c2cfff'])}${grad('edge',['#eff8ff','#9391ff'])}<filter id="sh" x="-30%" y="-30%" width="180%" height="180%"><feDropShadow dx="0" dy="21" stdDeviation="21" flood-color="#271272" flood-opacity=".32"/></filter></defs>
<rect x="68" y="76" height="864" width="888" rx="211" fill="#23125c" opacity=".15" filter="url(#sh)"/>
<rect x="68" y="62" height="888" width="888" rx="212" fill="url(#base)" stroke="#ac9fff" stroke-width="6"/>
<path d="M70 618Q400 771 954 288V727 Q954 948 735 948H289Q70 948 70 727Z" fill="#ffffff" opacity=".08"/>
<g filter="url(#sh)" stroke-linejoin="round"><path d="M220 483 L799 259 L593 806 L459 590Z" fill="white" stroke="white" stroke-width="30"/>
<path d="M460 591L798 259L513 638L400 765Z" fill="url(#edge)" stroke="url(#edge)" stroke-width="20"/><path d="M799 259L593 806L481 593Z" fill="url(#fold)" stroke="url(#fold)" stroke-width="22"/></g>${star(374,283,106)}${star(242,365,40)}${star(732,720,60)}`);
fs.writeFileSync('art/Icon.svg',logo);
await sharp(Buffer.from(logo)).png().toFile('art/Icon.png');
await sharp(Buffer.from(logo)).resize(128).png().toFile('ui/art/icon.png');
const palettes=[
 ['#777ade','#b7adf5','#ffd6c2','#ffe1c2','#edb4b6','#bf99cf','#9382ca','#6d69b8','#474984','#292e6b','#b3afe7'],
 ['#9cb9d7','#f1bdaa','#ffe6b4','#fcd19c','#edb489','#d99675','#c7725e','#955355','#693f4a','#343450','#f2ac8b'],
 ['#599b9f','#afdbcc','#f8eecb','#e9eac8','#bed4af','#8cbeaa','#65a599','#327e7d','#24606c','#184559','#8dbeb5']
];
async function scene(idx,wide){
 const w=wide?2400:1024,h=wide?540:680,H=h*.685,X=wide?1710:618,S=wide?112:103,C=palettes[idx],ySun=H-S*.80;
 let s=`<defs>${grad('sky',C.slice(0,4))}${grad('water',[C[3],C[10],C[7]])}${grad('haze',['#f3f2ff','#f3f2ff'],'x2="1" y2="0"')}<radialGradient id="sun"><stop stop-color="#fff7df"/><stop offset="1" stop-color="#ffdcc0" stop-opacity="0"/></radialGradient><linearGradient id="veil" x2="1" y2="0"><stop stop-color="#f0eeff"/><stop offset=".26" stop-color="#eeecff" stop-opacity=".96"/><stop offset=".48" stop-color="#efeaff" stop-opacity=".63"/><stop offset=".68" stop-color="#ffeaff" stop-opacity="0"/></linearGradient></defs>
 <rect width="100%" height="100%" fill="url(#sky)"/><circle cx="${X}" cy="${ySun}" r="${S*3.2}" fill="url(#sun)"/><circle cx="${X}" cy="${ySun}" r="${S}" fill="#fff6da"/>
 <path fill="url(#water)" d="M0 ${H} H${w}V${h}H0Z"/>`;
 for(let i=0;i<160;i++){
  let x=rand()*w,y=rand()*H*.8;
  s+=`<circle cx="${x}" cy="${y}" r="${rand()*2.2+.5}" fill="white" opacity="${rand()*.7}"/>`;
 }
 for(let i=0;i<32;i++){
  let x=rand()*w,y=H*(.3+.56*rand()),r=rand()*118+20;
  s+=`<path d="M${x} ${y} q${r} -23 ${2.4*r} -1 q-${r*1.3} -7 -${r*2.4} 1" fill="#fff4db" opacity=".26"/>`;
 }
 for(let i=0;i<400;i++){
  let t=rand(),x=i<184?X+(rand()-.5)*(t*255+105):rand()*w,y=H+t*(h-H),d=6+rand()*85;
  s+=`<path d="M${x} ${y}h${d}" stroke="${i<184?'#fff4be':'#ffddcc'}" stroke-width="${rand()*3.5+.6}" opacity="${rand()*.62}"/>`;
 }
 for(let j=0;j<6;j++){
  const base=H+Math.pow(j/5,2)*h*.35;
  const level=(x)=>base-(Math.abs(X-x)*(.16+j*.022)+ (Math.sin(x/112+j*7)*54+Math.sin(x/34+j*9)*10+Math.sin(x/273+j*12)*52)*(1+j*.09)+75-j*42);
  let line='M0 '+base;
  for(let x=0;x<=w+3;x+=3){
   const y=level(x)+rand()*3.6+Math.sin(x/12)*4;
   line+=` L${x} ${Math.min(y,base)}`;
   if(j>=3&&rand()>.26&&y<base-3){
    let r=(4+rand()**2*22)*(j-2)*.67;
    line+=`l-${r*.13} 0 l${r*.14} -${r*.95} l${r*.15} ${r}`
   }
  }
  s+=`<path d="${line} L${w} ${base}Z" fill="${C[4+j]}"/>`;
 }
 if(wide||!idx){
  let bx=X+71,by=H+66;
  s+=`<g transform="translate(${bx} ${by})"><path d="M-36 -3 H39 L26 6 H-20Z M0 -72V-7 H-31Z M5 -54V-7H27Z" fill="#433d73"/><path d="M-32 9h67M-20 14h36M-8 19h25" stroke="#483b70" stroke-width="3" opacity=".56"/></g>`;
 }
 for (let i=0;i<5;i++){let r=9+rand()*13;s+=`<path d="M${X-285+rand()*190} ${ySun-96+rand()*65} q${r*.64} -1 ${r} ${r*.4} q${r*.1} -${r*.53} ${r*.8} -${r*.8}" fill="none" stroke="${C[8]}" stroke-width="3.2" stroke-linecap="round"/>`}
 if(wide){s+=`<rect width="100%" height="100%" fill="url(#veil)"/>${star(1430,69,14)}${star(1780,83,26)}${star(1830,115,9)}${star(1250,176,23)}${star(2110,101,14)}`;}
 const {data,info}=await sharp(Buffer.from(svg(w,h,s))).removeAlpha().raw().toBuffer({resolveWithObject:true});
 for(let i=0;i<data.length;i+=3){const r=(rand()+rand()-1)*12;for(let j=0;j<3;j++)data[i+j]=Math.max(0,Math.min(255,data[i+j]+r))}
 await sharp(data,{raw:info}).webp({quality:92}).toFile('ui/art/'+(wide?'banner':'scene'+(idx+1))+'.webp')
}
for(let i=0;i<3;i++)await scene(i,false);
await scene(0,true)
