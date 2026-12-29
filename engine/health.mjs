import fs from 'node:fs'
import {join,basename,isAbsolute} from 'node:path'
import {id,now,uid,postInfo,json,atomic,backupSize,mediaList,mediaRE,checkImage,imageState,manualBackupReceipt as receipt} from './data.mjs'
import {MAX_POST_HTML} from './limits.mjs'

const nameRE=/^[a-zA-Z0-9-]{4,50}$/
const snapshotRE=/^\d+\.json$/
const stat=path=>fs.lstatSync(path,{throwIfNoEntry:false})
const location=(root,src)=>{
 if(typeof src!=='string'||!mediaRE.test(src))throw Error('素材路径无效，请重新体检。')
 return join(root,src)
}
export function validSnapshot(row,id){
 return row?.id===id&&typeof row.title==='string'&&typeof row.html==='string'&&row.html.length<=MAX_POST_HTML&&
  (!row.cover||typeof row.cover==='string'&&mediaRE.test(row.cover))&&
  (!row.slug||typeof row.slug==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(row.slug))&&
  (row.tags===undefined||Array.isArray(row.tags)&&row.tags.every(tag=>typeof tag==='string'))
}
function collectHistory(root,visit,offset=0,limit=Infinity){
 const history=join(root,'history')
 let files=0,bytes=0,damagedHistory=0,checked=0
 for(const entry of fs.readdirSync(history,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
  if(!nameRE.test(entry.name)||!entry.isDirectory())continue
  const dir=join(history,entry.name)
  for(const file of fs.readdirSync(dir).sort()){
   if(!snapshotRE.test(file))continue
   const path=join(dir,file)
   const read=files>=offset&&checked<limit
   files++
   if(read)checked++
   try{
    const s=stat(path)
    if(!s?.isFile())throw Error()
    bytes+=s.size
    if(!read)continue
    const row=json(path)
    if(!validSnapshot(row,entry.name))throw Error()
    visit?.(row)
   }catch{if(read)damagedHistory++}
  }
 }
 return {files,bytes,damagedHistory,checked,checkedAt:now(),more:offset+checked<files}
}

export function rememberBackup(root,file){
 // A failure writing the optional receipt never invalidates a checked backup.
 try{
  const row={name:basename(file),time:now(),bytes:stat(file).size,verified:true}
  atomic(join(root,receipt),JSON.stringify(row))
 }catch{}
}
export function recoveryInfo(root,deep=false,offset=0){
 let lastBackup=null
 try{
  const path=join(root,receipt)
  if(stat(path)?.isFile()){
   const row=json(path)
   if(typeof row?.name==='string'&&row.name===basename(row.name)&&typeof row.time==='string'&&Number.isFinite(Date.parse(row.time))&&Number.isSafeInteger(row.bytes)&&row.verified===true)
    lastBackup={name:row.name,time:row.time,bytes:row.bytes,verified:true}
  }
 }catch{}
 // Keep each scan bounded so it yields the library lock between pages.
 const start=Number.isSafeInteger(offset)&&offset>0&&!deep?offset:0
 return {...collectHistory(root,null,start,deep?Infinity:64),lastBackup}
}

export async function historyMedia(root,post){
 const problems=[]
 for(const name of mediaList({site:{},posts:[post]})){
  const {status}=await imageState(root,name)
  if(status!=='ok')problems.push({src:'/media/'+name,status})
 }
 return problems
}

export function writeDraftFile(path,content){
 const bytes=Buffer.from(content,'utf8')
 fs.writeFileSync(path,bytes,{flag:'wx',mode:0o600,flush:true})
 if(!fs.readFileSync(path).equals(bytes))throw Error('导出全文回读不一致。请保留当前编辑内容，换一个文件夹重新导出。')
}

export async function readDraft(root,file){
 const info=typeof file==='string'&&isAbsolute(file)&&/\.json$/i.test(file)&&stat(file)
 if(!info||!info.isFile()||info.size>80_000_000)throw Error('请选择不超过 80 MB 的「未保存稿.json」。')
 let draft
 try{draft=json(file)}catch{throw Error('未保存稿无法读取，请保留原文件并查看旁边的「全文.txt」。')}
 if(draft?.format!=='AstroDesk-draft'||typeof draft.title!=='string'||typeof draft.html!=='string'||!draft.fields||typeof draft.fields!=='object'||Array.isArray(draft.fields))
  throw Error('请从「导出全文」生成的文件夹选择「未保存稿.json」。整站备份请使用恢复备份。')
 if(draft.html.length>MAX_POST_HTML)throw Error('正文超出单篇容量。请保留原文件，从「全文.txt」分段复制到多篇草稿中。')
 // Never accept identifiers, status or an existing URL from an imported file.
 const post=postInfo({...draft.fields,id:id(),slug:'',title:draft.title,html:draft.html,updated:now(),status:'draft',previous:'draft'})
 const missing=[]
 for(const name of mediaList({site:{},posts:[post]})){
  if((await imageState(root,name)).status!=='ok')missing.push(name)
 }
 const roles={}
 mediaUse({site:{}},post,(src,role)=>{roles[basename(src)]=role})
 return {post,missing,roles,stamp:uid(JSON.stringify([draft,missing]))}
}

// Decode all selections before changing the library. Picking or cancelling
// never imports an image. Only the new, uncommitted draft receives new URLs.
export async function restoreDraftImages(root,db,p,post,missing,decodeImage){
 if(p.mode==='text'){
  post.cover=post.coverAlt=''
  post.html=post.html.replace(/<img\b[^>]*>/gi,'')
  return
 }
 if(p.mode!=='replace'||missing.some(name=>typeof p.replacements?.[name]!=='string'||!isAbsolute(p.replacements[name])))
  throw Error('请为每一项选择替代图片，或仅恢复文字。')
 const map=new Map(),images=new Map()
 const cap=backupSize(root,db)
 let total=cap.mediaBytes
 for(const name of missing){
  const bytes=await decodeImage({path:p.replacements[name]})
  const src='/media/'+uid(bytes)+'.webp'
  map.set('/media/'+name,src)
  if(images.has(src))continue
  if(!stat(join(root,src)))total+=bytes.length
  if(total>cap.maxMediaBytes)throw Error('补图后将超过整站备份图片上限。请缩小图片或仅恢复文字。')
  images.set(src,bytes)
 }
 if(map.has(post.cover))post.cover=map.get(post.cover)
 post.html=post.html.replace(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi,(tag,src)=>
   map.has(src)?tag.replace('src="'+src+'"','src="'+map.get(src)+'"'):tag)
 // Recheck the final body after replacing shorter illustration names.
 post.html=postInfo(post).html
 for(const bytes of images.values())await storeImage(root,db,{},bytes)
}

function mediaUse(db,post,record){
 const roles=new Map()
 function add(src,role){
  if(!mediaRE.test(src))return
  if(!roles.has(src))roles.set(src,new Set())
  roles.get(src).add(role)
 }
 if(post.cover)add(post.cover,'封面')
 for(const m of post.html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g))add(m[1],'正文')
 // A link does not make this file public, but still protects it from isolation.
 for(const m of post.html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)){
  try{
   const base=new URL(db.site.url||'https://astrodesk.invalid')
   const url=new URL(m[1],base)
   if(url.host===base.host)add(decodeURI(url.pathname),'链接')
  }catch{}
 }
 for(const [src,rolesUsed] of roles)record(src,[...rolesUsed].join('、'))
}

function usage(root,db,names){
 const map=new Map()
 function entry(src){
  if(!map.has(src))map.set(src,{src,refs:[],history:0})
  return map.get(src)
 }
 for(const name of names)entry('/media/'+name)
 if(db.site.avatar)entry(db.site.avatar).refs.push({title:'网站头像',role:'头像',status:'site'})
 for(const post of db.posts)mediaUse(db,post,(src,role)=>entry(src).refs.push({id:post.id,title:post.title,role,status:post.status}))
 // A missing file may be referenced only by an old version. Start its row
 // from the reference itself rather than from the current media directory.
 const stats=collectHistory(root,post=>mediaUse(db,post,src=>{
  const item=entry(src)
  item.history++
  if(!item.historyTitle)item.historyTitle=post.title||'未命名草稿'
 }))
 return {map,stats}
}

export async function mediaAudit(root,db){
 const dir=join(root,'media')
 const names=fs.readdirSync(dir).filter(n=>mediaRE.test('/media/'+n))
 const {map,stats}=usage(root,db,names)
 const items=[]
 let bytes=0
 for(const row of map.values()){
  const state=await imageState(root,basename(row.src))
  bytes+=state.bytes
  items.push({...row,...state})
 }
 items.sort((a,b)=>Number(a.status==='ok')-Number(b.status==='ok')||b.bytes-a.bytes)
 return {items,bytes,damagedHistory:stats.damagedHistory,checkedAt:stats.checkedAt,rev:db.rev}
}

const changed='素材已经变化，请重新体检。'
const savedFolder=(root,label)=>fs.mkdtempSync(join(root,'backups',label+'-'))
export async function isolateMedia(root,db,p){
 const path=location(root,p.src)
 if(!p.confirmed||p.rev!==db.rev)throw Error('请重新确认隔离的图片。')
 const state=await imageState(root,basename(p.src))
 if(state.status!=='broken'||p.stamp!==state.stamp)throw Error(changed)
 const {map,stats}=usage(root,db,[basename(p.src)])
 const item=map.get(p.src)
 if(item.refs.length)throw Error('图片仍有引用，不能隔离。请先在相关文章或网站设置中换图。')
 if((item.history||stats.damagedHistory)&&p.confirmHistory!==true)throw Error('请先核对历史版本中的素材引用。')
 if(!stat(path)?.isFile()||uid(fs.readFileSync(path))!==state.stamp)throw Error(changed)
 const dir=savedFolder(root,'素材隔离')
 fs.renameSync(path,join(dir,basename(path)))
 return {folder:basename(dir)}
}

// Exact copies of pre-RC6 JPG/PNG/WebP media can be restored byte-for-byte.
// Originals from the camera are normalized by the existing import path first.
export function exactRepair(p,app){
 if(!p.repair)return
 if(!p.confirmed||!mediaRE.test(p.repair))throw Error('请在素材体检中核对需要修复的图片。')
 const name=basename(p.repair)
 if(/^scene[123]\.webp$/.test(name))return fs.readFileSync(join(app,'ui/art',name))
 if(/^scene/.test(name))throw Error('无法自动匹配此旧版插画，请在原文中重新选图。')
 if(typeof p.path==='string'&&isAbsolute(p.path)){
  const file=stat(p.path)
  if(file?.isFile()&&file.size<=60_000_000){
   const bytes=fs.readFileSync(p.path)
   if(name.split('.')[0]===uid(bytes))return bytes
  }
 }
}
export async function storeImage(root,db,p,bytes){
 const src=p.repair||'/media/'+uid(bytes)+'.webp'
 const dest=location(root,src),name=basename(src)
 try{await checkImage(name,bytes)}
 catch{throw Error(p.repair?'所选原图与这项素材不匹配。请找回原始图片或备份中的同名文件。':'导入的图片无法完整解码，请换一张原图。')}
 const current=await imageState(root,name)
 if(p.repair){
  if(!p.confirmed||p.rev!==db.rev||current.stamp!==p.stamp)throw Error(changed)
 }
 if(current.status==='ok')return src
 if(current.status==='unreadable')throw Error('原文件无法安全读取。请检查文件权限和磁盘。')
 if(current.status==='missing'){
  // Never leave a truncated, discoverable asset after a full disk. Publish
  // only the complete file and refuse to replace a concurrent import.
  const pending=dest+'.'+id()+'.tmp'
  try{
   fs.writeFileSync(pending,bytes,{flag:'wx',mode:0o600,flush:true})
   fs.linkSync(pending,dest)
  }finally{try{fs.unlinkSync(pending)}catch{}}
 }else{
  // Keep an exact copy before atomically healing a known content address.
  // A different source cannot replace the bytes of an existing image.
  const folder=savedFolder(root,'素材修复前')
  const saved=join(folder,name)
  fs.copyFileSync(dest,saved,fs.constants.COPYFILE_EXCL)
  if(uid(fs.readFileSync(saved))!==current.stamp||!stat(dest)?.isFile()||uid(fs.readFileSync(dest))!==current.stamp)throw Error(changed)
  atomic(dest,bytes)
 }
 return src
}
