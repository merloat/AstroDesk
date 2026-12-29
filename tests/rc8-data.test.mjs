import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {automatic} from '../engine/automatic.mjs'
import {backup,previewBackup,seed} from '../engine/data.mjs'
import {replacePreview,saveFolder} from '../engine/storage.mjs'
import {spaces} from '../engine/studio.mjs'

const app=join(import.meta.dirname,'..'),day=86400000
const read=path=>fs.readFileSync(path,'utf8')
function fixture(t){
 const base=fs.mkdtempSync(join(tmpdir(),'astrodesk-rc8-data-')),root=join(base,'main')
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
 const run=(action,payload={},where=root,preload='')=>{
  const worker=spawnSync(process.execPath,[...preload?['--import',preload]:[],join(app,'engine/run.mjs')],{
   input:JSON.stringify({action,payload,root:where}),encoding:'utf8',cwd:base,
   env:{HOME:base,PATH:process.env.PATH,TMPDIR:base,DO_NOT_TRACK:'1',NO_UPDATE_NOTIFIER:'1',ASTRO_TELEMETRY_DISABLED:'1'}
  })
  assert.equal(worker.status,0,worker.stderr)
  const result=JSON.parse(worker.stdout)
  if(!result.ok)throw Error(result.error)
  return result.data
 }
 const settings={dir:base,limit:3,confirmed:true}
 return {base,root,run,settings}
}

test('手动、自动备份及应急稿拒绝指向其他站点的预览或构建目录，保留用户放入的备份',t=>{
 const {base,root,run,settings}=fixture(t)
 run('load')
 const other=join(base,run('workspaceCreate',{title:'乙站',sample:true}).id)
 run('preview')
 const preview=join(root,'preview'),deep=join(preview,'posts'),alias=join(base,'备份位置')
 fs.symlinkSync(deep,alias)
 const build=join(root,'build-a1b2c3','source')
 fs.mkdirSync(build,{recursive:true})
 for(const dir of [preview,alias,build]){
  assert.throws(()=>run('backup',{dir}),/预览或构建/)
  assert.throws(()=>run('autoEnable',{...settings,dir},other),/预览或构建/)
  assert.throws(()=>run('rescueDraft',{dir,html:'<p>稿</p>'},other),/预览或构建/)
  assert.throws(()=>run('markdown',{dir,id:'sample-1'},other),/预览或构建/)
 }
 const unrelated=join(base,'holiday','preview')
 fs.mkdirSync(unrelated,{recursive:true})
 assert.equal(saveFolder(root,unrelated),fs.realpathSync(unrelated))
 const file=run('backup',{dir:base})
 fs.copyFileSync(file,join(preview,basename(file)))
 const result=run('preview')
 assert.match(result.retained,/保留预览-/)
 assert.ok(run('previewBackup',{path:join(root,'backups',result.retained,basename(file))}).verified)
 assert.ok(!fs.existsSync(join(preview,basename(file))))
})

test('未记录、被编辑、插入软链接的预览都会保留，重复生成的原样预览可回收',t=>{
 const {base,root,run}=fixture(t)
 run('load')
 const preview=join(root,'preview')
 function rotate(){
  const dist=fs.mkdtempSync(join(base,'dist-'))
  fs.writeFileSync(join(dist,'index.html'),'abc')
  return replacePreview(root,dist)
 }
 fs.mkdirSync(preview)
 fs.writeFileSync(join(preview,'index.html'),'旧版')
 assert.equal(read(join(root,'backups',rotate(),'index.html')),'旧版')
 assert.equal(rotate(),undefined)
 fs.writeFileSync(join(preview,'index.html'),'xyz')
 assert.equal(read(join(root,'backups',rotate(),'index.html')),'xyz')
 fs.symlinkSync(join(root,'studio.json'),join(preview,'外部链接'))
 assert.ok(fs.lstatSync(join(root,'backups',rotate(),'外部链接')).isSymbolicLink())
})

function small(t){
 const {base,root,settings}=fixture(t),db=seed()
 db.posts=[]
 fs.mkdirSync(join(root,'media'),{recursive:true})
 fs.writeFileSync(join(root,'studio.json'),JSON.stringify(db))
 const auto=(action,p={},time=1)=>automatic(root,db,action,p,time)
 return {base,root,settings,db,auto}
}
test('最近一份截断，手工核验记录失败，到期即使文章不变也补写，不删除原件',async t=>{
 const {auto,settings}=small(t)
 const first=await auto('autoEnable',settings)
 assert.equal(first.recoverable,1)
 assert.equal(first.checkedAt,1)
 assert.ok(first.neededBytes>64*1024*1024&&first.freeBytes>0)
 fs.writeFileSync(first.last,'{"format"')
 const changed=await auto('autoInfo')
 assert.equal(changed.unchecked,1)
 assert.equal(changed.recoverable,0)
 assert.match(changed.issue,/变化/)
 const bad=await auto('autoVerify',{},2)
 assert.equal(bad.failed,1)
 assert.match(bad.verifyError,/不完整/)
 assert.equal((await auto('autoInfo')).checkedAt,2)
 assert.match((await auto('autoTick',{},500)).issue,/核验失败/)
 const next=await auto('autoTick',{},8*day)
 assert.ok(next.written&&next.last!==first.last)
 assert.ok((await previewBackup(next.last)).verified)
 assert.equal(read(first.last),'{"format"')
 assert.deepEqual([next.recoverable,next.failed,next.unchecked,next.count],[1,1,0,2])
 assert.equal(next.when,8*day)
 const verified=await auto('autoTick',{},9*day)
 assert.equal(verified.when,8*day)
 assert.equal(verified.checkedAt,9*day)
 assert.equal(verified.written,undefined)
})
test('文件缺失、有效副本被调换、目录离线和已达上限分别处理，未核验文件不计入可恢复份数',async t=>{
 const {base,root,db,auto,settings}=small(t)
 const first=await auto('autoEnable',settings)
 const original=join(base,'原件.json')
 fs.renameSync(first.last,original)
 assert.equal((await auto('autoInfo')).count,0)
 const regenerated=await auto('autoTick',{},day+1)
 assert.equal(regenerated.recoverable,1)
 const foreign=await backup(root,{...db,site:{...db.site,title:'别的站点'}},base)
 fs.copyFileSync(foreign,regenerated.last)
 const swapped=await auto('autoVerify')
 assert.match(swapped.verifyError,/不一致/)
 const third=await auto('autoTick',{},day*2+1)
 assert.equal(third.recoverable,1)
 const unknown='星笺备份-已迁入.JSON'
 fs.copyFileSync(original,join(third.dir,unknown))
 const info=await auto('autoInfo')
 assert.deepEqual([info.recoverable,info.failed,info.unchecked],[1,1,1])
 assert.equal((await auto('autoVerify',{name:unknown})).recoverable,2)
 fs.writeFileSync(third.last,'truncated')
 const full=await auto('autoTick',{},day*3+1)
 assert.match(full.issue,/核验失败.*上限/)
 assert.match((await auto('autoInfo')).issue,/上限/)
 assert.equal(fs.readdirSync(first.dir).length,3)
 fs.renameSync(first.dir,first.dir+'-offline')
 const offline=await auto('autoInfo')
 assert.equal(offline.recoverable,null)
 assert.match(offline.issue,/磁盘/)
})
test('新建自动备份时检查所在磁盘空间，不改变已有规则',async t=>{
 const {auto,settings}=small(t)
 const first=await auto('autoEnable',settings)
 t.mock.method(fs,'statfsSync',()=>({bavail:1,bsize:1024}))
 await assert.rejects(auto('autoEnable',settings),/空间不足/)
 const info=await auto('autoNow')
 assert.match(info.issue,/空间不足/)
 assert.equal(info.dir,first.dir)
 assert.equal(info.count,1)
})

test('跨站应急稿先核验再提交，取消、文字、补图后均可备份和恢复，旧来源改动需重选',async t=>{
 const {base,root,run,settings}=fixture(t)
 run('load')
 const image=join(app,'ui/art/icon.png')
 const src=run('importImage',{path:image})
 const other=join(base,spaces('workspaceCreate',{title:'站点乙',sample:false},{root,app}).id)
 const use=(action,p)=>run(action,p,other)
 const rev=use('load').rev
 const first=use('autoEnable',{...settings,limit:0})
 const html='<p><b>保留</b>文字</p><img src="'+src+'" alt="花"><img src="/media/scene1.webp">'
 const path=join(run('rescueDraft',{dir:base,title:'带图稿',html,fields:{cover:src}}),'未保存稿.json')
 const q={path,rev},pre=use('importDraft',q)
 assert.deepEqual(pre.missing,[basename(src)])
 assert.equal(pre.db,undefined)
 assert.equal(use('load').rev,rev)
 const before=use('listMedia')
 const proof=()=>{assert.ok(use('previewBackup',{path:use('backup',{dir:base})}).verified);assert.ok(use('autoNow').written)}
 proof()
 const text=use('importDraft',{...q,stamp:pre.stamp,confirmed:true,mode:'text'})
 assert.match(text.db.posts[0].html,/保留/)
 assert.doesNotMatch(text.db.posts[0].html,/<img/)
 assert.equal(text.db.posts[0].cover,'')
 assert.deepEqual(use('listMedia'),before)
 proof()
 const data={...q,rev:text.db.rev,confirmed:true,mode:'replace',stamp:pre.stamp}
 assert.throws(()=>use('importDraft',data),/每一项/)
 assert.deepEqual(use('listMedia'),before)
 const raw=read(path)
 fs.writeFileSync(path,raw.replace('带图稿','新稿'))
 assert.throws(()=>use('importDraft',data),/已变化/)
 fs.writeFileSync(path,raw)
 const result=use('importDraft',{...data,replacements:{[basename(src)]:image}})
 const post=result.db.posts[0]
 assert.equal(post.cover,src)
 assert.ok(post.html.includes(src)&&post.html.includes('/media/scene1.webp'))
 assert.equal(post.status,'draft')
 proof()
 const {stamp}=use('previewBackup',{path:first.last})
 assert.ok(use('restore',{path:first.last,rev:result.db.rev,stamp}).safety)
 assert.equal(read(path),raw)
})

test('首次复制失败、提交被中断后均可重试。故障站点不能重置，可另建空站',t=>{
 const {base,root,run}=fixture(t)
 const simulate=join(base,'fault.mjs')
 for(const method of ['copyFileSync','linkSync']){
  fs.writeFileSync(simulate,"import fs from 'node:fs';fs."+method+"=()=>{throw Object.assign(Error('full'),{code:'ENOSPC'})}")
  assert.throws(()=>run('load',{},root,simulate),/空间不足/)
  assert.ok(!fs.existsSync(join(root,'studio.json')))
 }
 const db=run('load')
 assert.equal(db.posts.length,3)
 assert.deepEqual(run('load'),db)
 fs.renameSync(join(root,'studio.json'),join(root,'保留.json'))
 assert.throws(()=>run('load'),/缺少资料文件/)
 const before=fs.readdirSync(root)
 const rescue=run('workspaceCreate',{title:'新博客',rescue:true,confirmed:true,sample:false})
 assert.equal(run('load',{},join(base,rescue.id)).posts.length,0)
 assert.deepEqual(fs.readdirSync(root),before)
 assert.ok(!fs.existsSync(join(root,'studio.json')))
})

const ui=read(join(app,'app-src.js'))
function handler(first,next){
 const i=ui.indexOf(first),j=ui.indexOf(next,i)
 assert.ok(i>=0&&j>i)
 return ui.slice(i,j)
}
test('应急稿界面选图或取消确认时不导入素材，二次确认后只提交一次',async()=>{
 const build=new Function('call',`
  let db={rev:3},page='backup',accept=false,dialog=null
  const $=s=>s==='.draftRepair'?dialog:{scrollTop:0},show=()=>dialog={querySelector:()=>({scrollTop:0})}
  const btn=()=>'',hint=()=>'',esc=String,toast=()=>{},busy=(m,f)=>f(),ask=async()=>accept,go=()=>{},pick=()=>{}
  `+handler('function reviewRescue(', 'async function recoveryInfo(')+
  'return {importRescue,rescueChoice,confirm:()=>accept=true,cancel:()=>dialog=null}')
 const sent=[]
 const page=build(async(a,p)=>{
  if(a==='pickImage')return '/tmp/新的图.png'
  if(a==='pickDraft')return '/tmp/原稿.json'
  assert.equal(a,'importDraft')
  if(p.preview)return {missing:['lost.webp'],roles:{},stamp:'review'}
  sent.push(p)
  return {db:{rev:4},id:'new'}
 })
 await page.importRescue()
 await page.rescueChoice('rescueImage','0')
 await page.rescueChoice('rescueReplace')
 page.cancel()
 assert.deepEqual(sent,[])
 await page.importRescue()
 await page.rescueChoice('rescueImage','0')
 page.confirm()
 await page.rescueChoice('rescueReplace')
 assert.equal(sent.length,1)
 assert.deepEqual(sent[0],{path:'/tmp/原稿.json',stamp:'review',rev:3,confirmed:true,mode:'replace',replacements:{'lost.webp':'/tmp/新的图.png'}})
})
test('备份健康中心区分核验时间和写入时间，批量检查可以停止，离开后不再核验',async()=>{
 const build=new Function('call',`
  const host={querySelector:()=>null},size=String,fmt=String,esc=String,btn=()=>'',hint=()=>'',toast=()=>{}
  let workspaceID='main',page='backup',markup=''
  const $=()=>host,html=(id,body)=>markup=body
  `+handler('function diskSize(', 'async function backups(')+
  "return {paintAutomatic,autoAction,leave(){page='home'},read:()=>markup}")
 for(const mode of ['complete','stop','leave']){
  const config={enabled:true,count:3,recoverable:1,failed:1,unchecked:1,when:10,checkedAt:20,
   items:['ok','failed','unknown'].map((status,i)=>({name:String(i),status}))}
  const checked=[]
  const pane=build(async(action,p)=>{
   if(action==='autoInfo')return config
   assert.equal(action,'autoVerify')
   checked.push(p.name)
   if(mode==='leave')pane.leave()
   if(mode==='stop')await pane.autoAction('autoStop')
   return config
  })
  pane.paintAutomatic(config)
  assert.match(pane.read(),/可恢复.*待核验.*异常/)
  assert.match(pane.read(),/上次写入\s+10.*最近核验\s+20/)
  await pane.autoAction('autoVerifyAll')
  assert.deepEqual(checked,mode==='complete'?['0','1','2']:['0'])
 }
})
