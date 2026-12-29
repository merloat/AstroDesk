export function pagesHost(value) {
  if (typeof value!=='string' || !value) return ''
  try {
    const u=new URL(value.includes('://')?value:'https://'+value)
    return u.protocol==='https:' && !u.username && !u.password && !u.port && /^[a-z0-9-]+\.pages\.dev$/.test(u.hostname) ? u.hostname : ''
  } catch {return ''}
}
export function projectAddress(c,result={},projects=[],log=[]) {
  if (!c?.accountId || !c.project) return ''
  const saved=log.find(r=>r.action==='cfDeploy' && r.target===c.project && r.accountId===c.accountId && !r.pending && !r.failed)
  if(result.pending || result.failed)result={}
  return pagesHost(result.domain) || pagesHost(result.target) || pagesHost(result.url) ||
    pagesHost(projects.find(p=>p.name===c.project && p.accountId===c.accountId)?.domain) || pagesHost(saved?.url)
}

// Recent activity is capped. Keep the last published manifest and any
// unresolved submission per target independently of the visible history.
export function publicationList(db) {
  return [...(db.publishLog||[]), ...(db.publishTargets||[])]
}
export function pendingDeployment(db,c) {
  if (!c?.accountId || !c.project) return null
  const current=publicationList(db).find(r=>r.action==='cfDeploy' && r.target===c.project &&
    r.accountId===c.accountId && !r.failed)
  if (!current?.pending) return null
  return (db.publishTargets||[]).find(r=>r.pending&&r.action==='cfDeploy'&&r.target===c.project&&
    r.accountId===c.accountId&&r.deploymentId===current.deploymentId) || current
}
// Pure JS shared by the web view and the native worker. Credentials and
// key-file paths are intentionally not part of the destination identity.
export function pendingTransfer(db,channel,c) {
  if(!c||!['ghPush','sshPush'].includes(channel))return null
  const text=x=>typeof x==='string'?x.trim():''
  const git=channel==='ghPush'
  const full=(text(c.owner)+'/'+text(c.repo)).toLowerCase()
  const target=text(c.user)+'@'+text(c.host).toLowerCase()+':'+Number(c.port||22)+text(c.path).replace(/\/+$/,'')
  return (db.publishTargets||[]).find(x=>x.action===channel&&x.pending&&x.jobId&&
    (git?text(x.full).toLowerCase()===full&&x.branch===text(c.branch):x.target===target))||null
}
