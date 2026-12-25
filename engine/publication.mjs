import {pagesHost,publicationList} from './pages.mjs'
// Site bindings live outside exported data. A backup restored elsewhere never
// gets authority over the previous machine's publication targets.
import fs from 'node:fs'
import {join} from 'node:path'
import {randomUUID, createHash} from 'node:crypto'

export function localSiteId(root) {
  const path=join(root,'site-id.txt')
  if (!fs.existsSync(path)) {
    try { fs.writeFileSync(path,randomUUID(),{flag:'wx',mode:0o600}) }
    catch (e) { if (e.code!=='EEXIST') throw e }
  }
  const key=fs.readFileSync(path,'utf8').trim()
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(key)) throw Error('站点标识异常，请先备份资料库并核对站点身份。')
  return key
}
const validSlug = s => typeof s==='string' && s.length<=90 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)
const lower = s => String(s||'').toLowerCase()
const ready = db => db.posts.filter(o=>o.status==='ready')

export function publishEntry(db,action,p,res,withdrawn=[]) {
  const posts=ready(db)
  const entry={time:new Date().toISOString(),action,pending:!!res.pending,ids:posts.map(o=>o.id),slugs:posts.map(o=>o.slug),
    target:p.repo||p.project||p.host,url:res.url||'',withdrawn}
  if(action==='ghPush') Object.assign(entry,{full:res.full,branch:res.branch,target:res.full+' · '+res.branch})
  if(action==='cfDeploy') {
    entry.accountId=p.accountId
    if(res.id) entry.deploymentId=res.id
    if(res.failed) entry.failed=true
  }
  return entry
}
function publicationKey(entry) {
  if(entry.action==='cfDeploy')return JSON.stringify(['cf',entry.accountId,entry.target])
  if(entry.action==='ghPush'){
    const full=entry.full||entry.url?.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)/)?.[1]
    if(full)return JSON.stringify(['gh',lower(full),entry.branch])
  }
  return null
}

// Resolve a specific pending deployment in place. Never infer the submitted
// posts from the current editor: the author may have made changes since then.
export function recordPublication(db,entry,{resolving=false}={}) {
  const replace = prior => resolving && entry.action==='cfDeploy' && prior.pending &&
    prior.action==='cfDeploy' && entry.deploymentId && prior.deploymentId===entry.deploymentId &&
    prior.target===entry.target && prior.accountId===entry.accountId
  const recent=db.publishLog||[], targets=db.publishTargets||[]
  const next=[entry,...recent.filter(item=>!replace(item))]
  const stored=[],latest=new Set(),confirmed=new Set()
  // Migrate RC3/RC4 records *before* trimming the first time RC5 publishes.
  for(const item of [...next,...targets.filter(item=>!replace(item))]){
    if(item.failed)continue
    const key=publicationKey(item)
    if(!key||confirmed.has(key))continue
    if(!item.pending || !latest.has(key))stored.push(item)
    latest.add(key)
    if(!item.pending)confirmed.add(key)
  }
  db.publishTargets=stored
  db.publishLog=next.slice(0,30)
}
export function resolveDeployment(db,pending,result) {
  if(!pending?.pending || !pending.deploymentId || pending.deploymentId!==result.id)
    throw Error('待核验的部署已改变，请重新检查。')
  const record={...pending,pending:!!result.pending,checkedAt:new Date().toISOString()}
  if(result.failed)record.failed=true
  recordPublication(db,record,{resolving:true})
}
function previousSlugs(db,entry) {
  const slugs=entry.slugs??entry.ids.map(id=>db.posts.find(post=>post.id===id)?.slug)
  if(!slugs.every(validSlug))throw Error('历史记录里缺少有效的文章网址。请先在服务商处核对，未执行撤下。')
  return slugs
}
export function withdrawalPlan(db,action,p,{siteId,sshTarget,ifNeeded=false}={}) {
  const log=publicationList(db).filter(x=>!x.failed)
  let entry, target, before, expectedGitHub, expectedPagesHost, legacy=false
  const mismatch='没有找到此目标的发布记录。请核对当前站点和上次的发布目标。'
  if(action==='ghPush'){
    const repo=lower(p.repo)
    entry=log.find(x=>{
      if(x.action!==action)return false
      const full=x.full||x.url?.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)/)?.[1]
      return full && lower(full.split('/')[1])===repo && (!p.owner||lower(full.split('/')[0])===lower(p.owner)) && (!x.branch||!p.branch||x.branch===p.branch)
    })
    if(!entry&&ifNeeded)return null
    if(!entry)throw Error(mismatch)
    const full=entry.full||entry.url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)/)[1]
    const branch=entry.branch||p.branch
    legacy=!entry.branch||!entry.slugs
    expectedGitHub={full,branch}
    target=full+' · '+branch
    before=previousSlugs(db,entry)
  }else if(action==='cfDeploy'){
    entry=log.find(x=>x.action===action && x.target===p.project && (!x.accountId||x.accountId===p.accountId))
    if(!entry&&ifNeeded)return null
    if(entry?.pending&&entry.deploymentId)
      throw Error('上次部署仍待确认，请先在 Cloudflare 页点「重新核验」，无需重复发布。')
    expectedPagesHost=pagesHost(entry?.url)
    if(!entry)throw Error(mismatch)
    legacy=!entry.accountId||!entry.slugs
    target=p.project+' · '+expectedPagesHost
    before=previousSlugs(db,entry)
  }else if(action==='sshPush'){
    const state=db.sftpState
    if(!sshTarget||state?.target!==sshTarget||state.siteId!==siteId)
      throw Error('当前目录缺少可核验的上传记录。RC2 没有记录旧页面校验值，请先在服务器核对旧页，星笺不会覆盖来源不明的文件。')
    target=p.user+'@'+p.host+':'+(p.port||22)+' '+p.path
    before=Object.keys(state.pages)
  }else throw Error('请选择一个发布渠道。')
  const current=new Set(ready(db).map(o=>o.slug))
  const removed=[...new Set(before.filter(s=>validSlug(s)&&!current.has(s)))].sort()
  if(!removed.length&&ifNeeded)return null
  if(entry?.pending)throw Error('上次部署仍待确认。旧版未保存部署编号，请先在 Pages 控制台核对上线状态。')
  if(action==='ghPush'&&!expectedGitHub.branch)throw Error('请先在 GitHub 连接设置中明确填写上次使用的分支。')
  if(action==='cfDeploy'&&(!expectedPagesHost||!p.accountId))throw Error(mismatch)
  if(!removed.length)throw Error('没有待撤下的网址。请先将对应文章移回草稿，或核对上次的发布目标。')
  const proof=JSON.stringify([siteId,db.rev,action,target,p,removed,entry?.time])
  const token=createHash('sha256').update(proof).digest('hex')
  return {target,removed,legacy,token,expectedGitHub,expectedPagesHost}
}
