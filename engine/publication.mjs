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
const lower = s => typeof s==='string'?s.toLowerCase():''
const ready = db => db.posts.filter(o=>o.status==='ready')
const githubName = e => e.full||e.url?.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)/)?.[1]
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
// Do not duplicate article bodies in the history, or mark an article changed
// merely because Swift serialised its keys in a different order.
const fingerprint = value => digest(Object.keys(value||{}).filter(key=>!['updated','status','previous'].includes(key)).sort().map(k=>[k,value[k]]))

// A retained SFTP page can predate a domain change and several uploads.
// An explicit blank prevents falling back to a newly configured domain.
function priorOrigin(prior,slug){
  if(!prior||prior.estimated)return ''
  if(prior.pageURLs)return Object.hasOwn(prior.pageURLs,slug)?prior.pageURLs[slug]:''
  if(!prior.slugs?.includes(slug))return ''
  return prior.siteURL||(prior.action==='cfDeploy'&&pagesHost(prior.url)?'https://'+pagesHost(prior.url):'')
}
function rememberOrigins(prior,slugs){
  return Object.fromEntries(slugs.filter(validSlug).map(slug=>[slug,priorOrigin(prior,slug)]))
}
export function publishEntry(db,action,p,res,withdrawn=[],changes) {
  const posts=ready(db)
  const entry={time:new Date().toISOString(),action,generated:true,pending:!!res.pending,ids:posts.map(o=>o.id),slugs:posts.map(o=>o.slug),
    fingerprints:posts.map(fingerprint),siteHash:fingerprint(db.site),
    target:p.repo||p.project||p.host,url:res.url||'',withdrawn}
  if(db.site?.url)entry.siteURL=db.site.url
  if(changes)entry.changes=changes
  if(entry.pending&&action!=='cfDeploy')entry.jobId=randomUUID()
  if(action==='ghPush') {
    Object.assign(entry,{full:res.full,branch:res.branch,target:res.full+' · '+res.branch})
    if(res.sha)entry.commit=res.sha
  }
  if(action==='sshPush'&&res.sftpState){
    entry.target=res.sftpState.target
    entry.siteId=res.sftpState.siteId
    entry.pages=res.sftpState.pages
    const prior=previousSFTP(db,entry.siteId,entry.target,true)
    entry.pageURLs=rememberOrigins(prior,Object.keys(entry.pages))
    for(const slug of entry.slugs)entry.pageURLs[slug]=entry.siteURL||''
    if(withdrawn.length)entry.withdrawnURLs=rememberOrigins(prior,withdrawn)
    for(const slug of withdrawn)delete entry.pageURLs[slug]
    if(res.sftpState.files||res.files)entry.files=res.sftpState.files||res.files
    if(res.progress)entry.progress=res.progress
  }
  if(action==='cfDeploy') {
    entry.accountId=p.accountId
    if(withdrawn.length){
      const prior=previousEntry(db,action,p)
      entry.withdrawnURLs=rememberOrigins(prior,withdrawn)
      if(pagesHost(prior?.url))entry.previousPagesURL='https://'+pagesHost(prior.url)
    }
    if(res.id)entry.deploymentId=res.id
    if(res.failed)entry.failed=true
  }
  return entry
}
function publicationKey(entry) {
  if(entry.action==='cfDeploy')return JSON.stringify(['cf',entry.accountId,entry.target])
  if(entry.action==='sshPush'&&entry.siteId&&entry.target)return JSON.stringify(['ssh',entry.siteId,entry.target])
  if(entry.action==='ghPush'){
    const full=githubName(entry)
    if(full)return JSON.stringify(['gh',lower(full),entry.branch])
  }
  return null
}

// Resolve a specific pending deployment in place. Never infer the submitted
// posts from the current editor: the author may have made changes since then.
export function recordPublication(db,entry,{resolving=false}={}) {
  const replace = prior => resolving && prior.pending && (entry.action==='cfDeploy' ?
    prior.action==='cfDeploy' && entry.deploymentId && prior.deploymentId===entry.deploymentId &&
    prior.target===entry.target && prior.accountId===entry.accountId :
    entry.jobId && prior.jobId===entry.jobId && publicationKey(entry)===publicationKey(prior))
  const recent=db.publishLog||[], targets=db.publishTargets||[]
  const next=[entry,...recent.filter(item=>!replace(item))]
  const stored=[],latest=new Set(),confirmed=new Set()
  // Index targets independently from the bounded visible activity list.
  // Import the one RC5 SFTP target before the first write to another folder.
  const legacy=db.sftpState
  const previous=legacy?.siteId&&legacy.target&&legacy.pages?
    [{action:'sshPush',...legacy,slugs:Object.keys(legacy.pages),ids:[],legacy:true}]:[]
  for(const item of [entry,...targets.filter(item=>!replace(item)),...next.slice(1),...previous]){
    if(item.failed)continue
    const key=publicationKey(item)
    if(!key||confirmed.has(key))continue
    if(!item.pending || !latest.has(key))stored.push(item)
    latest.add(key)
    if(!item.pending)confirmed.add(key)
  }
  db.publishTargets=stored
  db.publishLog=next.slice(0,30).map(({files,pages,pageURLs,fingerprints,siteHash,...receipt})=>receipt)
}
// The intention is saved before updating a Git ref or renaming SFTP files.
// On restart use the original, immutable snapshot rather than today's drafts.
export function resolveTransfer(db,job,result,{checked=false}={}) {
  if(!job?.pending||!job.jobId||!db.publishTargets?.some(r=>r.pending&&r.jobId===job.jobId&&publicationKey(r)===publicationKey(job)))
    throw Error('待核验记录已变化，请重新读取。')
  const record={...job,pending:!!result.pending}
  if(checked)record.checkedAt=new Date().toISOString()
  if(job.action==='ghPush'){
    if(result.full.toLowerCase()!==job.full.toLowerCase()||result.branch!==job.branch)
      throw Error('GitHub 目标与原记录不一致，请重新核对。')
    const sha=result.head||result.sha
    if(sha!==job.commit){
      if(!Array.isArray(result.remoteSlugs))throw Error('没有可核验的远端清单。')
      recordPublication(db,{...record,failed:true,superseded:sha},{resolving:true})
      const baseline={action:'ghPush',time:record.checkedAt,checkedAt:record.checkedAt,full:job.full,branch:job.branch,
        target:job.target,commit:sha,url:'https://github.com/'+job.full+'/commit/'+sha,
        pending:false,reconciled:true,slugs:result.remoteSlugs,ids:[],withdrawn:[]}
      recordPublication(db,baseline)
      return baseline
    }
  }else if(job.action==='sshPush'){
    const state=result.sftpState
    if(state?.siteId!==job.siteId||state.target!==job.target)throw Error('服务器目录已改变，未更新记录。')
    if(result.progress)record.progress=result.progress
    else delete record.progress
    if(result.unrecognized?.length)record.unrecognized=result.unrecognized
    else delete record.unrecognized
    if(!result.pending){
      record.pages=state.pages
      record.files=result.files||state.files
      if(result.partial){
        const matched=new Set(result.verified)
        const prior=previousSFTP(db,job.siteId,job.target,true)
        record.pageURLs=rememberOrigins(prior,Object.keys(state.pages))
        for(const slug of matched)record.pageURLs[slug]=job.siteURL||''
        for(const key of ['ids','slugs','fingerprints'])record[key]=job[key].filter((_,i)=>matched.has(job.slugs[i]))
        record.withdrawn=result.retired
        record.partial=true
        delete record.siteHash
        delete record.changes
      }
      db.sftpState={target:job.target,siteId:job.siteId,pages:state.pages}
    }
  }else throw Error('无法核对该渠道。')
  recordPublication(db,record,{resolving:true})
  return record
}
export function resolveDeployment(db,pending,result) {
  if(!pending?.pending || !pending.deploymentId || pending.deploymentId!==result.id)
    throw Error('待核验的部署已改变，请重新检查。')
  const record={...pending,pending:!!result.pending,checkedAt:new Date().toISOString()}
  delete record.reconcile
  if(result.failed)record.failed=true
  if(result.pending&&result.reconcile)record.reconcile=result.reconcile
  recordPublication(db,record,{resolving:true})
}
export function archiveDeployment(db,job,request){
  const change=job?.reconcile
  if(!job?.pending||job.action!=='cfDeploy'||!job.deploymentId||change?.reason!=='address'||
     !pagesHost(change.host)||change.host===pagesHost(job.url)||request.confirmed!==true||
     request.prior!==job.deploymentId||request.host!==change.host||request.current!==change.current||
     request.accountId!==job.accountId||request.project!==job.target)
    throw Error('正式地址或待核验任务已改变，请先重新核验项目并在控制台核对。')
  // Do not claim deployment success or discard the last confirmed slugs.
  // The estimated baseline forces a new live review + separate confirmation.
  const prior=publicationList(db).find(r=>r.action==='cfDeploy'&&!r.failed&&!r.pending&&
    r.accountId===job.accountId&&r.target===job.target)
  const slugs=[...new Set([...(prior?.slugs||[]),...(job.slugs||[]),...(job.withdrawn||[])].filter(validSlug))]
  const archived={...job,pending:false,archived:true,estimated:true,checkedAt:new Date().toISOString(),
    observedHost:change.host,observedDeployment:change.current,slugs,ids:[]}
  for(const key of ['reconcile','siteHash','fingerprints','changes'])delete archived[key]
  recordPublication(db,archived,{resolving:true})
}
export function reconcileDeployment(db,pending,state) {
  const prior=pending?.reconcile
  if(!pending?.pending||!prior||!state.current||state.current!==prior.current||state.id!==pending.deploymentId||
      state.current===state.id||pagesHost(pending.url)!==pagesHost(state.url))
    throw Error('正式部署已经改变，请重新核验。')
  const records=publicationList(db).filter(r=>r.action==='cfDeploy'&&!r.failed&&!r.pending&&
    r.target===pending.target&&r.accountId===pending.accountId&&pagesHost(r.url)===pagesHost(pending.url))
  const known=records.find(r=>r.deploymentId===state.current&&!r.estimated&&Array.isArray(r.slugs))
  // When an external deployment has no local manifest, retain a conservative
  // union for the next review. It must never be presented as a verified list.
  const slugs=known?.slugs||[...new Set([...(records[0]?.slugs||[]),...(pending.slugs||[])].filter(validSlug))]
  const time=new Date().toISOString()
  const closed={...pending,failed:true,pending:false,checkedAt:time,superseded:state.current}
  delete closed.reconcile
  recordPublication(db,closed,{resolving:true})
  const baseline={action:'cfDeploy',accountId:pending.accountId,target:pending.target,url:state.url,slugs,
    ids:known?.ids||[],deploymentId:state.current,pending:false,time,checkedAt:time,reconciled:true,estimated:!known}
  if(known?.fingerprints)baseline.fingerprints=known.fingerprints
  if(known?.siteHash)baseline.siteHash=known.siteHash
  recordPublication(db,baseline)
  return baseline
}

function previousSlugs(db,entry) {
  const slugs=entry.slugs??entry.ids?.map(id=>db.posts.find(post=>post.id===id)?.slug)
  if(!Array.isArray(slugs)||!slugs.every(validSlug))throw Error('历史记录里缺少有效的文章网址。请先在服务商处核对，未执行撤下。')
  return slugs
}
export function previousSFTP(db,siteId,sshTarget,confirmedOnly=false) {
  const state=(db.publishTargets||[]).find(r=>r.action==='sshPush'&&r.target===sshTarget&&r.siteId===siteId&&(!confirmedOnly||!r.pending))||db.sftpState
  if(!sshTarget||!siteId||state?.target!==sshTarget||state.siteId!==siteId||!state.pages)return null
  if(state.pending||state.pageURLs)return state
  // RC7 dropped offline hashes on the next ordinary upload. Reconstruct only
  // explicit, completed withdrawals in this site's history. The adapter still
  // requires an exact byte match to the offline page before accepting one.
  const seen=new Set(Object.keys(state.pages)),legacyRetired=[]
  for(const item of db.publishLog||[]){
    if(item.action!=='sshPush'||item.target!==sshTarget||item.siteId!==siteId||item.pending||item.failed)continue
    for(const slug of item.slugs||[])seen.add(slug)
    for(const slug of item.withdrawn||[]){
      if(validSlug(slug)&&!seen.has(slug))legacyRetired.push(slug)
      seen.add(slug)
    }
  }
  return legacyRetired.length?{...state,legacyRetired}:state
}
export function previousEntry(db,action,p) {
  const log=publicationList(db).filter(x=>!x.failed&&x.action===action)
  if(action==='ghPush'){
    if(!p.owner||!p.branch)throw Error('请先核对 GitHub 的实际账号和分支。')
    const full=lower(p.owner+'/'+p.repo)
    const matches=x=>lower(githubName(x))===full
    return log.find(x=>matches(x)&&x.branch===p.branch)||log.find(x=>matches(x)&&!x.branch)
  }
  if(action==='cfDeploy')return log.find(x=>x.target===p.project&&x.accountId===p.accountId)||
    log.find(x=>x.target===p.project&&!x.accountId)
}
export function withdrawalPlan(db,action,p,{siteId,sshTarget,ifNeeded=false,resolved}={}) {
  const entry=previousEntry(db,action,p)
  let target, before, expectedGitHub, expectedPagesHost, legacy=false
  const mismatch='没有找到此目标的发布记录。请核对当前站点和上次的发布目标。'
  if(action==='ghPush'){
    if(entry?.pending)throw Error('上次同步结果待确认，请先点「重新核验」。')
    const recovered=Array.isArray(resolved?.remoteSlugs)
    if(!entry&&!recovered&&ifNeeded)return null
    if(!entry&&!recovered)throw Error(mismatch)
    if(entry?.commit&&resolved&&resolved.head!==entry.commit&&!recovered)
      throw Error('远端分支已改变，请重新读取托管文章清单。')
    const full=resolved?.full||githubName(entry)
    const branch=resolved?.branch||entry?.branch||p.branch
    legacy=!recovered&&(!entry.branch||!entry.slugs)
    expectedGitHub={full,branch}
    target=full+' · '+branch
    before=previousSlugs(db,recovered?{slugs:resolved.remoteSlugs}:entry)
  }else if(action==='cfDeploy'){
    if(!entry&&ifNeeded)return null
    if(entry?.pending&&entry.deploymentId)
      throw Error('上次部署仍待确认，请先在 Cloudflare 页点「重新核验」，无需重复发布。')
    expectedPagesHost=pagesHost(resolved?.host)||pagesHost(entry?.url)
    if(!entry)throw Error(mismatch)
    legacy=!entry.accountId||!entry.slugs||!!entry.estimated
    target=p.project+' · '+expectedPagesHost
    before=previousSlugs(db,entry)
  }else if(action==='sshPush'){
    const state=previousSFTP(db,siteId,sshTarget)
    if(state?.pending)throw Error('上次上传可能未完成，请先点「重新核验」。')
    if(!state&&ifNeeded)return null
    if(!state)throw Error('当前目录缺少可核验的上传记录。请在服务器核对旧页，星笺不会覆盖来源不明的文件。')
    target=sshTarget
    before=Object.keys(state.pages)
  }else throw Error('请选择一个发布渠道。')
  const current=new Set(ready(db).map(o=>o.slug))
  const removed=[...new Set(before.filter(s=>validSlug(s)&&!current.has(s)))].sort()
  if(!removed.length&&ifNeeded)return null
  if(entry?.pending)throw Error('上次部署仍待确认。旧版未保存部署编号，请先在 Pages 控制台核对上线状态。')
  if(action==='cfDeploy'&&(!expectedPagesHost||!p.accountId))throw Error(mismatch)
  if(!removed.length)throw Error('没有待撤下的网址。请先将对应文章移回草稿，或核对上次的发布目标。')
  const token=digest([siteId,db.rev,action,target,p,removed,entry?.time,resolved?.head])
  const prior=action==='sshPush'?previousSFTP(db,siteId,sshTarget):entry
  return {target,removed,legacy,token,expectedGitHub,expectedPagesHost,
    ...(action!=='ghPush'?{withdrawnURLs:rememberOrigins(prior,removed)}:{})}
}

export function publicationReview(db,action,p,{siteId,sshTarget,resolved,retire=false}){
  const ssh=action==='sshPush',git=action==='ghPush'
  const receipt=ssh?previousSFTP(db,siteId,sshTarget):previousEntry(db,action,p)
  // Recent rows are deliberately compact. Prefer the retained fingerprint
  // index only if it corresponds to this exact receipt.
  const full=receipt&&(db.publishTargets||[]).find(x=>x.time===receipt.time&&publicationKey(x)===publicationKey(receipt))
  const recovered=git&&Array.isArray(resolved?.remoteSlugs)
  const old=recovered?{slugs:resolved.remoteSlugs}:full||receipt
  const before=old?(ssh?Object.keys(old.pages):previousSlugs(db,old)):[]
  const previous=new Map((old?.slugs||[]).map((slug,i)=>[slug,old?.fingerprints?.[i]]))
  const known=new Set(before)
  const changes={added:[],updated:[],unknown:[],unchanged:[],removed:[],retained:[]}
  for(const o of ready(db)){
    const prior=previous.get(o.slug)
    const key=!known.has(o.slug)?'added':!prior?'unknown':prior===fingerprint(o)?'unchanged':'updated'
    changes[key].push(o.slug)
  }
  const plan=withdrawalPlan(db,action,p,{siteId,sshTarget,resolved,ifNeeded:!retire})
  if(plan)changes[ssh&&!retire?'retained':'removed']=plan.removed
  const withdrawal=ssh&&!retire?null:plan
  const target=git?p.owner+'/'+p.repo+' · '+p.branch:ssh?sshTarget:p.project+' · '+resolved.host
  const baselineHost=!ssh&&!git&&pagesHost(old?.url)
  const changedHost=baselineHost&&baselineHost!==resolved.host?baselineHost:''
  const changedDeployment=!git&&!ssh&&old?.deploymentId&&old.deploymentId!==resolved.current
  const review=digest([siteId,db.rev,action,target,p,resolved,retire,changes,old?.time])
  return {review,target,changes,withdrawal,changedHost,recovered,estimated:!!old?.estimated,changedDeployment:!!changedDeployment,
    retire,priorTime:old?.time,wasPublished:!!old,siteChanged:old?.siteHash?old.siteHash!==fingerprint(db.site):null,resolved}
}
