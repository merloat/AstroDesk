import sharp from 'sharp'
let seed=711;const R=()=>((seed=Math.imul(16807,seed)>>>0)%100000)/100000;
async function render(n,color,end,s){
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 680" width="1024" height="680"><defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="${color}"/><stop offset="1" stop-color="${end}"/></linearGradient><linearGradient id="sun"><stop stop-color="#fff4ca"/><stop offset="1" stop-color="#ffcb89"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#bg)"/>${s}</svg>`;
 const {data,info}=await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer({resolveWithObject:true});
 for(let i=0;i<data.length;i+=3){const v=(R()+R()-1)*21;for(let j=0;j<3;j++)data[i+j]=Math.max(0,Math.min(255,data[i+j]+v))}
 await sharp(data,{raw:info}).webp({quality:89}).toFile('ui/art/scene'+n+'.webp')
}
let trees='';
for(let i=0;i<125;i++){
 const x=R()*1040,y=445-R()*12,h=28+R()*71;
 trees+=`<path d="M${x-24} ${y}l24 -${h} l24 ${h}" fill="${R()>.5?'#ad6860':'#93535a'}"/>`
}
let stars='';
for(let i=0;i<170;i++)stars+=`<circle fill="#fff9e8" opacity="${.3+R()*.64}" cx="${R()*1024}" cy="${R()*640}" r="${R()*4.5+.3}"/>`;
let pines='';
for(const [x,y,h,c] of [[60,500,400,'#573b48'],[166,478,317,'#704751'],[256,452,226,'#98575c'],[913,490,261,'#834850'],[1022,474,370,'#633948'],[818,440,190,'#a35856']]){
 pines+=`<g transform="translate(${x} ${y}) scale(${h/300})"><path stroke="${c}" stroke-width="13" d="M0 8V-166"/>`;
 for(let j=0;j<4;j++)pines+=`<path fill="${c}" d="M0 ${-300+58*j}l${45+j*16} 112 Q0 ${-150+58*j} ${-45-j*16} ${-188+58*j}Z"/>`;
 pines+='</g>'
}
await render(2,'#e4826a','#ffdeaa',`<circle cx="651" cy="226" r="145" fill="#ffe7aa"/>
<path fill="#e89b77" d="M0 215Q130 121 311 266T677 292T1024 179V486H0Z"/>
<path fill="#c27368" d="M0 384Q144 296 337 362T739 339T1024 260V470H0Z"/>
${trees}<path fill="#ffdda8" d="M0 405Q402 492 1024 380V680H0Z"/>${pines}
<g transform="translate(414 345)">
 <path fill="#703d49" d="M147 -65H179V-12H147Z"/><path d="M-15 10L50 -70H190L258 12V110H-15Z" fill="#79404b"/><path d="M-15 12L47 -64H190L126 12Z" fill="#ffdda8"/><path d="M203 -66L276 16H253L189 -53Z" fill="#5c3544"/><path fill="#613644" d="M-17 12H130V111H-17Z"/><path fill="#ffbe69" d="M18 38H48V74H18Z M77 38H107V74H77Z M172 4H201V37H172Z"/><path fill="#452e3b" d="M173 58H202V110H173Z"/></g>
<path fill="#f4b390" d="M0 460Q360 518 1024 432V680H0Z"/><path fill="#da907b" d="M0 478Q460 642 1024 480V680H0Z"/><path fill="#a65d62" d="M0 580Q379 517 1024 654V680H0Z"/>${stars}`);
let stem='';
for(let i=0;i<6;i++) {
 const x=40+i*35,y=285-i*43;
 stem+=`<path d="M${x} ${y}q-85 -30 -95 -120q112 14 95 120M${x} ${y}q57 -85 132 -43q-35 86 -132 43" fill="${i%2?'#326c5a':'#548669'}"/>`
}
let lines='';
for(let i=0;i<9;i++)lines+=`<path d="M-246 ${-117+i*33}h${125+R()*85}M44 ${-119+i*33}h${155+R()*62}" stroke="#a6b5a0" stroke-width="4" stroke-linecap="round"/>`;
await render(3,'#c8dfb4','#569f95',`<path fill="#427a70" opacity=".45" d="M0 499L943 0H1024V210L161 680H0Z M497 680L1024 400V509L715 680Z"/>
<g transform="translate(528 378) rotate(-12)"><rect x="-322" y="-191" width="652" height="420" rx="23" fill="#315c5b" opacity=".65"/><rect x="-318" y="-209" width="643" height="423" rx="19" fill="#20494d"/><rect x="-297" y="-199" width="594" height="392" rx="18" fill="#cdcd9e"/><path d="M-296 -191Q-166 -215 0 -184Q159 -218 296 -189V177Q151 151 0 190Q-149 153 -296 175Z" fill="#fff9d9"/><path d="M0 -181V187" stroke="#e6d6a9" stroke-width="10"/>${lines}<path d="M-60 -195L-60 -49L-81 -66L-103 -49V-198Z" fill="#db8868"/>
<g transform="translate(141 -16) rotate(34)"><rect width="27" height="310" rx="9" y="-155" fill="#163f48"/><path fill="#db9c59" d="M0 120L13 176L27 120Z M0 -132H27V-116H0Z"/></g></g>
<g transform="translate(-30 -65) rotate(21 150 100)">${stem}<path d="M-20 369L266 -8" stroke="#356751" stroke-width="7"/></g>
<circle cx="892" cy="131" r="111" fill="#447b67" opacity=".44"/><path d="M784 112H743Q690 95 718 61Q747 40 788 64" stroke="#ffedc3" stroke-width="22" fill="none"/><circle cx="866" cy="99" r="101" fill="#fef3d1"/><circle cx="866" cy="99" r="79" fill="#754536"/><circle cx="860" cy="92" r="66" fill="#462d30"/>`)

