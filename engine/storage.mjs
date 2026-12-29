// Exports must outlive the next preview, build, or restore. Resolve aliases
// before checking both the current library and sibling workspaces.
import fs from 'node:fs'
import {basename,dirname,join,isAbsolute,resolve} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'

const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false})
export function saveFolder(root,dir){
 if(typeof dir!=='string'||!isAbsolute(dir))throw Error('请先选择本机的保存文件夹。')
 const dest=fs.realpathSync(dir)
 if(!stat(dest)?.isDirectory())throw Error('请选择可写入的文件夹。')
 const current=stat(root)?.isDirectory()?fs.realpathSync(root):root
 for(const start of new Set([resolve(dir),dest])){
  for(let here=start;here!==dirname(here);here=dirname(here)){
   const name=basename(here)
   if(!/^(?:preview|build-.*|\.astrodesk-(?:initial|restore|import).*)$/i.test(name))continue
   const owner=dirname(here)
   const sibling=dirname(owner)===dirname(current)&&/^(?:main|[a-f0-9-]{36})$/i.test(basename(owner))
   const scratch=owner===dirname(current)&&name.startsWith('.astrodesk-')
   if(owner===current||sibling||scratch||
      fs.existsSync(join(owner,'studio.json'))||fs.existsSync(join(owner,'.astrodesk-write.sqlite')))
    throw Error('这里是星笺的预览或构建目录，内容可能被清理。请另选资料库之外的文件夹。')
  }
 }
 return dest
}

// A legacy, modified or unrecognised preview may contain the user's own
// files. Keep it outside the disposable build tree until proven identical.
function treeDigest(dir){
 const hash=createHash('sha256'),buf=Buffer.allocUnsafe(256*1024)
 function walk(path){
  const info=stat(path)
  if(info?.isDirectory()){
   const entries=fs.readdirSync(path).sort()
   hash.update(JSON.stringify(entries))
   for(const name of entries)walk(join(path,name))
  }else{
   if(!info?.isFile()||info.nlink!==1)throw Error('预览内有其他文件。')
   hash.update(String(info.size)+'\n')
   const fd=fs.openSync(path,'r')
   try{
    let n
    while((n=fs.readSync(fd,buf,0,buf.length,null))>0)hash.update(buf.subarray(0,n))
   }finally{fs.closeSync(fd)}
  }
 }
 walk(dir)
 return hash.digest('hex')
}
export function replacePreview(root,dist){
 const dest=join(root,'preview'),receipt=join(root,'.astrodesk-preview.sha256')
 const old=join(root,'backups','保留预览-'+randomUUID())
 const previous=stat(dest)
 const next=treeDigest(dist)
 let expected=''
 try{if(stat(receipt)?.isFile()&&stat(receipt).size===64)expected=fs.readFileSync(receipt,'ascii')}catch{}
 if(previous)fs.renameSync(dest,old)
 try{fs.renameSync(dist,dest)}
 catch(error){
  if(previous&&!stat(dest))fs.renameSync(old,dest)
  throw error
 }
 // A missing receipt only means that the next rotation will retain a copy.
 const temp=receipt+'.'+randomUUID()
 try{
  fs.writeFileSync(temp,next,{mode:0o600,flag:'wx'})
  fs.renameSync(temp,receipt)
 }catch{}
 if(!previous)return
 try{
  if(previous.isDirectory()&&(!fs.readdirSync(old).length||(expected&&treeDigest(old)===expected))){
   fs.rmSync(old,{recursive:true})
   return
  }
 }catch{}
 return basename(old)
}
