// Exercise the worker in separate processes so "restart" does not retain
// JavaScript state. No HTTP or SSH connections are permitted by these mocks.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {pendingTransfer} from '../engine/pages.mjs'
import {remote} from '../engine/remote.mjs'
import {publishEntry,recordPublication} from '../engine/publication.mjs'

const one={id:'alpha',slug:'first',title:'第一篇',status:'ready',html:'<p>春天</p>'}
const two={id:'beta',slug:'another',title:'第二篇',status:'ready',html:'<p>夏天</p>'}
const git={owner:'writer',repo:'notes',branch:'main'}
const ssh={user:'tester',host:'test.invalid',port:'22',path:'/blog',keyPath:'',fingerprint:''}

function stub(fs,crypto,cp,syncBuiltinESMExports,root,mode){
 const db=()=>JSON.parse(fs.readFileSync(root+'/studio.json','utf8'))
 const trace=text=>fs.appendFileSync(root+'/trace.log',text+'\n')
 const hex=c=>c.repeat(40)
 const head=mode==='unchanged'?hex('a'):hex('b')
 const listing=new Map(),blobs={}
 function store(path,obj){
  const b=Buffer.from(JSON.stringify(obj))
  const sha=crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
  listing.set(path,{path,sha,mode:'100644',type:'blob',size:b.length})
  blobs[sha]={content:b.toString('base64')}
 }
 function fill(){
  if(listing.size)return
  const posts=[{slug:'first'}]
  if(mode!=='unchanged')posts.push({slug:'another'})
  if(mode==='shards'){
   store('src/data.json',{posts:[],parts:['part-00001.json','part-00002.json']})
   posts.forEach((post,i)=>store('src/articles/part-0000'+(i+1)+'.json',[post]))
  }else store('src/data.json',{posts})
  const files=Object.fromEntries([...listing].map(([p,e])=>[p,e.sha]))
  store('.astrodesk.json',{format:'AstroDesk/2',siteId:fs.readFileSync(root+'/site-id.txt','utf8').trim(),files})
  if(mode==='mutated')listing.get('src/data.json').sha=hex('c')
 }
 globalThis.fetch=async(input,{method,body})=>{
  const path=new URL(input).pathname.replace('/repos/writer/notes','')
  trace(method+' '+path)
  const ok=x=>Response.json(x)
  if(path==='/user')return ok({login:'writer'})
  if(path==='')return ok({full_name:'writer/notes',private:true,default_branch:'main'})
  if(path==='/branches')return ok([{name:'main'}])
  if(path==='/git/ref/heads/main')return ok({object:{sha:head}})
  if(path==='/git/commits/'+head)return ok({tree:{sha:hex('e')}})
  if(path==='/git/trees/'+hex('e')){fill();return ok({tree:[...listing.values()]})}
  if(path.startsWith('/git/blobs/'))return ok(blobs[path.split('/').at(-1)])
  if(path==='/git/blobs'){
   const b=Buffer.from(JSON.parse(body).content,'base64')
   return ok({sha:crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')})
  }
  if(path==='/git/trees')return ok({sha:hex('f')})
  if(path==='/git/commits')return ok({sha:hex('b')})
  if(path==='/git/refs/heads/main'){
   if(db().publishTargets[0]?.pending&&db().publishTargets[0]?.commit===hex('b'))trace('persisted before PATCH')
   throw Error('interrupted')
  }
  throw Error('no network')
 }
 // Use OpenSSH's local -D transport, even on the successful retry.
 const spawn=cp.spawn
 cp.spawn=(bin,args,options)=>{
   if(bin!=='/usr/bin/sftp')throw Error('unexpected child')
   const child=spawn(bin,['-D','/usr/libexec/sftp-server','-b','-','fixture.invalid'],options)
   const end=child.stdin.end.bind(child.stdin)
   child.stdin.end=batch=>{
     trace(batch)
     if(mode==='cut'&&batch.includes('put ')){
       if(db().publishTargets[0]?.pending)trace('persisted before put')
       batch=batch.split('\n').map(line=>line.startsWith('rename ')&&line.endsWith('"./index.html"')?
        'get "./does-not-exist" "never"':line).join('\n')
     }
     return end(batch)
   }
   return child
 }
 syncBuiltinESMExports()
}
function fixture(t){
 const root=fs.mkdtempSync(join(tmpdir(),'astrodesk-rc7-'))
 t.after(()=>fs.rmSync(root,{force:true,recursive:true}))
 const run=(action,payload={},mode='live')=>{
   const js="import fs from 'node:fs';import crypto from 'node:crypto';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';("+stub.toString()+')(fs,crypto,cp,syncBuiltinESMExports,'+JSON.stringify(root)+','+JSON.stringify(mode)+')'
   const c=spawnSync(process.execPath,['--import','data:text/javascript;base64,'+Buffer.from(js).toString('base64'),join(import.meta.dirname,'../engine/run.mjs')],{
    input:JSON.stringify({root,action,payload,secret:'fake-for-tests'}),encoding:'utf8',timeout:145000,
    env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',NO_UPDATE_NOTIFIER:'1',DO_NOT_TRACK:'1'}})
   assert.equal(c.status,0,String(c.error||c.stderr))
   const reply=JSON.parse(c.stdout)
   if(!reply.ok)throw Error(reply.error)
   return reply.data
 }
 const trace=()=>fs.readFileSync(join(root,'trace.log'),'utf8')
 return {root,run,trace}
}

test('RC6 回执丢失后重建单文件和分片 GitHub 清单，未核对或清单有变时不写入',t=>{
 const {root,run,trace}=fixture(t)
 run('saveConnections',{connections:{gh:git}})
 const db=run('savePost',{post:one})
 recordPublication(db,publishEntry(db,'ghPush',git,{full:'writer/notes',branch:'main',sha:'a'.repeat(40)}))
 fs.writeFileSync(join(root,'studio.json'),JSON.stringify(db))
 const config={...git,rev:db.rev}
 for(const mode of ['live','shards']){
  const review=run('ghReview',config,mode)
  assert.equal(review.recovered,true)
  assert.deepEqual(review.changes.removed,['another'])
  assert.deepEqual(review.withdrawal.removed,['another'])
  assert.throws(()=>run('ghPush',{...config,review:review.review,confirmed:true},mode),/撤下/)
 }
 assert.throws(()=>run('ghReview',config,'mutated'),/托管/)
 assert.throws(()=>run('ghPush',{...config,confirmed:true}),/撤下/)
 assert.doesNotMatch(trace(),/POST|PUT|PATCH/)
})

test('GitHub 更新分支前保存任务，丢失回执后重启只读核验并识别需要撤下的文章',t=>{
 const {run,trace}=fixture(t)
 run('saveConnections',{connections:{gh:git}})
 run('savePost',{post:one})
 let db=run('savePost',{post:two})
 const args=()=>({...git,rev:db.rev})
 const latest=run('ghReview',args(),'unchanged')
 const sent=run('ghPush',{...args(),confirmed:true,review:latest.review},'unchanged')
 assert.ok(sent.pending)
 assert.ok(trace().includes('persisted before PATCH'))
 db=run('savePost',{post:{...two,status:'draft'}})
 assert.deepEqual(pendingTransfer(db,'ghPush',git).slugs,['another','first'])
 assert.equal(pendingTransfer(db,'ghPush',{...git,branch:'other'}),null)
 const before=trace().length
 assert.throws(()=>run('ghReview',args()),/重新核验/)
 const checked=run('ghVerify',args())
 db=checked.db
 assert.ok(!checked.pending)
 assert.equal(pendingTransfer(db,'ghPush',git),null)
 assert.equal(db.publishLog.length,1)
 assert.deepEqual(run('ghReview',args()).changes.removed,['another'])
 assert.doesNotMatch(trace().slice(before),/POST|PUT|PATCH/)
 assert.doesNotMatch(JSON.stringify(db),/fake-for-tests/)
})

test('SFTP 重启后只读核验已替换的文章，拒绝未知内容，确认后可单独撤下最后一篇',t=>{
 if(!fs.existsSync('/usr/libexec/sftp-server'))return t.skip('本机缺少 OpenSSH 测试服务')
 const {root,run,trace}=fixture(t)
 const path=join(root,'server')
 const config={...ssh,path}
 run('saveConnections',{connections:{ssh:config}})
 fs.mkdirSync(path)
 let db=run('savePost',{post:two})
 const args=()=>({...config,rev:db.rev})
 const review=run('publicationReview',args())
 const sent=run('sshPush',{...args(),confirmed:true,review:review.review},'cut')
 assert.ok(sent.pending)
 assert.match(trace(),/persisted before put/)
 const page=join(path,'posts/another/index.html')
 const expected=fs.readFileSync(page)
 assert.equal(fs.existsSync(join(path,'index.html')),false)
 db=run('savePost',{post:{...two,status:'draft'}})
 assert.ok(pendingTransfer(db,'sshPush',config))
 assert.equal(pendingTransfer(db,'sshPush',{...config,port:'23'}),null)
 const before=trace().length
 assert.throws(()=>run('publicationReview',{...args(),retire:true}),/重新核验/)
 fs.writeFileSync(page,'unrelated')
 const blocked=run('sshVerify',args())
 assert.ok(blocked.pending)
 assert.equal(blocked.progress.changed,1)
 assert.equal(fs.readFileSync(page,'utf8'),'unrelated')
 db=blocked.db
 assert.throws(()=>run('sshPush',{...args(),confirmed:true}),/重新核验/)
 fs.writeFileSync(page,expected)
 const verified=run('sshVerify',args())
 db=verified.db
 assert.equal(verified.partial,true)
 assert.equal(verified.progress.missing,1)
 assert.equal(pendingTransfer(db,'sshPush',config),null)
 assert.equal(db.publishLog.length,1)
 const retire=run('publicationReview',{...args(),retire:true})
 assert.deepEqual(retire.withdrawal.removed,['another'])
 assert.doesNotMatch(trace().slice(before),/put |rename |mkdir |chmod /)
 const result=run('sshPush',{...args(),retire:true,review:retire.review,withdrawal:retire.withdrawal.token,withdrawConfirmed:true,confirmed:true})
 assert.deepEqual(result.db.publishLog[0].withdrawn,['another'])
 assert.deepEqual(result.db.sftpState.pages,{})
 assert.match(fs.readFileSync(page,'utf8'),/文章已下线/)
})

test('Pages 直接成功和轮询成功后复查项目，正式编号缺失、替代、超时或地址改变均保留待核验',async t=>{
 const dist=fs.mkdtempSync(join(tmpdir(),'astrodesk-rc7-pages-'))
 t.after(()=>fs.rmSync(dist,{recursive:true,force:true}))
 fs.writeFileSync(join(dist,'index.html'),'ready')
 const p={project:'garden',accountId:'a'.repeat(32)}
 for(const mode of ['replaced','missing','timeout','project','host','success','poll']){
  let reads=0,job
  const complete={id:'submitted',project_name:'garden',environment:'production',latest_stage:{name:'deploy',status:'success'}}
  const ctx={dist,secret:'test-only',submitted:state=>{job=state},fetch:async input=>{
    const path=new URL(input).pathname.split('/').pop()
    const ok=result=>Response.json({success:true,result})
    if(path==='garden'){
      if(++reads===2&&mode==='timeout')throw Error('timeout')
      const first=reads===1
      const current=first?'submitted':mode==='missing'?undefined:mode==='success'?'submitted':'other'
      return ok({name:!first&&mode==='project'?'another':'garden',subdomain:!first&&mode==='host'?'another.pages.dev':'garden.pages.dev',
        ...(current?{canonical_deployment:{id:current}}:{})})
    }
    if(path==='upload-token')return ok({jwt:'dummy'})
    if(path==='check-missing')return ok([])
    if(path==='upsert-hashes')return ok(null)
    if(path==='deployments')return ok(mode==='poll'?{...complete,latest_stage:{name:'deploy',status:'active'}}:complete)
    if(path==='submitted')return ok(complete)
    throw Error('no network')
  }}
  const sent=await remote('cfDeploy',p,ctx)
  assert.ok(job?.pending)
  assert.equal(reads,2)
  assert.equal(sent.pending,mode!=='success')
  if(['replaced','poll'].includes(mode))assert.equal(sent.reconcile.current,'other')
  reads=0
  const verified=await remote('cfVerify',p,{...ctx,expectedDeploymentId:'submitted',expectedPagesHost:'garden.pages.dev'})
  assert.equal(verified.pending,sent.pending)
 }
})
