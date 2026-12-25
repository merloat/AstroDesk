import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {id,seed,uid,backup,restore} from '../engine/data.mjs'

const app=join(import.meta.dirname,'..')
const worker=join(app,'engine/run.mjs')
const text=p=>fs.readFileSync(p,'utf8')
const document={id:'note-rc5',slug:'quiet-day',title:'山上',status:'draft',html:'<p>初稿</p>'}
function fixture(t){
 const base=fs.mkdtempSync(join(tmpdir(),'astrodesk-rc5-'))
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
 const root=join(base,'main')
 function run(action,payload={},where=root){
  const child=spawnSync(process.execPath,[worker],{input:JSON.stringify({action,payload,root:where}),encoding:'utf8'})
  assert.equal(child.status,0,child.stderr)
  const result=JSON.parse(child.stdout)
  if(!result.ok)throw Error(result.error)
  return result.data
 }
 return {base,root,run,db:run('load'),file:join(root,'studio.json')}
}

test('导出和原地恢复都拦截缺图原站，保留所有原始数据并指出受影响的草稿',t=>{
 const {base,root,file,run}=fixture(t)
 const path=run('backup',{dir:base})
 const missing='0'.repeat(28)+'.webp'
 run('savePost',{post:{...document,cover:'/media/'+missing}})
 const original=text(file)
 const beforeFiles=fs.readdirSync(base)
 assert.throws(()=>run('backup',{dir:base}),/备份缺少图片.*山上/)
 assert.deepEqual(fs.readdirSync(base),beforeFiles)
 assert.throws(()=>run('restore',{path}),/未替换当前站点.*山上/)
 assert.deepEqual(fs.readdirSync(join(root,'backups')),[])
 assert.equal(text(file),original)
 assert.equal(run('load').posts[0].cover,'/media/'+missing)
})

test('备份、预览与恢复真正解码图片，拒绝截断的示例图和有损坏内容的素材',t=>{
 const {base,root,file,run}=fixture(t)
 const path=run('backup',{dir:base}),b=JSON.parse(text(path))
 const source=Buffer.from(b.media['scene1.webp'],'base64')
 const broken=source.subarray(0,Math.floor(source.length/2))
 assert.equal(broken.toString('ascii',8,12),'WEBP')
 b.media['scene1.webp']=broken.toString('base64')
 const invalid=join(base,'truncated.json')
 fs.writeFileSync(invalid,JSON.stringify(b),{flag:'wx'})
 const original=text(file)
 assert.throws(()=>run('previewBackup',{path:invalid}),/图片已损坏.*scene1/)
 assert.throws(()=>run('restore',{path:invalid,newSpace:true}),/图片已损坏.*scene1/)
 const name=uid(broken)+'.webp'
 fs.writeFileSync(join(root,'media',name),broken,{flag:'wx'})
 assert.throws(()=>run('backup',{dir:base}),/图片已损坏.*素材库/)
 assert.throws(()=>run('restore',{path}),/未替换当前站点/)
 assert.equal(text(file),original)
 assert.equal(run('workspaceList').items.length,1)
})

test('兼容旧格式 PNG 与 JPG，大小统计、预览、恢复后实际文件内容一致',async t=>{
 const {base,root,run}=fixture(t)
 const raster=sharp(join(app,'ui/art/icon.png')).resize(48)
 const data=[await raster.clone().png().toBuffer(),await raster.clone().jpeg().toBuffer()]
 const names=data.map((bytes,i)=>uid(bytes)+(i?'.jpg':'.png'))
 names.forEach((name,i)=>fs.writeFileSync(join(root,'media',name),data[i],{flag:'wx'}))
 run('savePost',{post:{...document,cover:'/media/'+names[0],html:'<img src="/media/'+names[1]+'" alt="路">'}})
 const size=run('backupSize'),path=run('backup',{dir:base})
 const info=run('previewBackup',{path})
 assert.equal(size.media,5)
 assert.equal(info.mediaBytes,size.mediaBytes)
 assert.equal(info.bytes,size.estimatedBytes)
 assert.equal(info.bytes,fs.statSync(path).size)
 const copy=run('restore',{path,newSpace:true,stamp:info.stamp})
 names.forEach((name,i)=>assert.deepEqual(fs.readFileSync(join(base,copy.id,'media',name)),data[i]))
})

test('素材库超限可提前统计，不创建半成品备份',t=>{
 const {base,root,run}=fixture(t)
 // A sparse test file exercises the guard before any oversized input is read.
 const file=join(root,'media','1'.repeat(28)+'.webp')
 const fd=fs.openSync(file,'wx')
 try{fs.ftruncateSync(fd,180_000_001)}finally{fs.closeSync(fd)}
 const info=run('backupSize')
 assert.ok(info.mediaBytes>info.maxMediaBytes)
 assert.throws(()=>run('backup',{dir:base}),/180 MB/)
 assert.deepEqual(fs.readdirSync(base),['main'])
})

test('磁盘回读发现半份备份时，不报告成功、不替换原站',async t=>{
 const {base,root,db,file,run}=fixture(t)
 const path=run('backup',{dir:base})
 const original=text(file)
 const write=fs.writeFileSync
 t.mock.method(fs,'writeFileSync',function(fd,data,...options){
  if(typeof fd==='number'&&typeof data==='string'&&data.startsWith('{"format":"AstroDesk-1"'))data=data.slice(0,-1)
  return write(fd,data,...options)
 })
 await assert.rejects(backup(root,db,base),/写入校验失败/)
 await assert.rejects(restore(root,path,db),/未替换当前站点.*写入校验失败/)
 assert.equal(text(file),original)
 assert.equal(fs.readdirSync(base).length,2)
 assert.deepEqual(fs.readdirSync(join(root,'backups')),[])
})

test('库文件损坏也能预览并独立恢复健康备份，列表略过无效站点',t=>{
 const {base,run}=fixture(t)
 const path=run('backup',{dir:base})
 let broken
 for(const value of ['{"rev":',null,{...seed(),version:999},{...seed(),rev:'0'},{...seed(),site:{title:{}}},{...seed(),posts:[{title:'无内容'}]}]){
  broken=join(base,id())
  fs.mkdirSync(broken)
  const bad=join(broken,'studio.json')
  const original=typeof value==='string'?value:JSON.stringify(value)
  fs.writeFileSync(bad,original,{flag:'wx'})
  assert.throws(()=>run('load',{},broken),/资料库/)
  assert.equal(text(bad),original)
 }
 assert.deepEqual(run('workspaceList',{},broken).items.map(o=>o.id),['main'])
 const before=fs.readdirSync(broken)
 const {stamp}=run('previewBackup',{path},broken)
 assert.throws(()=>run('restore',{path,stamp},broken),/资料库/)
 const {id:created}=run('restore',{path,stamp,newSpace:true},broken)
 assert.equal(run('load',{},join(base,created)).posts.length,3)
 assert.deepEqual(fs.readdirSync(broken),before)
 assert.equal(run('workspaceList',{},broken).items.length,2)
})

test('多个独立进程使用相同版本号，只允许一个成功，冲突方重试后两篇均在',async t=>{
 const {root,run,db}=fixture(t)
 function submit(post){
  return new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,[worker])
   let stdout=''
   child.stdout.setEncoding('utf8')
   child.stdout.on('data',s=>stdout+=s)
   child.on('error',reject)
   child.on('close',code=>code===0?resolve(JSON.parse(stdout)):reject(Error('子进程异常退出 '+code)))
   child.stdin.end(JSON.stringify({root,action:'savePost',payload:{post,rev:db.rev}}))
  })
 }
 const notes=['alpha','bravo'].map(id=>({...document,id,slug:id,html:'<p>笔记</p>'.repeat(2000)}))
 const replies=await Promise.all(notes.map(submit))
 assert.equal(replies.filter(r=>r.ok).length,1)
 const conflict=replies.findIndex(r=>!r.ok)
 assert.match(replies[conflict].error,/另一个窗口|资料库正忙/)
 const loaded=run('load')
 assert.equal(loaded.rev,1)
 const saved=run('savePost',{post:notes[conflict],rev:loaded.rev})
 assert.deepEqual(saved.posts.filter(o=>o.status==='draft').map(o=>o.id).sort(),['alpha','bravo'])
})

test('持锁进程异常退出后下一次保存可正常进行',t=>{
 const {root,run}=fixture(t)
 const crash=spawnSync(process.execPath,['--input-type=module','-e',`
  import {withLibraryLock} from './engine/library.mjs'
  await withLibraryLock(process.argv[1],()=>process.exit(73))
 `,root],{cwd:app,encoding:'utf8'})
 assert.equal(crash.status,73,crash.stderr)
 assert.equal(run('savePost',{post:document,rev:0}).posts[0].title,document.title)
})

test('手动保存保留当次还原点，重复保存同一内容去重，随后自动保存不会丢失它',t=>{
 const {run}=fixture(t)
 function save(title,manual=false){run('savePost',{post:{...document,title},manual})}
 save('甲')
 save('乙',true)
 save('乙',true)
 save('丙')
 assert.equal(run('load').posts[0].title,'丙')
 assert.deepEqual(run('history',{id:document.id}).map(row=>row.title),['乙','甲'])
})

test('个别还原点截断或文章编号不符时，仍可手动保存和读取其他版本',t=>{
 const {run,root}=fixture(t)
 const save=title=>run('savePost',{post:{...document,title},manual:true})
 save('早晨')
 const dir=join(root,'history',document.id)
 const wrong=join(dir,(Date.now()+1000)+'.json')
 const broken=join(dir,(Date.now()+2000)+'.json')
 fs.writeFileSync(wrong,JSON.stringify({...document,id:'other-article'}),{flag:'wx'})
 fs.writeFileSync(broken,'{"id":',{flag:'wx'})
 save('夜晚')
 assert.equal(run('load').posts[0].title,'夜晚')
 assert.deepEqual(run('history',{id:document.id}).map(row=>row.title),['早晨'])
 assert.equal(text(broken),'{"id":')
})

test('Markdown 保留封面描述和正文下划线',t=>{
 const {base,run}=fixture(t)
 const post={...document,cover:'/media/scene1.webp',coverAlt:'山下的湖泊',html:'<p>走过<u>小桥</u>。</p>'}
 run('savePost',{post})
 const output=text(run('markdown',{id:post.id,dir:base}))
 assert.match(output,/coverAlt: "山下的湖泊"/)
 assert.match(output,/走过<u>小桥<\/u>。/)
})

test('已有站点的主文件消失或变成失效链接时，拒绝用初始示例库替代',t=>{
 const {run,file,root,base,db}=fixture(t)
 fs.renameSync(file,file+'.saved')
 assert.throws(()=>run('load'),/缺少资料文件/)
 assert.throws(()=>run('savePost',{post:document,rev:db.rev}),/缺少资料文件/)
 assert.ok(!fs.existsSync(file))
 fs.symlinkSync('missing.json',file)
 assert.throws(()=>run('load'),/资料文件异常/)
 assert.ok(fs.lstatSync(file).isSymbolicLink())
 assert.ok(fs.existsSync(join(root,'media','scene1.webp')))
 const empty=join(base,'empty')
 assert.throws(()=>run('savePost',{post:document,rev:0},empty),/缺少资料文件/)
 assert.ok(!fs.existsSync(join(empty,'studio.json')))
})

test('文章被另一窗口修改后，不能导出未核对的新版本',t=>{
 const {run,db,base}=fixture(t)
 run('savePost',{post:document,rev:db.rev})
 for(const action of ['backup','export','markdown']){
  assert.throws(()=>run(action,{rev:db.rev,id:document.id,dir:base}),/另一个窗口更新/)
 }
 assert.deepEqual(fs.readdirSync(base),['main'])
})
