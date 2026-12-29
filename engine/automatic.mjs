import fs from 'node:fs'
import {join,resolve,isAbsolute,basename,sep} from 'node:path'
import {backup,backupSize,atomic,json,id,mediaRE,uid} from './data.mjs'

const DAY=86400000
const safeStat=p=>fs.lstatSync(p,{throwIfNoEntry:false})
function identity(dir){
 const st=safeStat(dir)
 if(!st?.isDirectory()||fs.realpathSync(dir)!==dir)throw Error('备份位置不可用，请接入原磁盘或重新选择文件夹。')
 return [st.dev,st.ino,st.birthtimeMs].join('-')
}
function fingerprint(root,db){
 const dir=join(root,'media')
 const assets=fs.readdirSync(dir).filter(k=>mediaRE.test('/media/'+k)).sort().map(k=>{
  const st=fs.lstatSync(join(dir,k))
  return [k,st.size,st.mtimeMs]
 })
 return uid(JSON.stringify([db.site,db.posts,assets]))
}
export async function automatic(root,db,action,p={},time=Date.now()){
 const pref=join(root,'auto-backup.json')
 const store=config=>atomic(pref,JSON.stringify(config))
 if(action==='autoDisable'){store({enabled:false});return {enabled:false}}
 let conf
 if(action==='autoEnable'){
  if(!p.confirmed||!isAbsolute(p.dir||'')||![3,7,14,0].includes(p.limit))throw Error('请先确认备份文件夹和保留方式。')
  const parent=fs.realpathSync(resolve(p.dir))
  if((parent+sep).startsWith(fs.realpathSync(root)+sep))throw Error('请选择当前资料库之外的备份文件夹。')
  const dir=join(parent,'星笺自动备份-'+id().slice(0,8))
  fs.mkdirSync(dir,{mode:0o700})
  conf={enabled:true,dir,identity:identity(dir),limit:p.limit,count:0,when:0}
 }else{
  if(!safeStat(pref))return {enabled:false}
  if(!safeStat(pref).isFile())throw Error('请重新设置备份位置。')
  conf=json(pref)
  if(!conf.enabled)return {enabled:false}
 }
 if(action==='autoInfo')return conf
 if(action==='autoTick'&&time-conf.when<DAY)return conf
 if(!['autoEnable','autoTick','autoNow'].includes(action))throw Error('未知备份操作。')
 try{
  if(!isAbsolute(conf.dir)||!/^星笺自动备份-[a-f0-9]{8}$/.test(basename(conf.dir))||identity(conf.dir)!==conf.identity)
   throw Error('备份目录已更换，请重新选择保存位置。')
  const stamp=fingerprint(root,db)
  if(action==='autoTick'&&conf.stamp===stamp&&conf.last&&safeStat(conf.last)?.isFile()&&!conf.issue)return conf
  const count=fs.readdirSync(conf.dir).filter(f=>/^星笺备份-.*\.json$/i.test(f)).length
  if(conf.limit&&count>=conf.limit)throw Error('已达到备份份数上限，请先移走部分旧备份，再点「立即备份」。')
  const disk=fs.statfsSync(conf.dir)
  if(disk.bavail*disk.bsize<backupSize(root,db).estimatedBytes+64*1024*1024)throw Error('备份磁盘空间不足，请更换文件夹。')
  const last=await backup(root,db,conf.dir)
  const next={...conf,last,when:time,count:count+1,stamp,issue:''}
  store(next)
  return {...next,written:true}
 }catch(error){
  if(action==='autoEnable')throw error
  conf.issue=error.code?'无法写入自动备份，请检查目录权限和剩余空间。':error.message
  store(conf)
  return conf
 }
}
