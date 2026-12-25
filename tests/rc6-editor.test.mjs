import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Editor} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import {history,closeHistory} from '@tiptap/pm/history'
import {MAX_POST_HTML,truncate} from '../engine/limits.mjs'
import {html} from '../engine/data.mjs'
import {normalizeLink} from '../engine/link.mjs'
import {inspect} from '../engine/studio.mjs'

const app=join(import.meta.dirname,'..')
const source=fs.readFileSync(join(app,'app-src.js'),'utf8')
function block(start,end) {
 const i=source.indexOf(start),j=source.indexOf(end,i)
 assert.ok(i>=0&&j>i,start)
 return source.slice(i,j)
}

test('拒绝相对链接伪装成的点号主机，预警旧文中的坏地址，保留站内根路径',()=>{
 for(const link of ['../posts/a/','./guide','../../about/','https://../posts/a/','https://./guide','%2e%2e/posts/a/']){
  assert.equal(normalizeLink(link),'')
  assert.doesNotMatch(html('<a href="'+link+'">跳转</a>'),/href=/)
 }
 const local='/posts/a/?mode=all#summary'
 assert.equal(normalizeLink(local),local)
 assert.equal(normalizeLink('site.test/a/'),'https://site.test/a/')
 const db={site:{url:'https://site.test'},posts:[{id:'article',status:'ready',slug:'story',title:'标题',
   html:'<p><a href="https://../posts/a/">旧文</a></p>'}]}
 assert.ok(inspect(db,app).notes.some(n=>n.issue.includes('链接格式')))
})

// Keep Tiptap's real document, transactions and history. Only the hit test,
// WebKit FileReader, focus and the native import are replaced.
function dropUI(){
 const ed=new Editor({element:null,extensions:[StarterKit,Image],content:{type:'doc',content:['第一段你好','第二段你好'].map(text=>({type:'paragraph',content:[{type:'text',text}]}))}})
 ed.view.updateState(ed.state.reconfigure({plugins:[history()]}))
 ed.commands.setTextSelection(ed.state.doc.content.size-1)
 ed.commands.insertContent({type:'text',text:'收尾'})
 const state=new Function('editor','closeHistory',`
  let version=0,skippedImages=0,imports=0
  const editorMedia=new Set(),messages=[],busy=(s,f)=>f(),error=e=>messages.push(e.message),toast=s=>messages.push(s)
  const call=async()=>'/media/scene'+(++imports)+'.webp'
  class FileReader {readAsDataURL(){this.result='data:image/png;base64,AA==';this.onload()}}
  `+block('function insertClipboard(', 'let avatar=')+`
  return {handle:({`+block('handleDrop(view,event,slice,moved){','}},\n  onDestroy()')+`}}).handleDrop,
    edit:()=>version++,leave:()=>editor=null,messages,count:()=>imports}`
 )({isDestroyed:false,chain(){const c=ed.chain();c.focus=()=>c;return c}},closeHistory)
 const event={clientX:52,clientY:430,dataTransfer:{files:Array.from({length:2},()=>({type:'image/png',size:10}))}}
 return {ed,state,event}
}
test('拖图使用实际落点，保留首段原选区和刚输入的文字，双图一起撤销和重做',async()=>{
 for(const selection of [{from:1,to:4},{from:1,to:10},1]){
  const {ed,state,event}=dropUI()
  ed.commands.setTextSelection(selection)
  const before=ed.getJSON(),pos=ed.state.doc.content.size-1
  let checked=false
  assert.equal(state.handle({posAtCoords(coords){
    assert.deepEqual(coords,{left:52,top:430});checked=true;return {pos}
  }},event,null,false),true)
  assert.ok(checked)
  ed.commands.setTextSelection(2)
  await new Promise(r=>setImmediate(r))
  assert.deepEqual(state.messages,[])
  const after=ed.getJSON()
  assert.deepEqual(after.content.slice(0,2),before.content)
  assert.deepEqual(after.content.slice(2).map(n=>n.attrs.src),['/media/scene1.webp','/media/scene2.webp'])
  assert.ok(ed.commands.undo())
  assert.deepEqual(ed.getJSON(),before)
  assert.ok(ed.commands.redo())
  assert.deepEqual(ed.getJSON(),after)
 }
})
test('拖图未命中正文、内部移动、导入中换文或改文都不覆写选区',async()=>{
 for(const op of ['miss','internal','leave','edit']){
  const {ed,state,event}=dropUI()
  ed.commands.setTextSelection({from:1,to:4})
  const before=ed.getJSON()
  assert.equal(state.handle({posAtCoords:()=>op==='miss'?null:{pos:5}},event,null,op==='internal'),op!=='internal')
  if(state[op])state[op]()
  await new Promise(r=>setImmediate(r))
  assert.deepEqual(ed.getJSON(),before)
  if(['miss','internal'].includes(op))assert.equal(state.count(),0)
  if(op==='edit')assert.match(state.messages[0],/文章已变化/)
 }
})

const createWriter=new Function('initial','call','truncate','MAX_POST_HTML',`
 let db=initial,current={...db.posts[0]},dirty=true,version=1,savePending=null,saveTimer,saveIssue=''
 let page='edit',workspaceID='main',moving=false,closing=false,composing=false,preparing=false,confirmResolve=null
 let settingDirty=false,connDirty=false,formPending=null,modal=null,accept=true
 const fields={postTitle:current.title,slug:current.slug,date:current.date}
 const window={},texts=[],val=k=>fields[k]||'',pick=id=>db.posts.find(p=>p.id===id)
 const $=s=>s==='.conflictReview'?modal:{value:val(s.slice(1))}
 const editor={view:{},getText:()=>'未保存的文字',getHTML:()=>'<p>未保存的文字</p>'}
 const toast=s=>texts.push(s),error=e=>texts.push(e.message),show=(t,b,f,c)=>{modal=c==='conflictReview'?{}:null;texts.push(t)}
 const sidebar=()=>{},updateEditStatus=()=>{},pauseEditing=()=>()=>{},busy=(s,f)=>f(),ask=async()=>accept
 const btn=()=>'',esc=s=>s,hint=()=>'',fmt=d=>d,readText=s=>s,uid=()=>'new-article',today=()=>'2026-02-02'
 const go=async(k,p)=>{await flush();page=k;current=p}
 `+block('function newPost(o)', 'const formats=')+block('function commitSlug()', 'let historySession=null;')+
 block('async function directory(', 'function reviewBackup(')+block('async function flush()', 'async function go(')+`
 return {savePost,toggleReady,resolveConflict,conflictCopy,reloadExported,flush,exit:window.flushBeforeClose,
  export:()=>directory('rescueDraft',{...formPost(),text:editor.getText()}),
  title:v=>fields.postTitle=v,accept:v=>accept=v,edit:()=>{version++;dirty=true},state:()=>({status:current?.status,id:current?.id,saveIssue,dirty,texts})}
`)
function writer(t,status='ready'){
 const workspace=fs.mkdtempDisposableSync(join(tmpdir(),'astrodesk-rc6-writer-'))
 t.after(()=>workspace.remove())
 const dir=workspace.path,root=join(dir,'main'),writes=[]
 function run(action,payload={}){
  const proc=spawnSync(process.execPath,[join(app,'engine/run.mjs')],{input:JSON.stringify({root,action,payload}),encoding:'utf8'})
  assert.equal(proc.status,0,proc.stderr)
  const reply=JSON.parse(proc.stdout);if(!reply.ok)throw Error(reply.error)
  return reply.data
 }
 const note={id:'original',slug:'original',html:'<p>原文</p>',title:'散步',date:'2026-01-01',status}
 const initial=run('savePost',{post:note,manual:true})
 let failure=''
 const call=async(action,payload={})=>{
  await new Promise(r=>setImmediate(r))
  if(action==='pickFolder')return dir
  if(failure===action)throw Error('模拟写盘失败')
  if(action==='savePost')writes.push(payload)
  return run(action,payload)
 }
 const ui=createWriter(initial,call,truncate,MAX_POST_HTML)
 function other(){const db=run('load');return run('saveSite',{site:{...db.site,title:'另一窗口的站点标题'},rev:db.rev})}
 return {ui,writes,run,other,dir,fail:action=>failure=action}
}
test('连续点击及自动保存并发，目标状态只提交一次，失败不翻转状态',async t=>{
 for(const start of ['ready','draft']){
  const {ui,run,writes,fail}=writer(t,start)
  fail('savePost');await assert.rejects(ui.toggleReady(),/模拟写盘失败/)
  assert.equal(ui.state().status,start);assert.ok(ui.state().dirty)
  fail('')
  const pending=ui.savePost(false)
  await Promise.all([pending,ui.toggleReady(),ui.toggleReady(),ui.toggleReady()])
  const target=start==='ready'?'draft':'ready'
  assert.deepEqual(writes.map(w=>w.post.status),[start,target])
  assert.equal(ui.state().status,target);assert.equal(ui.state().dirty,false)
  assert.equal(run('load').posts[0].status,target)
 }
})
test('不完整的草稿不能变成可发布，点击时未保存的文字仍安全写入',async t=>{
 const {ui,run}=writer(t,'draft')
 ui.title('')
 await ui.toggleReady()
 const draft=run('load').posts[0]
 assert.equal(draft.status,'draft')
 assert.equal(draft.html,'<p>未保存的文字</p>')
 assert.equal(ui.state().dirty,false)
 assert.match(ui.state().texts.at(-1),/已保存草稿/)
})
test('冲突副本按复核版本提交，两边都保留，副本始终是新草稿且可正常退出',async t=>{
 const {ui,run,other}=writer(t)
 other()
 await assert.rejects(ui.savePost(true),/另一个窗口/)
 assert.equal(ui.state().saveIssue,'保存冲突')
 assert.equal(await ui.exit(),false)
 await ui.resolveConflict()
 other()
 await assert.rejects(ui.conflictCopy(),/另一个窗口/)
 assert.ok(ui.state().dirty)
 await ui.resolveConflict()
 await ui.conflictCopy()
 const db=run('load')
 assert.equal(db.site.title,'另一窗口的站点标题')
 const old=db.posts.find(o=>o.id==='original'),copy=db.posts.find(o=>o.id===ui.state().id)
 assert.equal(old.status,'ready');assert.equal(old.html,'<p>原文</p>')
 assert.equal(copy.status,'draft');assert.equal(copy.html,'<p>未保存的文字</p>')
 assert.equal(copy.date,old.date);assert.notEqual(copy.slug,old.slug)
 assert.equal(await ui.exit(),true)
})
test('冲突稿导出失败、取消确认、继续输入均保留本地稿，核对新导出后才允许重新载入',async t=>{
 const {ui,run,other,dir,fail}=writer(t)
 const latest=other()
 await assert.rejects(ui.savePost(true),/另一个窗口/)
 fail('rescueDraft')
 await assert.rejects(ui.export(),/模拟写盘失败/)
 await assert.rejects(ui.reloadExported(),/重新导出/)
 fail('');await ui.export()
 const folder=fs.readdirSync(dir).find(n=>n.startsWith('星笺未保存稿-'))
 assert.equal(fs.readFileSync(join(dir,folder,'全文.txt'),'utf8'),'散步\n\n未保存的文字')
 ui.accept(false);await ui.reloadExported();assert.ok(ui.state().dirty)
 ui.accept(true);ui.edit();await assert.rejects(ui.reloadExported(),/重新导出/)
 await ui.export();await ui.reloadExported()
 assert.equal(ui.state().id,'original')
 assert.equal(run('load').rev,latest.rev)
 assert.equal(await ui.exit(),true)
})


function aiUI(){
 const setup=new Function('truncate',`
  const cfg={enabled:true,baseURL:'https://service.invalid/v1',model:'sample'}
  let aiSession,aiSuggestion,apiTemp,previousAI,dialog,version=1,page='edit',workspaceID='main'
  let moving=false,closing=false,composing=false,savePending=null,focused=''
  const current={id:'story',category:'诗歌'},editor={view:{},state:{selection:{from:1,to:1,empty:true},doc:{textBetween:()=>''}},getText:()=>'正文暂不发送'}
  const ic=()=>'',posts=()=>[current],pick=()=>current,esc=s=>s,btn=()=>'',hint=()=>'',toast=()=>{},ask=()=>true,changed=()=>version++,localAI=()=>true
  const fields={},req=[],saved=[]
  const field=(name,value='')=>fields[name]={value,checked:false,classList:{toggle(){}},setAttribute(k,v){this[k]=v},focus(){focused=name},nextElementSibling:{classList:{toggle(){}}}}
  for(const k of ['tags','category','summary','postTitle']){
    field(k);field('out-'+k);field('take-'+k)
  }
  field('postTitle','文章');field('tags','旧标签');field('suggestedTagHint')
  field('editorfoot').insertAdjacentHTML=()=>{}
  const area=(name,label,value)=>{field(name,value);return ''},check=(name,label,on)=>{field(name).checked=on;return ''}
  const show=t=>dialog=t,close=()=>{dialog=null;aiSession=aiSuggestion=null},busy=(s,f)=>f()
  const $=s=>s==='.modal'?dialog:s.startsWith('.aiModal ')?dialog==='AI 建议':fields[s.slice(1)]
  const val=k=>fields[k].value,html=()=>{}
  async function call(action,p={}){
   if(action==='aiLoad')return cfg
   if(action!=='aiGenerate')throw Error('unexpected action '+action)
   req.push(p)
   return {title:'标题',summary:'短文',category:'诗歌',tags:['读书'],model:cfg.model}
  }
  async function savePost(manual){
   if(!manual)return
   current.tags=val('tags').split(/[,，、]/);saved.push(current.tags)
  }
  `+block('function tagValues(', 'function countWords(')+block('function draftIdentity(', 'async function resolveConflict(')+
  block('async function assist(', 'async function extraAction(')+`
  return {assist,sendAI,applyAI,undoAI,fields,req,saved,cfg,change:()=>version++,get:()=>({dialog,focused})}`)
 return setup(truncate)
}
test('AI 返回核对页只恢复已审阅的范围与选项，不重发请求，不跨模型沿用',async()=>{
 const ui=aiUI()
 await ui.assist()
 assert.equal(ui.get().dialog,'核对本次 AI 请求')
 ui.fields.aiExcerpt.value='只发这四字'
 ui.fields.includeTitle.checked=true
 ui.fields.includeCats.checked=true
 await ui.sendAI()
 assert.equal(ui.get().dialog,'AI 建议')
 await ui.assist()
 assert.equal(ui.get().dialog,'核对本次 AI 请求')
 assert.equal(ui.req.length,1)
 assert.equal(ui.fields.aiExcerpt.value,'只发这四字')
 assert.ok(ui.fields.includeTitle.checked&&ui.fields.includeCats.checked)
 await ui.sendAI()
 ui.cfg.model='other-model'
 await ui.assist()
 assert.equal(ui.req.length,2)
 assert.equal(ui.fields.aiExcerpt.value,'正文暂不发送')
 assert.ok(!ui.fields.includeTitle.checked&&!ui.fields.includeCats.checked)
 await ui.sendAI()
 ui.change()
 await assert.rejects(ui.assist(),/重新选择/)
 assert.equal(ui.req.length,3)
})
test('AI 标签在保存前拒绝超限，支持完整表情、去重、回读与撤销',async()=>{
 const ui=aiUI()
 await ui.assist()
 await ui.sendAI()
 ui.fields['take-tags'].checked=true
 const input=ui.fields['out-tags']
 for(const text of ['甲'.repeat(45),Array.from({length:17},(_,i)=>'读书'+i).join(','),'，，']){
  input.value=text;input.oninput()
  await ui.applyAI()
  assert.equal(input['aria-invalid'],'true')
  assert.equal(ui.get().focused,'out-tags')
  assert.equal(ui.get().dialog,'AI 建议')
  assert.equal(ui.fields.tags.value,'旧标签')
  assert.deepEqual(ui.saved,[])
 }
 const tag='春'.repeat(35)+'🌱'
 input.value=tag+'， 文学,文学'
 await ui.applyAI()
 assert.equal(input['aria-invalid'],'false')
 assert.deepEqual(ui.saved,[[tag,'文学']])
 assert.equal(ui.fields.tags.value,tag+'，文学')
 await ui.undoAI()
 assert.equal(ui.fields.tags.value,'旧标签')
 assert.deepEqual(ui.saved.at(-1),['旧标签'])
})

