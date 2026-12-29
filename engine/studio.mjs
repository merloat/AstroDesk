import {validContact} from '../site/src/contact.mjs';
import {normalizeStoredLink} from './link.mjs';
import {fragmentId,isPageAnchor} from './anchors.mjs';
import {exercise} from './exercise.mjs'
import {sizeHints} from './size.mjs'
import fs from 'node:fs'
import {join,dirname,basename} from 'node:path'
import {seed,id,atomic,json,loadLibrary,postInfo,siteInfo,checkPosts,mediaRE,mediaList,uid,validContent,imageState,backupSize} from './data.mjs'
const wid=v=> /^(main|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(v)
const safeDir=f=>fs.existsSync(f)&&fs.lstatSync(f).isDirectory()
const safeFile=f=>fs.existsSync(f)&&fs.lstatSync(f).isFile()
export function spaces(action,p,{root,app,legacy}){
 const base=dirname(root),current=basename(root)
 if(!wid(current)||!safeDir(base))throw Error('请从星笺的站点切换器打开资料库。')
 if(action==='workspaceList'){
  const items=[]
  for(const key of fs.readdirSync(base)){
   const src=join(base,key)
   try{
    if(!wid(key)||!safeDir(src)||!safeFile(join(src,'studio.json')))continue;
    const d=loadLibrary(join(src,'studio.json'))
    items.push({id:key,title:d.site.title,url:d.site.url,posts:d.posts.filter(o=>!['trash','sample'].includes(o.status)).length,theme:d.site.theme})
   }catch{}
  }
  return {current,items:items.sort((a,b)=>Number(b.id===current)-Number(a.id===current)||a.title.localeCompare(b.title,'zh-CN')),legacy:!!(legacy&&safeDir(legacy)&&safeFile(join(legacy,'studio.json')))}
 }
 if(action==='workspaceImportPreview'||action==='workspaceImport')return importLegacy(base,legacy,p,action==='workspaceImportPreview')
 if(action!=='workspaceCreate')throw Error('此站点操作不可用。')
 const key=id(),dest=join(base,key),state=seed()
 let from=join(app,'ui/art'),files=['scene1.webp','scene2.webp','scene3.webp']
 if(p.practice){
  if(p.confirmed!==true||!String(p.practice.blog||'').trim())throw Error('请先确认新站点名称。')
  const sample=exercise(p.practice)
  state.site=sample.site
  state.posts=[postInfo({...sample.posts[0],id:id(),status:'draft'})]
  files=[]
 }else{
  if(!String(p.title||'').trim())throw Error('请填写站点名称。')
  state.site=siteInfo({title:p.title,author:p.author||'作者',theme:p.theme})
  if(!p.sample)state.posts=[]
 }
 fs.mkdirSync(dest,{mode:0o700});fs.mkdirSync(join(dest,'media'))
 for(const f of files)fs.copyFileSync(join(from,f),join(dest,'media',f),fs.constants.COPYFILE_EXCL)
 atomic(join(dest,'studio.json'),JSON.stringify(state))
 return {id:key,title:state.site.title,count:state.posts.length}
}
// Both preview and commit use the content and image checks used for backups.
// Never copy credentials or accept a partial migration without a matching preview.
async function importLegacy(base,legacy,p,preview){
 if(!preview&&p.confirmed!==true)throw Error('请先核对要迁移的旧站内容。')
 if(!legacy||!safeDir(legacy)||!safeFile(join(legacy,'studio.json'))||!safeDir(join(legacy,'media')))throw Error('未找到可导入的星笺 1 资料库。')
 const prev=json(join(legacy,'studio.json'))
 if(prev?.version!==1||!Array.isArray(prev.posts)||!validContent(prev.site,[]))throw Error('旧版网站设置或文章列表不完整。请保留原资料库并核对旧版备份。')
 const state=seed(),source=join(legacy,'media'),issues=[],files=new Map(),missing=new Set()
 state.site=siteInfo(prev.site);state.posts=[]
 const names=fs.readdirSync(source).filter(f=>mediaRE.test('/media/'+f)).sort()
 for(const name of names){
  const image=await imageState(legacy,name)
  if(image.status==='ok')files.set(name,image.stamp)
  else {missing.add(name);issues.push('损坏或无法读取的图片 · '+name)}
 }
 function unavailable(name){
  if(files.has(name))return false
  missing.add(name);return true
 }
 if(state.site.avatar&&unavailable(state.site.avatar.slice(7))){
  issues.push('头像不可用，新站会留空');state.site.avatar=''
 }
 const ids=new Set(),slugs=new Set()
 let rescued=0
 for(const [i,row] of prev.posts.entries()){
  const title=typeof row?.title==='string'&&row.title?row.title.slice(0,160):'第 '+(i+1)+' 篇'
  try{
   // Validate before normalization so a missing field cannot become an empty draft.
   if(!validContent(prev.site,[row]))throw Error('文章字段不完整')
   const post=postInfo(row)
   checkPosts([post])
   if(ids.has(post.id)||(post.status!=='trash'&&slugs.has(post.slug)))throw Error('编号或网址重复')
   const absent=mediaList({site:{},posts:[post]}).filter(unavailable)
   if(absent.length){
    if(post.cover&&absent.includes(post.cover.slice(7)))post.cover=post.coverAlt=''
    post.html=post.html.replace(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi,(tag,src)=>absent.includes(src.slice(7))?'':tag)
    if(post.status==='ready')post.status='draft'
    issues.push('《'+title+'》缺少 '+absent.length+' 张图片，保留可读内容 · '+absent.join('、'))
    rescued++
   }
   ids.add(post.id);if(post.status!=='trash')slugs.add(post.slug)
   state.posts.push(post)
  }catch(e){issues.push('跳过《'+title+'》 · '+e.message)}
 }
 checkPosts(state.posts)
 const skipped=prev.posts.length-state.posts.length,partial=issues.length>0
 const report={title:state.site.title,total:prev.posts.length,count:state.posts.length,skipped,rescued,
  media:files.size,damagedMedia:missing.size,partial,issues,stamp:uid(JSON.stringify([prev.site,prev.posts,[...files],issues]))}
 if(preview)return report
 if(p.stamp!==undefined&&p.stamp!==report.stamp)throw Error('旧版内容已变化，请重新检查后再迁移。')
 if(partial&&(p.partial!==true||p.stamp!==report.stamp))throw Error('旧版文章或图片不完整。请先检查，再选择仅复制可用内容。')
 if(skipped&&!state.posts.length)throw Error('没有可复制的文章。请先在旧版修复，原资料库保持不变。')
 const stage=fs.mkdtempSync(join(base,'.astrodesk-import-')),key=id()
 try{
  fs.mkdirSync(join(stage,'media'),{mode:0o700})
  for(const [name,stamp] of files){
   const src=join(source,name),dest=join(stage,'media',name)
   if(!safeFile(src))throw Error('旧版图片已变化，请重新检查。')
   fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL)
   if(uid(fs.readFileSync(dest))!==stamp)throw Error('旧版图片已变化，请重新检查。')
  }
  const size=backupSize(stage,state)
  if(size.mediaBytes>size.maxMediaBytes||size.estimatedBytes>size.maxBytes)throw Error('旧站超过整站备份容量，未迁移。请先保留完整的资料库副本并在旧版整理素材。')
  const path=join(stage,'studio.json')
  atomic(path,JSON.stringify(state))
  loadLibrary(path)
  fs.renameSync(stage,join(base,key))
 }catch(error){
  fs.rmSync(stage,{recursive:true,force:true});throw error
 }
 return {id:key,title:state.site.title,count:state.posts.length,partial,skipped,rescued}
}

export function favorite(action,p,root){
 const f=join(root,'favorites.json')
 let ids=safeFile(f)?json(f):[]
 if(action==='favoriteSet'){
  if(typeof p.id!=='string'||!/^[a-z0-9_.-]{1,150}$/i.test(p.id))throw Error('主题标识无效。')
  ids=ids.filter(x=>x!==p.id)
  if(p.on)ids.unshift(p.id)
  atomic(f,JSON.stringify(ids))
 }
 return ids
}
export async function palette(p,root){
 const name=String(p.cover||'')
 if(!/^\/catalog\/[a-f0-9-]+\.webp$/.test(name)||!safeDir(join(root,'catalog')))throw Error('请先在线获取主题缩略图。')
 const file=join(root,name)
 if(!safeFile(file))throw Error('未找到主题封面。')
 const sharp=(await import('sharp')).default
 const raw=await sharp(file,{limitInputPixels:16000000}).removeAlpha().toColourspace('srgb').resize(88,66,{fit:'fill'}).raw().toBuffer()
 const buckets=new Map()
 for(let i=0;i<raw.length;i+=3){
  const rgb=[raw[i],raw[i+1],raw[i+2]]
  const key=rgb.map(x=>x>>5).join(''),b=buckets.get(key)||[0,0,0,0]
  for(let j=0;j<3;j++)b[j]+=rgb[j]
  b[3]++
  buckets.set(key,b)
 }
 const colors=[...buckets.values()].map(([r,g,b,n])=>{
   const c=[r,g,b].map(x=>Math.round(x/n)),dif=Math.max(...c)-Math.min(...c)
   return {c,w:Math.log(n+1)*(dif+9)}
 }).sort((a,b)=>b.w-a.w)
 let picked=[]
 for(const {c} of colors)if(picked.length<5&&!picked.some(d=>Math.hypot(...d.map((v,k)=>v-c[k]))<48))picked.push(c)
 return picked.map(c=>'#'+c.map(x=>x.toString(16).padStart(2,'0')).join(''))
}
function cleanText(s){return String(s||'').replace(/<[^>]+>/g,' ').replace(/&nbsp;|\s+/g,' ').trim()}
export function inspect(db,root,{allowEmpty=false}={}){
 const ready=db.posts.filter(p=>p.status==='ready')
 const notes=[],titles=new Set()
 // Match Astro's directory output, including its explicit index.html forms.
 // Never treat a link as permission to copy a private image into the site.
 const assets=new Set(mediaList({site:db.site,posts:ready}))
 const pages=new Set(['/404.html','/robots.txt','/rss.xml','/sitemap.xml'])
 for(const page of ['','/about','/archive',...ready.map(p=>'/posts/'+p.slug)]){
  if(page)pages.add(page)
  pages.add(page+'/')
  pages.add(page+'/index.html')
 }
 const publicDir=join(import.meta.dirname,'..','site','public')
 for(const name of fs.readdirSync(publicDir,{recursive:true})){
  if(!name.startsWith('media/')&&safeFile(join(publicDir,name)))pages.add('/'+name)
 }
 const siteHost=db.site.url&&URL.canParse(db.site.url)?new URL(db.site.url).host:''
 const articles=new Map(ready.map(post=>[post.slug,post]))
 const targets=new Map()
 function checkAnchor(href,target,source){
  const id=fragmentId(href)
  if(!target||isPageAnchor(id))return
  if(!targets.has(target))targets.set(target,new Set(
   Array.from(target.html.matchAll(/<h[1-4]\s+id="([^"]+)"/g),m=>m[1])))
  if(!targets.get(target).has(id)){
   const prefix=target===source?'':'《'+target.title+'》中'
   add('hint','未找到页内目标',prefix+'找不到 '+(id?'#'+id:href)+'。请在编辑器中选中链接，按 ⌘K 重新指定标题或修改网址。',source)
  }
 }
 function checkPath(path,o){
  if(pages.has(path))return
  if(path.startsWith('/media/')){
   if(!mediaRE.test(path)||!safeFile(join(root,path))){
    add('hint','站内图片链接可能失效',path+' 找不到对应图片，请检查地址或重新插入图片。',o)
   }else if(!assets.has(path.slice(7))){
    add('hint','链接指向未发布的图片',path+' 仅在本机可用。如需公开，请将图片插入可发布文章，再检查链接。',o)
   }
   return
  }
  add('hint',path.startsWith('/posts/')?'站内文章链接可能失效':'站内链接可能失效',path+' 不在本次发布清单。',o)
 }
 const add=(level,issue,detail,o)=>notes.push({level,issue,detail,id:o?.id||'',title:o?.title||''})
 if(!ready.length&&!allowEmpty)add('block','没有可发布文章','先把一篇文章设为可发布。')
 if(!db.site.url)add('hint','还没设置正式网址','首次部署后填写网址并重新发布，才能生成完整的订阅与站点地图。')
 if(db.site.email&&!validContact(db.site.email))add('block','请检查联系邮箱','在网站设置里修正联系邮箱或将它留空。')
 else if(db.site.email)add('notice','邮箱将公开','请确认「关于我」里的联系邮箱适合公开展示。')
 if(db.site.avatar&&!safeFile(join(root,db.site.avatar)))add('block','头像文件不存在','请重新选择头像。')
 let links=0
 for(const o of ready){
  if(!o.title||(!cleanText(o.html)&&!/<img /.test(o.html)))add('block','标题或正文为空','请检查这篇文章。',o)
  const key=o.title.trim().toLowerCase()
  if(titles.has(key))add('hint','存在同名文章','建议用不同标题帮助读者区分。',o)
  titles.add(key)
  if(!o.summary)add('hint','没有摘要','留空会自动摘取正文，也可以连接 AI 服务生成摘要。',o)
  if(!o.category||!o.tags?.length)add('hint','分类或标签为空','补上更方便归档和搜索。',o)
  if(o.cover&&!o.coverAlt)add('hint','封面没有图片说明','可以补一条描述，让使用读屏软件的访客也能了解封面。',o)
  if(!o.cover&&['lens','blog'].includes(db.site.theme))add('hint','图集缺少封面','选一张封面可以改善首页排版。',o)
  if([...(o.html||'').matchAll(/<img\b[^>]*>/g)].some(m=>!/\balt="[^"]+"/.test(m[0])))add('hint','正文有未描述的图片','在正文中选中图片后填写说明。',o)
  for(const file of mediaList({site:{},posts:[o]}))if(!safeFile(join(root,'media',file)))add('block','图片丢失','请重新插入缺少的图片。',o)
  if(/\b(?:TODO|TBD|FIXME)\b|待补充|待核实|此处插入|这里填写/.test(cleanText(o.html)))add('hint','可能还有编写标记','请检查文中是否留有待补充或待核实的文字。',o)
  for(const a of o.html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)){
   links++;try{
    if(!normalizeStoredLink(a[1]))throw Error()
    if(a[1].startsWith('#')){
     checkAnchor(a[1],o,o)
     continue
    }
    const relative=a[1].startsWith('/')&&!a[1].startsWith('//')
    const u=new URL(a[1],relative?(db.site.url||'https://astrodesk.invalid'):undefined)
    if(['mailto:','tel:'].includes(u.protocol))continue
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password||/^\.+$/.test(u.hostname))throw Error()
    if(relative||u.host===siteHost){
     const path=decodeURI(u.pathname)
     checkPath(path,o)
     const article=u.hash&&path.match(/^\/posts\/([^/]+)(?:\/(?:index\.html)?)?$/)
     if(article)checkAnchor(u.hash,articles.get(article[1]),o)
    }
    else if(['localhost','127.0.0.1','example.com','example.org'].includes(u.hostname))add('hint','发现本地或示例链接','请核对 '+u.hostname+' 是否应出现在正式网页。',o)
   }catch{add('hint','有链接格式异常','请在编辑器内检查链接。',o)}
  }
 }
 notes.push(...sizeHints({site:db.site,posts:ready}))
 return {count:ready.length,assets:assets.size,links,notes,blocked:notes.some(n=>n.level==='block')}
}
