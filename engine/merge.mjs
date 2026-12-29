// Only editable fields may cross a revision boundary.
const fields={
 site:['title','author','subtitle','about','email','url','avatar','theme','accent','font','showTags','showDate'],
 gh:['owner','repo','branch'],cf:['accountId','project','domain','zoneId'],ssh:['host','port','user','path','keyPath','fingerprint']
}
export function mergeSettings(scope,base,form,latest){
 const changes=[],result={}
 if(!Object.hasOwn(fields,scope))throw Error('请重新打开要修改的页面。')
 for(const key of fields[scope]){
  const before=base[key],mine=form[key],disk=latest[key]
  result[key]=disk
  if(before===mine||mine===undefined||disk===mine||(key==='port'&&!before&&mine==='22'))continue
  result[key]=mine
  changes.push({key,disk,mine,overlap:before!==disk})
 }
 return {changes,result}
}
