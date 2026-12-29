// Isolated RC3 workflow. Build the real Astro site, intercept every request
// before the worker loads, and inspect what would reach a Pages production URL.
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { withdrawalPlan, publishEntry, localSiteId } from '../engine/publication.mjs'
import { pagesHost, projectAddress } from '../engine/pages.mjs'

const config={accountId:'1'.repeat(32),project:'new-notes',domain:'',zoneId:''}
const other={...config,accountId:'2'.repeat(32)}
const domain='new-notes-abc.pages.dev'
const post={id:'post-001',slug:'my-first-post',status:'ready',title:'待撤下的文章',html:'<p>TEST_BODY_RC3</p>'}

function mockPages(fs,log,cf,subdomain) {
  const project='/accounts/'+cf.accountId+'/pages/projects/'+cf.project
  const record = row => fs.appendFileSync(log,JSON.stringify(row)+'\n')
  const reply = result => Response.json({success:true,result})
  globalThis.fetch = async (url,options={})=>{
    const u=new URL(url)
    const key=options.method+' '+u.pathname.slice('/client/v4'.length)
    record({key})
    if (u.origin!=='https://api.cloudflare.com' || !u.pathname.startsWith('/client/v4/')) throw Error('Unexpected host')
    if (key==='GET '+project) return reply({name:cf.project,subdomain,production_branch:'main',canonical_deployment:{id:'test-deploy'}})
    if (key==='GET '+project+'/upload-token') return reply({jwt:'mock-upload-only'})
    if (key==='POST /pages/assets/check-missing') return reply(JSON.parse(options.body).hashes)
    if (key==='POST /pages/assets/upload') {
      for (const asset of JSON.parse(options.body)) {
        if (/^(text\/html|application\/xml)/.test(asset.metadata.contentType)) {
          const body=Buffer.from(asset.value,'base64').toString('utf8')
          record({asset:asset.key,hasTitle:body.includes('待撤下的文章'),hasBody:body.includes('TEST_BODY_RC3'),
            hasSlug:body.includes('/posts/my-first-post/'),hasDraft:body.includes('PRIVATE_FIXTURE')})
        }
      }
      return reply(null)
    }
    if (key==='POST /pages/assets/upsert-hashes') return reply(null)
    if (key==='POST '+project+'/deployments') {
      record({manifest:JSON.parse(options.body.get('manifest')),branch:options.body.get('branch')})
      return reply({environment:'production',id:'test-deploy',latest_stage:{name:'deploy',status:'success'}})
    }
    throw Error('Unexpected Pages operation')
  }
}

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'rc3-withdraw-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const log=join(root,'mock.jsonl')
  function events() {
    return existsSync(log)?readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)):[]
  }
  function run(action,payload={},subdomain=domain) {
    const code="import fs from 'node:fs';("+mockPages.toString()+')(fs,'+
      [log,config,subdomain].map(x=>JSON.stringify(x)).join(',')+')'
    const inject='data:text/javascript;base64,'+Buffer.from(code).toString('base64')
    const child=spawnSync(process.execPath,['--import',inject,join(import.meta.dirname,'../engine/run.mjs')],{
      input:JSON.stringify({action,payload,root,secret:'synthetic-token-rc3'}),
      env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1',NO_UPDATE_NOTIFIER:'1'},
      encoding:'utf8',timeout:145000
    })
    assert.equal(child.status,0,String(child.error||child.stderr))
    const result=JSON.parse(child.stdout)
    if(!result.ok) throw Error(result.error)
    return result.data
  }
  return {root,events,run}
}

test('Pages 新建项目后无需列表也能找到正式地址，换账户、换项目不沿用旧地址',()=>{
  const result={url:'https://'+domain,pending:false}
  assert.equal(projectAddress(config,{domain}),domain)
  assert.equal(projectAddress(config,result),domain)
  assert.equal(projectAddress(config,{target:domain,domain:'custom.example'}),domain)
  const log=[publishEntry({posts:[post]},'cfDeploy',config,result)]
  const projects=[{name:config.project,domain,accountId:config.accountId}]
  assert.equal(projectAddress(config,{},[],log),domain)
  assert.equal(projectAddress(config,{},projects),domain)
  assert.equal(projectAddress(other,{},projects,log),'')
  assert.equal(projectAddress({...config,project:'elsewhere'},{},projects,log),'')
  assert.equal(projectAddress(config,{},[],[{...log[0],pending:true}]),'')
  for(const bad of ['','http://'+domain,'https://name@'+domain,domain+'.other.invalid','https://'+domain+':8080']) {
    assert.equal(pagesHost(bad),'')
  }
})

test('撤下计划区分 GitHub 账号与分支、Pages 账户及 SFTP 目标，排除仍公开的地址',t=>{
  const {root}=fixture(t),siteId=localSiteId(root)
  assert.equal(localSiteId(root),siteId)
  const gh={owner:'writer',repo:'blog',branch:'main'}
  const retained={...post,id:'post-002',slug:'keep'}
  const before={posts:[post,retained]}
  const log=[publishEntry(before,'ghPush',gh,{full:'writer/blog',branch:'main'}),
    publishEntry(before,'cfDeploy',config,{url:'https://'+domain})]
  const db={rev:2,posts:[{...post,status:'draft'},retained],publishLog:log}
  const git=withdrawalPlan(db,'ghPush',gh,{siteId})
  const cf=withdrawalPlan(db,'cfDeploy',config,{siteId})
  assert.deepEqual(git.removed,['my-first-post'])
  assert.deepEqual(git.expectedGitHub,{full:'writer/blog',branch:'main'})
  assert.equal(cf.expectedPagesHost,domain)
  assert.notEqual(cf.token,git.token)
  for(const settings of [{owner:'other'},{repo:'other'},{branch:'other'}]) {
    assert.throws(()=>withdrawalPlan(db,'ghPush',{...gh,...settings},{siteId}),/发布记录/)
  }
  assert.throws(()=>withdrawalPlan(db,'cfDeploy',other,{siteId}),/发布记录/)
  const pending={...db,publishLog:[{...log[1],pending:true},...log]}
  assert.throws(()=>withdrawalPlan(pending,'cfDeploy',config,{siteId}),/待确认/)
  const ssh={user:'operator',host:'fixture.invalid',path:'/site'}
  assert.throws(()=>withdrawalPlan(db,'sshPush',ssh,{siteId}),/可核验/)
  const sshTarget='operator@fixture.invalid:22/site'
  const state={...db,sftpState:{target:sshTarget,siteId,pages:{keep:'a'.repeat(64),previous:'b'.repeat(64)}}}
  assert.deepEqual(withdrawalPlan(state,'sshPush',ssh,{siteId,sshTarget}).removed,['previous'])
  assert.throws(()=>withdrawalPlan(state,'sshPush',ssh,{siteId,sshTarget:sshTarget+'-other'}),/可核验/)
  assert.throws(()=>withdrawalPlan(state,'sshPush',ssh,{siteId:'different-site',sshTarget}),/可核验/)
})

test('普通空站发布不通过，模拟 Pages 首发后需对同一站点的有效计划确认才能撤下最后一篇',t=>{
  const {root,events,run}=fixture(t)
  let db=run('saveConnections',{connections:{cf:config}})
  const payload=()=>({...config,rev:db.rev,confirmed:true})
  const plan=()=>run('withdrawPlan',{channel:'cfDeploy',rev:db.rev})
  assert.throws(()=>run('cfDeploy',payload()),/发布检查|可发布/)
  assert.throws(plan,/发布记录/)
  assert.equal(events().length,0)
  db=run('saveSite',{site:{...db.site,url:'https://'+domain}})
  db=run('savePost',{post:{...post,id:'draft-1',slug:'hidden',html:'<p>PRIVATE_FIXTURE</p>',title:'PRIVATE_FIXTURE',status:'draft'}})
  db=run('savePost',{post})
  const initial=run('cfDeploy',payload())
  db=initial.db
  assert.deepEqual(db.publishLog[0].slugs,[post.slug])
  assert.equal(projectAddress(config,initial),domain)
  const first=events(),manifest=first.find(e=>e.manifest)?.manifest
  assert.ok(manifest['/posts/my-first-post/index.html'])
  assert.ok(!manifest['/posts/hidden/index.html'])
  assert.ok(first.some(row=>row.hasBody))
  assert.ok(!first.some(row=>row.hasDraft))
  assert.throws(plan,/没有待撤下/)
  const automatic=()=>run('withdrawPlan',{channel:'cfDeploy',rev:db.rev,ifNeeded:true})
  assert.equal(automatic(),null)
  db=run('savePost',{post:{...post,slug:'moved-post'}})
  assert.deepEqual(automatic().removed,[post.slug])
  assert.throws(()=>run('cfDeploy',payload()),/撤下已发表文章/)
  assert.equal(events().length,first.length)
  db=run('savePost',{post:{...post,status:'draft'}})
  const original=plan()
  assert.deepEqual(original.removed,[post.slug])
  const withdraw=()=>({...payload(),withdrawal:original.token,withdrawConfirmed:true})
  assert.throws(()=>run('cfDeploy',payload()),/发布检查|可发布/)
  assert.throws(()=>run('cfDeploy',{...withdraw(),withdrawConfirmed:false}),/重新核对/)
  assert.throws(()=>run('cfDeploy',{...withdraw(),confirmed:false}),/重新确认/)
  assert.throws(()=>run('cfDeploy',{...withdraw(),project:'new-project'}),/连接设置/)
  db=run('savePost',{post:{...post,status:'draft',title:'仍在编辑'}})
  assert.throws(()=>run('cfDeploy',withdraw()),/重新核对/)
  assert.equal(events().length,first.length)
  const approved={...withdraw(),withdrawal:plan().token}
  assert.throws(()=>run('cfDeploy',approved,'another-project.pages.dev'),/正式地址/)
  const since=events().length
  assert.deepEqual(events().slice(first.length).map(r=>r.key),['GET /accounts/'+config.accountId+'/pages/projects/'+config.project])
  const done=run('cfDeploy',approved)
  db=done.db
  assert.deepEqual(db.publishLog[0].slugs,[])
  assert.deepEqual(db.publishLog[0].withdrawn,[post.slug])
  assert.equal(db.posts.find(p=>p.id===post.id).status,'draft')
  assert.throws(plan,/没有待撤下/)
  const last=events().slice(since)
  const deploy=last.find(e=>e.manifest)
  assert.equal(deploy.branch,'main')
  assert.ok(deploy.manifest['/index.html'] && deploy.manifest['/about/index.html'])
  assert.ok(deploy.manifest['/rss.xml'] && deploy.manifest['/sitemap.xml'])
  assert.ok(Object.keys(deploy.manifest).every(name=>!name.startsWith('/posts/')))
  assert.ok(last.some(row=>row.asset))
  assert.ok(!last.some(row=>row.hasBody||row.hasTitle||row.hasSlug||row.hasDraft))
  const file=readFileSync(join(root,'studio.json'),'utf8')
  assert.ok(!file.includes('synthetic-token-rc3')&&!file.includes('mock-upload-only'))
  assert.deepEqual(run('load').publishLog[0],db.publishLog[0])
})
