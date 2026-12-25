// Public release metadata only. Never attach a repository token, local version,
// or workspace identifier. Construct links from validated tags, not release text.
const api='https://api.github.com/repos/merloat/AstroDesk/releases?per_page=100'
const tagPattern=/^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-rc\.(\d{1,6}))?$/
function parse(v){
 const m=typeof v==='string'&&v.match(tagPattern)
 if(!m)return null
 return [Number(m[1]),Number(m[2]),Number(m[3]),m[4]?Number(m[4]):Infinity]
}
function compare(a,b){
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]>b[i]?1:-1
 return 0
}
export function newestRelease(rows,current,channel){
 const installed=parse(current)
 if(!installed||!Array.isArray(rows)||!['stable','preview'].includes(channel))throw Error('版本信息无法识别，请稍后重试。')
 let latest=null
 for(const row of rows){
  const version=parse(row?.tag_name)
  if(!version||row.draft!==false||typeof row.prerelease!=='boolean')continue
  if(channel==='stable'&&(row.prerelease||version[3]!==Infinity))continue
  if(!latest||compare(version,latest.version)>0)latest={version,tag:row.tag_name}
 }
 if(!latest)return {available:false,tag:'',url:''}
 return {available:compare(latest.version,installed)>0,tag:latest.tag,url:'https://github.com/merloat/AstroDesk/releases/tag/'+latest.tag}
}
export async function releaseCheck({current,channel,confirmed},request=globalThis.fetch){
 if(confirmed!==true)throw Error('请先确认检查更新。')
 try{
  const response=await request(api,{headers:{Accept:'application/vnd.github+json','User-Agent':'AstroDesk'},credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000)})
  if(!response.ok)throw Error()
  return newestRelease(await response.json(),current,channel)
 }catch{throw Error('暂时无法读取 GitHub 发行信息。请检查网络或稍后重试。')}
}
