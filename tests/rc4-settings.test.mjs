// Exercise the actual WKWebView save handlers with a delayed, local-only bridge.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../app-src.js',import.meta.url),'utf8')
function block(from,to){
 const start=source.indexOf(from),end=source.indexOf(to,start)
 assert.ok(start>=0&&end>start)
 return source.slice(start,end)
}
const makeForm=new Function('page','onReply',`
 let db={rev:1,site:{title:'原站'},connections:{cf:{accountId:'account',project:'first',zoneId:'keep'}}}
 let composing=false,settingDirty=false,connDirty=false,connTab='cf',moving=false,closing=false,preparing=false,confirmResolve=null
 const fields={siteTitle:'甲乙',url:'blog.example.org',email:'',project:'first',token:'test-only'}
 const appearance={theme:'ink'},avatar='',ephemeral={},dialogs=[],calls=[]
 const controls={email:{validity:{valid:true}},showTags:{checked:true},showDate:{checked:true}}
 const $=s=>controls[s.slice(1)]??Object.hasOwn(fields,s.slice(1)),val=k=>fields[k]||''
 const sidebar=()=>{},service=()=>connTab,ready=()=>[{}],ops={cfDeploy:'发布'},uploadNote=()=>''
 const ask=async(title,message)=>{dialogs.push(message);return false}
 const edit=(k,v)=>{fields[k]=v;if(page==='publish')connDirty=true;else settingDirty=true}
 const call=async(method,payload)=>{
   calls.push({method,payload})
   if(calls.length>10)throw Error('Unbounded writes')
   await Promise.resolve()
   onReply({method,count:calls.length,edit,controls,appearance,changeTab:()=>{connTab='gh'},
     changeCredential:()=>{ephemeral.cf='changed'}})
   if(method==='withdrawPlan')return null
   if(method==='preflight')return {blocked:false,notes:[]}
   if(method==='saveSite')return {...db,rev:db.rev+1,site:{...payload.site,url:'https://blog.example.org'}}
   if(method==='saveConnections')return {...db,rev:db.rev+1,connections:payload.connections}
   throw Error('Unexpected operation: '+method)
 }
`+block('let formPending=', 'function oldThemes(')+
   block('async function saveConn()', 'function uploadNote(')+
   block('async function remote(', 'async function directory(')+
   block('async function flush()', 'window.flushBeforeClose=')+
  `return {saveSettings,saveConn,flush,remote,edit,calls,dialogs,
    state:()=>({db,settingDirty,connDirty,pending:!!formPending})}`)

test('手动保存与离开页面共用队列，回包期间的修改以新版本号补存',async()=>{
 const form=makeForm('settings',({edit,count})=>{if(count===1)edit('siteTitle','甲乙丙')})
 await Promise.all([form.saveSettings(),form.saveSettings(),form.flush()])
 assert.deepEqual(form.calls.map(c=>[c.payload.rev,c.payload.site.title]),[[1,'甲乙'],[2,'甲乙丙']])
 assert.equal(form.state().db.site.title,'甲乙丙')
 assert.equal(form.state().db.site.url,'https://blog.example.org')
 assert.equal(form.state().settingDirty,false)
 assert.equal(form.state().pending,false)
})

test('主题卡片和日期开关在请求期间发生变化时仍保存最新组合',async()=>{
 const form=makeForm('themes',({appearance,controls,count})=>{
  if(count===1){appearance.theme='wheat';controls.showDate.checked=false}
 })
 await form.saveSettings()
 assert.equal(form.calls.length,2)
 assert.equal(form.state().db.site.theme,'wheat')
 assert.equal(form.state().db.site.showDate,false)
})

test('补存遇到错误时保留未保存标记，重试使用上次成功的版本号',async()=>{
 const form=makeForm('publish',({edit,count})=>{
  if(count===1)edit('project','second')
  if(count===2)throw Error('写入失败')
 })
 await assert.rejects(form.saveConn(),/写入失败/)
 assert.equal(form.state().pending,false)
 assert.equal(form.state().connDirty,true)
 await form.flush()
 assert.deepEqual(form.calls.map(c=>c.payload.rev),[1,2,2])
 assert.equal(form.state().db.connections.cf.project,'second')
 assert.equal(form.state().connDirty,false)
})

test('发布确认展示最后保存的目标，未显示的连接字段保留，临时令牌不会写入设置',async()=>{
 const form=makeForm('publish',({edit,count})=>{if(count===1)edit('project','second')})
 await form.remote('cfDeploy')
 assert.deepEqual(form.calls.map(c=>c.method),['saveConnections','saveConnections','withdrawPlan','preflight'])
 assert.equal(form.calls[2].payload.rev,3)
 assert.equal(form.state().db.connections.cf.zoneId,'keep')
 assert.ok(!JSON.stringify(form.calls).includes('test-only'))
 assert.equal(form.dialogs.length,1)
 assert.match(form.dialogs[0],/second/)
 assert.doesNotMatch(form.dialogs[0],/first/)
})

test('发布核对过程中若切换渠道、编辑项目或切换临时令牌，停止旧目标操作',async()=>{
 for(const mutate of [o=>o.changeTab(),o=>o.edit('project','another'),o=>o.changeCredential()]){
  for(const phase of ['withdrawPlan','preflight']){
   const form=makeForm('publish',o=>{if(o.method===phase)mutate(o)})
   await assert.rejects(form.remote('cfDeploy'),/重新核对目标/)
   assert.equal(form.dialogs.length,0)
   assert.equal(form.calls.at(-1).method,phase)
  }
 }
})
