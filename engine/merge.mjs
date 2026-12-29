// Only editable fields may cross a revision boundary.
const fields={
 site:['title','author','subtitle','about','email','url','avatar','theme','accent','font','showTags','showDate'],
 gh:['owner','repo','branch'],cf:['accountId','project','domain','zoneId'],ssh:['host','port','user','path','keyPath','fingerprint']
}
// Compare saved equivalents. Never equate a path or a query with a site origin.
function comparable(scope,key,text){
 if(typeof text!=='string')return text
 const s=text.trim()
 if(scope!=='site'||key!=='url'||!s)return s
 try{
  const u=new URL(/^https?:\/\//i.test(s)?s:'https://'+s)
  if(!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash&&u.hostname.includes('.'))return u.origin
 }catch{}
 return s
}
export function mergeSettings(scope,base,form,latest){
 const changes=[],result={}
 if(!Object.hasOwn(fields,scope))throw Error('请重新打开要修改的页面。')
 for(const key of fields[scope]){
  const before=base[key],mine=form[key],disk=latest[key]
  result[key]=disk
  const value=x=>comparable(scope,key,x)
  if(value(before)===value(mine)||mine===undefined||value(disk)===value(mine)||(key==='port'&&!before&&mine==='22'))continue
  result[key]=mine
  changes.push({key,disk,mine,overlap:value(before)!==value(disk)})
 }
 return {changes,result}
}
