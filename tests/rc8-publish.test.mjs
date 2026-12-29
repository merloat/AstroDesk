// Exercise the real worker, the Pages protocol with intercepted requests, and
// the macOS OpenSSH local pipe transport. No remote accounts or network.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {remote,sftpTarget} from '../engine/remote.mjs'
import {publishEntry,recordPublication,resolveTransfer,previousSFTP,publicationReview} from '../engine/publication.mjs'
import {publicationList,pendingDeployment,projectAddress} from '../engine/pages.mjs'

const cf={accountId:'a'.repeat(32),project:'garden',domain:'',zoneId:''}
const post={id:'post-dist',slug:'dist',title:'雨后',status:'ready',html:'<p>雨后的公园。</p>'}
const siteId=randomUUID()
function directory(t){
 const path=fs.mkdtempSync(join(tmpdir(),'publish8-'))
 t.after(()=>fs.rmSync(path,{recursive:true,force:true}))
 return path
}
function makeSite(dir,slug){
 fs.mkdirSync(join(dir,'dist'),{recursive:true})
 fs.writeFileSync(join(dir,'dist','secret'),'never')
 fs.writeFileSync(join(dir,'index.html'),'home '+(slug||''))
 if(slug){
  fs.mkdirSync(join(dir,'posts',slug),{recursive:true})
  fs.writeFileSync(join(dir,'posts',slug,'index.html'),slug+' content')
 }
 return dir
}
const ok=result=>Response.json({success:true,result})
test('Pages 包含 dist 正文，过滤根目录的构建副本。缺正文或多出未批准的文章时两种渠道都在写入前停止',async t=>{
 const root=directory(t),dist=makeSite(join(root,'build'),'dist')
 let manifest,writes=0
 const fetch=async(url,{body})=>{
  const key=new URL(url).pathname.split('/').pop()
  if(key==='garden')return ok({name:key,subdomain:'garden.pages.dev',canonical_deployment:{id:'online'}})
  writes++
  if(key==='upload-token')return ok({jwt:'mock'})
  if(key==='check-missing')return ok([])
  if(key==='upsert-hashes')return ok(null)
  if(key==='deployments'){
   manifest=JSON.parse(body.get('manifest'))
   return ok({id:'online',project_name:'garden',environment:'production',latest_stage:{name:'deploy',status:'success'}})
  }
  throw Error('unexpected request')
 }
 const ctx={root,dist,secret:'mock',siteId,fetch,expectedArticles:[post],runSFTP:()=>{writes++}}
 await remote('cfDeploy',cf,ctx)
 assert.deepEqual(Object.keys(manifest).sort(),['/index.html','/posts/dist/index.html'])
 writes=0
 for(const [action,config] of [['cfDeploy',cf],['sshPush',{user:'demo',host:'test.invalid',path:'/blog'}]]){
  await assert.rejects(remote(action,config,{...ctx,expectedArticles:[{slug:'lost',title:'缺少文章'}]}),/缺少文章.*posts\/lost/)
  await assert.rejects(remote(action,config,{...ctx,expectedArticles:[]}),/未列入发布清单/)
 }
 fs.writeFileSync(join(dist,'posts/dist/index.html'),'')
 await assert.rejects(remote('cfDeploy',cf,ctx),/为空.*posts\/dist/)
 assert.equal(writes,0)
})

test('OpenSSH 保留已撤页的摘要，重新上线中断后可识别旧页，外部修改继续保护',async t=>{
 const root=directory(t),server=join(root,'server'),live=makeSite(join(root,'live'),'dist'),empty=makeSite(join(root,'empty'))
 fs.mkdirSync(server)
 const ssh={user:'demo',host:'test.invalid',path:server},target=sftpTarget(ssh)
 const db={site:{url:'https://old.example.org'},posts:[post]}
 let cut=false,job
 function startSFTP(bin,args,options){
  assert.equal(bin,'/usr/bin/sftp')
  const child=spawn(bin,['-D','/usr/libexec/sftp-server','-b','-','fixture.invalid'],options)
  const end=child.stdin.end.bind(child.stdin)
  child.stdin.end=batch=>end(cut?batch.replace(/^rename .*"\.\/posts\/dist\/index\.html"$/m,'get "./nonexistent" "missing"'):batch)
  return child
 }
 const context=()=>({root,siteId,startSFTP,previousSFTP:previousSFTP(db,siteId,target,true)})
 async function push(retire=false){
  const payload={...ssh,confirmed:true,retireSlugs:retire?['dist']:[]}
  const result=await remote('sshPush',payload,{...context(),dist:db.posts.length?live:empty,expectedArticles:db.posts,
    submitted:state=>{job=publishEntry(db,'sshPush',ssh,state,payload.retireSlugs);recordPublication(db,job)}})
  return resolveTransfer(db,job,result)
 }
 const page=join(server,'posts/dist/index.html')
 await push()
 assert.equal(fs.readFileSync(page,'utf8'),'dist content')
 db.posts=[]
 db.site.url='https://new.example.org'
 await push()
 const retired=await push(true)
 assert.equal(retired.withdrawnURLs.dist,'https://old.example.org')
 const offline=fs.readFileSync(page,'utf8')
 assert.match(offline,/文章已下线/)
 await push()
 assert.ok(previousSFTP(db,siteId,target).files['posts/dist/index.html'])
 db.posts=[post]
 cut=true
 await assert.rejects(push(),/SFTP/)
 const check=async()=>remote('sshVerify',ssh,{...context(),pendingSFTP:job})
 fs.writeFileSync(page,'external')
 const unsafe=await check()
 assert.equal(unsafe.pending,true)
 assert.deepEqual(unsafe.unrecognized,['posts/dist/index.html'])
 fs.writeFileSync(page,offline)
 const inspected=await check()
 assert.equal(inspected.pending,false)
 assert.equal(inspected.progress.changed,0)
 assert.ok(inspected.progress.previous>0)
 // Loading a stuck RC7 task still has the receipt but no retained stub hash.
 const legacy=previousSFTP(db,siteId,target,true)
 delete legacy.files['posts/dist/index.html']
 delete legacy.pageURLs
 assert.equal((await check()).pending,false)
 const history=db.publishLog
 db.publishLog=history.map(item=>({...item,siteId:randomUUID()}))
 assert.equal((await check()).pending,true)
 db.publishLog=history
 resolveTransfer(db,job,inspected,{checked:true})
 cut=false
 fs.writeFileSync(page,'external')
 await assert.rejects(push(),/其他操作修改/)
 assert.equal(fs.readFileSync(page,'utf8'),'external')
 fs.writeFileSync(page,offline)
 await push()
 assert.equal(fs.readFileSync(page,'utf8'),'dist content')
})

test('Pages 域名变化后只读核对，单独确认归档旧任务，下一次仍要求确认新目标',t=>{
 const root=directory(t)
 const oldHost='old.pages.dev',host='new.pages.dev',oldURL='https://'+oldHost
 const inject=`globalThis.fetch=async(url,{method})=>{
   if(method!=='GET'||!url.endsWith('/pages/projects/garden'))throw Error('only the project GET is allowed')
   return Response.json({success:true,result:{name:'garden',subdomain:'new.pages.dev',canonical_deployment:{id:'now'},production_branch:'main'}})
 }`
 const run=(action,payload={})=>{
  const result=spawnSync(process.execPath,['--import','data:text/javascript;base64,'+Buffer.from(inject).toString('base64'),join(import.meta.dirname,'../engine/run.mjs')],{
   input:JSON.stringify({root,action,payload,secret:action==='cfArchive'?'':'mock'}),encoding:'utf8'})
  assert.equal(result.status,0)
  const reply=JSON.parse(result.stdout)
  if(!reply.ok)throw Error(reply.error)
  return reply.data
 }
 let db=run('saveConnections',{connections:{cf}})
 db.posts=[post]
 recordPublication(db,publishEntry(db,'cfDeploy',cf,{url:oldURL,id:'before'}))
 db.posts=[]
 recordPublication(db,publishEntry(db,'cfDeploy',cf,{url:oldURL,id:'pending',pending:true},['dist']))
 fs.writeFileSync(join(root,'studio.json'),JSON.stringify(db))
 const args=()=>({...cf,rev:db.rev})
 db=run('cfVerify',{...args(),checkHost:true}).db
 const pending=pendingDeployment(db,cf)
 assert.deepEqual(pending.reconcile,{reason:'address',host,current:'now'})
 assert.equal(pending.url,oldURL)
 assert.throws(()=>run('cfReview',{...args(),retire:true}),/待确认/)
 const archive={...args(),confirmed:true,prior:'pending',host,current:'now'}
 for(const change of [{confirmed:false},{project:'other'},{host:oldHost},{current:'other'},{prior:'before'},{rev:db.rev+1}]){
  assert.throws(()=>run('cfArchive',{...archive,...change}),/核对|核验|已改变|更新/)
 }
 db=run('cfArchive',archive).db
 assert.equal(pendingDeployment(db,cf),null)
 assert.equal(db.publishLog[0].archived,true)
 assert.equal(db.publishLog[0].url,oldURL)
 assert.equal(projectAddress(cf,{},[],publicationList(db)),'')
 const review=run('cfReview',{...args(),retire:true})
 assert.equal(review.target,'garden · '+host)
 assert.equal(review.withdrawal.target,review.target)
 assert.equal(review.changedHost,oldHost)
 assert.equal(review.estimated,true)
 assert.throws(()=>run('cfDeploy',{...args(),retire:true,review:review.review,confirmed:true}),/变化/)
})
test('撤下清单使用刚核对的项目目标，原网址单独留存，项目列表与回执按时间选择',()=>{
 const before={url:'https://garden.pages.dev',id:'before'}
 const db={site:{url:'https://old.example.org'},posts:[post]}
 recordPublication(db,publishEntry(db,'cfDeploy',cf,before))
 db.posts=[]
 db.site.url='https://new.example.org'
 const resolved={host:'updated.pages.dev',current:'after',branch:'main'}
 const review=publicationReview(db,'cfDeploy',cf,{siteId,resolved,retire:true})
 assert.equal(review.target,review.withdrawal.target)
 assert.equal(review.withdrawal.expectedPagesHost,resolved.host)
 assert.equal(review.withdrawal.withdrawnURLs.dist,'https://old.example.org')
 const receipt=publishEntry(db,'cfDeploy',cf,{url:'https://'+resolved.host,id:'after'},['dist'])
 assert.equal(receipt.siteURL,'https://new.example.org')
 assert.equal(receipt.withdrawnURLs.dist,'https://old.example.org')
 assert.equal(receipt.previousPagesURL,before.url)
 const cached={name:'garden',accountId:cf.accountId,domain:'old.pages.dev'}
 assert.equal(projectAddress(cf,{},[cached],[receipt]),resolved.host)
 assert.equal(projectAddress(cf,{},[{...cached,checkedAt:'9999-01-01'}],[receipt]),cached.domain)
})
