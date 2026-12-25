// Astro Developer Portal catalogue. No crawling, third-party HTML, purchase links,
// code execution, arbitrary network destinations, or article data in requests.
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { join } from 'node:path'
import { isIP } from 'node:net'
import { truncate } from './limits.mjs'

const portal = 'https://portal.astro.build/api/themes'
const bucket = 'https://storage.googleapis.com/dev-portal-bucket/'
const coverAPI = 'https://astro.build/_image?'
const MB = 1024 * 1024
const validSlug = s => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,139}$/.test(s)
const validImage = s => typeof s === 'string' && /^[A-Za-z0-9@_-][A-Za-z0-9._@-]{0,190}\.(webp|png|jpg|jpeg|avif)$/i.test(s)
const safeText = (s,n=96) => typeof s==='string' ? truncate(s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim(),n) : ''
const validDate = s => typeof s==='string' && Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : ''
const home = id => 'https://astro.build/themes/details/'+id+'/'
const price = free => free?'免费':'付费 · 以官网为准'
const digest = s => createHash('sha256').update(s).digest('hex').slice(0,32)
const fold = v => v.toLowerCase().normalize('NFKC').replace(/[\s\-_]+/gu,'')
const number = (s,d,max) => Math.max(1,Math.min(max,Math.floor(Number(s)) || d))
function external(value, code=false) {
  // Links go to the external browser only when the user asks.
  if (typeof value!=='string' || value.length>1200) return ''
  try {
    const u=new URL(value)
    const h=u.hostname
    if(u.protocol!=='https:'||u.username||u.password||u.port||!h.includes('.')||isIP(h)||h.startsWith('[')||h.endsWith('.')||
      /(?:^|\.)(localhost|local|internal|lan|home|corp|invalid|test|onion)$/.test(h))return ''
    if(code && !['github.com','gitlab.com','codeberg.org','bitbucket.org','gitee.com'].includes(h))return ''
    if(code && u.pathname.split('/').filter(Boolean).length<2)return ''
    u.search='';u.hash=''
    return u.href
  }catch{return ''}
}
function clean(input) {
  if (!input || !validSlug(input.id) || typeof input.free!=='boolean') return null
  const name=safeText(input.name,160)
  if(!name)return null
  const tags=Array.isArray(input.tags)?[...new Set(input.tags.map(t=>safeText(t,32)).filter(Boolean))].slice(0,12):[]
  return {id:input.id,name,author:safeText(input.author)||'未署名',free:input.free,tags,
    ...(typeof input.description==='string'?{description:safeText(input.description,380)}:{}),
    updated:validDate(input.updated),image:validImage(input.image)?input.image:'',
    preview:external(input.preview),repo:input.free?external(input.repo,true):''}
}
function providerItem(entry,starter,blogs) {
  const t=entry?.Theme
  if(!validSlug(t?.slug)||typeof t.paid!=='boolean')return null
  const known=starter.get(t.slug)
  const tags=new Set(known?.tags||[])
  if(blogs.has(t.slug))tags.add('Blog')
  if(entry.Author?.name==='Astro')tags.add('Official')
  const image=typeof t.image==='string'&&t.image.startsWith(bucket)?t.image.slice(bucket.length):''
  return clean({id:t.slug,name:t.title,author:entry.Author?.name,free:!t.paid,updated:t.updatedAt,tags:[...tags],image,
    preview:t.demoUrl??known?.preview,repo:t.repoUrl??known?.repo})
}

function exists(path,limit) {
  try{const file=fs.lstatSync(path);return file.isFile()&&file.size>0&&file.size<=limit}catch{return false}
}
function read(path,limit=5*MB) {
  if(!exists(path,limit))return null
  try{return JSON.parse(fs.readFileSync(path,'utf8'))}catch{return null}
}
function save(path,value) {
  const tmp=path+'.'+randomUUID()+'.tmp'
  try {
    fs.writeFileSync(tmp,Buffer.isBuffer(value)?value:JSON.stringify(value),{mode:0o600,flag:'wx'})
    fs.renameSync(tmp,path)
  }catch(e){try{fs.unlinkSync(tmp)}catch{};throw e}
}
function index(data) {
  if(!data||!validDate(data.updated)||!Array.isArray(data.items)||data.items.length>12000)return null
  const items=data.items.map(clean).filter(Boolean)
  return items.length?{updated:validDate(data.updated),items}:null
}
async function download(request,url,{max,signal,image=false}) {
  const res=await request(url,{method:'GET',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal,
    headers:{'Accept':image?'image/webp':'application/json','User-Agent':'AstroDesk/2.0 (Mac; user-initiated catalogue)'}})
  const type=(res.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()
  if(!res.ok||!res.body||type!==(image?'image/webp':'application/json')||Number(res.headers.get('content-length'))>max){
    await res.body?.cancel().catch(()=>{})
    throw Error('目录暂不可用。')
  }
  const chunks=[]
  let size=0
  for await(const buf of res.body){
    size+=buf.byteLength
    if(size>max)throw Error('目录响应过大。')
    chunks.push(buf)
  }
  const data=Buffer.concat(chunks)
  return image?data:JSON.parse(data.toString('utf8'))
}
async function refreshIndex(request,starter) {
  const options={signal:AbortSignal.timeout(14500),max:8*MB}
  const [all,blogs]=await Promise.all([
    download(request,portal,options),
    download(request,portal+'?categories%5B%5D=blog',options).catch(()=>null)
  ])
  if(!Array.isArray(all)||!all.length||all.length>12000)throw Error('目录格式有变化。')
  const filtered=Array.isArray(blogs)&&blogs.length>0&&blogs.length<all.length
  const blogIds=new Set((filtered?blogs:[]).map(a=>a?.Theme?.slug).filter(validSlug))
  const items=new Map()
  for(const entry of all){const row=providerItem(entry,starter,blogIds);if(row)items.set(row.id,row)}
  if(!items.size||items.size<all.length*.8)throw Error('未能校验目录。')
  // Prioritise local adapters only when the official catalogue still lists them.
  const order=['astropaper','blog','fuwari','astronano']
  const list=[...order.map(id=>items.get(id)).filter(Boolean),...[...items.values()].filter(row=>!order.includes(row.id))]
  return {updated:new Date().toISOString(),items:list,filtered}
}
async function getCover(row,ctx,signal) {
  if(!row.image)return ''
  const filename=digest(row.image)+'.webp'
  const local=join(ctx.dir,filename)
  if(!exists(local,MB)){
    if(!signal||signal.aborted)return ''
    // Ask the same image optimizer, size and format as the official website.
    const url=coverAPI+new URLSearchParams({href:bucket+row.image,w:'600',h:'338',f:'webp'})
    const bytes=await download(ctx.request,url,{max:MB,signal,image:true})
    if(bytes.subarray(0,4).toString()!=='RIFF'||bytes.subarray(8,12).toString()!=='WEBP')return ''
    const sharp=(await import('sharp')).default
    const m=await sharp(bytes,{limitInputPixels:600*360}).metadata()
    if(m.format!=='webp'||m.width>600||m.height>360||m.pages>1)return ''
    save(local,bytes)
  }
  return '/catalog/'+filename
}
function detailPath(ctx,id){return join(ctx.dir,'detail-'+digest(id)+'.json')}
function detailCached(row,ctx) {
  const record=read(detailPath(ctx,row.id),16384)
  const stored=clean(record?.item)
  if(!stored||stored.id!==row.id||stored.free!==row.free||(row.updated&&stored.updated<row.updated))return row
  return {...row,...stored,cachedAt:validDate(record.cachedAt)}
}
function visible(row,cover) {
  const {image,description,cachedAt,...item}=row
  return {...item,url:home(item.id),price:price(item.free),cover}
}
async function currentPage(rows,ctx,online) {
  const out=Array(rows.length)
  const stop=online?AbortSignal.timeout(9500):null
  let cursor=0
  async function worker(){
    while(cursor<rows.length){
      const idx=cursor++
      const row=detailCached(rows[idx],ctx)
      const cover=await getCover(row,ctx,stop).catch(()=>'')
      out[idx]=visible(row,cover)
    }
  }
  await Promise.all(Array.from({length:Math.min(4,rows.length)},worker))
  return out
}

export async function catalog(action,payload={},ctx) {
  if(!['catalogList','catalogDetail'].includes(action))throw Error('未知主题操作。')
  const starter=index(read(join(ctx.app,'catalog','starter.json')))
  if(!starter)throw Error('未找到内置主题索引，请检查应用是否完整。')
  const dir=join(ctx.root,'catalog')
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  if(!fs.lstatSync(dir).isDirectory())throw Error('主题缓存路径无效。')
  const request=ctx.fetch||globalThis.fetch
  const state={dir,request}
  const cachePath=join(dir,'index-v1.json')
  const cached=read(cachePath)
  let data=index(cached)
  let source=data?'cache':'bundled'
  let message=''
  const builtin=new Map(starter.items.map(row=>[row.id,row]))
  if(!data)data=starter

  if(action==='catalogDetail'){
    const id=payload.id
    if(!validSlug(id))throw Error('主题编号无效。')
    let row=data.items.find(item=>item.id===id)||builtin.get(id)
    if(!row)throw Error('未找到此主题，请先刷新目录。')
    const local=detailCached(row,state)
    if(local!==row)source='cache'
    row=local
    if(payload.refresh===true){
      try{
        const entry=await download(request,portal+'/details?slug='+encodeURIComponent(id),{max:MB,signal:AbortSignal.timeout(9000)})
        const result=providerItem(entry,builtin,new Set(row.tags.includes('Blog')?[id]:[]))
        // Do not overwrite the last good detail with a stale server replica.
        if(!result||result.id!==id||(row.updated&&result.updated<row.updated))throw Error()
        const sameVersion=row.updated===result.updated&&row.free===result.free
        result.description=safeText(entry.Theme.description,380)||(sameVersion?row.description:'')||''
        if(!result.image&&sameVersion)result.image=row.image
        const cachedAt=new Date().toISOString()
        row={...result,cachedAt}
        source='live'
        try{save(detailPath(state,id),{item:result,cachedAt})}catch{message='详情已加载，缓存保存失败。'}
      }catch{message='暂时无法更新主题详情，当前显示本机信息。'}
    }
    // Do not re-read older fields if writing this fresh response failed.
    const stop=payload.refresh===true&&payload.covers!==false?AbortSignal.timeout(9500):null
    const cover=await getCover(row,state,stop).catch(()=>'')
    return {...visible(row,cover),description:row.description||'',cachedAt:row.cachedAt||'',source,message}
  }

  if(payload.refresh===true){
    try{
      const next=await refreshIndex(request,builtin)
      if(data.items.length>=100&&next.items.length<data.items.length*.55)throw Error()
      data=next
      source='live'
      if(!next.filtered)message='博客分类暂时不可用，分类筛选只显示精选项目。'
      try{save(cachePath,next)}catch{message='已获取在线目录，但无法保存缓存。'}
    }catch{message=source==='cache'?'未能更新官方目录，已显示上次缓存。':'未能更新官方目录，已显示离线精选。'}
  }else if(source==='cache'&&cached.filtered===false)message='博客分类暂时不可用，分类筛选只显示精选项目。'
  const limit=number(payload.limit,12,36)
  const ids=Array.isArray(payload.ids)?new Set(payload.ids.filter(validSlug)):null
  const words=safeText(payload.q,128).split(' ').map(fold).filter(Boolean)
  const list=data.items.filter(row=>{
    if(ids&&!ids.has(row.id))return false
    if(payload.price==='free'&&!row.free||payload.price==='paid'&&row.free)return false
    if(payload.category==='blog'&&!row.tags.includes('Blog'))return false
    const text=fold([row.name,row.author,row.id,...row.tags].join(' '))
    return words.every(w=>text.includes(w))
  })
  const pages=Math.max(1,Math.ceil(list.length/limit))
  const page=number(payload.page,1,pages)
  const rows=list.slice((page-1)*limit,page*limit)
  const online=payload.covers===true||source==='live'&&payload.covers!==false
  const items=await currentPage(rows,state,online)
  if(!message&&online&&rows.some((row,i)=>row.image&&!items[i].cover))message='部分封面加载失败，仍可打开官网详情。'
  return {items,page,pages,total:list.length,source,updated:data.updated,message}
}
