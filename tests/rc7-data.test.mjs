import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import fs from 'node:fs'
import {postInfo,seed} from '../engine/data.mjs'

const app=join(import.meta.dirname,'..')
const image=join(app,'ui/art/icon.png')
const write=(path,bytes)=>fs.writeFileSync(path,bytes,{flag:'wx'})
const read=path=>fs.readFileSync(path)
const original={id:'rc7-test',slug:'journey',title:'在路上',status:'draft',html:'<p>初稿</p>'}
function fixture(t){
 const base=fs.mkdtempSync(join(tmpdir(),'astrodesk-rc7-data-'))
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
 const root=join(base,'main'),legacy=join(base,'legacy')
 function run(action,payload={},where=root){
  const result=spawnSync(process.execPath,[join(app,'engine/run.mjs')],{
   input:JSON.stringify({action,payload,root:where,legacy}),encoding:'utf8',
   env:{...process.env,HOME:base,TMPDIR:base,ASTRO_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1'}
  })
  assert.equal(result.status,0,result.stderr)
  const value=JSON.parse(result.stdout)
  if(!value.ok)throw Error(value.error)
  return value.data
 }
 return {base,root,legacy,run,db:run('load'),file:join(root,'studio.json')}
}

test('历史独占的封面和正文图片纳入体检，缺图时阻止恢复，可只恢复文字或找回原图',t=>{
 const {base,root,run,file}=fixture(t)
 const src=run('importImage',{path:image})
 const rich={...original,cover:src,coverAlt:'图片说明',html:'<p>旧稿</p><img src="'+src+'" alt="图片">'}
 run('savePost',{post:rich,manual:true})
 const {rev}=run('savePost',{post:original,manual:true})
 const saved=read(file)
 const source=join(base,'saved.webp')
 fs.renameSync(join(root,src),source)
 const audit=run('mediaAudit',{rev}).items.find(m=>m.src===src)
 assert.equal(audit.status,'missing')
 assert.equal(audit.refs.length,0)
 assert.equal(audit.history,1)
 assert.equal(audit.historyTitle,rich.title)
 const {versions}=run('history',{id:rich.id,stats:true})
 const post=versions[0],check={id:post.id,post,rev}
 assert.deepEqual(run('historyMedia',check),[{src,status:'missing'}])
 assert.throws(()=>run('historyMedia',{...check,post:{...post,id:'different-id'}}),/文章已变化/)
 const payload={post,historyRestore:true,rev,manual:true}
 assert.throws(()=>run('savePost',payload),/图片丢失/)
 assert.deepEqual(read(file),saved)
 assert.throws(()=>run('savePost',{...payload,post:{...post,slug:'moved'}}),/核对/)
 const text=run('savePost',{...payload,textOnly:true})
 assert.equal(text.posts[0].cover,'')
 assert.equal(text.posts[0].coverAlt,'')
 assert.equal(text.posts[0].html,'<p>旧稿</p>')
 assert.ok(run('previewBackup',{path:run('backup',{dir:base})}).verified)
 assert.equal(run('importImage',{path:source,repair:src,confirmed:true,rev:text.rev}),src)
 assert.deepEqual(run('historyMedia',{...check,rev:text.rev}),[])
 assert.equal(run('savePost',{...payload,rev:text.rev}).posts[0].cover,src)
 assert.ok(run('previewBackup',{path:run('backup',{dir:base})}).verified)
})

test('历史列表跨页统计损坏项，首轮检查覆盖小库，大库可分批继续，不改动快照',t=>{
 const {base,root,run}=fixture(t)
 const post=run('savePost',{post:original}).posts[0]
 const dir=join(root,'history',post.id)
 fs.mkdirSync(dir,{recursive:true})
 const bad=join(dir,'1000.json')
 write(bad,Buffer.from([255]))
 const add=i=>write(join(dir,(1000+i)+'.json'),JSON.stringify({...post,title:'版本'+i}))
 for(let i=1;i<5;i++)add(i)
 const stats=run('history',{id:post.id,stats:true,limit:2})
 assert.equal(stats.files,5);assert.equal(stats.versions.length,2)
 assert.equal(stats.damagedHistory,1);assert.equal(stats.unreadable,false)
 assert.ok(stats.checkedAt)
 assert.equal(run('recoveryInfo').damagedHistory,1)
 assert.equal(run('archiveHistory',{id:post.id,dir:base}).invalid,1)
 for(let i=5;i<69;i++)add(i)
 write(join(dir,'1069.json'),JSON.stringify({...post,cover:'lost.png'}))
 const a=run('recoveryInfo'),b=run('recoveryInfo',{offset:a.checked})
 assert.equal(a.more,true);assert.equal(b.more,false)
 assert.equal(a.checked+b.checked,70)
 assert.equal(a.damagedHistory+b.damagedHistory,2)
 assert.equal(run('recoveryInfo',{deep:true}).damagedHistory,2)
 assert.equal(run('history',{id:post.id,stats:true}).damagedHistory,2)
 assert.deepEqual(read(bad),Buffer.from([255]))
})

test('旧库缺字段、截断图片和缺图草稿需先预检，确认后仅将可用内容复制到新站',t=>{
 const {base,legacy,run,file}=fixture(t)
 const prev=seed(),folder=join(legacy,'media')
 fs.mkdirSync(folder,{recursive:true})
 const lost='/media/scene1.webp'
 const {html,...incomplete}=postInfo({...original,id:'incomplete',slug:'bad'})
 const broken=postInfo({...original,status:'ready',cover:lost,html:'<p>正文</p><img src="'+lost+'">'})
 prev.posts=[broken,incomplete,postInfo({...original,id:'rc7-good',slug:'good'})]
 prev.site.avatar=lost
 prev.connections.gh.owner='excluded-website'
 const article=join(legacy,'studio.json')
 write(article,JSON.stringify(prev))
 const brokenFile=join(folder,'scene1.webp')
 write(brokenFile,read(join(app,'ui/art/scene1.webp')).subarray(0,20))
 const old=read(article),current=read(file),before=fs.readdirSync(base)
 const check=run('workspaceImportPreview')
 assert.equal(check.partial,true)
 assert.equal(check.rescued,1);assert.equal(check.skipped,1);assert.equal(check.count,2)
 assert.equal(check.damagedMedia,1)
 assert.throws(()=>run('workspaceImport',{confirmed:true}),/不完整/)
 assert.throws(()=>run('workspaceImport',{confirmed:true,partial:true}),/不完整/)
 assert.deepEqual(fs.readdirSync(base),before)
 const opts={confirmed:true,partial:true,stamp:check.stamp}
 write(join(folder,'scene3.webp'),read(join(app,'ui/art/scene3.webp')))
 assert.throws(()=>run('workspaceImport',opts),/已变化/)
 const imported=run('workspaceImport',{...opts,stamp:run('workspaceImportPreview').stamp})
 assert.ok(imported.partial)
 assert.deepEqual(read(article),old)
 assert.deepEqual(read(file),current)
 const dest=join(base,imported.id)
 const state=run('load',{},dest)
 assert.equal(state.posts.length,2)
 assert.equal(state.posts[0].html,'<p>正文</p>')
 assert.equal(state.posts[0].status,'draft')
 assert.equal(state.posts[0].cover,'')
 assert.equal(state.site.avatar,'')
 assert.doesNotMatch(JSON.stringify(state),/excluded-website/)
 assert.equal(run('mediaAudit',{},dest).items.length,1)
 assert.ok(run('previewBackup',{path:run('backup',{dir:base},dest)}).verified)
})
test('旧库没有可读文章时不生成空站，原稿保持原样',t=>{
 const {base,legacy,run}=fixture(t)
 fs.mkdirSync(join(legacy,'media'),{recursive:true})
 const bad=seed()
 delete bad.posts[0].html
 bad.posts=bad.posts.slice(0,1)
 const path=join(legacy,'studio.json')
 write(path,JSON.stringify(bad))
 const before=fs.readdirSync(base)
 const {stamp,skipped,count}=run('workspaceImportPreview')
 assert.equal(skipped,1);assert.equal(count,0)
 assert.throws(()=>run('workspaceImport',{stamp,partial:true,confirmed:true}),/没有可复制/)
 assert.equal(read(path).toString(),JSON.stringify(bad))
 assert.deepEqual(fs.readdirSync(base),before)
})

test('大小写混合的 JSON 可试恢复，临时副本不占用站点，不替换原库，错误分开提示',t=>{
 const {base,run,file}=fixture(t)
 const path=join(base,'完整备份.JsOn')
 fs.renameSync(run('backup',{dir:base}),path)
 const before=read(file),files=fs.readdirSync(base)
 const {stamp}=run('previewBackup',{path})
 const result=run('previewRestore',{path,stamp})
 assert.equal(result.posts,3);assert.equal(result.media,3)
 assert.deepEqual(read(file),before);assert.deepEqual(fs.readdirSync(base),files)
 assert.throws(()=>run('previewRestore',{path,stamp:'different'}),/已变化/)
 assert.throws(()=>run('previewBackup',{path:join(base,'missing.JSON')}),/找不到/)
 assert.throws(()=>run('previewBackup',{path:join(base,'wrong.zip')}),/扩展名/)
 const huge=join(base,'large.JSON')
 write(huge,'')
 fs.truncateSync(huge,300000001)
 assert.throws(()=>run('previewBackup',{path:huge}),/超过 300 MB/)
 const invalid=join(base,'invalid.JSON')
 write(invalid,'{')
 assert.throws(()=>run('previewBackup',{path:invalid}),/格式不完整/)
 assert.ok(run('restore',{path,stamp,newSpace:true}).id)
})

// Exercise the UI's real async handlers. Synthetic modal objects make late
// replies and user cancellation deterministic without native file dialogs.
const ui=read(join(app,'app-src.js')).toString()
function handler(start,end){
 const first=ui.indexOf(start),last=ui.indexOf(end,first)
 assert.ok(first>=0&&last>first,start)
 return ui.slice(first,last)
}
test('缺图历史先展示损坏数量和选择，取消不会写入，另选只恢复文字需再次确认',async()=>{
 const make=new Function('call',
  "let current={id:'rc7-test',slug:'keep-url',title:'现稿'},editor={},db={workspaceID:'main',rev:7};"+
  "let page='edit',moving=false,closing=false,preparing=false,confirmResolve=null,dirty=false,savePending=null;"+
  "let version=3,versions=[],modal=null,questions=0,accept=false;"+
  "const $=()=>modal,show=(title,body,foot)=>{modal={title,body,foot}},esc=x=>x,fmt=x=>x,readText=x=>x,truncate=x=>x,hint=x=>x,btn=x=>x,empty=x=>x,size=x=>x;"+
  "const ask=async()=>{questions++;return accept},busy=async(msg,fn)=>fn(),commitSlug=()=>{},savePost=async()=>{},go=async()=>{},toast=()=>{},pick=()=>{};"+
  handler('let historySession=null','async function preview(')+
  "return {history,restoreVersion,state:()=>({questions,modal}),approve(){accept=true}}")
 const writes=[],src='/media/scene1.webp'
 const h=make(async(action,payload)=>{
  if(action==='history')return {files:5,damagedHistory:1,checkedAt:'2026-12-25',versions:[{...original,cover:src}]}
  if(action==='historyMedia')return [{src,status:'missing'}]
  assert.equal(action,'savePost');writes.push(payload);return {}
 })
 await h.history()
 assert.match(h.state().modal.body,/1 份快照无法读取/)
 await h.restoreVersion(0)
 assert.equal(h.state().questions,0)
 assert.match(h.state().modal.body,/scene1.webp/)
 assert.match(h.state().modal.foot,/historyRepair/)
 assert.match(h.state().modal.foot,/versionText:0/)
 await h.restoreVersion(0,true)
 assert.equal(writes.length,0)
 h.approve()
 await h.restoreVersion(0,true)
 assert.equal(h.state().questions,2)
 assert.equal(writes.length,1)
 assert.equal(writes[0].rev,7)
 assert.equal(writes[0].historyRestore,true)
 assert.equal(writes[0].textOnly,true)
 assert.equal(writes[0].post.slug,'keep-url')
})
test('恢复中心的后台检查逐批累加异常，目录切换后不再读下一批',async()=>{
 const build=new Function('call','setTimeout',
  "let db={rev:1},label={classList:{toggle(){}}},bind={querySelector(){return label}};const $=()=>bind,size=x=>x,fmt=x=>x,esc=x=>x,ic=()=>'',btn=()=>'',hint=()=>'';"+
  handler('async function recoveryInfo(){','function guide(){')+
  "return {recoveryInfo,label,switchSite(){bind=null}}")
 for(const leave of [true,false]){
  const requests=[],jobs=[]
  const panel=build(async(action,p)=>{
   assert.equal(action,'recoveryInfo')
   requests.push(p.offset||0)
   return {files:66,bytes:420,checked:p.offset?2:64,damagedHistory:1,checkedAt:'2026-12-25',more:!p.offset}
  },fn=>jobs.push(fn))
  await panel.recoveryInfo()
  assert.match(panel.label.textContent,/64 \/ 66/)
  if(leave)panel.switchSite()
  await jobs[0]()
  assert.deepEqual(requests,leave?[0]:[0,64])
  if(!leave)assert.match(panel.label.textContent,/已检查全部快照.*2 份无法读取/)
 }
})
test('旧版预检结果返回后切换站点，不得将过期确认用于导入',async()=>{
 const build=new Function('call',
  "let workspaceID='main',modal={};const $=()=>modal,busy=(_,fn)=>fn(),show=()=>{},esc=x=>x,btn=x=>x,hint=x=>x;"+
  handler('async function reviewLegacy(){','async function auditView(')+
  "return {reviewLegacy,copyLegacy,switchSite(){workspaceID='different'}}")
 const requests=[],view=build(async(action)=>{
  requests.push(action)
  return {title:'旧版',total:1,count:1,issues:[],partial:false,stamp:'fixture'}
 })
 await view.reviewLegacy()
 view.switchSite()
 await assert.rejects(view.copyLegacy(),/重新检查/)
 assert.deepEqual(requests,['workspaceImportPreview'])
})
