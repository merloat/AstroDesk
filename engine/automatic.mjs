import fs from 'node:fs'
import {join,isAbsolute,basename,sep} from 'node:path'
import {backup,backupSize,atomic,json,id,mediaRE,uid,previewBackup} from './data.mjs'
import {saveFolder} from './storage.mjs'

const DAY=86400000,margin=64*1024*1024
const safeStat=p=>fs.lstatSync(p,{throwIfNoEntry:false})
const backupName=/^星笺备份-[^/]+\.json$/i
function identity(dir){
 const st=safeStat(dir)
 if(!st?.isDirectory()||fs.realpathSync(dir)!==dir)throw Error('备份位置不可用，请接入原磁盘或重新选择文件夹。')
 return [st.dev,st.ino,st.birthtimeMs].join('-')
}
function fingerprint(root,db){
 const dir=join(root,'media')
 const assets=fs.readdirSync(dir).filter(k=>mediaRE.test('/media/'+k)).sort().map(k=>{
  const st=fs.lstatSync(join(dir,k))
  return [k,st.size,st.mtimeMs,st.ctimeMs]
 })
 return uid(JSON.stringify([db.site,db.posts,assets]))
}
function target(root,dir){
 const folder=saveFolder(root,dir)
 if((folder+sep).startsWith(fs.realpathSync(root)+sep))throw Error('请选择当前资料库之外的备份文件夹。')
 return folder
}
function fileId(path){
 const st=safeStat(path)
 return st?.isFile()?[st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs].join('-'):''
}
const reason=e=>e.code?'无法访问自动备份，请检查磁盘连接、目录权限和剩余空间。':e.message
const full='已达到备份份数上限，请先移走部分旧备份，再点「立即备份」。'
const diskLow='备份磁盘空间不足，请更换文件夹。'
export async function automatic(root,db,action,p={},time=Date.now()){
 const pref=join(root,'auto-backup.json')
 let previous=''
 const store=config=>{
  const text=JSON.stringify(config)
  if(previous!==text)atomic(pref,text)
 }
 if(action==='autoDisable'){store({enabled:false});return {enabled:false}}
 let conf
 if(action==='autoEnable'){
  if(!p.confirmed||!isAbsolute(p.dir||'')||![3,7,14,0].includes(p.limit))throw Error('请先确认备份文件夹和保留方式。')
  const parent=target(root,p.dir)
  const disk=fs.statfsSync(parent)
  if(disk.bavail*disk.bsize<backupSize(root,db).estimatedBytes+margin)throw Error(diskLow)
  const dir=join(parent,'星笺自动备份-'+id().slice(0,8))
  fs.mkdirSync(dir,{mode:0o700})
  conf={enabled:true,dir,identity:identity(dir),limit:p.limit,count:0,when:0}
 }else{
  if(!safeStat(pref))return {enabled:false}
  if(!safeStat(pref).isFile())throw Error('请重新设置备份位置。')
  conf=json(pref)
  previous=JSON.stringify(conf)
  if(!conf.enabled)return {enabled:false}
 }
 if(!['autoEnable','autoTick','autoNow','autoInfo','autoVerify'].includes(action))throw Error('未知备份操作。')
 const {dir}=conf
 let rows=null,freeBytes=null,neededBytes=null
 // Only count unchanged files that were read back after writing or verified
 // by the actual restore parser. RC7 receipts without a digest start unchecked.
 const checks={}
 function inventory(){
  if(!isAbsolute(dir)||!/^星笺自动备份-[a-f0-9]{8}$/.test(basename(dir))||identity(dir)!==conf.identity)
   throw Error('备份目录已更换，请重新选择保存位置。')
  target(root,dir)
  const names=fs.readdirSync(dir).filter(name=>backupName.test(name)).sort().reverse()
  const entries=names.map(name=>{
   const key=fileId(join(dir,name)),before=conf.checks?.[name]
   if(key&&before?.key===key)checks[name]=before
   return {name,key}
  })
  rows=entries
  if(conf.unavailable){delete conf.unavailable;conf.writeIssue=''}
  conf.count=rows.length
  conf.checks=checks
  const disk=fs.statfsSync(dir)
  freeBytes=disk.bavail*disk.bsize
  neededBytes=backupSize(root,db).estimatedBytes+margin
 }
 const latest=()=>rows?.find(r=>join(dir,r.name)===conf.last)
 function report(persist=false,extra={}){
  const items=rows?.map(({name,key})=>{
   const proof=checks[name]
   const status=!key||proof?.error?'failed':proof?.stamp?'ok':'unknown'
   return {name,status,checkedAt:proof?.time,issue:proof?.error||(!key?'无法读取普通备份文件。':'')}
  })||[]
  const ok=items.filter(r=>r.status==='ok').length,failed=items.filter(r=>r.status==='failed').length
  const last=latest()
  let issue=''
  if(rows&&conf.last){
   const error=last&&checks[last.name]?.error
   if(!last)issue='找不到上次备份，请确认文件位置。'
   else if(error||!last.key)issue='上次备份核验失败。'+(error||'请检查原文件。')
   else if(!checks[last.name]?.stamp)issue='上次备份尚未核验或文件已变化。'
  }
  if(rows&&conf.writeIssue===full&&(!conf.limit||rows.length<conf.limit))conf.writeIssue=''
  if(conf.writeIssue===diskLow&&neededBytes!==null&&freeBytes>=neededBytes)conf.writeIssue=''
  conf.issue=issue+(conf.writeIssue||'')
  if(persist)store(conf)
  const {checks:internal,...state}=conf
  return {...state,count:rows?.length??null,items,recoverable:rows?ok:null,failed:rows?failed:null,
   unchecked:rows?items.length-ok-failed:null,freeBytes,neededBytes,...extra}
 }
 async function verify(entry){
  const path=join(dir,entry.name)
  const proof={time,key:entry.key}
  checks[entry.name]=proof
  conf.checkedAt=time
  try{
   if(!entry.key)throw Error('请选择普通备份文件。')
   const info=await previewBackup(path)
   if(entry.key!==fileId(path))throw Error('核验期间文件已变化，请重新核验。')
   if(!info.verified||(path===conf.last&&conf.lastStamp&&conf.lastStamp!==info.stamp))
    throw Error('内容与写入记录不一致或缺少校验值。请保留原文件。')
   proof.stamp=info.stamp
   if(path===conf.last)conf.lastStamp=info.stamp
   return info
  }catch(e){proof.error=reason(e)}
 }
 try{
  inventory()
  if(action==='autoInfo')return report()
  if(action==='autoVerify'){
   const entry=p.name?rows.find(r=>r.name===p.name):latest()
   if(!entry)return report(true,{verifyError:'找不到所选备份，请刷新后重试。'})
   const preview=await verify(entry)
   return report(true,{preview,verifyError:checks[entry.name].error})
  }
  if(action==='autoTick'&&time-conf.when<DAY)return report()
  const stamp=fingerprint(root,db)
  if(action==='autoTick'){
   const last=latest()
   // Metadata invalidates the cache as soon as a file changes. Even when
   // metadata is stable, check the contents and decode all media every day.
   if(last&&(!checks[last.name]||time-checks[last.name].time>=DAY))await verify(last)
   if(last&&checks[last.name]?.stamp&&conf.stamp===stamp)return report(true)
  }
  if(conf.limit&&rows.length>=conf.limit)throw Error(full)
  if(freeBytes<neededBytes)throw Error(diskLow)
  const receipt={}
  const last=await backup(root,db,dir,receipt)
  const name=basename(last),key=fileId(last)
  if(!key)throw Error('备份写入后文件已变化，请检查磁盘。')
  rows.unshift({name,key})
  checks[name]={time,key,stamp:receipt.stamp}
  freeBytes=Math.max(0,freeBytes-safeStat(last).size)
  Object.assign(conf,{last,lastStamp:receipt.stamp,when:time,checkedAt:time,count:rows.length,stamp,writeIssue:''})
  return report(true,{written:true})
 }catch(error){
  if(action==='autoEnable')throw error
  if(!rows)conf.unavailable=true
  conf.writeIssue=reason(error)
  return report(action!=='autoInfo')
 }
}
