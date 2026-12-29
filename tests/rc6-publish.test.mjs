// End-to-end worker requests are intercepted in a child process before the
// application imports. All project responses, tokens and articles are fake.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {publishEntry,recordPublication,publicationReview,previousSFTP,withdrawalPlan} from '../engine/publication.mjs'
import {pendingDeployment} from '../engine/pages.mjs'
import {remote,sftpTarget} from '../engine/remote.mjs'

const article={id:'current',slug:'current',title:'日记',status:'ready',html:'<p>散步</p>'}
const old={...article,id:'before',slug:'before'}
const cfg={accountId:'c'.repeat(32),project:'garden',domain:'',zoneId:''}
const url='https://garden.pages.dev'
const git={owner:'',repo:'notes',branch:''}
function stub(fs,crypto,root,mode){
 const sha=s=>s.repeat(40)
 const blob=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
 const response=data=>Response.json(data)
 const success=result=>response({success:true,result})
 const gh='/repos/author/notes'
 const cf='/client/v4/accounts/'+'c'.repeat(32)+'/pages/projects/garden'
 const siteId=()=>fs.readFileSync(root+'/site-id.txt','utf8').trim()
 const previous=Buffer.from(JSON.stringify({posts:[{slug:'before'}]}))
 const manifest=()=>Buffer.from(JSON.stringify({format:'AstroDesk/2',siteId:siteId(),files:{'src/data.json':blob(previous)}}))
 const name='garden',subdomain=(mode==='host'?'other':'garden')+'.pages.dev'
 const active=mode==='changed'?'other-active':'active'
 const complete=id=>({id,project_name:'garden',environment:'production',latest_stage:{name:'deploy',status:'success'}})
 let reads=0
 globalThis.fetch=async(input,options)=>{
  const path=new URL(input).pathname
  fs.appendFileSync(root+'/requests',options.method+' '+path+'\n')
  if(path==='/user')return response({login:'author'})
  if(path===gh)return response({full_name:'author/notes',private:mode!=='public',default_branch:mode==='branch'?'beta':'main'})
  if(path===gh+'/branches')return response([{name:'main'}])
  if(path.startsWith(gh+'/git/ref/heads/')){
    ++reads
    return response({object:{sha:sha(mode==='shift'&&reads>=2?'b':'a')}})
  }
  if(path===gh+'/git/commits/'+sha('a'))return response({tree:{sha:sha('d')}})
  if(path===gh+'/git/trees/'+sha('d'))return response({tree:[
    {path:'.astrodesk.json',mode:'100644',sha:blob(manifest()),size:manifest().length},
    {path:'src/data.json',mode:'100644',sha:blob(previous),size:previous.length}
  ]})
  if(path.startsWith(gh+'/git/blobs/')&&path===gh+'/git/blobs/'+blob(manifest()))return response({content:manifest().toString('base64')})
  if(path===gh+'/git/blobs/'+blob(previous))return response({content:previous.toString('base64')})
  if(path===gh+'/git/blobs')return response({sha:blob(Buffer.from(JSON.parse(options.body).content,'base64'))})
  if(path===gh+'/git/trees')return response({sha:sha('e')})
  if(path===gh+'/git/commits')return response({sha:sha('f')})
  if(path===gh+'/git/refs/heads/main')return response({object:{sha:sha('f')}})
  if(path===cf)return success({name,subdomain,production_branch:'main',canonical_deployment:{id:active}})
  if(path===cf+'/deployments/previous'){
    if(mode==='404'||mode==='403')return Response.json({success:false},{status:Number(mode)})
    return success(complete('previous'))
  }
  if(path===cf+'/deployments/'+active)return success({...complete(active),environment:mode==='preview'?'preview':'production'})
  if(path===cf+'/upload-token')return success({jwt:'asset-test'})
  if(path.endsWith('/check-missing'))return success([])
  if(path.endsWith('/upsert-hashes'))return success(null)
  if(path===cf+'/deployments')return success(complete('published'))
  throw Error('No remote access')
 }
}
function fixture(t){
 const root=fs.mkdtempSync(join(tmpdir(),'astrodesk-publication-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const file=join(root,'studio.json')
 const save=db=>fs.writeFileSync(file,JSON.stringify(db))
 const run=(action,payload={},mode='normal')=>{
  const js="import fs from 'node:fs';import crypto from 'node:crypto';("+stub.toString()+')(fs,crypto,'+
    JSON.stringify(root)+','+JSON.stringify(mode)+')'
  const child=spawnSync(process.execPath,['--import','data:text/javascript;base64,'+Buffer.from(js).toString('base64'),
    join(import.meta.dirname,'../engine/run.mjs')],{input:JSON.stringify({root,action,payload,secret:'test-only-credential'}),
      encoding:'utf8',timeout:145000,env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1',NO_UPDATE_NOTIFIER:'1'}})
  assert.equal(child.status,0,child.stderr)
  const r=JSON.parse(child.stdout)
  if(!r.ok)throw Error(r.error)
  return r.data
 }
 run('saveConnections',{connections:{cf:cfg,gh:git}})
 const db=run('savePost',{post:article})
 const writes=()=>fs.readFileSync(join(root,'requests'),'utf8').trim().split('\n').filter(row=>!row.startsWith('GET '))
 return {root,db,run,save,writes}
}

test('GitHub 空账号与默认分支先解析再比对，版本、公开范围、分支变化均停止写入',t=>{
 const {db,save,run,writes}=fixture(t)
 for(const [branch,post] of [['main',old],['beta',article]]){
  recordPublication(db,publishEntry({posts:[post]},'ghPush',git,{full:'author/notes',branch}))
 }
 save(db)
 const base={...git,rev:db.rev}
 const preview=run('ghReview',base)
 assert.equal(preview.target,'author/notes · main')
 assert.equal(preview.resolved.private,true)
 assert.deepEqual(preview.changes.added,['current'])
 assert.deepEqual(preview.changes.removed,['before'])
 const explicit=withdrawalPlan(db,'ghPush',{...git,owner:'author',branch:'main'},{ifNeeded:true})
 assert.deepEqual(run('withdrawPlan',{rev:db.rev,channel:'ghPush',ifNeeded:true}).removed,explicit.removed)
 assert.throws(()=>run('ghPush',{...base,confirmed:true}),/撤下/)
 const approved={...base,confirmed:true,withdrawal:preview.withdrawal.token,withdrawConfirmed:true,review:preview.review}
 for(const changed of ['public','branch','shift'])assert.throws(()=>run('ghPush',approved,changed),/变化|改变/)
 assert.deepEqual(writes(),[])
 const result=run('ghPush',approved)
 assert.deepEqual(result.db.publishLog[0].withdrawn,['before'])
 assert.deepEqual(result.db.connections.gh,{owner:'author',repo:'notes',branch:'main'})
 assert.equal(result.db.publishLog[0].commit,'f'.repeat(40))
 assert.deepEqual(writes().filter(op=>op.startsWith('PATCH ')),['PATCH /repos/author/notes/git/refs/heads/main'])
})

test('Pages 替代部署或 404 只有在用户确认且当前生产部署可复核时才更新本机清单',t=>{
 const {db,save,run,writes}=fixture(t)
 recordPublication(db,publishEntry({posts:[old]},'cfDeploy',cfg,{url,id:'previous',pending:true}))
 save(db)
 const params={...cfg,rev:db.rev}
 assert.throws(()=>run('cfVerify',params,'403'),/403/)
 const first=run('cfVerify',params)
 assert.equal(first.reconcile.reason,'replaced')
 const missing=run('cfVerify',{...params,rev:first.db.rev},'404')
 assert.equal(missing.reconcile.reason,'missing')
 const confirm={...cfg,rev:missing.db.rev,current:'active',prior:'previous',confirmed:true}
 assert.throws(()=>run('cfReconcile',{...confirm,confirmed:false}),/核对/)
 assert.throws(()=>run('cfReconcile',confirm,'changed'),/改变/)
 assert.throws(()=>run('cfReconcile',confirm,'preview'),/无法确认/)
 assert.equal(pendingDeployment(run('load'),cfg).deploymentId,'previous')
 const baseline=run('cfReconcile',confirm)
 assert.equal(pendingDeployment(baseline.db,cfg),null)
 assert.equal(baseline.db.publishLog[1].superseded,'active')
 assert.equal(baseline.db.publishLog[0].estimated,true)
 const preview=run('cfReview',{...cfg,rev:baseline.db.rev})
 assert.deepEqual(preview.changes.removed,['before'])
 assert.ok(preview.estimated)
 const args={...cfg,rev:baseline.db.rev,confirmed:true,withdrawal:preview.withdrawal.token,withdrawConfirmed:true,review:preview.review}
 assert.throws(()=>run('cfDeploy',args),/发生变化/)
 assert.deepEqual(writes(),[])
 const sent=run('cfDeploy',{...args,confirmTarget:true})
 assert.equal(sent.db.publishTargets[0].deploymentId,'published')
 assert.equal(writes().filter(op=>op.endsWith('/deployments')).length,1)
 assert.ok(!JSON.stringify(sent.db).includes('test-only-credential'))
})

test('普通 Pages 发布也核对正式域名，项目名相同仍须重新确认',t=>{
 const {db,save,run,writes}=fixture(t)
 recordPublication(db,publishEntry(db,'cfDeploy',cfg,{url,id:'active'}))
 save(db)
 const args={...cfg,rev:db.rev}
 assert.throws(()=>run('cfDeploy',{...args,confirmed:true},'host'),/正式地址/)
 const preview=run('cfReview',args,'host')
 assert.equal(preview.changedHost,'garden.pages.dev')
 assert.equal(preview.resolved.host,'other.pages.dev')
 assert.deepEqual(preview.changes.unchanged,['current'])
 assert.throws(()=>run('cfDeploy',{...args,confirmed:true,review:preview.review},'host'),/发生变化/)
 assert.deepEqual(writes(),[])
})
test('SFTP 不同目标的旧页面独立保留，可见日志截断后仍按站点、端口、用户和目录核验',async()=>{
 const siteId=randomUUID(),a={host:'demo.invalid',user:'writer',port:'22',path:'/sites/a/'},b={...a,path:'/sites/b'}
 const state=(p,slug)=>({target:sftpTarget(p),siteId,pages:{[slug]:'a'.repeat(64)}})
 const db={rev:1,posts:[article],sftpState:state(a,'legacy')}
 const record=(p,slug)=>{
  const sftpState=state(p,slug)
  recordPublication(db,publishEntry(db,'sshPush',p,{sftpState}))
  db.sftpState=sftpState
 }
 for(let i=0;i<31;i++)record(b,'current')
 db.posts=[]
 const plan=p=>withdrawalPlan(db,'sshPush',p,{sshTarget:sftpTarget(p),siteId})
 assert.deepEqual(plan(a).removed,['legacy'])
 assert.deepEqual(plan(b).removed,['current'])
 assert.equal(db.publishLog.length,30)
 assert.equal(db.publishLog[0].target,'writer@demo.invalid:22/sites/b')
 assert.equal(previousSFTP(db,randomUUID(),sftpTarget(a)),null)
 for(const cfg of [{...b,user:'different'},{...a,port:23}])assert.throws(()=>plan(cfg),/可核验/)
 const held=publicationReview(db,'sshPush',a,{siteId,sshTarget:sftpTarget(a)})
 assert.deepEqual(held.changes.retained,['legacy'])
 assert.equal(held.withdrawal,null)
 const removed=publicationReview(db,'sshPush',a,{siteId,sshTarget:sftpTarget(a),retire:true})
 assert.deepEqual(removed.changes.removed,['legacy'])
 assert.equal(removed.withdrawal.token,plan(a).token)
})

test('发布差异区分旧版、新增、变更和相同文章，模板变化独立标注',()=>{
 const same={...article,slug:'stay',id:'same'},siteId=randomUUID()
 const db={rev:5,posts:[article,old,same],site:{title:'原站'}}
 recordPublication(db,publishEntry(db,'cfDeploy',cfg,{url,id:'today'}))
 db.site.title='新站'
 db.posts=[{...article,title:'变化'},{...same,updated:'2026-06-01'},{...article,id:'added',slug:'fresh'}]
 const options={siteId,resolved:{host:'garden.pages.dev',current:'today',branch:'main'}}
 const review=publicationReview(db,'cfDeploy',cfg,options)
 assert.deepEqual(review.changes,{added:['fresh'],updated:['current'],unchanged:['stay'],removed:['before'],retained:[],unknown:[]})
 assert.ok(review.siteChanged)
 delete db.publishTargets[0].fingerprints
 assert.deepEqual(publicationReview(db,'cfDeploy',cfg,options).changes.unknown,['current','stay'])
})

test('超限提示包含渠道、文件名与实际字节数，上传前即停止',async t=>{
 const dist=fs.mkdtempSync(join(tmpdir(),'rc6-limits-'))
 t.after(()=>fs.rmSync(dist,{recursive:true,force:true}))
 const path=join(dist,'index.html')
 fs.writeFileSync(path,'')
 fs.truncateSync(path,25*1024*1024+1)
 let writes=0
 const ssh={host:'demo.invalid',user:'editor',path:'/blog',port:'22'}
 await assert.rejects(remote('sshPush',ssh,{siteId:randomUUID(),dist,runSFTP:()=>{writes++}}),
   /SFTP.*index\.html.*26214401.*25 MiB/)
 assert.equal(writes,0)
})

test('发布差异读取期间切换目标会停止确认，取消不会上传',async()=>{
 const text=fs.readFileSync(new URL('../app-src.js',import.meta.url),'utf8')
 const block=text.slice(text.indexOf('async function reviewPublish('),text.indexOf('async function reconcilePages('))
 const run=new Function('mutate','events',`let connTab='gh',page='publish',moving=false,closing=false,preparing=false,confirmResolve=null,connDirty=false
 const service=()=>connTab,db={connections:{gh:{repo:'notes',branch:''}},rev:2},ephemeral={gh:'demo'}
 const saveConn=async()=>{},ready=()=>[{}],busy=(msg,fn)=>fn(),showPublicationReview=()=>events.push('review')
 const call=async action=>{events.push(action);if(mutate)connDirty=true;return {}}
 `+block+`return reviewPublish('ghPush')`)
 const events=[]
 await assert.rejects(run(true,events),/重新核对/)
 assert.deepEqual(events,['ghReview'])
 events.length=0
 await run(false,events)
 assert.deepEqual(events,['ghReview','review'])
})
