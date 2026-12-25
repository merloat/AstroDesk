import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

const threshold=4*1024*1024
const fileLimit=25*1024*1024
export function sizeHints({posts}) {
  let bytes=0
  for(const post of posts)bytes+=Buffer.byteLength(post.html||'')
  if(bytes<threshold)return []
  return [{level:'hint',issue:'已启用大站分片',detail:'正文约 '+(bytes/1048576).toFixed(1)+' MiB。源码会拆成多份，归档页按需读取站内文章以搜索全文。发布时将核对实际文件大小，单个文件上限 25 MiB。'}]
}

// Keep small sites fully compatible. Large source sets use a short manifest,
// plus bounded JSON arrays, instead of one giant data.json in every commit.
export function writeSiteData(site,data){
 const dir=join(site,'src')
 function fresh(file,value) {
   writeFileSync(join(dir,file),value,{flag:'wx',mode:0o600})
 }
 const small=JSON.stringify(data,null,2)
 if(Buffer.byteLength(small)<=threshold){fresh('data.json',small);return}
 mkdirSync(join(dir,'articles'))
 const parts=[]
 let batch=[],bytes=2
 function flush(){
  if(!batch.length)return
  const name='part-'+String(parts.length+1).padStart(5,'0')+'.json'
  fresh('articles/'+name,'['+batch.join(',')+']')
  parts.push(name);batch=[];bytes=2
 }
 for(const post of data.posts){
   const value=JSON.stringify(post),n=Buffer.byteLength(value)
   if(n+2>fileLimit)throw Error('《'+post.title+'》的源码超过单文件 25 MiB 上限，请拆分文章。')
   if(bytes+n+1>threshold)flush()
   batch.push(value);bytes+=n+1
 }
 flush()
 fresh('data.json',JSON.stringify({...data,posts:[],parts},null,2))
}
