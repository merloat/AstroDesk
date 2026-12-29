import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import domino from '@mixmark-io/domino'
import {Editor} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import {createSatteriMarkdownProcessor} from '@astrojs/markdown-satteri'
import {normalizeStoredLink,normalizeLink} from '../engine/link.mjs'
import {trackPastedItems} from '../engine/paste.mjs'
import {html} from '../engine/data.mjs'
import {readingStats} from '../site/src/reading.mjs'

const app=join(import.meta.dirname,'..'),source=fs.readFileSync(join(app,'app-src.js'),'utf8')
function block(a,b){
 const i=source.indexOf(a),j=source.indexOf(b,i)
 assert.ok(i>=0&&j>i,a)
 return source.slice(i,j)
}
function scratch(t){
 const temp=fs.mkdtempDisposableSync(join(tmpdir(),'astrodesk-editor-'))
 t.after(()=>temp.remove())
 const dir=temp.path,root=join(dir,'main')
 function run(action,payload={}){
  const out=spawnSync(process.execPath,[join(app,'engine/run.mjs')],{encoding:'utf8',input:JSON.stringify({action,root,payload})})
  assert.equal(out.status,0,out.stderr)
  const r=JSON.parse(out.stdout)
  if(!r.ok)throw Error(r.error)
  return r.data
 }
 return {dir,run}
}
const article={id:'test-article',title:'原文',slug:'journey',status:'ready'}
test('五种粘贴链接与图片在编辑、存盘、回读、预检间一致，文档名不转成域名',t=>{
 const {run}=scratch(t)
 const clipboard='<p>正文 <a href="#summary">摘要</a> · <a href="../posts/travel/">游记</a> · <a href="tel:+86 123">电话</a> · <a href="/about/">关于</a> · <a href="guide.md">手册</a></p>'
 const window=domino.createWindow('<html><body></body></html>')
 window.DOMParser=class {parseFromString(text){return domino.createDocument(text)}}
 const document=window.document
 for(const [key,value] of Object.entries({window,document})){
  const old=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{value,configurable:true})
  t.after(()=>old?Object.defineProperty(globalThis,key,old):Reflect.deleteProperty(globalThis,key))
 }
 const transform=new Function('document','normalizeStoredLink',
  block('function clipboardImage(','function reviewPaste(')+'return clipboardHTML')(document,normalizeStoredLink)
 const link=new Function('normalizeStoredLink',
  block('const link={openOnClick:','editor=new Editor(')+'return link')(normalizeStoredLink)
 const parse=content=>new Editor({element:null,extensions:[StarterKit.configure({link})],content})
 const result=transform(clipboard,new Set())
 assert.equal(result.total,5)
 assert.equal(result.issues,2)
 assert.deepEqual(result.rows.filter(r=>r.check).map(r=>r.address),['../posts/travel/','guide.md'])
 assert.equal(normalizeLink('guide.md'),'https://guide.md/')
 assert.equal(normalizeStoredLink('guide.md'),'')
 assert.equal(link.shouldAutoLink('guide.md'),false)
 const original=parse(result.content),before=original.getHTML()
 assert.doesNotMatch(before,/guide\.md|travel/)
 assert.match(before,/手册/)
 const saved=run('savePost',{post:{...article,html:before}}).posts[0]
 assert.equal(html(parse(saved.html).getHTML()),html(before))
 assert.equal(html(parse(run('load').posts[0].html).getHTML()),html(before))
 const inspection=run('preflight')
 assert.equal(inspection.links,3)
 assert.ok(!inspection.notes.some(n=>n.issue.includes('格式异常')))
 assert.equal(html(clipboard).includes('https://guide.md'),false)
 const pics=transform('<img src="/media/scene1.webp" srcset="https://example.invalid/r.png"><img src="https://example.invalid/a.jpg">',new Set(['/media/scene1.webp']))
 assert.equal(pics.skipped,1)
 assert.doesNotMatch(pics.content,/example\.invalid/)
 const editor=parse('<p>手册</p>')
 const tr=editor.state.tr.insert(0,editor.schema.nodeFromJSON(original.getJSON()).content).setMeta('uiEvent','paste')
 const review={pending:true,rows:result.rows}
 trackPastedItems(review,tr)
 const guide=review.rows.at(-1),{from,to}=guide.range
 assert.equal(tr.doc.textBetween(from,to),'手册')
 assert.ok(from<tr.doc.content.size-4)
 const next=editor.state.apply(tr).tr.insertText('增加',1)
 trackPastedItems(review,next)
 assert.equal(guide.range.from,from+2)
 const state=editor.state.apply(tr).apply(next)
 const replace=state.tr.addMark(guide.range.from,guide.range.to,state.schema.marks.link.create({href:'/posts/journey/'}))
 trackPastedItems(review,replace)
 assert.equal(guide.href,'/posts/journey/')
 assert.equal(guide.check,false)
 const erase=state.apply(replace).tr.delete(guide.range.from,guide.range.to)
 trackPastedItems(review,erase)
 assert.equal(guide.range,null)
})

test('电话与锚点格式限制明确，外部地址必须显式声明协议',()=>{
 for(const bad of ['tel:','tel:*123#','tel:123;other=22','tel:23/99','tel:123?x','//x.invalid','file:///book.md','note.md','../folder/','#']){
  assert.equal(normalizeStoredLink(bad),'')
  assert.equal(html('<a href="'+bad+'"><strong>内容</strong></a>'),'<strong>内容</strong>')
 }
 for(const [link,canonical] of [['tel:+1 (206) 123-4567','tel:+12061234567'],['#summary','#summary'],['#正文','#%E6%AD%A3%E6%96%87'],['/posts/t/','/posts/t/']]){
  assert.equal(normalizeStoredLink(link),canonical)
  const saved=html('<a href="'+link+'">内容</a>')
  assert.ok(saved.includes('href="'+canonical+'"'))
  assert.equal(saved,html(saved))
 }
})

test('逐个优化好坏交替的图片，充实素材库后刷新、统计去重且只重试失败项',async t=>{
 const {run,dir}=scratch(t)
 const good=join(app,'ui/art/icon.png'),bad=join(dir,'不完整.png'),another=join(app,'ui/art/scene2.webp')
 fs.writeFileSync(bad,'broken',{flag:'wx'})
 const calls=[],updates=[],alerts=[]
 const host={insertAdjacentHTML(position,markup){this.markup=markup}}
 const ui=new Function('call','mediaList','host','toast',
  "const workspaceID='main',mediaFor='',$=()=>host,esc=s=>s,btn=k=>k,busy=(msg,f)=>f();"+
  block('const mediaRetries=', 'let editorMedia,')+'return importImages')(
   async(action,p)=>{
    if(action==='pickImages')return [good,bad,another,good]
    if(action==='importImage')calls.push(p.path)
    return run(action,p)
   },where=>updates.push(where),host,msg=>alerts.push(msg))
 const initial=run('listMedia').length
 await ui()
 assert.equal(run('listMedia').length,initial+2)
 assert.deepEqual(calls,[good,bad,another,good])
 assert.deepEqual(updates,['#mediaList'])
 assert.match(alerts[0],/新增 2.*已存在 1.*失败 1.*未处理 0/)
 assert.match(host.markup,/不完整\.png/)
 assert.match(host.markup,/retryImages/)
 await ui(true)
 assert.deepEqual(calls,[good,bad,another,good,bad])
 assert.deepEqual(updates,['#mediaList','#mediaList'])
 assert.equal(fs.readFileSync(bad,'utf8'),'broken')
})

test('将导出的 Markdown 交给 Astro 重渲染，技术示例、中文粗体、链接、代码和图片均保真',async t=>{
 const {run,dir}=scratch(t)
 const body='<p>示例 &lt;br&gt;、&lt;!--说明文字--&gt;、&amp;copy; 和 &lt;em&gt;文字&lt;/em&gt;</p>'+
  '<p>第一<strong>（重点）</strong>第二</p><p><a href="/about/">关于</a></p>'+
  '<pre><code>&lt;br&gt;&amp;copy;</code></pre><img src="/media/scene1.webp" alt="山水">'
 run('savePost',{post:{...article,html:body}})
 const markdown=fs.readFileSync(run('markdown',{id:article.id,dir}),'utf8').split('\n---\n')[1]
 const processor=await createSatteriMarkdownProcessor({syntaxHighlight:false})
 const {code,metadata}=await processor.render(markdown)
 const doc=domino.createDocument(code)
 assert.equal(doc.querySelector('p').textContent,'示例 <br>、<!--说明文字-->、&copy; 和 <em>文字</em>')
 assert.equal(doc.querySelector('strong').textContent,'（重点）')
 assert.equal(doc.querySelector('a').getAttribute('href'),'/about/')
 assert.equal(doc.querySelector('code').textContent.trim(),'<br>&copy;')
 assert.deepEqual(metadata.localImagePaths,['./media/scene1.webp'])
 assert.match(doc.querySelector('img').outerHTML,/山水/)
})

test('编辑器、网站在混排、英文、纯中文和表情序列上共用阅读计时',()=>{
 const lib=fs.readFileSync(join(app,'site/src/lib.js'),'utf8')
 const site=new Function('articles','readingStats',
  lib.slice(lib.indexOf('export function text('),lib.indexOf('export function dateLabel')).replace('export ','')+
  lib.slice(lib.indexOf('export const posts')).replace('export const posts =','return '))
 const count=new Function('editor','html','readingStats',block('function countWords()','let previousCover')+'countWords()')
 for(const [text,minutes] of [['今天写 Astro '.repeat(200),2],['Cloudflare Pages '.repeat(200),1],['今天天气好'.repeat(200),3],['👩‍💻🇨🇳👍🏾'.repeat(134),2]]){
  let label
  count({getText:()=>text},(_,v)=>{label=v},readingStats)
  assert.ok(label.includes('约 '+minutes+' 分钟'))
  assert.equal(site([{html:'<p>'+text+'</p>'}],readingStats)[0].minutes,minutes)
 }
})

// Reproduce the native bridge race without a paid provider or a real IME.
// A controlled timer is used so the test cannot accidentally pass on a
// slow machine before an autosave has had the chance to fire.
function writer(){
 const setup=new Function(
  "let db={rev:1},current={id:'story',status:'ready'},dirty=false,version=0,savePending=null,saveTimer,saveIssue='',"+
  "moving=false,closing=false,composing=false,workspaceID='main',page='edit',previousAI=null,aiSuggestion,body='正文',timer,hold,answer=true;"+
  "const events={},document={addEventListener:(name,listener)=>events[name]=listener},writes=[],questions=[],MAX_POST_HTML=100000;"+
  "const setTimeout=f=>(timer=f),clearTimeout=()=>timer=null,error=e=>{throw e},toast=()=>{},btn=()=>'',sidebar=()=>{},updateEditStatus=()=>{};"+
  "const editor={view:{composing:false},getText:()=>body},close=()=>aiSuggestion=null,commitSlug=()=>{},pick=()=>current;"+
  "const fields={postTitle:{value:'原标题'},summary:{value:'原摘要'},'take-summary':{checked:true},'out-summary':{value:'AI 摘要'},editorfoot:{insertAdjacentHTML(){}}};"+
  "const $=key=>key==='.aiUndo'?null:fields[key.slice(1)]||{},val=key=>fields[key]?.value||'',suggestedTagHint=()=>({invalid:false,tags:[]});"+
  "const ask=async(t,s)=>{questions.push(s);return answer};"+
  "const formPost=()=>({...current,html:body,title:val('postTitle'),summary:val('summary')});"+
  "const call=async(action,p)=>{writes.push(p.post);if(hold)await hold.promise;current=p.post;return {rev:db.rev+1}};"+
  block("document.addEventListener('compositionstart'",'function pauseEditing(')+
  block('function changed()', 'function slugHint(')+block('async function savePost(', 'async function toggleReady(')+
  block('function draftIdentity()', 'async function resolveConflict(')+
  block('const aiNames=', 'function suggestions(')+block('async function applyAI()', 'async function extraAction(')+
  "return {writes,questions,fields,events,editor,undoAI,savePost,fire:()=>timer?.(),body:v=>{body=v;changed()},title:v=>{fields.postTitle.value=v;changed()},"+
  "apply:()=>{aiSuggestion=draftIdentity();return applyAI()},hold:()=>hold=Promise.withResolvers(),site:v=>workspaceID=v,answer:v=>answer=v};")
 return setup()
}
test('组字期间延迟自动保存，拒绝手动提交且待写入队列不会读到暂存拼音',async()=>{
 const ui=writer(),hold=ui.hold()
 ui.body('先前修改')
 const first=ui.savePost(),queued=ui.savePost()
 ui.events.compositionstart()
 ui.title('zhong')
 await ui.fire()
 await assert.rejects(ui.savePost(true),/输入法/)
 hold.resolve()
 await Promise.all([first,queued])
 assert.deepEqual(ui.writes.map(p=>p.title),['原标题'])
 ui.title('中文')
 ui.events.compositionend()
 await ui.fire()
 assert.deepEqual(ui.writes.map(p=>p.title),['原标题','中文'])
 ui.editor.view.composing=true
 ui.body('jin')
 await ui.fire()
 assert.equal(ui.writes.length,2)
 ui.editor.view.composing=false
 ui.body('今天')
 await ui.fire()
 assert.equal(ui.writes.at(-1).html,'今天')
})
test('保存 AI 摘要时继续输入正文，撤销只还原摘要；切站或新改动后不得直接覆盖',async()=>{
 const ui=writer(),hold=ui.hold()
 const applying=ui.apply()
 await Promise.resolve()
 assert.equal(ui.writes[0].summary,'AI 摘要')
 ui.body('写作没有中断')
 hold.resolve()
 await applying
 await ui.fire()
 await ui.undoAI()
 assert.equal(ui.writes.at(-1).summary,'原摘要')
 assert.equal(ui.writes.at(-1).html,'写作没有中断')
 await ui.apply()
 ui.fields.summary.value='重新写的摘要'
 ui.answer(false)
 await ui.undoAI()
 assert.match(ui.questions.at(-1),/重新写的摘要.*原摘要/s)
 assert.equal(ui.fields.summary.value,'重新写的摘要')
 ui.site('other')
 ui.answer(true)
 await ui.undoAI()
 assert.equal(ui.fields.summary.value,'重新写的摘要')
})
