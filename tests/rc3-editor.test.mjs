// Exercise the same editor handlers that esbuild bundles into the WKWebView.
// Fake only the native reply timing and DOM. No user library or network.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {MAX_POST_HTML} from '../engine/limits.mjs'
import {inspect} from '../engine/studio.mjs'
import {seed,postInfo} from '../engine/data.mjs'
const base=join(import.meta.dirname,'..')
const source=fs.readFileSync(join(base,'app-src.js'),'utf8')
function block(a,b){
  const start=source.indexOf(a),end=source.indexOf(b,start)
  assert.ok(start>=0 && end>start)
  return source.slice(start,end)
}
function editorWithDelayedWrites(answers){
  const create=new Function('answers','MAX_POST_HTML',
    `let current={status:'draft',id:'draft-one'},content='甲',dirty=true,version=1,saveIssue='',saveTimer,savePending
     const shell={inert:false,contains:()=>false},document={activeElement:null},$=()=>shell,window={}
     let moving=false,closing=false,preparing=false,composing=false,confirmResolve=null
     let settingDirty=false,connDirty=false,formPending=null,db={rev:1},page='edit',editor={view:{composing:false}}
     const sidebar=()=>{},updateEditStatus=()=>{},error=()=>{},pick=()=>current
     let persisted='',attempts=0
     const formPost=()=>({...current,html:content})
     const call=async(action,{post})=>{
       const reply=answers[attempts++]
       await Promise.resolve()
       if(reply instanceof Error)throw reply
       persisted=post.html
       if(reply){content+=reply;dirty=true;version++}
       return {rev:db.rev+1}
     }
     `+block('function pauseEditing()', 'function toast(')+
     block('async function savePost(', 'async function toggleReady(')+
     block('async function flush()', 'async function go(')+
    `return {close:window.flushBeforeClose,flush,editor,shell,
       replace:v=>{content=v;version++;dirty=true},
       state:()=>({attempts,persisted,content,dirty})}`)
  return create(answers,MAX_POST_HTML)
}
test('退出时经过两次延迟写入后还有新文字，必须保存到最后一个版本',async()=>{
  const e=editorWithDelayedWrites(['乙','丙'])
  assert.equal(await e.close(),true)
  assert.deepEqual(e.state(),{attempts:3,persisted:'甲乙丙',content:'甲乙丙',dirty:false})
  assert.ok(e.shell.inert)
})
test('输入法尚未确认、磁盘保存失败均阻止退出，保留可编辑原文并允许重试',async()=>{
  const e=editorWithDelayedWrites([new Error('模拟磁盘错误')])
  e.editor.view.composing=true
  assert.equal(await e.close(),false)
  assert.equal(e.state().attempts,0)
  e.editor.view.composing=false
  assert.equal(await e.close(),false)
  assert.ok(e.state().dirty&&!e.shell.inert)
  e.replace('重试后的内容')
  await e.flush()
  assert.equal(e.state().persisted,'重试后的内容')
})
test('超限草稿可另存为完整文本和排版 JSON，不破坏原件',async t=>{
  const e=editorWithDelayedWrites([])
  const text='a'.repeat(MAX_POST_HTML)+'最后一段🌱'
  const html='<p>'+text+'</p>'
  e.replace(html)
  assert.equal(await e.close(),false)
  assert.ok(!e.shell.inert&&e.state().dirty)
  assert.equal(e.state().attempts,0)
  const dir=fs.mkdtempSync(join(tmpdir(),'astrodesk-draft-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const root=join(dir,'main')
  const result=spawnSync(process.execPath,[join(base,'engine/run.mjs')],{
    input:JSON.stringify({root,action:'rescueDraft',payload:{title:'长文',html,text,dir}}),encoding:'utf8'
  })
  const reply=JSON.parse(result.stdout)
  assert.ok(reply.ok,reply.error)
  assert.equal(fs.readFileSync(join(reply.data,'全文.txt'),'utf8'),'长文\n\n'+text)
  assert.equal(JSON.parse(fs.readFileSync(join(reply.data,'未保存稿.json'),'utf8')).html,html)
})
test('发布检查能识别根路径文章链接，预警站内缺失文章',()=>{
  const db=seed()
  db.posts=[postInfo({title:'首篇',slug:'one',html:'<a href="/posts/one/?x=1#abc">本文</a><a href="/posts/other/">失效</a>',status:'ready'})]
  const result=inspect(db,base)
  assert.equal(result.links,2)
  const problems=result.notes.filter(n=>n.issue.includes('链接'))
  assert.equal(problems.length,1)
  assert.match(problems[0].detail,/other/)
})

test('撤下最后一篇文章，任一步取消都不执行远端操作',async()=>{
  const create=new Function('confirm','actions',
    "const page='publish',moving=false,closing=false,preparing=false,confirmResolve=null,connDirty=false;"+
    "const db={rev:4,connections:{cf:{project:'example',accountId:'demo'}},site:{title:'test'}},connTab='cf',ephemeral={cf:'fake'},ops={cfDeploy:'发布'};"+
    "const service=()=>'cf',saveConn=async()=>{},ready=()=>[],uploadNote=()=>'',ask=confirm;"+
    "const call=async a=>{actions.push(a);return {target:'example.pages.dev',removed:['one'],token:'plan'}};"+
    "const busy=()=>{throw Error('unexpected remote operation')};"+
    block('async function remote(', 'async function directory(')+
    "return ()=>remote('cfDeploy',true)")
  for(const step of [1,2]){
    const actions=[],dialogs=[]
    const run=create((title,message)=>{dialogs.push([title,message]);return dialogs.length<step},actions)
    await run()
    assert.deepEqual(actions,['withdrawPlan'])
    assert.equal(dialogs.length,step)
    assert.match(dialogs[0][1],/example\.pages\.dev/)
    assert.match(dialogs[0][1],/\/posts\/one\//)
    if(step===2)assert.match(dialogs[1][1],/不再显示文章/)
  }
})

test('混合发布时先显示旧文章下线提醒，取消后不发布新文章',async()=>{
  for(const channel of ['ghPush','cfDeploy']){
    const calls=[],questions=[]
    const create=new Function('call','ask',
      "const page='publish',moving=false,closing=false,preparing=false,confirmResolve=null,connDirty=false;"+
      "const db={rev:4,connections:{cf:{project:'example',accountId:'demo'},gh:{owner:'demo',repo:'example'}},site:{title:'test'}},connTab='"+channel.slice(0,2)+"',ephemeral={gh:'fake',cf:'fake'};"+
      "const service=()=>connTab,saveConn=async()=>{},ready=()=>[{}];"+
      block('async function remote(', 'async function directory(')+
      "return remote")
    const run=create((method,p)=>{calls.push({method,p});return {removed:['old-story'],target:'example',token:'ok'}},
      (title,text)=>{questions.push(text);return false})
    await run(channel)
    assert.deepEqual(calls,[{method:'withdrawPlan',p:{channel,rev:4,ifNeeded:true}}])
    assert.equal(questions.length,1)
    assert.match(questions[0],/\/posts\/old-story\//)
    assert.match(questions[0],/其余 1 篇/)
  }
})
