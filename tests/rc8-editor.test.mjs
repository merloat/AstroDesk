import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import domino from '@mixmark-io/domino'
import {Editor} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import {history,closeHistory} from '@tiptap/pm/history'
import {createSatteriMarkdownProcessor} from '@astrojs/markdown-satteri'
import {normalizeLink,normalizeStoredLink} from '../engine/link.mjs'
import {HeadingAnchor,headingChoices,preparePastedHeadings,reviewAnchors} from '../engine/paste.mjs'
import {fragmentId,isPageAnchor} from '../engine/anchors.mjs'
import {html,seed,postInfo} from '../engine/data.mjs'
import {inspect} from '../engine/studio.mjs'
import {readingStats} from '../site/src/reading.mjs'
import {text as readText,autoSummary} from '../site/src/article-text.mjs'
import {truncate} from '../engine/limits.mjs'

const app=join(import.meta.dirname,'..')
const source=fs.readFileSync(join(app,'app-src.js'),'utf8')
function block(a,b){
 const i=source.indexOf(a),j=source.indexOf(b,i)
 assert.ok(i>=0&&j>i,a)
 return source.slice(i,j)
}
function scratch(t){
 const temp=fs.mkdtempDisposableSync(join(tmpdir(),'astrodesk-editor8-'))
 t.after(()=>temp.remove())
 const dir=temp.path,root=join(dir,'main')
 function run(action,payload={}){
  const out=spawnSync(process.execPath,[join(app,'engine/run.mjs')],{
   encoding:'utf8',input:JSON.stringify({action,root,payload}),
   env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1'}
  })
  assert.equal(out.status,0,out.stderr)
  const r=JSON.parse(out.stdout)
  if(!r.ok)throw Error(r.error)
  return r.data
 }
 return {dir,run}
}
const article={id:'rc8-article',title:'文章',slug:'spring',status:'ready'}
function documentFor(t){
 const window=domino.createWindow('<html><body></body></html>')
 window.DOMParser=class{parseFromString(text){return domino.createDocument(text)}}
 for(const [key,value] of Object.entries({window,document:window.document})){
  const old=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{value,configurable:true})
  t.after(()=>old?Object.defineProperty(globalThis,key,old):Reflect.deleteProperty(globalThis,key))
 }
 return window.document
}
const link=new Function('normalizeStoredLink',block('const link={openOnClick:','editor=new Editor(')+'return link')(normalizeStoredLink)
const parse=content=>new Editor({element:null,extensions:[StarterKit.configure({heading:{levels:[1,2,3,4]},link}),Image,HeadingAnchor],content})
function writing(ed){
 ed.view.updateState(ed.state.reconfigure({plugins:[history()]}))
 return {get view(){return ed.view},get commands(){return ed.commands},get state(){return ed.state},
  chain(){const chain=ed.chain();chain.focus=()=>chain;return chain}}
}

// Keep the actual Tiptap document and history, varying only the delay before
// the host receives a local image and returns its media path.
function pasteImage(){
 const ed=parse({type:'doc',content:['原有第一段','第二段'].map(text=>({type:'paragraph',content:[{type:'text',text}]}))})
 const editor=writing(ed),hold=Promise.withResolvers()
 ed.commands.setTextSelection(ed.state.doc.content.size-1)
 const original=ed.getJSON()
 ed.commands.insertContent({type:'text',text:'刚写的一句'})
 const api=new Function('editor','ed','closeHistory','hold',
  'let version=0;const editorMedia=new Set(),busy=(s,f)=>f(),reviewPaste=()=>{},call=()=>hold.promise;'+
  'ed.on("update",()=>version++);class FileReader{readAsDataURL(){this.result="data:image/png;base64,AA==";this.onload()}}'+
  block('async function addFiles(', 'let avatar=')+'return {addFiles,editorMedia}')(
   editor,ed,closeHistory,hold)
 const paste=()=>api.addFiles([{type:'image/png',name:'风景.png',size:10}])
 return {ed,paste,original,finish:()=>hold.resolve('/media/scene1.webp'),media:api.editorMedia}
}
test('图片导入期间全选、仅移动光标或继续输入都保留正文，图片只进入素材库',async()=>{
 for(const op of ['selectAll','move','type']){
  const {ed,paste,finish,media}=pasteImage()
  const importing=paste()
  await Promise.resolve()
  if(op==='selectAll')ed.commands.selectAll()
  if(op==='move')ed.commands.setTextSelection(2)
  if(op==='type')ed.commands.insertContent({type:'text',text:'还在写'})
  const after=ed.getJSON()
  finish()
  await assert.rejects(importing,/已放入素材库.*重新选择/)
  assert.deepEqual(ed.getJSON(),after)
  assert.ok(media.has('/media/scene1.webp'))
 }
})
test('紧接输入粘图，一次撤销只撤图片，二次才撤上条输入，重做恢复二者',async()=>{
 const {ed,paste,finish,original}=pasteImage()
 const before=ed.getJSON(),pending=paste()
 finish()
 await pending
 const after=ed.getJSON()
 assert.equal(after.content.filter(n=>n.type==='image').length,1)
 assert.ok(ed.commands.undo())
 assert.deepEqual(ed.getJSON(),before)
 assert.ok(ed.commands.undo())
 assert.deepEqual(ed.getJSON(),original)
 assert.ok(ed.commands.redo()&&ed.commands.redo())
 assert.deepEqual(ed.getJSON(),after)
})

test('页内链接经粘贴、编辑、保存、重开和实际 Astro 构建，均能找到唯一标题',t=>{
 const {dir,run}=scratch(t)
 const document=documentFor(t)
 const paste=new Function('document','normalizeStoredLink','preparePastedHeadings',
  block('function clipboardImage(','function reviewPaste(')+'return clipboardHTML')(
   document,normalizeStoredLink,preparePastedHeadings)
 const old='<h2 id="duplicate">原段落</h2>'
 const incoming='<p><a href="#intro">查看简介</a> <a href="#%E5%B0%8F%E7%BB%93">跳转</a>'+
  ' <a href="#duplicate">同名</a> <a href="#top">跳转到标题</a></p>'+
  '<h2 id="intro">简介</h2><h3 id="小结">小结</h3><h4 id="duplicate">新段落</h4><h2 id="duplicate">重名标题</h2>'
 const result=paste(incoming,new Set(),parse(old).state.doc)
 const ed=parse(old+result.content)
 assert.match(ed.getHTML(),/data-astrodesk-anchor="intro"/)
 assert.doesNotMatch(ed.getHTML(),/<h2 id=/)
 reviewAnchors(result,ed.state.doc)
 assert.ok(result.rows.every(row=>!row.check&&row.status==='已找到页内目标'))
 const renamed=result.rows[2].href
 assert.notEqual(renamed,'#duplicate')
 run('savePost',{post:{...article,html:ed.getHTML()}})
 const saved=run('load').posts.find(o=>o.id===article.id)
 assert.match(saved.html,/<h2 id="intro">简介/)
 assert.equal(html(parse(saved.html).getHTML()),saved.html)
 assert.equal(run('preflight').notes.filter(n=>n.issue.includes('页内')).length,0)
 const file=join(run('export',{dir}),'dist/posts/spring/index.html')
 const web=domino.createDocument(fs.readFileSync(file,'utf8'))
 const ids=Array.from(web.querySelectorAll('[id]'),el=>el.id)
 assert.equal(new Set(ids).size,ids.length)
 for(const el of web.querySelectorAll('.prose a')){
  assert.ok(web.getElementById(fragmentId(el.getAttribute('href'))))
 }
 assert.equal(web.getElementById(fragmentId(renamed)).textContent,'新段落')
 assert.equal(web.getElementById('小结').tagName,'H3')
})

test('禁止危险或重复标识，缺少页内目标时粘贴结果及预检精确指出',t=>{
 documentFor(t)
 const safe=html('<h2 id="top">标题</h2><h2 id="a b">空格</h2><h2 id="ok">甲</h2><h2 id="ok">乙</h2><p id="other">丙</p>')
 assert.equal(safe,'<h2>标题</h2><h2>空格</h2><h2 id="ok">甲</h2><h2>乙</h2><p>丙</p>')
 const body=safe+'<p><a href="#missing">无效</a><a href="#ok">有效</a><a href="#content">正文</a>'+
  '<a href="/posts/spring/#ok">同站</a><a href="/posts/spring/#bad">缺失</a></p>'
 const result={rows:[{href:'#missing'},{href:'#ok'},{href:'#content'}]}
 reviewAnchors(result,parse(body).state.doc)
 assert.deepEqual(result.rows.map(r=>r.check),[true,false,false])
 const db=seed()
 db.posts=[postInfo({...article,html:body})]
 const hints=inspect(db,app).notes.filter(n=>n.issue.includes('页内'))
 assert.equal(hints.length,2)
 assert.ok(hints[0].detail.includes('#missing')&&hints[1].detail.includes('#bad'))
})

test('选择本篇标题补链接，确认后才分配标识，链接和新目标可一起撤销',async t=>{
 documentFor(t)
 const ed=parse('<p>点击</p><h2>文章标题</h2>'),editor=writing(ed)
 ed.commands.setTextSelection({from:1,to:3})
 const before=ed.getHTML()
 const [choice]=headingChoices(ed.state.doc)
 assert.equal(choice.title,'文章标题')
 assert.equal(ed.getHTML(),before)
 const apply=new Function('editor','headingChoices','fragmentId','isPageAnchor','normalizeLink','normalizeStoredLink',
  'return async (target,choice)=>{const val=k=>k==="linkPost"?choice:target,$=()=>({value:"点击",defaultValue:"点击"}),close=()=>{};switch("applyLink"){'+
  block("case 'applyLink':","case 'panel':")+'}}')(editor,headingChoices,fragmentId,isPageAnchor,normalizeLink,normalizeStoredLink)
 await assert.rejects(apply('#missing',''),/没有找到/)
 await apply(choice.href,choice.href)
 assert.ok(html(ed.getHTML()).includes('id="'+fragmentId(choice.href)+'"'))
 assert.ok(html(ed.getHTML()).includes('href="'+choice.href+'"'))
 assert.ok(ed.commands.undo())
 assert.equal(ed.getHTML(),before)
})

test('单篇 Markdown 经 Astro 重渲染，中文斜体、字面波浪线、真实删除线、代码与锚点均保真',async t=>{
 const {dir,run}=scratch(t)
 const body='<p>第一<em>重点</em>第二</p><p>这里<i>（说明）</i>结束</p><p>合计 ~~100~~ 元</p>'+
  '<p>原价 <s>100 元</s></p><p><code>~~示例~~</code> <a href="#intro">简介</a></p><h2 id="intro">简介</h2>'
 run('savePost',{post:{...article,html:body}})
 const md=fs.readFileSync(run('markdown',{dir,id:article.id}),'utf8').split('\n---\n')[1]
 const processor=await createSatteriMarkdownProcessor({syntaxHighlight:false})
 const doc=domino.createDocument((await processor.render(md)).code)
 assert.deepEqual(Array.from(doc.querySelectorAll('em'),el=>el.textContent),['重点','（说明）'])
 assert.equal(doc.querySelectorAll('p')[2].textContent,'合计 ~~100~~ 元')
 assert.deepEqual(Array.from(doc.querySelectorAll('del'),el=>el.textContent),['100 元'])
 assert.equal(doc.querySelector('code').textContent,'~~示例~~')
 assert.equal(doc.getElementById(fragmentId(doc.querySelector('a').getAttribute('href'))).textContent,'简介')
})

const lib=fs.readFileSync(join(app,'site/src/lib.js'),'utf8')
const site=new Function('text','autoSummary','articles','readingStats',
 lib.slice(lib.indexOf('export const posts')).replace('export const posts =','return ')).bind(null,readText,autoSummary)
test('本机搜索和网页保留换段换行，不拆行内单词，列表和站点摘要保留完整字素',()=>{
 assert.equal(readText('<p>&#x4e2d;&#25991; &amp;lt; &amp;amp; &lt;a&gt;</p>'),'中文 &lt; &amp; <a>')
 const results=new Function('readText','truncate','q','content',
  'const page="home",filter="all",layout="list",db={posts:[{title:"题目",tags:[],html:content,status:"ready",date:"2026-01-01"}]},labels={},ic=()=>"",fmt=()=>"",btn=()=>"",empty=()=>"",esc=s=>s;'+
  'let output;const html=(_,markup)=>output=markup;'+block('function results()', 'function popup(')+'results();return output')
 for(const body of ['<p>first</p><p>second</p>','<p>first<br>second</p>','<p>fi<strong>rst</strong> &nbsp; sec<em>ond</em></p>']){
  assert.equal(readText(body),'first second')
  assert.equal(site([{html:body}],readingStats)[0].body,readText(body))
  assert.ok(results(readText,truncate,'First  Second',body))
  assert.equal(results(readText,truncate,'firstsecond',body),'')
 }
 for(const glyph of ['👩‍💻','🇨🇳','e\u0301']){
  const full='文'.repeat(94)+glyph.repeat(2)
  assert.equal(site([{html:full}],readingStats)[0].summary,full)
  assert.equal(site([{html:full+'尾'}],readingStats)[0].summary,'文'.repeat(94)+glyph+'…')
  assert.ok(results(readText,truncate,'','文'.repeat(119)+glyph+'尾').includes(glyph+'</p>'))
 }
})
