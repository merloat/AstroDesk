import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import clean from 'sanitize-html';
import {MAX_POST_HTML,truncate} from './limits.mjs';
import {normalizeLink,restoreLegacyLinks} from './link.mjs';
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
  const result=clean(input,{
    allowedTags:'p h1 h2 h3 h4 strong b em i s u del ul li ol blockquote pre code img a br hr mark'.split(' '),
    allowedAttributes:{a:['href','rel','title'],img:['src','alt','title'],ol:['start']},
    allowedSchemes:['https','http','mailto'],allowProtocolRelative:false,
    transformTags:{a:(tag,attrs)=>({tagName:'a',attribs:{href:normalizeLink(attrs.href),rel:'noopener noreferrer'}})},
    exclusiveFilter:f=>f.tag==='img'&&!pic(f.attribs.src),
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
export function json(file){return parseData(fs.readFileSync(file,'utf8'))}
export function backup(root,db,dir){
 const media={};
 let bytes=0;
 for(const f of fs.readdirSync(join(root,'media'))){if(!mediaRE.test('/media/'+f))continue;
 const file=join(root,'media',f);bytes+=fs.statSync(file).size;
 if(bytes>180000000)throw Error('素材库超过 180 MB，请从数据文件夹手动复制整站备份。');
 media[f]=fs.readFileSync(file).toString('base64')}
 const file=join(dir,'星笺备份-'+now().replace(/[:.]/g,'-')+'-'+id().slice(0,4)+'.json');
 fs.writeFileSync(file,JSON.stringify({format:'AstroDesk-1',site:db.site,posts:db.posts,media}),{flag:'wx',mode:0o600});return file;
}
const pendingName='.astrodesk-restore-pending';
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
  for(const name of ['history','media']){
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

function readBackup(file,expected){
 if(!file.endsWith('.json')||fs.statSync(file).size>300000000)throw Error('请选择小于 300 MB 的星笺 JSON 备份。');
 const bytes=fs.readFileSync(file),stamp=uid(bytes);
 if(expected!==undefined&&expected!==stamp)throw Error('备份已变化，请重新选择并核对。');
 const b=parseData(bytes.toString('utf8'));if(b.format!=='AstroDesk-1'||!Array.isArray(b.posts)||!b.site||!b.media)throw Error('这个文件不是星笺的整站备份。');
 const posts=b.posts.map(postInfo),site=siteInfo(b.site);checkPosts(posts);
 if(typeof b.media!=='object'||Array.isArray(b.media))throw Error('备份中的素材库格式无效。');
 for(const f of mediaList({site,posts}))if(!Object.hasOwn(b.media,f))throw Error('备份缺少图片，请重新导出完整备份。');
 return {site,posts,media:b.media,stamp};
}
export function previewBackup(file){
 const {site,posts,media,stamp}=readBackup(file);
 return {title:site.title,posts:posts.length,trash:posts.filter(o=>o.status==='trash').length,media:Object.keys(media).length,stamp};
}
export function restore(root,file,db,{stamp,newSpace=false}={}){
 const {site,posts,media}=readBackup(file,stamp);
 const restored={version:1,rev:db.rev+1,site,posts,connections:connections(),publishLog:[]};
 const stage=fs.mkdtempSync(join(newSpace?path.dirname(root):root,'.astrodesk-restore-stage-'));
 const next=join(stage,'next'),pending=join(root,pendingName);
 let safety;
 try{
  fs.mkdirSync(join(stage,'old'),{mode:0o700});
  fs.mkdirSync(next,{mode:0o700});
  for(const name of ['history','media','preview'])fs.mkdirSync(join(next,name),{mode:0o700});
  for(const [name,base64] of Object.entries(media)){
   if(!mediaRE.test('/media/'+name)||typeof base64!=='string')throw Error('备份中的图片名称或内容无效。');
   const data=Buffer.from(base64,'base64');
   if(!/^scene[123]\.webp$/.test(name)&&name!==uid(data)+'.webp')throw Error('备份中的图片已损坏。');
   if(data.toString('ascii',0,4)!=='RIFF'||data.toString('ascii',8,12)!=='WEBP')throw Error('备份中的图片格式无效。');
   fs.writeFileSync(join(next,'media',name),data,{flag:'wx',mode:0o600});
  }
  atomic(join(next,'api-settings.json'),JSON.stringify({enabled:false,baseURL:'',model:''}));
  if(newSpace){
   const key=id(),dest=join(path.dirname(root),key);
   fs.mkdirSync(join(next,'backups'),{mode:0o700});
   atomic(join(next,'studio.json'),JSON.stringify({...restored,rev:0}));
   fs.renameSync(next,dest);
   try{fs.rmSync(stage,{recursive:true,force:true})}catch{}
   return {id:key,title:site.title};
  }
  atomic(join(next,'studio.json'),JSON.stringify(restored));
  atomic(join(stage,'transaction.json'),JSON.stringify({id:id()}));
  safety=backup(root,db,join(root,'backups'));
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
