import {isAbsolute,join} from 'node:path'
import fs from 'node:fs'

// Copy only snapshots of the selected document. Never prune local history.
export function archiveHistory(history,post,dir){
 if(!dir||!isAbsolute(dir)||!fs.lstatSync(dir).isDirectory())throw Error('请选择真实的归档目录。')
 const folder=join(history,post.id)
 if(!/^[a-zA-Z0-9-]{4,50}$/.test(post.id)||!fs.lstatSync(folder).isDirectory())throw Error('快照目录异常。')
 const files=fs.readdirSync(folder).filter(k=>/^\d+\.json$/.test(k)).sort()
 if(!files.length)throw Error('没有可归档的历史版本。')
 const path=fs.mkdtempSync(join(dir,'星笺历史-'+post.slug+'-'))
 const rows=[]
 try{
  for(const name of files){
   const src=join(folder,name)
   if(!fs.lstatSync(src).isFile())throw Error()
   const raw=fs.readFileSync(src)
   let valid=false
   try{
    const row=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))
    valid=row.id===post.id&&typeof row.html==='string'&&typeof row.title==='string'
   }catch{}
   fs.writeFileSync(join(path,name),raw,{flag:'wx',mode:0o600})
   rows.push({name,valid,bytes:raw.length})
  }
  fs.writeFileSync(join(path,'index.json'),JSON.stringify({format:'AstroDesk-history',id:post.id,title:post.title,rows},null,2),{flag:'wx',mode:0o600})
 }catch{throw Error('历史归档不完整，请检查文件夹权限与剩余空间。原记录已保留。')}
 return {path,count:rows.length,invalid:rows.filter(row=>!row.valid).length}
}
