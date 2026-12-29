// Use the actual build and worker with intercepted API responses, no network.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {publishEntry,recordPublication,resolveDeployment,withdrawalPlan} from '../engine/publication.mjs'
import {remote} from '../engine/remote.mjs'
import {publicationList,pendingDeployment,projectAddress} from '../engine/pages.mjs'

const cfg={accountId:'a'.repeat(32),project:'garden',domain:'',zoneId:''}
const url='https://garden.pages.dev'
const article={id:'post-a',slug:'new',title:'测试文章',status:'ready',html:'<p>上线清单</p>'}

function intercept(fs,crypto,root,scenario) {
  const log=root+'/mock.log'
  const cf='/client/v4/accounts/'+'a'.repeat(32)+'/pages/projects/garden'
  const subdomain=scenario==='hostMismatch'?'other.pages.dev':'garden.pages.dev'
  const ok=result=>Response.json({success:true,result})
  const page=status=>({environment:scenario==='preview'?'preview':'production',
    project_name:'garden',id:scenario==='mismatch'?'other-id':'test-release',latest_stage:{status,name:'deploy'}})
  const sha=s=>s.repeat(40)
  const blob=value=>{
    const b=Buffer.from(value,'base64')
    return crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
  }
  globalThis.fetch=async(url,options)=>{
    const path=new URL(url).pathname
    fs.appendFileSync(log,options.method+' '+path+'\n')
    if(path===cf)return ok({name:'garden',subdomain,production_branch:'main',
      canonical_deployment:{id:scenario==='withdraw'?'second-deployment':'test-release'}})
    if(path===cf+'/upload-token')return ok({jwt:'upload-test'})
    if(path.endsWith('/check-missing'))return ok([])
    if(path.endsWith('/upsert-hashes'))return ok(null)
    if(path===cf+'/deployments')return ok(scenario==='withdraw'?{...page('success'),id:'second-deployment'}:page('active'))
    if(path===cf+'/deployments/test-release'){
      if(scenario==='timeout'){
        const stored=JSON.parse(fs.readFileSync(root+'/studio.json','utf8'))
        if(stored.publishLog[0]?.deploymentId==='test-release')fs.appendFileSync(log,'persisted before poll\n')
        throw Error('simulated timeout')
      }
      return ok(page(scenario))
    }
    if(path==='/user')return Response.json({login:'author'})
    if(path==='/repos/author/notes')return Response.json({full_name:'author/notes',default_branch:'live',private:true,size:0})
    if(path.endsWith('/branches'))return Response.json([])
    if(path.endsWith('/git/ref/heads/live'))return Response.json({object:{sha:sha('a')}})
    if(path.endsWith('/contents/.astrodesk.json'))return Response.json({
      commit:{sha:sha('a'),tree:{sha:sha('b')},parents:[]},
      content:{path:'.astrodesk.json',sha:blob(JSON.parse(options.body).content)}})
    if(path.endsWith('/git/blobs'))return Response.json({sha:blob(JSON.parse(options.body).content)})
    if(path.endsWith('/git/trees'))return Response.json({sha:sha('c')})
    if(path.endsWith('/git/commits'))return Response.json({sha:sha('d')})
    if(path.endsWith('/git/refs/heads/live'))return Response.json({object:{sha:sha('d')}})
    throw Error('unhandled test request')
  }
}

function setup(t) {
  const root=mkdtempSync(join(tmpdir(),'rc5-publish-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const log=join(root,'mock.log')
  const calls=()=>existsSync(log)?readFileSync(log,'utf8').trim().split('\n'):[]
  function run(action,payload={},scenario='success'){
    const code="import fs from 'node:fs';import crypto from 'node:crypto';("+intercept.toString()+')(fs,crypto,'+
      JSON.stringify(root)+','+JSON.stringify(scenario)+')'
    const child=spawnSync(process.execPath,['--import','data:text/javascript;base64,'+Buffer.from(code).toString('base64'),
      join(import.meta.dirname,'../engine/run.mjs')],{
      input:JSON.stringify({root,action,payload,secret:'synthetic-test-token'}),
      env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1',NO_UPDATE_NOTIFIER:'1'},
      encoding:'utf8',timeout:145000})
    assert.equal(child.status,0,child.stderr)
    const reply=JSON.parse(child.stdout)
    if(!reply.ok)throw Error(reply.error)
    return reply.data
  }
  return {run,calls,root}
}

test('Pages 部署回执在首次轮询前落盘，超时后可用原编号恢复上线记录并撤下最后一篇',t=>{
  const {run,calls,root}=setup(t)
  run('saveConnections',{connections:{cf:cfg}})
  let db=run('savePost',{post:article})
  const sent=run('cfDeploy',{...cfg,confirmed:true,rev:db.rev},'timeout')
  assert.ok(sent.pending)
  assert.ok(calls().includes('persisted before poll'))
  db=run('load')
  assert.equal(pendingDeployment(db,cfg).deploymentId,'test-release')
  const before=calls().length
  const request=()=>({...cfg,rev:db.rev})
  const plan=()=>run('withdrawPlan',{channel:'cfDeploy',rev:db.rev})
  assert.throws(()=>run('cfDeploy',{...request(),confirmed:true}),/重新核验/)
  db=run('savePost',{post:{...article,status:'draft'}})
  assert.throws(plan,/待确认/)
  assert.throws(()=>run('cfVerify',{...request(),project:'different'}),/重新核对/)
  assert.throws(()=>run('cfVerify',{...request(),accountId:'b'.repeat(32)}),/重新核对/)
  assert.equal(calls().length,before)
  assert.throws(()=>run('cfVerify',request(),'mismatch'),/编号/)
  assert.throws(()=>run('cfVerify',request(),'hostMismatch'),/正式地址/)
  assert.deepEqual(run('load'),{...db,mode:'auto'})
  const waiting=run('cfVerify',request(),'active')
  assert.ok(waiting.pending)
  db=waiting.db
  assert.throws(plan,/待确认/)
  const checked=run('cfVerify',{...request(),deploymentId:'fabricated'})
  assert.ok(!checked.pending&&!checked.failed)
  db=run('load')
  assert.equal(db.publishLog.length,1)
  assert.equal(db.publishLog[0].deploymentId,'test-release')
  assert.deepEqual(db.publishLog[0].slugs,['new'])
  assert.equal(pendingDeployment(db,cfg),null)
  assert.deepEqual(plan().removed,['new'])
  assert.throws(()=>run('cfVerify',request()),/没有待核验/)
  const reads=calls().slice(before)
  assert.ok(reads.every(key=>key.startsWith('GET ')))
  assert.ok(reads.some(key=>key.endsWith('/deployments/test-release')))
  assert.ok(!reads.some(key=>key.includes('fabricated')))
  const receipt=run('cfDeploy',{...request(),withdrawal:plan().token,withdrawConfirmed:true,confirmed:true},'withdraw')
  assert.equal(receipt.pending,false)
  db=run('load')
  assert.deepEqual(db.publishTargets[0].slugs,[])
  assert.deepEqual(db.publishTargets[0].withdrawn,['new'])
  assert.equal(db.publishTargets[0].deploymentId,'second-deployment')
  assert.throws(plan,/没有待撤下/)
  assert.equal(calls().filter(key=>key.startsWith('POST ')&&key.endsWith('/deployments')).length,2)
  assert.ok(!/synthetic-test-token|upload-test/.test(readFileSync(join(root,'studio.json'),'utf8')))
})

test('核验只查询保存的部署，对预览、失败与被替换的正式部署分别处理',async()=>{
  const id='deployment-1'
  async function verify(options={},canonical=id) {
    const requests=[]
    const state=await remote('cfVerify',cfg,{secret:'synthetic-test-token',expectedDeploymentId:id,expectedPagesHost:'garden.pages.dev',
      fetch:async(url,{method})=>{
        requests.push(method+' '+new URL(url).pathname.split('/').at(-1))
        const project={name:'garden',subdomain:'garden.pages.dev',canonical_deployment:{id:canonical}}
        const release={id,project_name:'garden',environment:'production',latest_stage:{name:'deploy',status:'success'},...options}
        return Response.json({success:true,result:url.endsWith('/garden')?project:release})
      }})
    const complete=options.environment!=='preview'&&!Object.hasOwn(options,'environment')&&!options.latest_stage&&!options.is_skipped
    assert.deepEqual(requests,['GET garden','GET '+id,...(complete?['GET garden']:[])])
    return state
  }
  assert.ok((await verify({environment:'preview'})).failed)
  assert.ok((await verify({latest_stage:{name:'build',status:'failure'}})).failed)
  assert.ok((await verify({is_skipped:true})).failed)
  assert.ok((await verify({},'different-release')).pending)
  assert.ok((await verify({environment:undefined})).pending)
  assert.equal((await verify()).pending,false)
})

test('Pages 失败不替换上次成功清单，也不会把当前草稿当成上次上线内容',()=>{
  const db={posts:[{...article,slug:'old'}]}
  recordPublication(db,publishEntry(db,'cfDeploy',cfg,{id:'ok',url}))
  db.posts=[article]
  recordPublication(db,publishEntry(db,'cfDeploy',cfg,{id:'attempt',url,pending:true}))
  assert.equal(db.publishTargets.length,2)
  const pending=pendingDeployment(db,cfg)
  assert.throws(()=>resolveDeployment(db,pending,{id:'other'}),/核验/)
  resolveDeployment(db,pending,{id:'attempt',url,pending:false,failed:true})
  assert.equal(db.publishTargets.length,1)
  assert.deepEqual(withdrawalPlan(db,'cfDeploy',cfg).removed,['old'])
  assert.equal(projectAddress(cfg,{},[],publicationList(db)),'garden.pages.dev')
  assert.equal(projectAddress(cfg,{},[],[db.publishLog[0]]),'')
})

test('可从 RC4 历史迁移发布目标，其他项目发布超过 30 次后仍保留成功清单和待核验部署',()=>{
  const gh={owner:'me',repo:'notes',branch:'live'}
  const B={...cfg,project:'second'}
  const db={posts:[article]}
  db.publishLog=[publishEntry(db,'cfDeploy',cfg,{url}),publishEntry(db,'ghPush',gh,{full:'me/notes',branch:'live'})]
  db.posts=[{...article,slug:'changed'}]
  for(let i=0;i<35;i++) recordPublication(db,publishEntry(db,'cfDeploy',B,{url:'https://second.pages.dev'}))
  assert.equal(db.publishLog.length,30)
  assert.equal(db.publishTargets.length,3)
  assert.deepEqual(withdrawalPlan(db,'cfDeploy',cfg,{ifNeeded:true}).removed,['new'])
  assert.deepEqual(withdrawalPlan(db,'ghPush',gh,{ifNeeded:true}).removed,['new'])
  assert.equal(withdrawalPlan(db,'ghPush',{...gh,branch:'other'},{ifNeeded:true}),null)
  recordPublication(db,publishEntry(db,'cfDeploy',cfg,{id:'waiting',url,pending:true}))
  for(let i=0;i<31;i++)recordPublication(db,publishEntry(db,'cfDeploy',B,{url:'https://second.pages.dev'}))
  assert.equal(db.publishTargets.length,4)
  assert.equal(pendingDeployment(db,cfg).deploymentId,'waiting')
  assert.throws(()=>withdrawalPlan(db,'cfDeploy',cfg,{ifNeeded:true}),/待确认/)
  resolveDeployment(db,pendingDeployment(db,cfg),{id:'waiting',pending:false})
  assert.equal(db.publishTargets.length,3)
  assert.equal(withdrawalPlan(db,'cfDeploy',cfg,{ifNeeded:true}),null)
})

test('仅填写 GitHub 仓库名首次同步，重启后固定到实际账号和分支',t=>{
  const {run}=setup(t)
  run('saveConnections',{connections:{gh:{repo:'notes'}}})
  const db=run('savePost',{post:article})
  const result=run('ghPush',{...db.connections.gh,confirmed:true,rev:db.rev})
  const expected={owner:'author',repo:'notes',branch:'live'}
  assert.deepEqual(result.db.connections.gh,expected)
  const reloaded=run('load')
  assert.deepEqual(reloaded.connections.gh,expected)
  assert.equal(reloaded.publishTargets[0].full,'author/notes')
  assert.equal(reloaded.publishTargets[0].branch,'live')
})

test('切换项目后只有对应项目展示核验按钮，日志翻页不丢待办，核验不触发新发布',async()=>{
  const src=readFileSync(new URL('../app-src.js',import.meta.url),'utf8')
  const block=(first,last)=>src.slice(src.indexOf(first),src.indexOf(last,src.indexOf(first)))
  const pending={action:'cfDeploy',target:'garden',accountId:cfg.accountId,pending:true,deploymentId:'x',ids:[],url}
  const db={connections:{cf:cfg},rev:9,publishLog:[],publishTargets:[pending]}
  const create=new Function('original','pendingDeployment','projectAddress','publicationList','call',`
    let db=original,connTab='cf',cfURL='',projects=[]
    const ephemeral={cf:'temporary'},page='publish',moving=false,closing=false,preparing=false,confirmResolve=null,connDirty=false
    const saveConn=async()=>{},btn=(action,text)=>action+' '+text,hint=s=>s,esc=s=>s,fmt=()=>'today'
    const $=()=>null,publish=()=>{},toast=()=>{},publishedMessage={},error=e=>{throw e},busy=(_,fn)=>fn()
    `+block('const ops={ghList:', 'function renderConnection(')+
       block('async function remote(', 'async function directory(')+
    'return {deployButton,publicationHistory,publicationRow,remote}')
  const calls=[]
  const ui=create(db,pendingDeployment,projectAddress,publicationList,(action,payload)=>{
    calls.push({action,payload})
    return {db,pending:true,url,message:'待确认'}
  })
  assert.match(ui.deployButton(cfg),/^remote:cfVerify /)
  assert.match(ui.deployButton({...cfg,project:'other'}),/^remote:cfDeploy /)
  assert.match(ui.deployButton({...cfg,accountId:'other'}),/^remote:cfDeploy /)
  assert.deepEqual(ui.publicationHistory(),[pending])
  assert.match(ui.publicationRow(pending),/去核验/)
  db.publishLog=[{...pending}]
  assert.equal(ui.publicationHistory().length,1)
  await ui.remote('cfVerify')
  assert.deepEqual(calls.map(c=>c.action),['cfVerify'])
  assert.equal(calls[0].payload.confirmed,false)
})
