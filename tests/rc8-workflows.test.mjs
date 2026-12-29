import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {mergeSettings} from '../engine/merge.mjs'
import {exercise} from '../engine/exercise.mjs'
import {problem,diagnosticText} from '../engine/diagnostics.mjs'
import {isPublicIP,publishURLCheck} from '../engine/url-check.mjs'

test('网址标准化的差异不覆盖另一窗口的新地址，真正的冲突仍可逐项处理',()=>{
 const base={url:'https://notes.example.org',title:'甲',author:'作者'}
 const latest={...base,url:'https://updated.example.org',author:'新作者'}
 for(const url of ['notes.example.org','  NOTES.example.org/ ','https://notes.example.org:443/']){
  const m=mergeSettings('site',base,{...base,title:'乙',url,author:'作者 '},latest)
  assert.deepEqual(m.changes,[{key:'title',mine:'乙',disk:'甲',overlap:false}])
  assert.equal(m.result.url,latest.url)
  assert.equal(m.result.author,latest.author)
 }
 for(const url of ['http://notes.example.org','notes.example.org/a','notes.example.org/?a=1','']){
  assert.equal(mergeSettings('site',base,{...base,url},latest).changes[0].overlap,true)
 }
})
test('练习预览和转为新站点均拒绝空白博客名',()=>{
 for(const blog of ['',null,' 　'])assert.throws(()=>exercise({blog,title:'春天',text:'见到一朵花'}),/博客名称/)
})
test('本地诊断只保留已知类别，诊断中不包含任意错误文本、路径和凭据',()=>{
 const privateNote='private-email@example.org ~/private-folder sample-credential'
 assert.deepEqual(problem('saveSite','另一个窗口更新了 '+privateNote),{stage:'settings',code:'REVISION'})
 const text=diagnosticText({stage:privateNote,code:'__proto__',app:'2.0.1-rc.8',astro:privateNote,backup:'constructor',
  library:privateNote,pending:'pending',check:privateNote,raw:privateNote})
 assert.doesNotMatch(text,/private|example|credential|__proto__|constructor/)
 assert.match(text,/待核验/)
})
test('即使资料库不可读取也能导出预览原文，拒绝未确认或内容变化的请求',t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'astrodesk-diagnosis-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const root=join(dir,'main'),info={app:'2.0.1-rc.8',astro:'7.5.3',library:'failed',stage:'library',code:'SPACE'}
 const preview=diagnosticText(info)
 const run=payload=>JSON.parse(execFileSync(process.execPath,['engine/run.mjs'],{cwd:join(import.meta.dirname,'..'),
  input:JSON.stringify({action:'diagnosticExport',root,payload:{dir,info,preview,...payload}})}))
 assert.equal(run({}).ok,false)
 assert.equal(run({preview:preview+'extra',confirmed:true}).ok,false)
 assert.deepEqual(fs.readdirSync(dir),[])
 const saved=run({confirmed:true})
 assert.ok(saved.ok)
 assert.equal(fs.readFileSync(join(saved.data,'诊断.txt'),'utf8'),preview)
 assert.equal(fs.existsSync(root),false)
 assert.notEqual(run({confirmed:true}).data,saved.data)
})
test('网址检查必须单独确认，不接受局域网、凭据、查询参数、非标准端口和异常 DNS 回包',async()=>{
 let count=0
 const url='https://notes.example.org/posts/dist/'
 const resolve=async()=>{count++;return [{address:'127.0.0.1',family:4}]}
 await assert.rejects(publishURLCheck({url},{resolve}),/确认/)
 for(const bad of ['http://site.test','https://me:m@example.org/','https://127.0.0.1','https://[::1]','https://local.lan','https://example.net/other-path','https://example.net:9443','https://example.org/?token=x']){
  await assert.rejects(publishURLCheck({url:bad,confirmed:true},{resolve}),/HTTPS/)
 }
 assert.equal(count,0)
 await assert.rejects(publishURLCheck({url,confirmed:true},{resolve}),/公开网址/)
 for(const ip of ['127.1.0.1','10.0.0.23','100.64.0.3','169.254.169.254','192.168.0.1','::1','::ffff:10.0.0.1','fe80::1','fc00::1','2001:db8::1'])assert.equal(isPublicIP(ip),false,ip)
})
test('单次检查使用已核准的地址，区分成功、重定向、撤下和不支持 HEAD，不跟随跳转',async()=>{
 const url='https://example.org/posts/dist/'
 for(const status of [200,302,404,405,410,503]){
  let calls=0
  const result=await publishURLCheck({url,confirmed:true},{resolve:async()=>[{address:'93.184.216.34',family:4}],
    head:async(u,address)=>{calls++;assert.equal(u.href,url);assert.equal(address,'93.184.216.34');return status}})
  assert.equal(calls,1)
  assert.equal(result.status,status)
  assert.equal(result.ok,status===200)
  assert.match(result.message,new RegExp(String(status)))
 }
})
