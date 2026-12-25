export function pagesHost(value) {
  if (typeof value!=='string' || !value) return ''
  try {
    const u=new URL(value.includes('://')?value:'https://'+value)
    return u.protocol==='https:' && !u.username && !u.password && !u.port && /^[a-z0-9-]+\.pages\.dev$/.test(u.hostname) ? u.hostname : ''
  } catch {return ''}
}
export function projectAddress(c,result={},projects=[],log=[]) {
  if (!c?.accountId || !c.project) return ''
  const saved=log.find(r=>r.action==='cfDeploy' && r.target===c.project && r.accountId===c.accountId && !r.pending)
  return pagesHost(result.domain) || pagesHost(result.target) || pagesHost(result.url) ||
    pagesHost(projects.find(p=>p.name===c.project && p.accountId===c.accountId)?.domain) || pagesHost(saved?.url)
}
