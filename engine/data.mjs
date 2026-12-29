import fs from 'node:fs';
import {saveFolder} from './storage.mjs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID,createHash} from 'node:crypto';
import clean from 'sanitize-html';
import {MAX_POST_HTML,truncate} from './limits.mjs';
import {normalizeStoredLink,restoreLegacyLinks} from './link.mjs';
import {headingId} from './anchors.mjs';
const {join}=path;
const cut=(v,n=200)=>typeof v==='string'?truncate(v.trim(),n):'';
const values=(v,list,def)=>list.includes(v)?v:def;
export const id=()=>randomUUID();
export const uid=s=>createHash('sha256').update(s).digest('hex').slice(0,28);
export const now=()=>new Date().toISOString();
export function today(){const d=new Date();return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)}
export const mediaRE=/^\/media\/(?:[a-f0-9]{28}|scene[123])\.(webp|png|jpg)$/;
const pic=v=>typeof v==='string'&&mediaRE.test(v)?v:'';
export function html(value) {
  const input=String(value||'').toWellFormed();
  const tooLong='正文超出单篇大小限制，未覆盖原文。请先导出完整正文，再拆分为多篇。';
  if(input.length>MAX_POST_HTML)throw Error(tooLong);
  const anchors=new Set();
  function heading(tag,attrs){
    const id=headingId(attrs['data-astrodesk-anchor']||attrs.id);
    if(!id||anchors.has(id))return {tagName:tag,attribs:{}};
    anchors.add(id);
    return {tagName:tag,attribs:{id}};
  }
  const result=clean(input,{
    allowedTags:'p h1 h2 h3 h4 strong b em i s u del ul li ol blockquote pre code img a br hr mark'.split(' '),
    allowedAttributes:{a:['href','rel','title'],img:['src','alt','title'],ol:['start'],h1:['id'],h2:['id'],h3:['id'],h4:['id']},
    allowedSchemes:['https','http','mailto','tel'],allowProtocolRelative:false,
    transformTags:{h1:heading,h2:heading,h3:heading,h4:heading,
      a:(tag,attrs)=>({tagName:'a',attribs:{href:normalizeStoredLink(attrs.href),rel:'noopener noreferrer'}})},
    exclusiveFilter:f=>f.tag==='a'&&!f.attribs.href?'excludeTag':f.tag==='img'&&!pic(f.attribs.src),
  });
  if(result.length>MAX_POST_HTML)throw Error(tooLong);
  return result.toWellFormed();
}
export function siteInfo(s={}) {
  let url=cut(s.url,500).replace(/\/+$/,'');
  if(url&&!/^https?:\/\//i.test(url))url='https://'+url;
  if(url){try{const u=new URL(url);if(!u.hostname.includes('.')||u.username||u.password||u.hash||u.search||u.pathname!=='/')throw Error();url=u.origin}catch{throw Error('网站地址只需要域名，例如 blog.example.com。请勿填写子目录或参数。')}}
  return {title:cut(s.title,70)||'我的博客',subtitle:cut(s.subtitle,160),author:cut(s.author,60)||'作者',about:cut(s.about,12000),email:cut(s.email,160),url,theme:values(s.theme,['ink','lens','orbit','wheat','bamboo','astropaper','blog','fuwari','astronano'],'ink'),accent:/^#[a-f0-9]{6}$/i.test(s.accent)?s.accent:'',font:values(s.font,['default','sans','serif'],'default'),avatar:pic(s.avatar),showTags:s.showTags!==false,showDate:s.showDate!==false};
}
export function connections(c={}){
 const fields={gh:['owner','repo','branch'],cf:['accountId','project','domain','zoneId'],ssh:['host','port','user','path','keyPath','fingerprint']};
 return Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,Object.fromEntries(v.map(f=>[f,cut(String(c[k]?.[f]??''),500)]))]));
}
export function postInfo(p={}){
 const pid=/^[a-zA-Z0-9-]{4,50}$/.test(p.id||'')?p.id:id();
 const slug=cut(p.slug,90).toLowerCase()||'note-'+pid.slice(-8);
 if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Error('文章网址请使用英文字母、数字和中间的短横线，留空可以自动生成。');
 const date=/^\d{4}-\d\d-\d\d$/.test(p.date)&&Number.isFinite(Date.parse(p.date))?p.date:today();
 return {id:pid,title:cut(p.title,160),summary:cut(p.summary,500),slug,html:html(p.html),tags:[...new Set((Array.isArray(p.tags)?p.tags:[]).map(t=>cut(t,36)).filter(Boolean))].slice(0,16),category:cut(p.category,36),cover:pic(p.cover),coverAlt:cut(p.coverAlt,240),date,updated:/^\d{4}-\d\d-\d\dT/.test(p.updated)&&Number.isFinite(Date.parse(p.updated))?new Date(p.updated).toISOString():now(),status:values(p.status,['sample','ready','draft','trash'],'draft'),previous:values(p.previous,['sample','ready','draft'],'draft')};
}
export function seed(){
 const posts=[
 ['沿着湖岸，写下第一篇日记','一段散步，一些落在水面的光。','随笔','by-the-lake','<p>早晨，沿着湖岸走了一段路。远处的山还浸在雾里，湖面上有一只小船，正慢慢划过日出的倒影。</p><blockquote><p>有些日子值得留在纸上。</p></blockquote><p>我想在这里收集这样的片刻。今天，先从这一段路开始。</p>'],
 ['十二月的光与影','把冬天留在镜头里。','影像','winter-light','<p>一卷冬天的照片，从一扇窗开始。天光穿过薄雾，树的影子沿着白墙慢慢移动。</p><h2>午后四点</h2><p>快门响起之前，我等了一会儿，让夕阳刚好落在屋檐上。</p>'],
 ['我的写作清单','让记录成为一个轻松的小习惯。','笔记','writing-list','<p>每天留出一点时间，给今天写三句话。</p><ul><li><p>一件让我停下脚步的小事</p></li><li><p>一个还没有答案的问题</p></li><li><p>明天最想做的事</p></li></ul><p>也可以只写一句，只要它属于今天。</p>']
 ].map(([title,summary,category,slug,body],i)=>postInfo({id:'sample-'+(i+1),title,summary,category,slug,html:body,status:'sample',cover:'/media/scene'+(i+1)+'.webp',tags:[category],updated:new Date(Date.now()-i*86400000).toISOString(),date:new Date(Date.now()-i*86400000-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)}));
 return {version:1,site:siteInfo({title:'我的博客',author:'作者',subtitle:'记录观察、思考与创作。',about:'你好，欢迎来到我的个人博客。'}),posts,connections:connections(),publishLog:[],rev:0};
}
export function checkPosts(posts){
 const seen=new Set(),ids=new Set();
 for(const p of posts){if(ids.has(p.id))throw Error('文章编号重复，未保存。');ids.add(p.id);if(p.status==='trash')continue;
  if(seen.has(p.slug))throw Error('有两篇文章的网址相同。请在文章设置里改一个网址。');seen.add(p.slug);
  if(p.status==='ready'&&(!p.title||!p.html.replace(/<img /g,'图片').replace(/<[^>]+>|&nbsp;/g,'').trim()))throw Error('请先填写标题和正文，或先存为草稿。')}
}
export function publicData(db,preview,focus){
 const all=db.posts.filter(p=>p.status!=='trash');
 const hasUser=all.some(p=>p.status!=='sample');
 const chosen=all.filter(p=>p.status==='ready'||(preview&&(p.id===focus||(!focus&&(!hasUser||p.status!=='sample')))));
 const posts=chosen.map(({status,previous,...p})=>({...p,title:p.title||'未命名草稿'}));
 return {site:db.site,posts};
}
export function mediaList(data){
 const set=new Set();if(data.site.avatar)set.add(data.site.avatar);
 for(const p of data.posts){if(p.cover)set.add(p.cover);
 for(const m of p.html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g))if(mediaRE.test(m[1]))set.add(m[1])}
 return [...set].map(x=>x.slice(7));
}
export function atomic(file,data){const tmp=file+'.'+id()+'.tmp';fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600});fs.renameSync(tmp,file)}
function parseData(text){
 // Older versions could stop halfway through a surrogate pair. Repair only
 // the in-memory string before it crosses the Swift JSON bridge.
 return JSON.parse(text,(key,v)=>{
  if(typeof v!=='string')return v;
  const value=v.toWellFormed();
  return key==='html'?restoreLegacyLinks(value):value;
 });
}
// Never convert damaged bytes to U+FFFD and then persist that loss on the
// next, unrelated save. JSON's historical escaped surrogates still use
// parseData's in-memory compatibility path above.
function strictUTF8(bytes){
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
 catch{throw Error('文件含有无效的 UTF-8 文字，已停止读取。请保留原文件并核对完好备份。')}
}
export function json(file){return parseData(strictUTF8(fs.readFileSync(file)))}
const record=x=>x&&typeof x==='object'&&!Array.isArray(x);
const text=x=>typeof x==='string';
export function validContent(site,posts){
 return record(site)&&text(site.title)&&!!site.title.trim()&&
  ['subtitle','author','about','url','email','avatar','theme','accent','font'].every(k=>site[k]===undefined||text(site[k]))&&
  ['showTags','showDate'].every(k=>site[k]===undefined||typeof site[k]==='boolean')&&
  (!site.avatar||mediaRE.test(site.avatar))&&Array.isArray(posts)&&posts.every(p=>
   record(p)&&text(p.id)&&/^[a-zA-Z0-9-]{4,50}$/.test(p.id)&&
   text(p.slug)&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug)&&
   ['title','html','category','summary','updated','date'].every(k=>text(p[k]))&&
   Number.isFinite(Date.parse(p.updated))&&Number.isFinite(Date.parse(p.date))&&
   Array.isArray(p.tags)&&p.tags.every(text)&&(p.cover===undefined||p.cover===''||text(p.cover)&&mediaRE.test(p.cover))&&
   (p.coverAlt===undefined||text(p.coverAlt))&&
   ['sample','ready','draft','trash'].includes(p.status));
}
// Check shape before handing values to the editor, but never rewrite old data on load.
export function loadLibrary(file){
 let db;
 const invalid='资料库格式不完整。请保留原文件，切换到其他站点或将完好备份恢复到新站点。';
 try{db=json(file)}catch(e){if(e instanceof SyntaxError)throw Error(invalid);throw e}
 if(!record(db))throw Error(invalid);
 if(db.version!==1)throw Error('无法识别这个版本的资料库，请检查星笺版本。');
 if(!Number.isSafeInteger(db.rev)||db.rev<0||!validContent(db.site,db.posts)||
    !Array.isArray(db.publishLog)||!db.publishLog.every(record)||!record(db.connections)||
    (db.publishTargets!==undefined&&(!Array.isArray(db.publishTargets)||!db.publishTargets.every(record)))||
    !['cf','gh','ssh'].every(k=>record(db.connections[k])&&Object.values(db.connections[k]).every(text)))throw Error(invalid);
 checkPosts(db.posts);
 return db;
}
const maxMediaBytes=180_000_000,maxBytes=300_000_000;
// A fixed-width checksum keeps backupSize exact. Keep the old envelope so
// older readers can still open a new backup. This detects accidental damage,
// not authorship. Hash the encoded media incrementally rather than building a
// second 300 MB string.
const envelope=(db,media)=>({format:'AstroDesk-1',site:db.site,posts:db.posts,media,integrity:1,sha256:'0'.repeat(64)});
function checksum(b){
 const h=createHash('sha256').update(JSON.stringify([b.format,b.site,b.posts]));
 for(const key of Object.keys(b.media).sort())h.update('\n').update(key).update('\n').update(b.media[key]);
 return h.digest('hex');
}
function inventory(root,db){
 const dir=join(root,'media'),files=[];
 let mediaBytes=0,estimatedBytes=Buffer.byteLength(JSON.stringify(envelope(db,{})));
 for(const name of fs.readdirSync(dir)){
  if(!mediaRE.test('/media/'+name))continue;
  const path=join(dir,name),stat=fs.lstatSync(path);
  if(!stat.isFile())throw Error('素材不是普通图片文件，请检查 '+name+'。');
  mediaBytes+=stat.size;
  // ASCII filename, JSON delimiters, comma and padded base64.
  estimatedBytes+=name.length+5+(files.length?1:0)+4*Math.ceil(stat.size/3);
  files.push({name,path});
 }
 return {files,size:{media:files.length,mediaBytes,estimatedBytes,maxMediaBytes,maxBytes}};
}
export function backupSize(root,db){return inventory(root,db).size}
function checkSize(mediaBytes,totalBytes){
 if(mediaBytes>maxMediaBytes||totalBytes>maxBytes)throw Error('整站备份上限为素材 180 MB、文件 300 MB。请正常退出后复制整个资料库文件夹。');
}
function explain(data,name){
 const article=data.posts.find(p=>mediaList({site:{},posts:[p]}).includes(name));
 const label=article?'《'+(article.title||'未命名草稿')+'》':data.site.avatar==='/media/'+name?'网站头像':'素材库';
 return label+' · '+name;
}
// Validate the complete image, including every animation frame. For imported
// assets also require the expected content-addressed filename.
export async function checkImage(name,bytes){
 const ext=path.extname(name).slice(1);
 if(!mediaRE.test('/media/'+name)||!bytes.length||
    (!/^scene[123]\./.test(name)&&name!==uid(bytes)+'.'+ext))throw Error('图片内容与文件名不符。');
 const sharp=(await import('sharp')).default;
 const image=sharp(bytes,{animated:true,failOn:'warning',limitInputPixels:100_000_000});
 const meta=await image.metadata();
 if(meta.format!==(ext==='jpg'?'jpeg':ext))throw Error('图片格式与扩展名不符。');
 await image.resize(1,1).raw().toBuffer();
}
export async function imageState(root,name){
 if(!mediaRE.test('/media/'+name))throw Error('素材名称无效。');
 const path=join(root,'media',name);
 const stat=fs.lstatSync(path,{throwIfNoEntry:false});
 if(!stat)return {status:'missing',bytes:0};
 if(!stat.isFile()||stat.size>maxMediaBytes)return {status:'unreadable',bytes:stat.size};
 let bytes;
 try{bytes=fs.readFileSync(path)}catch{return {status:'unreadable',bytes:stat.size}}
 const info={bytes:bytes.length,stamp:uid(bytes)};
 try{await checkImage(name,bytes);return {...info,status:'ok'}}
 catch{return {...info,status:'broken'}}
}
export async function verifyMedia(root,data,report){
 for(const name of mediaList(data)){
  const {status}=await imageState(root,name);
  if(status==='ok')continue;
  const issue=status==='missing'?'图片丢失':'图片已损坏或无法读取';
  const detail=explain(data,name)+'。请打开「素材库 → 素材体检」修复，或重新选择图片。';
  if(!report)throw Error(issue+'，'+detail);
  report.blocked=true;
  // inspect already identifies every missing image. For corrupt files give
  // the same direct link to the affected article.
  if(status==='missing'&&report.notes.some(n=>n.issue==='图片丢失'||n.issue==='头像文件不存在'))continue;
  const affected=data.posts.filter(p=>mediaList({site:{},posts:[p]}).includes(name));
  if(data.site.avatar==='/media/'+name)report.notes.push({level:'block',issue,detail:'网站头像 · '+name+'。请在素材体检中修复。',id:'',title:''});
  for(const p of affected)report.notes.push({level:'block',issue,detail:name+'。请在素材体检中修复或重新选择图片。',id:p.id,title:p.title});
 }
}
// Export, safety copies, preview and restore must agree on recoverability.
async function validateBackup(b){
 if(b?.format!=='AstroDesk-1'||!record(b.media)||!validContent(b.site,b.posts))throw Error('不是完整的星笺整站备份，请检查备份来源。');
 const {media}=b,posts=b.posts.map(postInfo),site=siteInfo(b.site);
 checkPosts(posts);
 for(const name of mediaList({site,posts})){
  if(!Object.hasOwn(media,name))throw Error('备份缺少图片，'+explain(b,name)+'。请找回原图或在原站重新选择图片。');
 }
 let mediaBytes=0;
 for(const [name,encoded] of Object.entries(media)){
  if(!mediaRE.test('/media/'+name)||typeof encoded!=='string')throw Error('备份中的图片名称或内容无效。');
  const bytes=Buffer.from(encoded,'base64');
  mediaBytes+=bytes.length;
  checkSize(mediaBytes,0);
  try{
   if(bytes.toString('base64')!==encoded)throw Error();
   await checkImage(name,bytes);
  }catch{
   throw Error('备份中的图片已损坏或无法解码，'+explain(b,name)+'。请找回完好的图片后重试。');
  }
 }
 return {site,posts,media,mediaBytes};
}
export async function backup(root,db,dir,receipt){
 dir=saveFolder(root,dir);
 const {files,size}=inventory(root,db);
 checkSize(size.mediaBytes,size.estimatedBytes);
 const disk=fs.statfsSync(dir);
 if(disk.bavail*disk.bsize<size.estimatedBytes)throw Error('备份磁盘空间不足，请更换文件夹。');
 const media={};
 for(const {name,path} of files)media[name]=fs.readFileSync(path).toString('base64');
 const b=envelope(db,media);
 await validateBackup(b);
 b.sha256=checksum(b);
 const body=JSON.stringify(b);
 checkSize(0,Buffer.byteLength(body));
 const file=join(dir,'星笺备份-'+now().replace(/[:.]/g,'-')+'-'+id().slice(0,4)+'.json');
 const fd=fs.openSync(file,'wx+',0o600);
 try{
  fs.writeFileSync(fd,body);
  fs.fsyncSync(fd);
  // Read the physical file back in chunks. A safety copy is usable only if
  // it contains exactly the same bytes as the validated JSON.
  const hash=createHash('sha256'),chunk=Buffer.allocUnsafe(256*1024);
  let offset=0,n;
  while((n=fs.readSync(fd,chunk,0,chunk.length,offset))>0){
   hash.update(chunk.subarray(0,n));
   offset+=n;
  }
  const digest=hash.digest('hex');
  if(digest!==createHash('sha256').update(body).digest('hex'))throw Error('备份写入校验失败。请检查磁盘或改选文件夹。');
  if(receipt)receipt.stamp=digest.slice(0,28);
 }catch(e){
  // Only remove the partial file reserved by this invocation.
  try{fs.unlinkSync(file)}catch{}
  throw e;
 }finally{fs.closeSync(fd)}
 return file;
}
const pendingName='.astrodesk-restore-pending';
export const manualBackupReceipt='last-manual-backup.json';
const swaps=['history','media','preview','api-settings.json'];

// The presence of next/studio.json is the rollback marker. A single rename
// commits the database only after the associated directories are in place.
// Every recovery step can be restarted after an interrupted worker.
export function recoverRestore(root){
 const pending=join(root,pendingName);
 if(!fs.existsSync(pending))return;
 const old=join(pending,'old'),next=join(pending,'next');
 if(![pending,old,next].every(p=>fs.lstatSync(p).isDirectory()))throw Error('恢复目录异常，请保留资料库副本后再检查。');
 const label=json(join(pending,'transaction.json')).id;
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(label))throw Error('恢复记录异常，请保留资料库副本后再检查。');
 if(fs.existsSync(join(next,'studio.json'))){
  for(const name of swaps){
   const staged=join(next,name),live=join(root,name),saved=join(old,name);
   if(!fs.existsSync(staged))fs.renameSync(live,staged);
   if(fs.existsSync(saved))fs.renameSync(saved,live);
  }
 }else{
  // History may refer to pictures absent from the new site. Keep them
  // together locally, outside the active media library and future exports.
  const archive=join(root,'backups','恢复前-'+label);
  fs.mkdirSync(archive,{recursive:true,mode:0o700});
  // The receipt belongs to the previous library. Archive it only after the
  // commit, outside swaps, so interrupted pre-RC6 journals still roll back.
  const auto=join(root,'auto-backup.json');
  if(fs.lstatSync(auto,{throwIfNoEntry:false})?.isFile())
   fs.renameSync(auto,join(archive,'auto-backup.json'));
  const receipt=join(root,manualBackupReceipt);
  if(fs.lstatSync(receipt,{throwIfNoEntry:false})?.isFile())
   fs.renameSync(receipt,join(archive,manualBackupReceipt));
  // An old preview can contain unrelated files saved by earlier versions.
  for(const name of ['history','media','preview']){
   const saved=join(old,name);
   if(fs.existsSync(saved))fs.renameSync(saved,join(archive,name));
  }
 }
 // Unregister the journal before discarding scratch files, so interrupted
 // cleanup is never mistaken for an interrupted restore.
 const retired=join(root,'.astrodesk-restore-done-'+id());
 fs.renameSync(pending,retired);
 try{fs.rmSync(retired,{recursive:true,force:true})}catch{}
}

async function readBackup(file,expected){
 if(typeof file!=='string'||!/\.json$/i.test(file))throw Error('文件格式不对。请选择扩展名为 .json 的星笺整站备份。');
 const stat=fs.statSync(file,{throwIfNoEntry:false});
 if(!stat)throw Error('找不到备份文件。请检查文件位置或重新连接备份磁盘。');
 if(!stat.isFile())throw Error('请选择单个 JSON 备份文件，不能选择文件夹。');
 if(stat.size>maxBytes)throw Error('所选备份超过 300 MB 上限，请选择其他完整备份。');
 const bytes=fs.readFileSync(file),stamp=uid(bytes);
 checkSize(0,bytes.length);
 if(expected!==undefined&&expected!==stamp)throw Error('备份已变化，请重新选择并核对。');
 let b;
 const source=strictUTF8(bytes);
 try{b=parseData(source)}catch{throw Error('备份文件格式不完整，请尝试使用其他备份。')}
 const valid=await validateBackup(b);
 const verified=Object.hasOwn(b,'sha256')||Object.hasOwn(b,'integrity');
 if(verified&&(b.integrity!==1||b.sha256!==checksum(b)))throw Error('备份内容的完整性校验失败。请保留原文件并选择完好的备份。');
 return {...valid,verified,bytes:bytes.length,stamp};
}
export async function previewBackup(file){
 const {site,posts,media,mediaBytes,bytes,stamp,verified}=await readBackup(file);
 return {title:site.title,posts:posts.length,trash:posts.filter(o=>o.status==='trash').length,media:Object.keys(media).length,mediaBytes,bytes,stamp,verified};
}
// Rehearsal and real restores share the exact same staging and read-back path.
// The scratch directory for a rehearsal is never registered as a workspace.
function stageRestore(next,restored,media,newSpace){
 fs.mkdirSync(next,{mode:0o700});
 for(const name of ['history','media','preview'])fs.mkdirSync(join(next,name),{mode:0o700});
 if(newSpace)fs.mkdirSync(join(next,'backups'),{mode:0o700});
 for(const [name,base64] of Object.entries(media)){
  const dest=join(next,'media',name),data=Buffer.from(base64,'base64');
  fs.writeFileSync(dest,data,{flag:'wx',mode:0o600});
  if(!fs.readFileSync(dest).equals(data))throw Error('还原后的素材回读不一致，已停止恢复。');
 }
 atomic(join(next,'api-settings.json'),JSON.stringify({enabled:false,baseURL:'',model:''}));
 const dbPath=join(next,'studio.json');
 atomic(dbPath,JSON.stringify(restored));
 const checked=loadLibrary(dbPath);
 if(JSON.stringify(checked)!==JSON.stringify(restored))throw Error('还原后的资料库回读不一致，已停止恢复。');
 return checked;
}
export async function previewRestore(file,stamp){
 if(!stamp)throw Error('请先选择并核对备份。');
 const source=await readBackup(file,stamp);
 const {site,posts,media}=source;
 const stage=fs.mkdtempSync(join(tmpdir(),'AstroDesk-restore-check-'));
 try{
  const checked=stageRestore(join(stage,'trial'),{version:1,rev:0,site,posts,connections:connections(),publishLog:[]},media,true);
  return {title:checked.site.title,posts:checked.posts.length,media:Object.keys(media).length,checkedAt:now()};
 }finally{fs.rmSync(stage,{recursive:true,force:true})}
}
export async function restore(root,file,db,{stamp,newSpace=false}={}){
 const {site,posts,media}=await readBackup(file,stamp);
 const restored={version:1,rev:newSpace?0:db.rev+1,site,posts,connections:connections(),publishLog:[]};
 const stage=fs.mkdtempSync(join(newSpace?path.dirname(root):root,'.astrodesk-restore-stage-'));
 const next=join(stage,'next'),pending=join(root,pendingName);
 let safety;
 try{
  fs.mkdirSync(join(stage,'old'),{mode:0o700});
  stageRestore(next,restored,media,newSpace);
  if(newSpace){
   const key=id(),dest=join(path.dirname(root),key);
   fs.renameSync(next,dest);
   try{fs.rmSync(stage,{recursive:true,force:true})}catch{}
   return {id:key,title:site.title};
  }
  atomic(join(stage,'transaction.json'),JSON.stringify({id:id()}));
  try{safety=await backup(root,db,join(root,'backups'))}
  catch(e){
   const why=e.code==='ENOSPC'?'请先释放磁盘空间。':['EACCES','EPERM'].includes(e.code)?'请检查 Mac 的文件访问权限。':e.message;
   throw Error('无法制作可恢复的原站副本，未替换当前站点。'+why);
  }
  fs.renameSync(stage,pending);
 }catch(error){
  fs.rmSync(stage,{recursive:true,force:true});
  throw error;
 }
 try{
  for(const name of swaps){
   const live=join(root,name);
   if(fs.existsSync(live))fs.renameSync(live,join(pending,'old',name));
   fs.renameSync(join(pending,'next',name),live);
  }
  fs.renameSync(join(pending,'next','studio.json'),join(root,'studio.json'));
 }catch(error){
  recoverRestore(root);
  throw error;
 }
 // Commit succeeded. If archiving is interrupted, resume on the next call.
 try{recoverRestore(root)}catch{}
 return {db:restored,safety};
}
