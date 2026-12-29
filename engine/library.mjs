// SQLite only supplies the operating system's per-site lock. No document or
// credential enters the sidecar, and a process crash releases the lock.
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import {join} from 'node:path'

export async function withLibraryLock(root,fn){
  fs.mkdirSync(root,{recursive:true,mode:0o700})
  const lockPath=join(root,'.astrodesk-write.sqlite')
  const stat=fs.lstatSync(lockPath,{throwIfNoEntry:false})
  if(stat&&!stat.isFile())throw Error('资料库锁不可用。请保留原文件夹并检查文件权限。')
  const lock=new DatabaseSync(lockPath,{timeout:4000})
  try{
    try{lock.exec('BEGIN IMMEDIATE')}
    catch{throw Error('资料库正忙或无法加锁。请等待其他窗口完成操作，再重试保存。')}
    return await fn()
  }finally{
    lock.close()
  }
}

// Publish the initial media and database only once both are complete. If the
// worker exits between the two moves, the private staging directory is the
// journal. A missing studio.json alone never authorises reseeding a library.
export function initialize(root,app,seed,rev){
 const file=join(root,'studio.json'),stage=join(root,'.astrodesk-initial')
 const check=path=>fs.lstatSync(path,{throwIfNoEntry:false})
 const error=()=>{throw Error('原站点缺少资料文件，已停止初始化。请保留目录，并从整站备份恢复。')}
 const previous=fs.readdirSync(root).filter(n=>n!=='.DS_Store'&&!/^\.astrodesk-write\.sqlite(?:-(?:journal|shm|wal))?$/.test(n))
 const scenes=['scene1.webp','scene2.webp','scene3.webp']
 if(rev!==undefined)error()
 if(!previous.length){
  const temp=fs.mkdtempSync(join(root,'..','.astrodesk-initial-'))
  try{
   fs.mkdirSync(join(temp,'media'),{mode:0o700})
   for(const name of scenes)fs.copyFileSync(join(app,'ui/art',name),join(temp,'media',name),fs.constants.COPYFILE_EXCL)
   fs.writeFileSync(join(temp,'studio.json'),JSON.stringify(seed()),{flag:'wx',mode:0o600,flush:true})
   fs.renameSync(temp,stage)
  }catch(e){
   try{fs.rmSync(temp,{recursive:true,force:true})}catch{}
   throw e
  }
 }else{
  if(!check(stage)?.isDirectory()||previous.some(n=>!['.astrodesk-initial','media'].includes(n)))error()
  const staged=join(stage,'studio.json'),pending=check(join(stage,'media'))
  if(!check(staged)?.isFile()||!!pending===!!check(join(root,'media')))error()
  const sample=JSON.parse(fs.readFileSync(staged,'utf8'))
  if(sample?.rev!==0||sample.posts?.length!==3||!sample.posts.every((p,i)=>p.id==='sample-'+(i+1)&&p.status==='sample'))error()
  const media=join(pending?stage:root,'media')
  if(!check(media)?.isDirectory()||fs.readdirSync(media).length!==scenes.length)error()
  for(const name of scenes){
   const path=join(media,name)
   if(!check(path)?.isFile()||!fs.readFileSync(path).equals(fs.readFileSync(join(app,'ui/art',name))))error()
  }
 }
 if(check(join(stage,'media'))){
  if(check(join(root,'media')))error()
  fs.renameSync(join(stage,'media'),join(root,'media'))
 }
 // linkSync is exclusive: even an external file created mid-startup wins.
 fs.linkSync(join(stage,'studio.json'),file)
 try{fs.unlinkSync(join(stage,'studio.json'));fs.rmdirSync(stage)}catch{}
}
