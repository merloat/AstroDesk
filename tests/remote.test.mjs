// All HTTP traffic is mocked. Optional SFTP integration uses a local
// sftp-server fixture (-D), with no TCP, SSH connection or real credentials.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, mkdir, symlink, rm, access, stat, chmod } from 'node:fs/promises'
import { PassThrough } from 'node:stream'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { remote } from '../engine/remote.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'astrodesk-remote-test-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const site=join(root,'site'),dist=join(root,'dist')
  await mkdir(join(site,'src'),{recursive:true})
  await mkdir(join(site,'public','media'),{recursive:true})
  await mkdir(join(dist,'articles','one'),{recursive:true})
  await mkdir(join(dist,'_astro'),{recursive:true})
  const files = [
    [site,'package.json','{"name":"test"}'],[site,'src/data.json','{"site":{}}'],
    [site,'public/media/cover.webp',Buffer.from([233,0,8,4,33])],[site,'.env','private-data'],
    [site,'state.json','private-data'],[site,'src/.ignore','private-data'],
    [dist,'index.html','首页'],[dist,'articles/one/index.html','内容'],[dist,'_astro/test.css','body{}'],[dist,'.env','private-data']
  ]
  for(const [dir,name,content] of files) await writeFile(join(dir,name),content,{flag:'wx'})
  return {root,site,dist,siteId:fixtureSiteId,secret:'test-credential'}
}
const fixtureSiteId='88e32880-2413-4a14-a585-1354061017fb'
const gid = x=>x.repeat(40)
const blob = b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')
const github={owner:'tester',repo:'blog',branch:'main'}
const gBase='/repos/tester/blog'
const gInfo={full_name:'tester/blog',private:true,default_branch:'main',size:0}
const cloud={accountId:'1'.repeat(32),zoneId:'2'.repeat(32),project:'blog',domain:'notes.example.com'}
const cList='/accounts/'+cloud.accountId+'/pages/projects'
const cBase=cList+'/blog'
const cInfo={name:'blog',subdomain:'blog-real.pages.dev',production_branch:'main'}
const cZone='/zones/'+cloud.zoneId
const cDNS=cZone+'/dns_records'
const cBinding=cBase+'/domains/'+cloud.domain
const ssh={user:'tester',host:'test.invalid',port:22,path:'/var/www/blog'}
function setup(ctx,routes) {
  const calls=[]
  const fetch=async (url,options)=>{
    const {method,headers,body,redirect} = options
    const gh = url.startsWith('https://api.github.com/')
    const prefix=gh?'https://api.github.com':'https://api.cloudflare.com/client/v4'
    assert.ok(url.startsWith(prefix+'/'))
    assert.equal(redirect,'error')
    const path=url.slice(prefix.length)
    const key=method+' '+path
    const input=body instanceof FormData?body:body?JSON.parse(body):null
    const call = {key,path,method,input,headers}
    calls.push(call)
    const route=routes[key]
    if(route === undefined) return Response.json({message:'unexpected route'},{status:500})
    const result=typeof route==='function'?route(call):route
    if (result instanceof Response) return result.clone()
    return Response.json(gh?result:{success:true,result})
  }
  return {...ctx,fetch,calls}
}
test('credentials, redirects and remote errors are not exposed',async ()=>{
  const ctx=setup({secret:'test-credential'},{'GET /user':Response.json({message:'test-credential'},{status:401})})
  await assert.rejects(remote('ghTest',{},ctx),e=>e.message.includes('401')&&!e.message.includes(ctx.secret))
  await assert.rejects(remote('cfTest',cloud,{...ctx,secret:''}),/令牌/)
  await assert.rejects(remote('cfDomain',{...cloud,project:'../../user'},ctx),/项目名/)
  await assert.rejects(remote('ghPush',{repo:'bad/name'},setup(ctx,{'GET /user':{login:'tester'}})),/仓库名称/)
  assert.equal(ctx.calls.length,1)
})
test('GitHub test is read-only and new repo is private',async ()=>{
  const ctx=setup({secret:'test-credential'},{'GET /user':{login:'tester'},['GET '+gBase]:gInfo,'POST /user/repos':gInfo})
  const test=await remote('ghTest',github,ctx)
  assert.equal(test.private,true)
  assert.equal(test.owner,'tester')
  assert.ok(ctx.calls.every(c=>c.method==='GET'))
  await assert.rejects(remote('ghCreate',{...github,owner:'other'},ctx),/个人账号/)
  await remote('ghCreate',github,ctx)
  assert.deepEqual(ctx.calls.at(-1).input,{name:'blog',private:true,auto_init:false})
})
function githubRoutes({empty=false,old={},snapshot=old,unmarked=false}={}) {
  const marker=Buffer.from(JSON.stringify({format:'AstroDesk/2',siteId:fixtureSiteId,files:old})+'\n')
  const tree=Object.entries(snapshot).map(([path,sha])=>({mode:'100644',type:'blob',path,sha}))
  if(!unmarked) tree.push({mode:'100644',type:'blob',path:'.astrodesk.json',sha:blob(marker),size:marker.length})
  if (!empty) tree.push({mode:'100644',type:'blob',path:'README-not-managed.md',sha:gid('9')})
  return {
    'GET /user':{login:'tester'},['GET '+gBase]:gInfo,
    ['GET '+gBase+'/branches?per_page=1']:empty?[]:[{name:'main'}],
    ['PUT '+gBase+'/contents/.astrodesk.json']:{ok:true},
    ['GET '+gBase+'/git/ref/heads/main']:{object:{sha:gid('1')}},
    ['GET '+gBase+'/git/commits/'+gid('1')]:{tree:{sha:gid('2')}},
    ['GET '+gBase+'/git/trees/'+gid('2')+'?recursive=1']:{truncated:false,tree},
    ['GET '+gBase+'/git/blobs/'+blob(marker)]:{content:marker.toString('base64')},
    ['POST '+gBase+'/git/blobs']:({input})=>({sha:blob(Buffer.from(input.content,'base64'))}),
    ['POST '+gBase+'/git/trees']:{sha:gid('3')},
    ['POST '+gBase+'/git/commits']:{sha:gid('4')},
    ['PATCH '+gBase+'/git/refs/heads/main']:{object:{sha:gid('4')}}
  }
}
test('GitHub initial sync sends only source, protected marker, no force; subsequent sync is incremental',async t=>{
  const fixtureCtx=await fixture(t)
  const ctx=setup(fixtureCtx,githubRoutes({empty:true}))
  const result=await remote('ghPush',github,ctx)
  assert.equal(result.sha,gid('4'))
  assert.deepEqual(ctx.calls.at(-1).input,{sha:gid('4'),force:false})
  assert.equal(ctx.calls.filter(c=>c.method==='PUT').length,1)
  const {tree,base_tree}=ctx.calls.find(c=>c.path.endsWith('/git/trees')).input
  assert.equal(base_tree,gid('2'))
  assert.deepEqual(tree.map(c=>c.path).sort(),['.astrodesk.json','package.json','public/media/cover.webp','src/data.json'])
  const old=JSON.parse(tree.find(c=>c.path==='.astrodesk.json').content).files
  const next=setup(fixtureCtx,githubRoutes({old}))
  assert.match((await remote('ghPush',github,next)).message,/最新/)
  assert.ok(next.calls.every(c=>c.method==='GET'))
  old['public/media/removed.webp']=gid('8')
  const third=setup(fixtureCtx,githubRoutes({old}))
  await remote('ghPush',github,third)
  const edits=third.calls.find(c=>c.path.endsWith('/git/trees')).input.tree
  assert.equal(edits.length,2)
  assert.equal(edits[0].sha,null)
  assert.equal(edits[0].path,'public/media/removed.webp')
})
test('GitHub refuses unrelated repo, remote edits and symlinked sources before upload',async t=>{
  const fc=await fixture(t)
  const ctx=setup(fc,githubRoutes({unmarked:true}))
  await assert.rejects(remote('ghPush',github,ctx),/星笺标记/)
  assert.ok(ctx.calls.every(c=>c.method==='GET'))
  const other=setup(fc,githubRoutes({old:{'src/data.json':gid('9')},snapshot:{'src/data.json':gid('1')}}))
  await assert.rejects(remote('ghPush',github,other),/被修改/)
  assert.ok(other.calls.every(c=>c.method==='GET'))
  await symlink(join(fc.site,'.env'),join(fc.site,'public','link'))
  await assert.rejects(remote('ghPush',github,ctx),/链接/)
  assert.ok(ctx.calls.every(c=>c.method==='GET'))
})
const cfRoutes={
  ['GET '+cList+'?per_page=10&page=1']:[cInfo],
  ['POST '+cList]:cInfo,['GET '+cBase]:cInfo,
  ['POST '+cBase+'/domains']:{name:cloud.domain,status:'initializing'},
  ['GET '+cBinding]:{name:cloud.domain,status:'pending'},
  ['GET '+cZone]:{name:'example.com',account:{id:cloud.accountId},status:'active'},
  ['GET '+cDNS+'?name='+cloud.domain+'&per_page=100']:[],
  ['POST '+cDNS]:({input})=>input
}
test('Cloudflare project creation, Pages binding and CNAME creation are separate actions',async ()=>{
  const ctx=setup({secret:'test-credential'},cfRoutes)
  assert.equal((await remote('cfTest',cloud,ctx)).projects[0].domain,cInfo.subdomain)
  await remote('cfCreate',cloud,ctx)
  assert.equal(ctx.calls.at(-1).input.production_branch,'main')
  const bound=await remote('cfDomain',cloud,ctx)
  assert.equal(bound.target,cInfo.subdomain)
  assert.equal(ctx.calls.at(-1).path,cBase+'/domains')
  const checked=await remote('cfCheck',cloud,ctx)
  assert.match(checked.message,/尚未设置/)
  assert.equal(ctx.calls.at(-1).method,'GET')
  const added=await remote('cfDNS',cloud,ctx)
  assert.match(added.message,/已新建/)
  assert.deepEqual(ctx.calls.at(-1).input,{name:cloud.domain,type:'CNAME',content:cInfo.subdomain,proxied:true,ttl:1})
})
test('Cloudflare refuses mismatched zone, unbound domain, DNS conflicts, and no-ops matching entries',async ()=>{
  const variants=[
    [{['GET '+cZone]:{...cfRoutes['GET '+cZone],name:'wrong.example'}},/不匹配/],
    [{['GET '+cBinding]:Response.json({success:false},{status:404})},/先绑定/],
    [{['GET '+cDNS+'?name='+cloud.domain+'&per_page=100']:[{name:cloud.domain,type:'A'}]},/不会覆盖/]
  ]
  for (const [routes,err] of variants) {
    const ctx=setup({secret:'test-credential'},{...cfRoutes,...routes})
    await assert.rejects(remote('cfDNS',cloud,ctx),err)
    assert.ok(ctx.calls.every(c=>c.method==='GET'))
  }
  const ctx=setup({secret:'test-credential'},{...cfRoutes,['GET '+cDNS+'?name='+cloud.domain+'&per_page=100']:[{name:cloud.domain,type:'CNAME',content:cInfo.subdomain}]})
  assert.match((await remote('cfDNS',cloud,ctx)).message,/已指向/)
  assert.ok(ctx.calls.every(c=>c.method==='GET'))
  await assert.rejects(remote('cfDomain',{...cloud,domain:'https://example.com/'},ctx),/只填写域名/)
})
test('Direct Upload uses Pages upload JWT only for assets, manifest contains all and only public assets',async t=>{
  const fc=await fixture(t)
  const ctx=setup(fc,{...cfRoutes,
    ['GET '+cBase]:{...cInfo,canonical_deployment:{id:'site-release'}},
    ['GET '+cBase+'/upload-token']:{jwt:'upload-fixture'},
    'POST /pages/assets/check-missing':({input})=>input.hashes,
    'POST /pages/assets/upload':null,'POST /pages/assets/upsert-hashes':null,
    ['POST '+cBase+'/deployments']:{environment:'production',id:'site-release',latest_stage:{name:'deploy',status:'success'}}
  })
  const release=await remote('cfDeploy',cloud,ctx)
  assert.equal(release.url,'https://blog-real.pages.dev')
  assert.equal(release.pending,false)
  for (const c of ctx.calls) assert.equal(c.headers.Authorization,'Bearer '+(c.path.startsWith('/pages/assets/')?'upload-fixture':'test-credential'))
  assert.equal(ctx.calls.at(-1).method,'GET')
  assert.equal(ctx.calls.at(-1).path,cBase)
  const manifest=JSON.parse(ctx.calls.at(-2).input.get('manifest'))
  assert.deepEqual(Object.keys(manifest).sort(),['/_astro/test.css','/articles/one/index.html','/index.html'])
  assert.equal(ctx.calls.at(-2).input.get('branch'),'main')
  const assets=ctx.calls.find(c=>c.path==='/pages/assets/upload').input
  assert.equal(assets.length,3)
  assert.equal(Buffer.from(assets.find(a=>a.key===manifest['/index.html']).value,'base64').toString(),'首页')
  assert.match(manifest['/index.html'],/^[a-f0-9]{32}$/)
  const linked=setup(fc,{...cfRoutes,['GET '+cBase]:{...cInfo,source:{type:'github'}}})
  await assert.rejects(remote('cfDeploy',cloud,linked),/连接 Git/)
  assert.equal(linked.calls.length,1)
})
test('SFTP rejects injected commands and dangerous targets; strict trust without shell or cleanup',async t=>{
  const fc=await fixture(t)
  const calls=[],ctx={...fc,runSFTP:async(...args)=>calls.push(args)}
  for(const fields of [{host:'-oProxyCommand=echo'},{path:'/'},{path:'/var/../etc'},{path:'/test\n!bad'},{user:'root@host'}])
    await assert.rejects(remote('sshPush',{...ssh,...fields},ctx))
  assert.equal(calls.length,0)
  await remote('sshTest',ssh,ctx)
  assert.doesNotMatch(calls[0][1],/put|rename|mkdir|rm|!/)
  await remote('sshPush',ssh,ctx)
  const [args,commands,cwd]=calls[1]
  assert.equal(cwd,fc.dist)
  assert.ok(args.includes('-oStrictHostKeyChecking=yes'))
  assert.doesNotMatch(commands,/^(!|rm |rmdir )|\.env/m)
  assert.equal((commands.match(/^put /gm)||[]).length,3)
  assert.ok(commands.endsWith('"./index.html"\nbye\n'))
})
test('local OpenSSH SFTP -D integration handles directory creation and repeat publish without a network',async t=>{
  try { await access('/usr/libexec/sftp-server') } catch { t.skip('SFTP server unavailable'); return }
  const fc=await fixture(t)
  const dest=join(fc.root,'sample blog')
  await mkdir(dest)
  await writeFile(join(dest,'untouched.md'),'keep',{flag:'wx'})
  const runSFTP=async (_,commands,cwd)=>new Promise((resolve,reject)=>{
    const proc=spawn('/usr/bin/sftp',['-D','/usr/libexec/sftp-server','-b','-','fixture.invalid'],{cwd,stdio:['pipe','ignore','pipe']})
    let err=''
    proc.stderr.on('data',d=>err+=d)
    proc.on('error',reject)
    proc.on('close',code=>code?reject(new Error(err)):resolve())
    proc.stdin.end(commands)
  })
  const config={...ssh,path:dest}
  await chmod(join(fc.dist,'index.html'),0o600)
  await remote('sshTest',config,{...fc,runSFTP})
  await remote('sshPush',config,{...fc,runSFTP})
  await remote('sshPush',config,{...fc,runSFTP})
  assert.equal(await readFile(join(dest,'articles/one/index.html'),'utf8'),'内容')
  assert.equal(await readFile(join(dest,'untouched.md'),'utf8'),'keep')
  assert.equal((await stat(join(dest,'index.html'))).mode & 0o777,0o644)
  await assert.rejects(access(join(dest,'.env')))
})
test('read-only auto discovery identifies account, project, zone, and tolerates no DNS access',async ()=>{
  const routes={
    ...cfRoutes,
    'GET /accounts?per_page=2':[{id:cloud.accountId}],
    ['GET '+cList+'?per_page=10&page=1']:[{...cInfo,domains:[cloud.domain]}],
    ['GET /zones?account.id='+cloud.accountId+'&name='+cloud.domain+'&per_page=5']:[],
    ['GET /zones?account.id='+cloud.accountId+'&name=example.com&per_page=5']:[{name:'example.com',account:{id:cloud.accountId},id:cloud.zoneId}],
  }
  const ctx=setup({secret:'test-credential'},routes)
  const list=await remote('cfTest',{},ctx)
  assert.equal(list.accountId,cloud.accountId)
  const result=await remote('cfCheck',{domain:cloud.domain},ctx)
  assert.equal(result.accountId,cloud.accountId)
  assert.equal(result.project,cloud.project)
  assert.equal(result.zoneId,cloud.zoneId)
  assert.equal(result.status,'pending')
  assert.ok(ctx.calls.every(c=>c.method==='GET'))
  const denied=setup(ctx,{...routes,['GET '+cBinding]:{name:cloud.domain,status:'active',zone_tag:cloud.zoneId},
    ['GET '+cZone]:Response.json({success:false},{status:403})})
  const active=await remote('cfCheck',{domain:cloud.domain},denied)
  assert.equal(active.status,'active')
  assert.match(active.message,/已激活/)
  assert.match(active.message,/未能核对 DNS/)
  assert.equal(active.zoneId,cloud.zoneId)
  await assert.rejects(remote('cfDNS',cloud,denied),/403/)
  assert.ok(denied.calls.every(c=>c.method==='GET'))
  const multi=setup(ctx,{...routes,'GET /accounts?per_page=2':[{id:cloud.accountId},{id:cloud.zoneId}]})
  await assert.rejects(remote('cfTest',{},multi),/唯一/)
  await assert.rejects(remote('cfCreate',{project:'blog'},multi),/Account ID/)
  assert.equal(multi.calls.length,1)
})
test('SFTP unknown or changed hosts stop with an actionable message, no automatic enrollment',async t=>{
  const fc=await fixture(t)
  let attempts=0, stderr='No ED25519 host key is known for fixture. Host key verification failed.'
  const ctx={...fc,startSFTP:(cmd,args)=>{
    attempts++
    assert.equal(cmd,'/usr/bin/sftp')
    assert.ok(args.includes('-oStrictHostKeyChecking=yes'))
    assert.ok(args.includes('-oUpdateHostKeys=no'))
    const child=new EventEmitter()
    child.stdin=new PassThrough()
    child.stderr=new PassThrough()
    process.nextTick(()=>{child.stderr.end(stderr);child.emit('close',255)})
    return child
  }}
  await assert.rejects(remote('sshTest',ssh,ctx),/首次连接.*服务商.*主机指纹/)
  stderr='WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! Host key verification failed.'
  await assert.rejects(remote('sshTest',ssh,ctx),/指纹已变化/)
  assert.equal(attempts,2)
})
test('SFTP out-of-band SHA256 pins are checked before login and removed after use',async t=>{
  const fc=await fixture(t)
  const publicKey=Buffer.concat([Buffer.from([0,0,0,11]),Buffer.from('ssh-ed25519'),Buffer.from([0,0,0,32]),Buffer.alloc(32,5)])
  const fingerprint='SHA256:'+createHash('sha256').update(publicKey).digest('base64').replace(/=$/,'')
  let logins=0,file=''
  const ctx={...fc,
    hostKeys:async (host,port)=>{
      assert.equal(host,ssh.host)
      assert.equal(port,2222)
      return 'unknown ssh-ed25519 '+publicKey.toString('base64')+'\n'
    },
    runSFTP:async args=>{
      logins++
      assert.ok(args.includes('-oStrictHostKeyChecking=yes'))
      assert.ok(args.includes('-oHostKeyAlgorithms=ssh-ed25519'))
      assert.ok(args.includes('-oGlobalKnownHostsFile=/dev/null'))
      file=args.find(v=>v.startsWith('-oUserKnownHostsFile=')).split('=')[1]
      assert.equal((await stat(file)).mode & 0o777,0o600)
      assert.equal(await readFile(file,'utf8'),'[test.invalid]:2222 ssh-ed25519 '+publicKey.toString('base64')+'\n')
    }
  }
  await assert.rejects(remote('sshTest',{...ssh,port:2222,fingerprint:'not SHA256'},ctx),/格式/)
  await assert.rejects(remote('sshTest',{...ssh,port:2222,fingerprint:'SHA256:'+'B'.repeat(43)},ctx),/不匹配/)
  assert.equal(logins,0)
  await remote('sshTest',{...ssh,port:2222,fingerprint},ctx)
  assert.equal(logins,1)
  await assert.rejects(access(file))
})
test('GitHub repository picker filters, caps results and returns only safe selection fields',async ()=>{
  const base={name:'blog',owner:{login:'TeSter'},default_branch:'trunk',private:true,description:'do not expose'}
  const rows=[
    base,
    {...base,owner:{login:'team'},permissions:{push:true},private:false},
    {...base,owner:{login:'other'},permissions:{push:false}},
    {...base,name:'read-only',archived:true},
    {...base,name:'disabled',disabled:true},
    {...base,name:'bad/path'},
    {...base,name:'another',owner:{login:'someone'}}
  ]
  const path='GET /user/repos?sort=updated&direction=desc&per_page=100'
  const routes={'GET /user':{login:'tester'},[path]:rows}
  const ctx=setup({secret:'test-credential'},routes)
  const result=await remote('ghList',{owner:'invalid/input',repo:'bad/input'},ctx)
  assert.equal(result.login,'tester')
  assert.deepEqual(result.repos,[
    {owner:'TeSter',repo:'blog',branch:'trunk',private:true},
    {owner:'team',repo:'blog',branch:'trunk',private:false}
  ])
  assert.ok(!JSON.stringify(result).includes('do not expose'))
  assert.ok(ctx.calls.length===2 && ctx.calls.every(c=>c.method==='GET'))
  const many=setup(ctx,{...routes,[path]:Array.from({length:120},(_,i)=>({...base,name:'re'+i}))})
  assert.equal((await remote('ghList',{},many)).repos.length,100)
  const few=setup(ctx,{...routes,[path]:[]})
  assert.equal((await remote('ghList',{},few)).repos.length,0)
})
test('GitHub first push uses the initial marker commit when the branch is not yet readable',async t=>{
  const fc=await fixture(t)
  const routes=githubRoutes({empty:true})
  routes['GET '+gBase+'/branches?per_page=1']=Response.json({message:'Git Repository is empty.'},{status:409})
  routes['PUT '+gBase+'/contents/.astrodesk.json']=({input})=>({
    commit:{sha:gid('5'),parents:[],tree:{sha:gid('6')}},
    content:{path:'.astrodesk.json',sha:blob(Buffer.from(input.content,'base64'))}
  })
  const ctx=setup(fc,routes)
  await remote('ghPush',github,ctx)
  assert.equal(ctx.calls.find(c=>c.path.endsWith('/git/trees')).input.base_tree,gid('6'))
  assert.deepEqual(ctx.calls.find(c=>c.path.endsWith('/git/commits')).input.parents,[gid('5')])
  assert.ok(!ctx.calls.some(c=>c.path.includes('/git/ref/heads/')))
  assert.equal(ctx.calls.filter(c=>c.method==='PUT').length,1)
  const clash=setup(fc,{...routes,['GET '+gBase+'/branches?per_page=1']:Response.json({message:'Other conflict'},{status:409})})
  await assert.rejects(remote('ghPush',github,clash),/409/)
  assert.ok(clash.calls.every(c=>c.method==='GET'))
  const invalid=setup(fc,{...routes,['GET '+gBase]:{...gInfo,size:10}})
  await assert.rejects(remote('ghPush',github,invalid),/空仓库/)
  assert.ok(invalid.calls.every(c=>c.method==='GET'))
})
test('GitHub incomplete bootstrap response retries read only; race with another creator stops before uploads',async t=>{
  const fc=await fixture(t)
  const routes=githubRoutes({empty:true})
  let attempt=0
  routes['GET '+gBase+'/git/ref/heads/main']=()=>++attempt===1?Response.json({message:'Not found'},{status:404}):{object:{sha:gid('1')}}
  const ctx=setup(fc,routes)
  await remote('ghPush',github,ctx)
  assert.equal(attempt,2)
  assert.equal(ctx.calls.filter(c=>c.method==='PUT').length,1)
  const race=setup(fc,{...routes,['PUT '+gBase+'/contents/.astrodesk.json']:{commit:{parents:[{sha:gid('a')}]}}})
  await assert.rejects(remote('ghPush',github,race),/其他提交/)
  assert.ok(!race.calls.some(c=>c.method==='POST' || c.method==='PATCH'))
  const unclaimed=setup(fc,githubRoutes())
  await assert.rejects(remote('ghPush',github,unclaimed),/初始化标记/)
  assert.ok(unclaimed.calls.every(c=>c.method==='GET'))
})
