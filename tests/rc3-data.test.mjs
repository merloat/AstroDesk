import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {basename,join} from 'node:path'
import {tmpdir} from 'node:os'
import {html,json,postInfo,restore,siteInfo} from '../engine/data.mjs'
import {MAX_POST_HTML,truncate} from '../engine/limits.mjs'
import {normalizeLink} from '../engine/link.mjs'

const app=join(import.meta.dirname,'..')
const note={id:'note-123',slug:'first-post',title:'第一篇',html:'<p>保留原文</p>',status:'draft'}
function fixture(t){
  const dir=fs.mkdtempSync(join(tmpdir(),'astrodesk-rc3-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const root=join(dir,'main')
  const file=join(root,'studio.json')
  function run(action,payload={},location=root){
    const r=spawnSync(process.execPath,[join(app,'engine/run.mjs')],{
      input:JSON.stringify({root:location,action,payload}),encoding:'utf8',maxBuffer:12_000_000
    })
    assert.equal(r.status,0,r.stderr)
    const obj=JSON.parse(r.stdout)
    if(!obj.ok)throw Error(obj.error)
    return obj.data
  }
  run('load')
  return {root,file,dir,run}
}

test('长标签保留完整表情，组合字符和家庭表情均按可见字符截断',()=>{
  const prefix='湖'.repeat(35)
  for(const tail of ['🌱','👨‍👩‍👧‍👦','e\u0301','🇨🇳']){
    const tag=prefix+tail
    assert.equal(truncate(tag+'尾',36),tag)
    const post=postInfo({...note,tags:[tag,tag+'尾'],category:tag+'尾'})
    assert.deepEqual(post.tags,[tag])
    assert.equal(post.category,tag)
  }
  assert.equal(siteInfo({author:'中'.repeat(59)+'🌱'}).author,'中'.repeat(59)+'🌱')
})

test('兼容旧版孤立代理项，读取时磁盘原件不变，保存和加载回包均完整',t=>{
  const {file,run}=fixture(t)
  const db=json(file)
  db.posts[0].tags=['坏\ud83c']
  db.site.about='旧\udc00记录'
  const original=JSON.stringify(db)
  fs.writeFileSync(file,original)
  const loaded=run('load')
  assert.deepEqual(loaded.posts[0].tags,['坏�'])
  assert.equal(loaded.site.about,'旧�记录')
  assert.equal(fs.readFileSync(file,'utf8'),original)
  const tag='春'.repeat(35)+'🌱'
  for(const reply of [run('savePost',{post:{...note,tags:[tag]}}),run('load')]){
    assert.equal(reply.posts[0].tags[0],tag)
    assert.doesNotMatch(JSON.stringify(reply),/\\ud[89a-f][a-f0-9]{2}/i)
  }
})

test('正文超过上限时拒绝整次保存，不修改原稿、版本号或历史',t=>{
  const {run,file}=fixture(t)
  assert.equal(html('字'.repeat(MAX_POST_HTML)).length,MAX_POST_HTML)
  run('savePost',{post:note})
  const before=fs.readFileSync(file,'utf8')
  assert.throws(()=>run('savePost',{post:{...note,html:'字'.repeat(MAX_POST_HTML)+'结尾'},manual:true}),/超出单篇/)
  assert.equal(fs.readFileSync(file,'utf8'),before)
  assert.deepEqual(run('history',{id:note.id}),[])
})

test('站内链接保留根路径，过滤无效链接和协议相对地址',()=>{
  const local='/posts/first-post/?x=1&y=2#part'
  assert.equal(normalizeLink(local),local)
  assert.equal(normalizeLink('blog.example.com/a'),'https://blog.example.com/a')
  assert.equal(normalizeLink('mailto:a@example.com'),'mailto:a@example.com')
  const saved=html('<a href="'+local+'">站内</a>')
  assert.ok(saved.includes('/posts/first-post/?x=1&amp;y=2#part'))
  assert.equal(html(saved),saved)
  for(const href of ['//example.com','/\\example.com','https:///posts/a','javascript:void(0)','file:///foo','https://a:b@example.com','/x/..//outside']){
    assert.equal(normalizeLink(href),'')
    assert.doesNotMatch(html('<a href="'+href+'">错误</a>'),/href=/)
  }
})

function prepare(t){
  const fx=fixture(t)
  const {run,dir,root,file}=fx
  const own=run('importImage',{path:join(app,'ui/art/icon.png')})
  run('savePost',{post:{...note,title:'原站旧文',cover:own}})
  run('savePost',{post:{...note,title:'原站新文'},manual:true})
  run('saveConnections',{connections:{gh:{repo:'site-a'}}})
  run('aiSave',{baseURL:'https://example.org/v1',model:'example',enabled:true})
  fs.mkdirSync(join(root,'preview'))
  fs.writeFileSync(join(root,'preview','index.html'),'原站预览')
  const db=json(file)
  db.publishLog=[{action:'ghPush'}]
  db.sftpState={old:true}
  fs.writeFileSync(file,JSON.stringify(db))
  const b=join(dir,'other')
  run('saveSite',{site:{title:'新站'}},b)
  run('savePost',{post:note},b)
  const path=run('backup',{dir},b)
  return {...fx,path,own,db}
}

test('跨站恢复仅使用源备份的素材，隔离旧历史并保留本机副本',t=>{
  const {root,dir,run,path,own,db}=prepare(t)
  const restored=run('restore',{path,rev:db.rev})
  assert.equal(restored.db.rev,db.rev+1)
  assert.equal(restored.db.site.title,'新站')
  assert.equal(restored.db.connections.gh.repo,'')
  assert.deepEqual(restored.db.publishLog,[])
  assert.equal(restored.db.sftpState,undefined)
  assert.equal(run('aiLoad').enabled,false)
  assert.deepEqual(run('history',{id:note.id}),[])
  assert.deepEqual(fs.readdirSync(join(root,'preview')),[])
  assert.ok(!run('listMedia').some(x=>x.src===own))
  assert.deepEqual(json(run('backup',{dir})).media,json(path).media)
  assert.ok(json(restored.safety).media[basename(own)])
  const archive=fs.readdirSync(join(root,'backups')).find(f=>f.startsWith('恢复前-'))
  assert.ok(fs.existsSync(join(root,'backups',archive,own)))
  assert.ok(fs.readdirSync(join(root,'backups',archive,'history',note.id)).length)
})

test('备份缺图时即便原站有同名图片也拒绝恢复',t=>{
  const {run,dir,file}=fixture(t)
  const b=json(run('backup',{dir}))
  delete b.media['scene1.webp']
  const path=join(dir,'broken.json')
  fs.writeFileSync(path,JSON.stringify(b))
  const saved=fs.readFileSync(file,'utf8')
  assert.throws(()=>run('restore',{path}),/备份缺少图片/)
  assert.equal(fs.readFileSync(file,'utf8'),saved)
})

test('恢复提交前写入失败，回滚素材、预览、连接配置和历史',async t=>{
  const {root,run,path,db,file,own}=prepare(t)
  const rename=fs.renameSync
  const stub=t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===file)throw Error('模拟提交失败')
    return rename(from,to)
  })
  await assert.rejects(restore(root,path,db),/模拟提交失败/)
  stub.mock.restore()
  assert.deepEqual(json(file),db)
  assert.equal(run('aiLoad').enabled,true)
  assert.ok(run('listMedia').some(x=>x.src===own))
  assert.equal(run('history',{id:note.id})[0].title,'原站旧文')
  assert.equal(fs.readFileSync(join(root,'preview','index.html'),'utf8'),'原站预览')
})

test('工作进程在提交点前后被中断时，下一次加载恢复到一致状态',t=>{
  const {root,run,path,own}=prepare(t)
  for(const point of ['media','studio.json']){
    const crash=spawnSync(process.execPath,['--input-type=module','-e',`
      import fs from 'node:fs'
      import {join} from 'node:path'
      import {json,restore} from './engine/data.mjs'
      const [root,file,point]=process.argv.slice(1)
      const move=fs.renameSync
      fs.renameSync=(a,b)=>{move(a,b);if(b===join(root,point))process.exit(73)}
      await restore(root,file,json(join(root,'studio.json')))
    `,root,path,point],{cwd:app,encoding:'utf8'})
    assert.equal(crash.status,73,crash.stderr)
    const committed=point==='studio.json'
    assert.equal(run('load').site.title,committed?'新站':'我的博客')
    assert.equal(run('listMedia').some(x=>x.src===own),!committed)
    assert.equal(run('aiLoad').enabled,!committed)
    assert.equal(fs.existsSync(join(root,'.astrodesk-restore-pending')),false)
  }
})

test('RC2 中误带协议头的文章链接只在 HTML 链接处修正，原件、外站和文字保留',t=>{
  const {file,run}=fixture(t)
  const db=json(file)
  const before='<p>https:///posts/my-post/ <a href="https:///posts/my-post/?tag=life#x" rel="noopener noreferrer">原文</a> <a href="https://example.org/posts/a/">外站</a></p>'
  const after=before.replace('href="https:///posts/','href="/posts/')
  db.posts[0].html=before
  const raw=JSON.stringify(db)
  fs.writeFileSync(file,raw)
  assert.equal(run('load').posts[0].html,after)
  assert.equal(fs.readFileSync(file,'utf8'),raw)
  assert.match(html(json(file).posts[0].html),/href="\/posts\/my-post\/\?tag=life#x"/)
  assert.equal(normalizeLink('https:///posts/my-post/'),'')
})

test('备份预览只读，新站恢复保留原站和独立身份，确认后替换备份会被拦截',t=>{
  const {file,run,dir}=fixture(t)
  run('savePost',{post:note})
  const path=run('backup',{dir})
  const preview=run('previewBackup',{path})
  assert.equal(preview.posts,4)
  assert.equal(preview.media,3)
  assert.equal(preview.trash,0)
  const original=fs.readFileSync(file,'utf8')
  const created=run('restore',{path,newSpace:true,stamp:preview.stamp})
  assert.notEqual(created.id,'main')
  const location=join(dir,created.id)
  const db=run('load',{},location)
  assert.equal(db.rev,0)
  assert.equal(db.posts[0].title,note.title)
  assert.equal(db.connections.gh.repo,'')
  assert.ok(!fs.existsSync(join(location,'site-id.txt')))
  assert.equal(run('workspaceList').items.length,2)
  fs.appendFileSync(path,' ')
  for(const newSpace of [false,true])assert.throws(()=>run('restore',{path,newSpace,stamp:preview.stamp}),/备份已变化/)
  assert.equal(run('workspaceList').items.length,2)
  assert.equal(fs.readFileSync(file,'utf8'),original)
})

test('过长的 API 模型 ID 不会被截取写入',t=>{
  const {run}=fixture(t)
  const cfg={model:'模型',baseURL:'https://example.com/v1',enabled:false}
  run('aiSave',cfg)
  assert.throws(()=>run('aiSave',{...cfg,model:'m'.repeat(199)+'🌿'}),/模型名称过长/)
  assert.equal(run('aiLoad').model,cfg.model)
})
