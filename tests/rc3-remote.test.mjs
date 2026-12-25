// No external services. GitHub and Pages are mocks, OpenSSH uses -D locally.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, readdir, mkdir, rm, access } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { remote, sftpTarget } from '../engine/remote.mjs'

const siteId = '3d28b051-884d-4cb6-9b0a-8732a4f2ab67'
const other = '67b5ba79-d39a-4add-96cb-83b28500b87f'
const gh = {owner:'owner',repo:'notes',branch:'main',confirmed:true}
const ssh = {host:'SERVER.invalid',user:'publisher',port:'22',path:'/var/www/site/',confirmed:true}
const blob = buf => createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex')
const sha = digit => digit.repeat(40)

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'astrodesk-rc3-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const site = join(root,'site'), dist = join(root,'dist')
  await mkdir(join(site,'src'),{recursive:true})
  await mkdir(dist)
  await writeFile(join(site,'package.json'),'{}')
  await writeFile(join(site,'src/data.json'),'{"site":{"title":"测试"},"posts":[]}')
  await writeFile(join(dist,'index.html'),'空站')
  return {root,site,dist,siteId,secret:'mock-only'}
}
function git(ctx,{legacy=false,id=ctx.siteId,empty=false,head=sha('1'),files={'public/media/archive.webp':sha('9')},snapshot=files}={}) {
  const marker=Buffer.from(JSON.stringify(legacy ? {format:'AstroDesk/1',files} : {format:'AstroDesk/2',siteId:id,files})+'\n')
  const tree=Object.entries(snapshot).map(([path,sha])=>({mode:'100644',type:'blob',path,sha}))
  tree.push({mode:'100644',type:'blob',path:'.astrodesk.json',sha:blob(marker),size:marker.length})
  const writes=[]
  const fetch=async (url,options)=>{
    const path=url.replace('https://api.github.com','').replace('/repos/owner/notes','')
    const body=options.body?JSON.parse(options.body):null
    if (options.method!=='GET') writes.push({path,body})
    const routes={
      '/user':{login:'owner'},'':{full_name:'owner/notes',size:0,private:true,default_branch:'main'},
      '/branches?per_page=1':empty?[]:[{name:'main'}],
      '/git/ref/heads/main':{object:{sha:head}},
      ['/git/commits/'+head]:{tree:{sha:sha('2')}},
      ['/git/trees/'+sha('2')+'?recursive=1']:{tree,truncated:false},
      ['/git/blobs/'+blob(marker)]:{content:marker.toString('base64')},
      '/git/trees':{sha:sha('3')},'/git/commits':{sha:sha('4')},'/git/refs/heads/main':{object:{sha:sha('4')}}
    }
    if (path==='/contents/.astrodesk.json') return Response.json({
      commit:{sha:sha('5'),parents:[],tree:{sha:sha('6')}},
      content:{path:'.astrodesk.json',sha:blob(Buffer.from(body.content,'base64'))}
    })
    if (path==='/git/blobs') return Response.json({sha:blob(Buffer.from(body.content,'base64'))})
    if (!Object.hasOwn(routes,path)) throw Error('Unexpected mock route')
    return Response.json(routes[path])
  }
  return {...ctx,fetch,writes}
}
const markerOf = c => JSON.parse(c.writes.find(w=>w.path==='/git/trees').body.tree.find(e=>e.path==='.astrodesk.json').content)

test('GitHub 两次初始写入均绑定站点，异站和无标识请求不上传文件',async t=>{
  const f=await fixture(t),initial=git(f,{empty:true})
  const result=await remote('ghPush',gh,initial)
  assert.equal(result.full,'owner/notes')
  assert.equal(result.branch,'main')
  const first=JSON.parse(Buffer.from(initial.writes[0].body.content,'base64').toString())
  assert.deepEqual(first,{format:'AstroDesk/2',siteId,files:{}})
  const saved=markerOf(initial)
  assert.equal(saved.siteId,siteId)
  for (const id of [other,undefined,'']) {
    const ctx=git({...f,siteId:id},{id:siteId,files:saved.files})
    await assert.rejects(remote('ghPush',gh,ctx),/其他星笺站点|缺少当前站点标识/)
    assert.deepEqual(ctx.writes,[])
  }
  const same=git(f,{files:saved.files})
  assert.match((await remote('ghPush',gh,same)).message,/最新/)
  assert.deepEqual(same.writes,[])
})

test('GitHub 旧清单首次只读，认领须另外确认同站点、分支、清单与远端版本',async t=>{
  const f=await fixture(t),ctx=git(f,{legacy:true})
  const review=await remote('ghPush',gh,ctx)
  assert.equal(review.claimRequired,true)
  assert.equal(review.claim.removed,1)
  assert.equal(review.claim.updated,2)
  assert.match(review.message,/owner\/notes.*main/)
  assert.deepEqual(ctx.writes,[])
  const claim=review.claim
  for (const [options,params] of [
    [{head:sha('b')},{claim}],
    [{},{claim,confirmed:false}],
    [{},{claim:{...claim,siteId:other}}],
    [{},{claim:{...claim,branch:'other'}}],
    [{},{claim:{...claim,full:'another/notes'}}],
    [{},{claim:{...claim,updated:0}}],
    [{empty:true},{claim}],
    [{legacy:false,id:other},{claim}],
    [{snapshot:{'public/media/archive.webp':sha('0')}},{claim}]
  ]) {
    const blocked=git(f,{legacy:true,...options})
    await assert.rejects(remote('ghPush',{...gh,...params},blocked),/认领|其他星笺站点|被修改/)
    assert.deepEqual(blocked.writes,[])
  }
  const next=git(f,{legacy:true})
  await remote('ghPush',{...gh,claim},next)
  assert.equal(markerOf(next).siteId,siteId)
  assert.equal(next.writes.at(-1).body.force,false)
  const identical=git(f,{legacy:true,files:markerOf(next).files})
  const check=await remote('ghPush',gh,identical)
  assert.equal(check.claim.updated,0)
  await remote('ghPush',{...gh,claim:check.claim},identical)
  assert.equal(identical.writes[0].path,'/git/trees')
  assert.equal(identical.writes[0].body.tree.length,1)
  assert.equal(markerOf(identical).siteId,siteId)
})

test('撤下前 GitHub 复核绑定仓库和分支，Cloudflare 复核 Pages 正式域名',async t=>{
  const f=await fixture(t)
  for(const [full,branch,empty] of [['owner/other','main',false],['owner/notes','dev',false],['owner/notes','main',true]]) {
    const ctx=git({...f,expectedGitHub:{full,branch}},{empty})
    await assert.rejects(remote('ghPush',gh,ctx),/核对|不一致/)
    assert.deepEqual(ctx.writes,[])
  }
  const requests=[]
  const fetch=async (_,o)=>{
    requests.push(o.method)
    return Response.json({success:true,result:{name:'notes',subdomain:'different.pages.dev'}})
  }
  await assert.rejects(remote('cfDeploy',{accountId:'1'.repeat(32),project:'notes'},
    {...f,fetch,expectedPagesHost:'notes.pages.dev'}),/正式地址/)
  assert.deepEqual(requests,['GET'])
})

test('SFTP 不能凭空指定待撤下 URL，变更主机或目录后旧记录失效',async t=>{
  const f=await fixture(t)
  await mkdir(join(f.dist,'posts','example'),{recursive:true})
  await writeFile(join(f.dist,'posts','example','index.html'),'示例')
  const transfers=[]
  const ctx={...f,runSFTP:async(_,commands)=>transfers.push(commands)}
  const {sftpState:prev}=await remote('sshPush',ssh,ctx)
  assert.equal(prev.target,sftpTarget({...ssh,host:'server.invalid',path:'/var/www/site'}))
  assert.equal(prev.siteId,siteId)
  assert.match(prev.pages.example,/^[a-f0-9]{64}$/)
  const noPosts=join(f.root,'empty')
  await mkdir(noPosts)
  await writeFile(join(noPosts,'index.html'),'首页')
  for(const [overrides,params] of [
    [{dist:f.dist},{}],[{siteId:other},{}],[{previousSFTP:null},{}],
    [{},{confirmed:false}],[{},{host:'other.invalid'}],[{},{path:'/elsewhere'}],[{},{user:'other'}],
    [{},{port:2222}],[{},{retireSlugs:['unknown']}],[{},{retireSlugs:['../example']}],
    [{},{retireSlugs:['example','example']}]
  ]) {
    await assert.rejects(remote('sshPush',{...ssh,retireSlugs:['example'],...params},
      {...ctx,dist:noPosts,previousSFTP:prev,...overrides}),/撤下/)
  }
  assert.equal(transfers.length,1)
})

test('本地 SFTP 传输只替换确认下线的原页，保留其他 URL，为远端手工修改停写',async t=>{
  try { await access('/usr/libexec/sftp-server') } catch { t.skip('本机没有 sftp-server');return }
  const f=await fixture(t),dest=join(f.root,'site target'),initial=join(f.root,'initial')
  await mkdir(dest)
  await writeFile(join(dest,'unrelated.txt'),'untouched')
  await mkdir(initial)
  await writeFile(join(initial,'index.html'),'旧首页')
  const path=(base,slug)=>join(base,'posts',slug,'index.html')
  for(const slug of ['one','two']) {
    await mkdir(join(initial,'posts',slug),{recursive:true})
    await writeFile(path(initial,slug),'Original '+slug)
  }
  const batches=[]
  const runSFTP=(_,commands,cwd)=>new Promise((resolve,reject)=>{
    batches.push(commands)
    const proc=spawn('/usr/bin/sftp',['-D','/usr/libexec/sftp-server','-b','-','fixture.invalid'],{cwd,stdio:['pipe','ignore','pipe']})
    let err=''
    proc.stderr.on('data',d=>err+=d)
    proc.on('error',reject)
    proc.on('close',code=>code?reject(new Error(err)):resolve())
    proc.stdin.end(commands)
  })
  const p={...ssh,path:dest},ctx={...f,runSFTP}
  const {sftpState}=await remote('sshPush',p,{...ctx,dist:initial})
  const unselected=await remote('sshPush',p,{...ctx,previousSFTP:sftpState})
  assert.deepEqual(unselected.sftpState,sftpState)
  assert.equal(await readFile(path(dest,'one'),'utf8'),'Original one')
  await writeFile(path(dest,'two'),'edited elsewhere')
  await assert.rejects(remote('sshPush',{...p,retireSlugs:['one','two']},
    {...ctx,previousSFTP:sftpState}),/其他操作修改/)
  assert.doesNotMatch(batches.at(-1),/put |rename /)
  assert.equal(await readFile(path(dest,'one'),'utf8'),'Original one')
  const done=await remote('sshPush',{...p,retireSlugs:['one']},{...ctx,previousSFTP:sftpState})
  const stub=await readFile(path(dest,'one'),'utf8')
  assert.match(stub,/文章已下线/)
  assert.match(stub,/noindex/)
  assert.doesNotMatch(stub,/Original/)
  assert.equal(await readFile(path(dest,'two'),'utf8'),'edited elsewhere')
  assert.equal(await readFile(join(dest,'unrelated.txt'),'utf8'),'untouched')
  assert.deepEqual(Object.keys(done.sftpState.pages),['two'])
  assert.deepEqual(await readdir(f.dist),['index.html'])
  assert.ok(batches.every(b=>!/^(!|rm |rmdir )/m.test(b)))
})
