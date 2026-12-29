import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join,basename} from 'node:path'
import {inspect} from '../engine/studio.mjs'
import {writeDraftFile} from '../engine/health.mjs'
import {postInfo,seed,restore} from '../engine/data.mjs'

const app=join(import.meta.dirname,'..')
const image=join(app,'ui/art/icon.png')
const article={id:'test-note',slug:'intro',title:'随笔',status:'ready',html:'<p>江南山水一片青</p>'}
const read=f=>fs.readFileSync(f)
const write=(f,b)=>fs.writeFileSync(f,b,{flag:'wx'})
function fixture(t){
 const dir=fs.mkdtempSync(join(tmpdir(),'astrodesk-health-'))
 t.after(()=>fs.rmSync(dir,{force:true,recursive:true}))
 const root=join(dir,'main')
 function run(action,payload={}){
  const c=spawnSync(process.execPath,[join(app,'engine/run.mjs')],{input:JSON.stringify({root,action,payload}),encoding:'utf8',
   env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1'}})
  assert.equal(c.status,0,c.stderr)
  const result=JSON.parse(c.stdout)
  if(!result.ok)throw Error(result.error)
  return result.data
 }
 const db=run('load')
 return {dir,root,run,db,file:join(root,'studio.json')}
}
function breakImage(root,src){
 const path=join(root,src),good=read(path),broken=good.subarray(0,24)
 fs.renameSync(path,path+'.test-original')
 write(path,broken)
 return {good,broken,path}
}
test('截断图片同时阻止发布预检、预览、静态导出及 Markdown，重导完好原图保留损坏副本',t=>{
 const {dir,root,run}=fixture(t)
 const src=run('importImage',{path:image})
 run('savePost',{post:{...article,cover:src}})
 const {good,broken,path}=breakImage(root,src)
 const audit=run('preflight')
 assert.ok(audit.blocked&&audit.notes.some(n=>n.id===article.id&&n.issue.includes('损坏')))
 for(const action of ['preview','export','markdown','backup'])assert.throws(()=>run(action,{dir,id:article.id}),/图片已损坏/)
 assert.deepEqual(fs.readdirSync(dir),['main'])
 assert.equal(run('importImage',{path:image}),src)
 assert.deepEqual(read(path),good)
 assert.equal(run('preflight').blocked,false)
 const copies=fs.readdirSync(join(root,'backups'),{recursive:true}).filter(f=>basename(f)===basename(src))
 assert.equal(copies.length,1)
 assert.deepEqual(read(join(root,'backups',copies[0])),broken)
 assert.ok(run('previewBackup',{path:run('backup',{dir})}).verified)
})
test('素材体检保护使用中的图片，闲置坏图隔离需复核历史与当前文件，原文件仍可取回',t=>{
 const {dir,root,run}=fixture(t)
 const src=run('importImage',{path:image})
 const db=run('savePost',{post:{...article,cover:src},manual:true})
 const {broken,path}=breakImage(root,src)
 const item=()=>run('mediaAudit').items.find(i=>i.src===src)
 const row=item()
 assert.equal(row.status,'broken')
 assert.ok(row.refs.length)
 const opts={src,stamp:row.stamp,confirmed:true,rev:db.rev,confirmHistory:true}
 assert.throws(()=>run('mediaIsolate',opts),/引用/)
 assert.throws(()=>run('importImage',{repair:src,path:join(app,'ui/art/scene2.webp'),confirmed:true,rev:db.rev,stamp:row.stamp}),/不匹配/)
 opts.rev=run('savePost',{post:article,manual:true}).rev
 assert.equal(item().refs.length,0)
 assert.ok(item().history>0)
 assert.equal(run('preflight').blocked,false)
 assert.throws(()=>run('backup',{dir}),/素材库/)
 for(const invalid of [{confirmed:false},{stamp:'changed'},{confirmHistory:false},{src:'/media/../studio.json'}]){
  assert.throws(()=>run('mediaIsolate',{...opts,...invalid}))
  assert.ok(fs.existsSync(path))
 }
 const saved=run('mediaIsolate',opts)
 assert.deepEqual(read(join(root,'backups',saved.folder,basename(src))),broken)
 assert.equal(fs.existsSync(path),false)
 assert.equal(run('previewBackup',{path:run('backup',{dir})}).media,3)
})
test('修复损坏或丢失的内置图，头像与最近删除引用仍受保护',t=>{
 const {root,run,db}=fixture(t)
 const src='/media/scene1.webp'
 run('saveSite',{site:{...db.site,avatar:src}})
 const {rev}=run('status',{id:'sample-1'})
 const {path,good}=breakImage(root,src)
 const audit=run('mediaAudit').items.find(m=>m.src===src)
 assert.ok(audit.refs.length>=2)
 run('importImage',{repair:src,confirmed:true,rev,stamp:audit.stamp})
 assert.deepEqual(read(path),good)
 fs.renameSync(path,path+'.second-copy')
 const missing=run('mediaAudit').items.find(m=>m.src===src)
 assert.equal(missing.status,'missing')
 run('importImage',{repair:src,confirmed:true,rev,stamp:missing.stamp})
 assert.deepEqual(read(path),good)
})
test('非法 UTF-8 不可静默写回，单字节改成有效汉字时新版备份校验失败，旧备份保留兼容',t=>{
 const {dir,file,run}=fixture(t)
 run('savePost',{post:article})
 const path=run('backup',{dir}),b=JSON.parse(read(path))
 const original=read(path),damaged=Buffer.from(original)
 damaged[damaged.indexOf('江南')]=255
 const malformed=join(dir,'broken.json')
 write(malformed,damaged)
 assert.throws(()=>run('previewBackup',{path:malformed}),/UTF-8/)
 const changed=join(dir,'changed.json')
 write(changed,original.toString().replace('江南','汞南'))
 for(const action of ['previewBackup','restore'])assert.throws(()=>run(action,{path:changed,newSpace:true}),/完整性校验/)
 const legacy=join(dir,'legacy.json')
 delete b.sha256;delete b.integrity
 write(legacy,JSON.stringify(b))
 assert.equal(run('previewBackup',{path:legacy}).verified,false)
 assert.ok(run('restore',{path:legacy,newSpace:true}).id)
 const bytes=read(file)
 bytes[bytes.indexOf('江南')]=255
 fs.renameSync(file,file+'.original');write(file,bytes)
 assert.throws(()=>run('load'),/UTF-8/)
 assert.throws(()=>run('savePost',{post:{...article,id:'another',slug:'two'}}),/UTF-8/)
 assert.deepEqual(read(file),bytes)
 assert.equal(run('previewBackup',{path}).verified,true)
})
test('应急导出恢复为独立草稿，不继承发布状态、旧网址或站点设置，缺图明示',t=>{
 const {dir,run}=fixture(t)
 const {rev}=run('savePost',{post:article})
 const backup=run('backup',{dir})
 const name='a'.repeat(28)+'.webp'
 const dest=run('rescueDraft',{dir,title:'新一稿',html:'<p>正文</p><script>evil()</script>',fields:{...article,cover:'/media/'+name,category:'自然',tags:['清晨']}})
 const path=join(dest,'未保存稿.json')
 const preview=run('importDraft',{path,rev})
 assert.deepEqual(preview.missing,[name])
 assert.equal(run('load').rev,rev)
 const result=run('importDraft',{path,rev,stamp:preview.stamp,mode:'text',confirmed:true})
 const copy=result.db.posts.find(o=>o.id===result.id)
 assert.notEqual(copy.id,article.id);assert.notEqual(copy.slug,article.slug)
 assert.equal(copy.status,'draft')
 assert.equal(copy.title,'新一稿');assert.equal(copy.category,'自然')
 assert.equal(copy.html,'<p>正文</p>');assert.deepEqual(result.missing,[name])
 assert.equal(result.db.posts.find(p=>p.id===article.id).status,'ready')
 assert.throws(()=>run('importDraft',{path,rev}),/另一个窗口/)
 assert.throws(()=>run('importDraft',{path:backup,rev:result.db.rev}),/未保存稿/)
})
test('超过百份历史仍能翻页，统计容量和损坏记录，最近备份仅记文件名',t=>{
 const {dir,root,run}=fixture(t)
 const post=run('savePost',{post:article}).posts[0]
 const history=join(root,'history',article.id)
 fs.mkdirSync(history,{recursive:true})
 for(let i=0;i<125;i++)write(join(history,String(1000+i)+'.json'),JSON.stringify({...post,title:'第'+i+'次'}))
 write(join(history,'2001.json'),Buffer.from([255]))
 const old=run('history',{id:article.id,offset:100,limit:25,stats:true})
 assert.equal(old.versions.length,25)
 assert.equal(old.versions.at(-1).title,'第0次')
 assert.equal(old.files,126)
 assert.ok(old.bytes>1000)
 const path=run('backup',{dir})
 const info=run('recoveryInfo',{deep:true})
 assert.equal(info.damagedHistory,1);assert.equal(info.files,126)
 assert.equal(info.lastBackup.name,basename(path));assert.equal(info.lastBackup.verified,true)
 assert.ok(!JSON.stringify(info).includes(dir))
})
test('原位恢复仅在成功提交后归档旧站备份回执，回滚或恢复为新站不影响原站',async t=>{
 const {dir,root,run,file}=fixture(t)
 const other=fixture(t)
 other.run('saveSite',{site:{title:'另一个站点'}})
 const incoming=other.run('backup',{dir:other.dir})
 const old=run('backup',{dir})
 const receipt=run('recoveryInfo').lastBackup
 assert.equal(receipt.name,basename(old))
 run('restore',{path:incoming,newSpace:true})
 assert.deepEqual(run('recoveryInfo').lastBackup,receipt)
 const move=fs.renameSync
 const mock=t.mock.method(fs,'renameSync',(a,b)=>{
  if(b===file)throw Error('模拟回滚')
  return move(a,b)
 })
 await assert.rejects(restore(root,incoming,run('load')),/模拟回滚/)
 mock.mock.restore()
 assert.deepEqual(run('recoveryInfo').lastBackup,receipt)
 run('restore',{path:incoming})
 assert.equal(run('load').site.title,'另一个站点')
 assert.equal(run('recoveryInfo').lastBackup,null)
 const archive=fs.readdirSync(join(root,'backups')).find(name=>name.startsWith('恢复前-'))
 assert.deepEqual(JSON.parse(read(join(root,'backups',archive,'last-manual-backup.json'))),receipt)
 const fresh=run('backup',{dir})
 assert.equal(run('recoveryInfo').lastBackup.name,basename(fresh))
})
test('应急稿磁盘回读不完整时不显示导出成功，保留现有文件',t=>{
 const {dir}=fixture(t)
 const path=join(dir,'test-export.txt')
 const readFile=fs.readFileSync
 t.mock.method(fs,'readFileSync',function(file,...args){
  const bytes=readFile(file,...args)
  return file===path?bytes.subarray(0,8):bytes
 })
 assert.throws(()=>writeDraftFile(path,'长文与结尾的图案 🌸'),/回读不一致/)
 assert.equal(readFile(path,'utf8'),'长文与结尾的图案 🌸')
 assert.throws(()=>writeDraftFile(path,'不可覆盖'),/EEXIST/)
})
test('旧文只有点号的主机名应提示链接格式异常',()=>{
 const db=seed()
 db.posts=[{...postInfo(article),html:'<a href="https://../posts/a/">链接</a>'}]
 assert.ok(inspect(db,app).notes.some(n=>n.issue==='有链接格式异常'))
})
