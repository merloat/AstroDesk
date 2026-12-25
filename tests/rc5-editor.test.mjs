import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Schema,Slice,Fragment} from '@tiptap/pm/model'

// Run the bundled handlers with controlled native response timing. The
// additional window self-test exercises WebKit's HTML parser and macOS bridge.
const source=readFileSync(new URL('../app-src.js',import.meta.url),'utf8')
function block(start,end) {
  const a=source.indexOf(start),b=source.indexOf(end,a)
  assert.ok(a>=0&&b>a,start)
  return source.slice(a,b)
}

function versionUI(){
  const build=new Function(`
    let current={id:'aaaa',slug:'fixed-url',title:'甲文'},editor={},db={workspaceID:'site-a',rev:7}
    let page='edit',moving=false,closing=false,preparing=false,confirmResolve=null,dirty=false,savePending=null
    let version=3,versions=[],modal=null,shown=0,content,questions=0
    const read=Promise.withResolvers(),confirm=Promise.withResolvers(),writes=[]
    const commitSlug=()=>{},savePost=async()=>{},show=()=>{modal={};shown++}
    const esc=x=>x,fmt=x=>x,readText=x=>x,truncate=x=>x,btn=()=>'',empty=()=>''
    const ask=async()=>{questions++;return confirm.promise}
    const busy=async(text,fn)=>fn(),toast=()=>{},pick=id=>db.posts.find(p=>p.id===id)
    const $=()=>modal,go=async(k,p)=>{content=p}
    async function call(action,payload){
      if(action==='history')return read.promise
      writes.push({action,...payload})
      return {...db,rev:8,posts:[payload.post]}
    }
    `+block('let historySession=null','async function preview(')+`
    return {history,restoreVersion,read,confirm,writes,
      switchDoc(){editor={};current={id:'bbbb',slug:'b',title:'乙文'}},
      reopen(){editor={}},
      switchSite(){db.workspaceID='site-b'},
      newRevision(){db.rev++},
      type(){version++},
      state:()=>({shown,questions,content,versions})}
  `)
  return build()
}
const earlier={id:'aaaa',title:'甲的旧文',html:'<p>原稿</p>',slug:'former-url',status:'ready'}
test('历史回包晚到，切文、重开、切站、正文或本机版本变化后不展示旧窗口',async()=>{
  for(const move of ['switchDoc','reopen','switchSite','type','newRevision']){
    const h=versionUI(),pending=h.history()
    await Promise.resolve()
    h[move]()
    h.read.resolve([earlier])
    await pending
    assert.equal(h.state().shown,0,move)
    assert.deepEqual(h.state().versions,[])
    await assert.rejects(h.restoreVersion(0),/文章已变化/)
    assert.equal(h.state().questions,0)
    assert.deepEqual(h.writes,[])
  }
})
test('读取历史失败只影响发起请求的编辑窗口',async()=>{
  for(const leave of [true,false]){
    const h=versionUI(),pending=h.history()
    await Promise.resolve()
    if(leave)h.switchSite()
    h.read.reject(Error('资料库已切换'))
    if(leave)await pending
    else await assert.rejects(pending,/资料库已切换/)
    assert.equal(h.state().shown,0)
  }
})
test('历史文件不属于当前文章时停止，确认恢复期间切换上下文也不会写稿',async()=>{
  const broken=versionUI()
  broken.read.resolve([{...earlier,id:'bbbb'}])
  await assert.rejects(broken.history(),/历史记录与当前文章不匹配/)
  for(const move of ['switchDoc','reopen','switchSite','type','newRevision']){
    const h=versionUI()
    h.read.resolve([earlier])
    await h.history()
    const pending=h.restoreVersion(0)
    assert.equal(h.state().questions,1)
    h[move]()
    h.confirm.resolve(true)
    await assert.rejects(pending,/文章已变化/)
    assert.deepEqual(h.writes,[])
  }
})
test('历史恢复需明确确认，只写入同一篇草稿，保留现网址并核对原版本',async()=>{
  for(const accept of [false,true]){
    const h=versionUI()
    h.read.resolve([earlier]);await h.history()
    h.confirm.resolve(accept)
    await h.restoreVersion(0)
    const post={...earlier,status:'draft',slug:'fixed-url'}
    assert.deepEqual(h.writes,accept?[{action:'savePost',manual:true,post,rev:7}]:[])
    assert.deepEqual(h.state().content,accept?post:undefined)
  }
})

function addressUI(){
  const build=new Function(`
    let current={id:'aaaa',status:'ready',title:'甲',slug:'keep-this'},editor={getHTML:()=>'<p>原文</p>',getText:()=>'原文'}
    let dirty=true,version=1,saveTimer,savePending,saveIssue='',composing=false
    const MAX_POST_HTML=1e5,pick=id=>db.posts.find(p=>p.id===id),messages=[],writes=[]
    const hint={classList:{toggle(){}},textContent:''}
    const fields={postTitle:'正文照常保存',tags:'',slug:'keep-this'}
    const field={get value(){return fields.slug},set value(v){fields.slug=v},nextElementSibling:hint}
    const $=()=>field,val=k=>fields[k]||'',sidebar=()=>{},updateEditStatus=()=>{}
    const changed=()=>{version++;dirty=true},toast=text=>messages.push(text)
    let db={rev:2,posts:[current,{id:'bbbb',slug:'by-the-lake',status:'sample'}]}
    const call=async(name,p)=>{writes.push(p);return {...db,posts:[p.post,db.posts[1]],rev:db.rev+1}}
    `+block('function slugHint(', 'async function toggleReady(')+`
    return {commitSlug,savePost,writes,fields,hint,messages,current,db}
  `)
  return build()
}
test('输入到一半时自动保存保留原网址，失焦时不接受空白、无效或重复的网址',async()=>{
  for(const invalid of ['by-the-lake','','--','新网址','a b']){
    const w=addressUI()
    w.fields.slug='by'
    await w.savePost(false)
    assert.equal(w.writes[0].post.title,'正文照常保存')
    assert.equal(w.writes[0].post.slug,'keep-this')
    w.fields.slug=invalid;w.commitSlug()
    await w.savePost(true)
    assert.equal(w.fields.slug,'keep-this')
    assert.equal(w.writes.at(-1).post.slug,'keep-this')
    assert.match(w.messages[0],/保留原网址/)
  }
})
test('输入有效网址后按 ⌘S 或移开焦点均可提交，并提示旧文章链接的影响',async()=>{
  for(const manual of [true,false]){
    const w=addressUI()
    w.fields.slug='New-Slug'
    if(!manual)w.commitSlug()
    await w.savePost(manual)
    assert.equal(w.fields.slug,'new-slug')
    assert.equal(w.writes[0].post.slug,'new-slug')
    assert.match(w.hint.textContent,/keep-this/)
  }
})

test('已转草稿的文章也核对旧发布目标和早期只有编号的发布记录',()=>{
  for(const record of [{slugs:['keep-this']},{ids:['aaaa']},{failed:true,slugs:['keep-this']}]){
    const w=addressUI()
    w.current.status='draft'
    w.db.publishTargets=[record]
    w.fields.slug='new-url'
    w.commitSlug()
    assert.equal(w.hint.textContent.includes('/posts/keep-this/'),!record.failed)
  }
})

test('更换或移除封面清空旧说明，撤销时恢复图片和未保存的说明',()=>{
  const c=new Function(`
    const current={cover:'/media/scene1.webp',coverAlt:'旧说明'},editor={},field={value:'刚编辑的说明'}
    const $=()=>field,val=()=>field.value,changed=()=>{},renderCover=()=>{}
    `+block('let previousCover=null','function renderCover(')+`
    return {current,field,setCover,undo:()=>setCover(previousCover.src,true)}
  `)()
  c.setCover('/media/scene1.webp')
  assert.equal(c.field.value,'刚编辑的说明')
  for(const src of ['/media/scene2.webp','']){
    c.setCover(src)
    assert.equal(c.field.value,'')
    assert.equal(c.current.coverAlt,'')
    c.undo()
    assert.equal(c.current.cover,'/media/scene1.webp')
    assert.equal(c.current.coverAlt,'刚编辑的说明')
    assert.equal(c.field.value,'刚编辑的说明')
  }
})

test('粘贴只引用本站已知图片，混排的富文本不会被剪贴板附带文件覆盖',()=>{
  const p=new Function(`
    const imports=[],messages=[],toast=text=>messages.push(text),addFiles=async files=>imports.push(files),error=()=>{}
    `+block('function clipboardImage(', 'async function addFiles(')+`
    return {clipboardImage,insertClipboard,imports,messages}
  `)()
  const path='/media/scene1.webp'
  const known=new Set([path])
  for(const src of [path,'astrodesk://app'+path])assert.equal(p.clipboardImage(src,known),path)
  for(const src of ['/media/scene2.webp','https://example.org'+path,'data:image/png;base64,AA==','//example.org'+path]){
    assert.equal(p.clipboardImage(src,known),'')
  }
  const schema=new Schema({nodes:{doc:{content:'(image|text)*'},text:{inline:true},image:{inline:true}}})
  const slice=new Slice(Fragment.fromArray([schema.text('前文'),schema.nodes.image.create(),schema.text('后文')]),0,0)
  const clipboard={files:[{type:'image/png'}]}
  assert.equal(p.insertClipboard(clipboard,slice,0),false)
  assert.equal(p.imports.length,0)
  assert.equal(p.insertClipboard(null,Slice.empty,1),true)
  assert.match(p.messages[0],/图片不在本站/)
  assert.equal(p.insertClipboard(clipboard,Slice.empty,0),true)
  assert.equal(p.imports.length,1)
})
