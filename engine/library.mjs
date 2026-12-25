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
