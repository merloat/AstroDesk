import {projectAddress,publicationList,pendingDeployment,pendingTransfer} from './engine/pages.mjs';
import {diagnosticText,problem} from './engine/diagnostics.mjs';
import {mergeSettings} from './engine/merge.mjs';
import {validContact} from './site/src/contact.mjs';
import {normalizeLink,normalizeStoredLink} from './engine/link.mjs';
import {HeadingAnchor,headingChoices,preparePastedHeadings,reviewAnchors,trackPastedItems} from './engine/paste.mjs';
import {fragmentId,isPageAnchor} from './engine/anchors.mjs';
import {readingStats} from './site/src/reading.mjs';
import {text as readText,autoSummary} from './site/src/article-text.mjs';
import {MAX_POST_HTML,truncate} from './engine/limits.mjs';
import releaseInfo from './package.json';
import {enhancePicker,closePicker} from './picker.js';
import {Editor} from '@tiptap/core';
import {closeHistory} from '@tiptap/pm/history';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import {Wheat,Leaf,Heart,Bookmark,Boxes,WandSparkles,ClipboardCheck,Globe2,ArrowLeftRight,ChevronUp,FileText,PenLine,Plus,Image as Picture,Globe,Palette,CloudUpload,Settings2,History,Trash2,Sun,Moon,Monitor,ChevronRight,ChevronLeft,ChevronDown,Check,Search,LayoutGrid,List,Ellipsis,Eye,FolderOpen,ArrowUpRight,ArrowRight,ArrowDownUp,BookOpen,Copy,ArchiveRestore,HardDrive,Clock3,Download,Upload,Database,TriangleAlert,X,ExternalLink,Link,Unlink,Bold,Italic,Heading2,Heading3,Strikethrough,ListOrdered,Quote,Code,Minus,Undo2,Redo2,PanelRight,Maximize2,Minimize2,Smartphone,ScreenShare,Save,FileArchive,Server,Cloud,KeyRound,ShieldCheck,CheckCircle2,Lock,PlusCircle,BookHeart,Info,Sparkles,Tag,Brush,Type,Send,RefreshCw,FilePlus,Feather,NotebookPen,PanelLeft,ImagePlus,Folder,HelpCircle,Library,SquarePen,SlidersHorizontal,CircleDot,AlignLeft,SquareArrowOutUpRight,CloudCheck,SquareDashed,RotateCcw,Inbox,Mail,FileDown,EllipsisVertical} from 'lucide';
const icons={Wheat,Leaf,Heart,Bookmark,Boxes,WandSparkles,ClipboardCheck,Globe2,ArrowLeftRight,ChevronUp,FileText,PenLine,Plus,Picture,Globe,Palette,CloudUpload,Settings2,History,Trash2,Sun,Moon,Monitor,ChevronRight,ChevronLeft,ChevronDown,Check,Search,LayoutGrid,List,Ellipsis,Eye,FolderOpen,ArrowUpRight,ArrowRight,ArrowDownUp,BookOpen,Copy,ArchiveRestore,HardDrive,Clock3,Download,Upload,Database,TriangleAlert,X,ExternalLink,Link,Unlink,Bold,Italic,Heading2,Heading3,Strikethrough,ListOrdered,Quote,Code,Minus,Undo2,Redo2,PanelRight,Maximize2,Minimize2,Smartphone,ScreenShare,Save,FileArchive,Server,Cloud,KeyRound,ShieldCheck,CheckCircle2,Lock,PlusCircle,BookHeart,Info,Sparkles,Tag,Brush,Type,Send,RefreshCw,FilePlus,Feather,NotebookPen,PanelLeft,ImagePlus,Folder,HelpCircle,Library,SquarePen,SlidersHorizontal,CircleDot,AlignLeft,SquareArrowOutUpRight,CloudCheck,SquareDashed,RotateCcw,Inbox,Mail,FileDown,EllipsisVertical};
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const html=(s,v)=>{if($(s))$(s).innerHTML=v};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ic=(key,size=17)=>key?`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${(icons[key]||icons.Info).map(([t,a])=>`<${t} ${Object.entries(a).map(([k,v])=>k+'="'+v+'"').join(' ')}/>`).join('')}</svg>`:'';
const btn=(a,label='',icon='',cls='',tip='',more='')=>`<button type="button" data-do="${esc(a)}" class="${cls} ${label?'':'icon'}" ${tip?'aria-label="'+esc(tip)+'" title="'+esc(tip)+'"':''} ${more}>${ic(icon)}${esc(label)}</button>`;
const label=(title,body,hint='',cls='')=>`<label class="field ${cls}"><span>${esc(title)}</span>${body}${hint?' <small>'+esc(hint)+'</small>':''}</label>`;
const input=(name,title,value,placeholder='',hint='',other='')=>label(title,`<input id="${name}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${other}>`,hint);
const area=(name,title,v,place,opts='')=>label(title,`<textarea id="${name}" placeholder="${esc(place)}" ${opts}>${esc(v)}</textarea>`);
const check=(name,title,on)=>`<label class="switch"><span>${esc(title)}</span><input type="checkbox" id="${name}" ${on?'checked':''}></label>`;
const val=k=>$('#'+k)?.value??'';
const fmt=d=>new Date(d).toLocaleString('zh-CN',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(12)),x=>x.toString(16).padStart(2,'0')).join('');
const wait=t=>new Promise(r=>setTimeout(r,t));
const size=n=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
let workspaceID='',lastFailure={stage:'none',code:'NONE'};
const call=async(action,payload={})=>{
 const workspace=workspaceID;
 try{
  const result=await window.webkit.messageHandlers.bridge.postMessage({action,workspace,payload:JSON.parse(JSON.stringify(payload))});
  if(workspace!==workspaceID)throw Error('站点已切换，已忽略上个站点的结果。');
  const value=result?.db??result;
  if(value?.site&&Array.isArray(value.posts)){
   Object.defineProperty(value,'workspaceID',{value:action==='switchSpace'?payload.id:workspace});
  }
  return result;
 }catch(e){
  if(workspace===workspaceID)lastFailure=problem(action,e.message||String(e));
  throw Error(e.message||String(e))
 }
};
let db,page='home',filter='all',layout='list',q='',sort='edited',mode='auto',editor=null,current=null,dirty=false,saveTimer,savePending,version=0,moving=false,saveIssue='',settingDirty=false,connDirty=false,connTab='cf',mediaFor='',library=[],versions=[],lastPage='home',previewPath='/',tokens={},projects=[],autoTimer,preparing=false;
const themes={wheat:['麦穗','米黄纸面，麦田落日与暖棕文字。','#954b22'],bamboo:['青竹','浅绿底色，竹影山水与深绿文字。','#21634d'],ink:['纸页','暖白纸色，适合专注阅读。','#a24d34'],lens:['映像','以封面为主角的影像杂志。','#126559'],orbit:['夜航','深色时间线，收集灵感。','#b4a1ff'],astropaper:['AstroPaper','等宽字体、深浅切换与蓝色标题。','#006cac'],blog:['Astro Blog','全幅首图与双栏图集。','#2337ff'],fuwari:['Fuwari','全宽横幅与作者侧栏。','#5278c4'],astronano:['AstroNano','个人名片与动态文章列表。','#256d56']};
const labels={all:'全部',draft:'草稿',ready:'可发布',sample:'示例',trash:'最近删除'};
const pages={home:['文章','NotebookPen'],media:['素材库','Picture'],trash:['最近删除','Trash2'],themes:['外观主题','Palette'],settings:['网站设置','Settings2'],publish:['发布与连接','CloudUpload'],ai:['AI 服务','Sparkles'],backup:['恢复中心','History'],guide:['新手指南','BookOpen']};
const posts=()=>db.posts.filter(p=>p.status!=='trash');
const ready=()=>db.posts.filter(p=>p.status==='ready');
const pick=id=>db.posts.find(p=>p.id===id);
let toastID,composing=false,closing=false;
document.addEventListener('compositionstart',()=>{
 composing=true;
 if(current){clearTimeout(saveTimer);updateEditStatus()}
},true);
document.addEventListener('compositionend',()=>{
 composing=false;
 // WebKit may commit or cancel the candidate after compositionend. Read
 // the fields from the next save, never from the composing event.
 if(current){
  updateEditStatus();
  if(dirty&&saveIssue!=='保存冲突'){
   clearTimeout(saveTimer);
   saveTimer=setTimeout(()=>savePost(false).catch(error),760)
  }
 }
},true);
function pauseEditing(){
 if(composing||editor?.view?.composing)throw Error('请先确认输入法中的文字，再切换或退出。');
 const shell=$('#shell'),previous=shell.inert;
 if(shell.contains(document.activeElement))document.activeElement.blur();
 shell.inert=true;
 return ()=>{shell.inert=previous||!!$('#overlay .modal')?.isConnected};
}
function toast(s,error=false){clearTimeout(toastID);const t=$('#toast');t.className='show '+(error?'error':'');t.innerHTML=ic(error?'TriangleAlert':'CheckCircle2',18)+'<span>'+esc(s)+'</span>';toastID=setTimeout(()=>{t.className=''},error?6800:3000)}
function error(e){toast(e.message||String(e),true)}
async function busy(message,f){if(preparing)throw Error('上一步还在进行。');preparing=true;html('#wait',`<div class="busy"><b class="spin"></b>${esc(message)}</div>`);try{return await f()}finally{html('#wait','');preparing=false}}
function show(title,body,foot='',cls=''){closePicker();$('#shell').inert=true;html('#overlay',`<section role="dialog" aria-modal="true" aria-labelledby="dialogTitle" class="modal ${cls}"><div class="modalhead"><h2 id="dialogTitle">${esc(title)}</h2>${btn('close','','X','clear','关闭')}</div><div class="modalbody">${body}</div>${foot?'<footer>'+foot+'</footer>':''}</section>`)}
let chosenBackup=null;
function close(){chosenBackup=null;formReview=null;if($('.aiModal')){aiSession=null;aiSuggestion=null}closePicker();$('#shell').inert=false;html('#overlay','');mediaFor=''}
let confirmResolve;
function ask(title,msg,yes='确认',danger=false){
 return new Promise(resolve=>{confirmResolve=resolve;$('#overlay').inert=true;$('#shell').inert=true;html('#confirm',`<section role="alertdialog" aria-modal="true" aria-label="${esc(title)}" class="modal confirm"><div class="modalbody"><div class="bubble ${danger?'red':''}">${ic(danger?'TriangleAlert':'Info',24)}</div><h2>${esc(title)}</h2><p>${esc(msg)}</p></div><footer>${btn('no','取消')}${btn('yes',yes,'',danger?'danger':'primary')}</footer></section>`);$('#confirm button').focus()})
}
function respond(ok){html('#confirm','');$('#overlay').inert=false;$('#shell').inert=!!$('#overlay .modal');const f=confirmResolve;confirmResolve=null;f?.(ok)}
const modes=[['auto','Monitor','跟随系统'],['light','Sun','浅色'],['dark','Moon','深色'],['wheat','Wheat','麦穗 · 米黄'],['bamboo','Leaf','青竹 · 浅绿']];
function setMode(m){if(!modes.some(t=>t[0]===m))m='auto';mode=m;document.body.dataset.theme=m==="auto"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):m;try{localStorage.setItem('mode',mode)}catch{}}
function sidebar(){
 const item=(k,n='')=>`<button data-do="go:${k}" class="nav ${page===k||k==='home'&&page==='edit'?'selected':''}">${ic(pages[k][1],18)}${pages[k][0]}${n!==''?'<small>'+n+'</small>':''}</button>`;
 html('#sidebar',`<button data-do="spaces" class="brand" title="管理和切换站点"><img src="art/icon.png" width="44"><div><b>星笺 <em>2</em></b><small>${esc(db.site.title)}</small></div>${ic("ChevronDown",15)}</button>
 <div class="navgroup"><small>内容</small>${item('home',posts().length)}${item('media')}${item('trash',db.posts.filter(p=>p.status==='trash').length||'')}</div>
 <div class="navgroup"><small>网站</small>${item('themes')}${item('settings')}${item('publish')}${item('ai')}${item('backup')}</div>
 <div class="sidebottom">${item('guide')}<div class="modes"><small>应用外观<span>${modes.find(t=>t[0]===mode)[2]}</span></small><div class="seg" role="group" aria-label="应用外观">${modes.map(([s,i,t])=>btn('mode:'+s,'',i,mode===s?'active':'',t,`aria-pressed="${mode===s}"`)).join('')}</div></div></div>`)
}
function head(title,actions='',left=''){html('#head',`<div class="drag">${left}<h1>${esc(title)}</h1></div><div class="tools">${actions}</div>`)}
const previewBtn=()=>btn('preview','预览网站','Eye','subtle','预览网站 ⌘P');
function section(t,desc=''){return `<div class="intro"><h2>${esc(t)}</h2>${desc?'<p>'+esc(desc)+'</p>':''}</div>`}
const pane=(t,con,ico='',desc='')=>`<div class="pane"><h3>${ic(ico,18)}${esc(t)}</h3>${desc?'<p>'+esc(desc)+'</p>':''}${con}</div>`;
const empty=(title,desc,actions='',ico='Inbox')=>`<div class="empty">${ic(ico,36)}<h3>${esc(title)}</h3><p>${esc(desc)}</p>${actions}</div>`;
function searchField(id,title,placeholder,value,shortcut=false){
 return `<label class="search">${ic('Search',16)}<input type="search" id="${id}" aria-label="${esc(title)}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false">${shortcut?'<kbd aria-hidden="true">⌘F</kbd>':''}</label>`;
}
function bindSearch(field,update,invalidate=()=>{}){
 let drafting=false,committed=field.value;
 function commit(){
  if(!field.isConnected||committed===field.value)return;
  committed=field.value;update(committed)
 }
 field.addEventListener('compositionstart',()=>{
  drafting=true;committed=null;invalidate()
 });
 field.addEventListener('compositionend',()=>{drafting=false;commit()});
 field.addEventListener('input',event=>{
  if(!event.isComposing&&!drafting)commit()
 });
 field.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.isComposing||drafting||composing)return;
  event.preventDefault();event.stopPropagation();
  if(!field.value){field.blur();return}
  field.value='';commit()
 });
}
function home(){
 const trash=page==='trash';
 head(trash?'最近删除':'文章',`${searchField('query',trash?'搜索最近删除的文章':'搜索文章','搜索文章',q,true)}${trash?'':btn('new','写文章','Plus','primary','写文章 ⌘N')}`);
 html('#body',`<div class="content home">${trash?section('最近删除','文章会一直保留在这里，恢复后默认存为草稿。'):`<div class="banner"><div class="site-title"><h2>${esc(db.site.title)}</h2>${btn('go:settings','','PenLine','clear','编辑博客名称')}</div><p>${esc(db.site.subtitle||'给你的博客写一句介绍')}</p><div class="row">${previewBtn()}${btn('go:themes','更换主题','Palette','clear')}${posts().every(o=>o.status==='sample')?btn('learn','练习建站','BookOpen','clear'):''}</div></div>`}
 <div id="releaseNotice"></div><div class="listbar"><div id="filter">${trash?'':Object.keys(labels).filter(k=>k!=='trash').map(k=>btn('filter:'+k,labels[k],'','tab '+(filter===k?'active':''))).join('')}</div><div class="tools">${btn('sort','', 'ArrowDownUp','clear',sort==='edited'?'按修改时间排序':'排序方式')}<i></i><div class="seg">${btn('layout:list','','List',layout==='list'?'active':'','列表视图')}${btn('layout:grid','','LayoutGrid',layout==='grid'?'active':'','网格视图')}</div></div></div>
 <div id="results"></div></div>`);
 paintUpdate();bindSearch($('#query'),value=>{q=value;results()});results();
}
function results(){
 const trash=page==='trash';
 const term=q.trim().normalize('NFKC').replace(/\s+/g,' ').toLowerCase();
 const rows=db.posts.filter(o=>(trash?o.status==='trash':o.status!=='trash'&&(filter==='all'||filter===o.status))&&(!term||[o.title,o.summary,o.category,...o.tags,readText(o.html)].join(' ').normalize('NFKC').replace(/\s+/g,' ').toLowerCase().includes(term))).sort((a,b)=>sort==='edited'?b.updated.localeCompare(a.updated):sort==='date'?b.date.localeCompare(a.date):a.title.localeCompare(b.title,'zh-CN'));
 html('#results',rows.length?`<div class="posts ${layout}">${rows.map(o=>`<article class="entry" data-do="${trash?'trash':'edit'}:${o.id}" tabindex="0" role="button"><div class="thumb">${o.cover?`<img src="${esc(o.cover)}" alt="">`:ic('FileText',24)}</div><div class="story"><h3>${esc(o.title||'未命名草稿')}</h3><p>${esc(o.summary||truncate(readText(o.html),120)||'还没有正文')}</p></div><span class="badge ${o.status}">${labels[o.status]}</span><span class="date" title="${esc(fmt(o.updated))}">${esc(o.date.replace(/-/g,'.'))}</span>${btn((trash?'trash:':'more:')+o.id,'',trash?'ArchiveRestore':'Ellipsis','clear',trash?'恢复文章':'更多操作')}</article>`).join('')}</div>${rows.some(o=>o.status==='sample')?`<div class="note">${ic('Info',14)}示例仅供体验，不会发布。打开示例即可创建自己的副本。</div>`:''}`:empty(term?'没有找到相关文章':trash?'还没有删除的文章':filter==='ready'?'暂时没有可发布文章':'这里还是空的',term?'换个关键词试试。':filter==='ready'?'在编辑器右上角点击「设为可发布」。':'',trash||term?'':btn('new','写文章','Plus','primary')));
}
function popup(el,items){
 const r=el.getBoundingClientRect();html('#popup',`<div class="menu">${items.map(([key,name,i,cls])=>btn(key,name,i,cls||'')).join('')}</div>`);
 let m=$('.menu');m.style.left=Math.min(innerWidth-m.offsetWidth-14,Math.max(8,r.right-m.offsetWidth))+'px';m.style.top=(r.bottom+m.offsetHeight+12>innerHeight?r.top-m.offsetHeight-6:r.bottom+5)+'px';
}
function showMore(el,id){const o=pick(id);popup(el,[[`edit:${id}`,o.status==='sample'?'以此为模板':'编辑','PenLine'],[`preview:${id}`,'本地预览','Eye'],[`copy:${id}`,'另存为草稿','Copy'],[`markdown:${id}`,'导出 Markdown','FileDown'],[`trash:${id}`,'移到最近删除','Trash2','redtext']])}
function newPost(o){const id=uid();return {...(o||{title:'',summary:'',html:'',tags:[],category:'',cover:''}),id,slug:'note-'+id.slice(0,8),date:today(),status:'draft',title:o?o.title:''}}

const formats=[
 ['undo','Undo2','撤销 ⌘Z'],['redo','Redo2','重做'],[],['h2','Heading2','大标题'],['h3','Heading3','小标题'],['bold','Bold','粗体 ⌘B'],['italic','Italic','斜体 ⌘I'],['strike','Strikethrough','删除线'],[],['bullet','List','项目列表'],['ordered','ListOrdered','有序列表'],['quote','Quote','引用'],['code','Code','代码块'],['rule','Minus','分割线'],[],['link','Link','添加链接 ⌘K'],['image','Picture','插入图片，选中图片后可编辑说明']];
function editPost(post){
 pasteReview=null;
 previousAI=null;previousCover=null;historySession=null;conflictSession=null;exportedDraft=null;versions=[];current={...post};dirty=false;saveIssue='';version=0;
 head('',`<small id="saved"></small>${btn('assist','AI 助手','Sparkles','aibtn')}${btn('save','','Save','clear','保存 ⌘S')}${btn('history','','History','clear','历史版本')}${btn('preview','预览','Eye')}<span id="readybutton"></span>${btn('editorMore','','Ellipsis','clear','更多操作')}`,btn('go:home','文章','ChevronLeft','clear')+'<i></i><span id="editorLabel"></span>');
 html('#body',`<div class="editing"><section class="paper">
 <div class="format">${formats.map(([a,i,t])=>a?btn('format:'+a,'',i,'clear',t):'<i></i>').join('')}<span class="spacer"></span>${btn('focus','','Maximize2','clear','专注模式')}${btn('panel','','PanelRight','clear','文章设置')}</div>
 <div class="scroll"><div class="page"><input class="title" id="postTitle" placeholder="文章标题" aria-label="文章标题" maxlength="160" value="${esc(post.title)}"><div id="composer"></div></div></div>
 <div class="editorfoot"><span id="count"></span><span id="pasteSummary" aria-live="polite"></span><span class="spacer"></span>${btn('shareCard','分享卡片','ScreenShare','clear')}${btn('panel','文章设置','SlidersHorizontal','clear')}</div></section>
 <aside id="panel"><div class="row"><h3>文章设置</h3><span class="spacer"></span>${btn('panel','','X','clear','收起设置')}</div>
 <div class="field"><span>封面图</span><div id="postCover"></div></div><div id="coverDesc" class="${post.cover?'':'hide'}">${input('coverAlt','封面说明',post.coverAlt||'','向看不见图片的读者描述画面','','maxlength="240"')}</div>
 ${area('summary','文章摘要',post.summary,'留空时自动摘取正文','maxlength="500" rows="3"')}
 ${input('category','分类',post.category,'例如，生活','', 'maxlength="36"')}
 ${input('tags','标签',post.tags.join('，'),'旅行，摄影','最多 16 个，每个 36 字，用逗号分开')}
 ${input('date','文章日期',post.date,'','仅控制显示和排序','type="date"')}
 ${input('slug','文章网址',post.slug,'例如 my-story','只用英文、数字和短横线。发布后修改会改变链接。','maxlength="90" autocapitalize="off" spellcheck="false"')}
 </aside></div>`);
 renderCover();updateEditStatus();
 // Keep this set private to one editor. A late reply from another site
 // must never grant access to its images in the current document.
 const known=new Set(db.posts.map(p=>p.cover).filter(Boolean));
 if(db.site.avatar)known.add(db.site.avatar);
 editorMedia=known;
 editorMediaReady=call('listMedia').then(rows=>{for(const row of rows)known.add(row.src)}).catch(()=>{});
 let skippedImages=0;
 const link={openOnClick:false,linkOnPaste:false,autolink:true,defaultProtocol:'https',
  isAllowedUri:value=>!!normalizeStoredLink(value),
  shouldAutoLink:value=>/^https?:\/\//i.test(value)&&!!normalizeStoredLink(value)};
 editor=new Editor({element:$('#composer'),extensions:[StarterKit.configure({heading:{levels:[1,2,3,4]},link}),HeadingAnchor,Image.configure({allowBase64:false}),Placeholder.configure({placeholder:'从这里开始写作…'})],content:post.html,
  editorProps:{attributes:{lang:'zh-CN','aria-label':'正文',spellcheck:'false'},
   transformPastedHTML(source){
    const result=clipboardHTML(source,known,editor.state.doc);
    skippedImages=result.rows?.length?result:result.skipped;
    return result.content
   },
   handlePaste(view,event,slice){
    const skipped=skippedImages;skippedImages=0;
    return insertClipboard(event.clipboardData,slice,skipped)
   },
   handleDrop(view,event,slice,moved){
    const skipped=skippedImages;skippedImages=0;
    return !moved&&insertClipboard(event.dataTransfer,slice,skipped,()=>
     view.posAtCoords({left:event.clientX,top:event.clientY})?.pos)
   }},
  onDestroy(){
   if(editorMedia===known){historySession=null;conflictSession=null;exportedDraft=null;versions=[];previousCover=null;editorMedia=null;pasteReview=null}
  },
  onUpdate:()=>{changed();countWords()},onTransaction:({transaction})=>{
   if(pasteReview?.instance===editor&&transaction.docChanged)trackPastedItems(pasteReview,transaction);
   queueMicrotask(formatActive)
  }});
 editor.state.doc.descendants(node=>{if(node.type.name==='image')known.add(node.attrs.src)});
 $$('.format button').forEach(b=>b.onmousedown=e=>e.preventDefault());
 $$('.editing input,.editing textarea').forEach(el=>el.oninput=changed);
 $('#tags').addEventListener('input',updateTagHint);
 const slug=$('#slug');
 slug.oninput=()=>{slugHint(slug.value===current.slug?'':'按回车、⌘S 或移开焦点后确认网址。');updateEditStatus()};
 slug.onblur=()=>commitSlug();
 slug.onkeydown=event=>{
  if(event.isComposing||composing)return;
  if(event.key==='Enter'){event.preventDefault();slug.blur()}
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();slug.value=current.slug;slugHint('');slug.blur();updateEditStatus()}
 };
 $('.scroll').onclick=e=>{if(e.target.matches('.scroll,.page,#composer'))editor.commands.focus('end')};
 $('#composer').addEventListener('dblclick',e=>{if(e.target.matches('img')&&editor.isActive('image'))pictureAlt()});countWords();if(!post.title)$('#postTitle').focus();
}
function tagValues(text){
 const tags=[...new Set(text.split(/[,，、]/).map(s=>s.trim()).filter(Boolean))];
 return {tags,over:tags.length>16||tags.some(t=>truncate(t,36)!==t)};
}
function updateTagHint(){
 const {over}=tagValues(val('tags')),hint=$('#tags').nextElementSibling;
 hint.classList.toggle('redtext',over);
 hint.textContent=over?'标签超限，只会保存前 16 个，每个最多 36 字。':'最多 16 个，每个 36 字，用逗号分开';
}
function countWords(){
 if(!editor)return;
 const {count,minutes}=readingStats(editor.getText({blockSeparator:' '}));
 html('#count',count+' 字词　约 '+minutes+' 分钟读完')
}
let previousCover=null;
function setCover(src,undo=false){
 if(!current||!editor||current.cover===src)return;
 const old={src:current.cover,alt:val('coverAlt')};
 const alt=undo?previousCover.alt:'';
 previousCover=undo?null:old;
 current.cover=src;current.coverAlt=alt;$('#coverAlt').value=alt;
 renderCover();changed()
}
function renderCover(){
 $('#coverDesc')?.classList.toggle('hide',!current.cover);
 const undo=previousCover?btn('undoCover','','Undo2','','撤销封面修改并还原说明'):'';
 html('#postCover',current.cover?`<div class="cover"><img src="${esc(current.cover)}"><div>${undo}${btn('pick:cover','更换')}${btn('clearCover','','X','','移除封面')}</div></div>`:btn('pick:cover','选择封面','ImagePlus','placeholder')+(previousCover?btn('undoCover','还原封面和说明','Undo2','link'):''))
}
function formatActive(){
 if(!editor||editor.isDestroyed)return;
 const map={h2:['heading',{level:2}],h3:['heading',{level:3}],bold:['bold'],italic:['italic'],strike:['strike'],bullet:['bulletList'],ordered:['orderedList'],quote:['blockquote'],code:['codeBlock'],link:['link']};
 for(const [key,v] of Object.entries(map))$('button[data-do="format:'+key+'"]')?.classList.toggle('chosen',editor.isActive(...v));
}
function format(kind){
 if(kind==='image'){if(editor.isActive('image'))return pictureAlt();return choose('body')}
 if(kind==='link'){
  // Capture the full linked text before moving focus into the sheet.
  if(editor.isActive('link'))editor.commands.extendMarkRange('link');
  const href=editor.isActive('link')?editor.getAttributes('link').href||'':'';
  const headings=headingChoices(editor.state.doc);
  const options=headings.map(h=>'<option value="'+esc(h.href)+'">本篇 · '+esc(truncate(h.title,72))+' · '+esc(h.href)+'</option>').join('');
  show(href?'编辑链接':'插入链接',input('linkText','显示文字',editor.state.doc.textBetween(editor.state.selection.from,editor.state.selection.to),'可留空')+input('linkURL','网址',href,'https://example.com 或 /posts/my-story/')+label(headings.length?'或选择本篇标题、本站文章':'或选择本站文章',`<select id="linkPost"><option value="">选择跳转位置…</option>${options}${ready().filter(o=>o.id!==current.id).map(o=>`<option value="${esc(o.slug)}">${esc(o.title)} · /posts/${esc(o.slug)}/</option>`).join('')}</select>`,'可链接到本篇的小标题，或其他已设为可发布的文章。'),(href?btn('unlink','移除链接','Unlink'):'')+btn('close','取消')+btn('applyLink','确定','','primary'));
  const sync=enhancePicker($('#linkPost'));let autoTitle='';
  $('#linkPost').onchange=()=>{
   const choice=val('linkPost');
   const target=headings.find(h=>h.href===choice)||ready().find(o=>o.slug===choice);
   if(target){
    $('#linkURL').value=target.href||'/posts/'+target.slug+'/';
    if(!val('linkText')||val('linkText')===autoTitle)$('#linkText').value=autoTitle=target.title
   }
  };
  $('#linkURL').oninput=()=>{$('#linkPost').value='';sync()};
  $('#linkURL').focus();return
 }
 const chain=editor.chain().focus();
 const method={undo:'undo',redo:'redo',bold:'toggleBold',italic:'toggleItalic',strike:'toggleStrike',bullet:'toggleBulletList',ordered:'toggleOrderedList',quote:'toggleBlockquote',code:'toggleCodeBlock',rule:'setHorizontalRule'};
 if(kind==='h2'||kind==='h3')chain.toggleHeading({level:parseInt(kind[1])}).run();else chain[method[kind]]().run();
}
function updateEditStatus(){
 if(!current)return;
 const ready=current.status==='ready';
 html('#saved',saveIssue==='保存冲突'?btn('resolveConflict','处理冲突','TriangleAlert','link redtext'):
  saveIssue?esc(saveIssue)+' '+btn('rescue','导出全文','FileDown','link'):esc(composing?'等待选字':savePending?'保存中…':dirty?'等待保存':val('slug')!==current.slug?'网址待确认':pick(current.id)?'已存到本机':'自动保存'));
 html('#editorLabel',`<span class="badge ${current.status}">${labels[current.status]}</span>`);
 // A slug blur can run between pointer-down and click. Keep the button
 // mounted unless the action actually changes.
 const target=$('#readybutton');
 if(target&&target.dataset.status!==current.status){
  target.dataset.status=current.status;
  html('#readybutton',btn('toggleReady',ready?'移回草稿':'设为可发布',ready?'RotateCcw':'Check',ready?'':'primary'));
 }
 const button=target?.querySelector('button');
 if(button)button.disabled=readinessPending||saveIssue==='保存冲突';
}
function changed(){
 if(!current)return;
 dirty=true;version++;clearTimeout(saveTimer);
 // Retrying a known stale revision cannot succeed, and repeatedly hides the recovery button.
 if(saveIssue==='保存冲突'){updateEditStatus();return}
 saveIssue='';updateEditStatus();
 if(!composing)saveTimer=setTimeout(()=>savePost(false).catch(error),760)
}
function slugHint(message,warning=false){
 const hint=$('#slug').nextElementSibling;
 hint.classList.toggle('redtext',warning);
 hint.textContent=message||'只用英文、数字和短横线。发布后修改会改变链接。'
}
// The field is provisional. Until blur, Enter or an explicit save, autosave
// includes every other edit but only the last committed article address.
function commitSlug(){
 const field=$('#slug');
 if(!field||!current||field.value===current.slug)return;
 const slug=field.value.toLowerCase().trim();
 if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)||slug.length>90||db.posts.some(p=>p.id!==current.id&&p.status!=='trash'&&p.slug===slug)){
  field.value=current.slug;
  const message='网址为空、重复或格式不对，已保留原网址。';
  slugHint(message,true);toast(message,true);updateEditStatus();return
 }
 field.value=slug;
 if(slug===current.slug){slugHint('');updateEditStatus();return}
 const old=current.slug;
 const linked=row=>!row.failed&&(Array.isArray(row.slugs)?row.slugs.includes(old):Array.isArray(row.ids)&&row.ids.includes(current.id));
 const published=current.status==='ready'||db.publishLog?.some(linked)||db.publishTargets?.some(linked);
 slugHint(published?'重新发布后，旧网址 /posts/'+old+'/ 可能失效，请同步修改指向它的链接。':'',published);
 current.slug=slug;changed()
}
function formPost(){
 return {...current,title:val('postTitle').trim(),coverAlt:current.cover?val('coverAlt'):'',html:editor.getHTML(),category:val('category'),tags:val('tags').split(/[,，、]/),summary:val('summary'),date:val('date')||current.date};
}
async function savePost(manual=false,ensure=false,requestedStatus){
 if(!current)return;
 const waitForIME=()=>{
  if(!composing&&!editor?.view?.composing)return false;
  if(manual||ensure)throw Error('请先确认输入法中的文字，再保存。');
  return true
 }
 if(waitForIME())return;
 if(manual)commitSlug();
 const instance=editor,id=current.id;
 clearTimeout(saveTimer);
 while(savePending)await savePending;
 if(instance!==editor||current?.id!==id||editor?.isDestroyed)return;
 if(waitForIME())return;
 if(!dirty&&!manual&&!ensure)return;
 if(!dirty&&pick(current.id)&&!manual)return;
 const data=formPost(),v=version;
 if(requestedStatus)data.status=requestedStatus;
 if(data.html.length>MAX_POST_HTML){
   saveIssue='正文过长，未保存';dirty=true;updateEditStatus();
   throw Error('正文超过单篇容量。请点「导出全文」保留内容，再拆分为多篇。');
 }

 const incomplete=data.status==='ready'&&(!data.title||(!editor.getText().trim()&&!data.html.includes('<img')));
 if(incomplete)data.status='draft';
 savePending=call('savePost',{post:data,manual,rev:db.rev}).then(res=>{
  db=res;
  if(v===version){current={...pick(data.id)};dirty=false;saveIssue=''}
  else if(requestedStatus||incomplete)current.status=data.status;
  if(incomplete)toast(requestedStatus==='ready'?'已保存草稿。请写好标题和正文后再设为可发布。':'标题或正文为空，已转为草稿。',true);
  sidebar();
 }).catch(e=>{
  saveIssue=e.message?.includes('资料已由另一个窗口更新')?'保存冲突':'未保存';
  dirty=true;throw e
 }).finally(()=>{savePending=null;updateEditStatus()});
 updateEditStatus();await savePending
}
let readinessPending=false;
async function toggleReady(){
 if(readinessPending||!current)return;
 const instance=editor,target=current.status==='ready'?'draft':'ready';
 // Capture the intent once and persist the content and target in one revision.
 // Keep displaying the last durable state until that write is acknowledged.
 readinessPending=true;updateEditStatus();
 try{
  await savePost(true,false,target);
  if(editor!==instance||!current||moving||closing||current.status!==target)return;
  if(target==='ready'){
   show('已加入发布清单',`<p>《${esc(current.title)}》已保存在本机。你可以继续修改，准备好后到「发布与连接」发布整个网站。</p>`,btn('close','继续写作')+btn('go:publish','查看发布清单','CloudUpload','primary'));
  }else toast('已移回草稿。要撤下已上线的文章，请到「发布与连接」核对待撤下的网址。');
 }finally{readinessPending=false;updateEditStatus()}
}
let conflictSession=null,exportedDraft=null;
function draftIdentity(){return {instance:editor,id:current.id,site:workspaceID,version}}
function sameDraft(s){
 return !!s&&page==='edit'&&s.instance===editor&&editor&&!editor.isDestroyed&&current?.id===s.id&&
  s.site===workspaceID&&version===s.version&&!moving&&!closing&&!composing&&!editor.view.composing&&!savePending
}
async function resolveConflict(){
 if(!current||saveIssue!=='保存冲突'||savePending)return;
 const session=draftIdentity();
 const latest=await busy('正在读取更新后的资料库…',()=>call('load'));
 if(!sameDraft(session))throw Error('文章有变化，请重新核对。');
 const fresh=latest.posts.find(o=>o.id===session.id&&o.status!=='trash');
 const snippet=o=>o?`<b>${esc(o.title||'未命名草稿')}</b><p>${esc(truncate(readText(o.html),120)||'暂无正文文字')}</p>`:'此文已移除或尚未保存。';
 const canReload=!!exportedDraft&&sameDraft(exportedDraft);
 show('处理保存冲突',`<p>另一窗口更新了「${esc(latest.site.title)}」。本窗口的内容尚未保存，你可以保留两份文章。</p>
 <div class="hist"><div><small>本窗口 · 未保存</small>${snippet(formPost())}</div></div>
 <div class="hist"><div><small>资料库中的版本${fresh?' · '+esc(fmt(fresh.updated)):''}</small>${snippet(fresh)}</div></div>
 ${hint('另存会新建草稿，保留资料库中的版本，不更改线上内容。也可导出全文，核对后重新载入。','ShieldCheck')}
 ${canReload?btn('reloadExported','已核对导出文件，重新载入','RefreshCw','link'):''}`,
 btn('discardDraftConflict','放弃本次修改','','clear redtext')+btn('close','继续编辑','','clear')+btn('rescue','导出全文','FileDown')+btn('conflictCopy','另存为冲突副本','Copy','primary'),'conflictReview');
 conflictSession={...session,rev:latest.rev,modal:$('.conflictReview')}
}
async function useRecoveredVersion(latest,id){
 const post=latest.posts.find(o=>o.id===id&&o.status!=='trash'&&o.status!=='sample');
 if(Object.keys(latest.connections).some(service=>Object.keys(latest.connections[service]).some(k=>latest.connections[service][k]!==db.connections[service]?.[k]))){
  ephemeral={gh:'',cf:''};publishedMessage={};projects=[];repos=[];cfURL=''
 }
 clearTimeout(saveTimer);db=latest;dirty=false;saveIssue='';
 await go(post?'edit':'home',post)
}
async function discardDraftConflict(){
 const s=conflictSession;
 const valid=()=>sameDraft(s)&&s.modal&&s.modal===$('.conflictReview')&&saveIssue==='保存冲突';
 if(!valid())throw Error('文章有变化，请重新核对冲突。');
 if(!await ask('放弃本窗口的修改？','未保存的文字将丢失，资料库中已保存的版本不变。需要保留两份时请取消并另存副本。','放弃并载入',true))return;
 if(!valid())throw Error('文章有变化，请重新核对冲突。');
 const latest=await busy('正在核对资料库版本…',()=>call('load'));
 if(!valid()||s.rev!==latest.rev)throw Error('资料库又有变化，请重新核对后再决定。');
 await useRecoveredVersion(latest,s.id);
 toast('已放弃本窗口的修改，资料库内容保持不变。')
}
async function conflictCopy(){
 const s=conflictSession;
 const valid=()=>sameDraft(s)&&s.modal&&s.modal===$('.conflictReview')&&saveIssue==='保存冲突';
 if(!valid())throw Error('文章有变化，请重新核对冲突。');
 const data=formPost(),post=newPost(data),suffix='（冲突副本）';
 post.date=data.date;
 if(truncate(data.title+suffix,160)===data.title+suffix)post.title=(data.title||'未命名草稿')+suffix;
 const latest=await busy('正在另存冲突副本…',()=>call('savePost',{post,manual:true,conflictCopy:true,rev:s.rev}));
 if(!valid())throw Error('冲突副本已保存。当前内容有新变化，请重新核对。');
 await useRecoveredVersion(latest,post.id);
 toast('已另存为独立草稿，资料库中的原文已保留。')
}
async function reloadExported(){
 const s=exportedDraft;
 if(!sameDraft(s)||!s.path)throw Error('文章已变化，请先重新导出全文。');
 if(!await ask('已核对导出文件？','请确认全文.txt 和未保存稿.json 都完整。继续后将放弃窗口里的未保存内容，重新打开资料库中的版本。图片仍在本机素材库。\n\n'+s.path,'放弃修改并重新载入',true))return;
 if(!sameDraft(s))throw Error('文章已变化，请先重新导出全文。');
 const latest=await busy('正在读取资料库…',()=>call('load'));
 if(!sameDraft(s))throw Error('文章已变化，请先重新导出全文。');
 await useRecoveredVersion(latest,s.id);
 toast('已重新载入资料库。导出的稿件仍保留在 Mac 上。')
}
let historySession=null;
function isHistoryCurrent(session){
 return session&&session===historySession&&page==='edit'&&!moving&&!closing&&!preparing&&!confirmResolve&&
  session.instance===editor&&!editor?.isDestroyed&&current?.id===session.id&&version===session.version&&
  db.workspaceID===session.space&&(session.rev===undefined||session.rev===db.rev)
}
async function history(){
 if(!current||!editor)return;
 commitSlug();
 const session={instance:editor,id:current.id,version,space:db.workspaceID};
 historySession=session;versions=[];
 await savePost(false,true);
 if(!isHistoryCurrent(session)||dirty||savePending)return;
 session.rev=db.rev;
 await readVersionPage(session,0)
}
async function readVersionPage(session,offset){
 if(!isHistoryCurrent(session)||dirty||savePending||session.reading||offset<0)return;
 const modal=session.modal;
 if(modal&&modal!==$('.versionHistory'))return;
 let reply;
 session.reading=true;
 try{reply=await call('history',{id:session.id,rev:session.rev,offset,limit:26,stats:true})}
 catch(e){if(!isHistoryCurrent(session))return;throw e}
 finally{session.reading=false}
 if(!isHistoryCurrent(session)||dirty||savePending||(modal?modal!==$('.versionHistory'):$('.modal')))return;
 const rows=Array.isArray(reply)?reply:reply.versions;
 if(rows.some(o=>o.id!==session.id))throw Error('历史记录与当前文章不匹配，已停止恢复。');
 session.offset=offset;session.more=rows.length>25;session.stats=Array.isArray(reply)?null:reply;
 versions=rows.slice(0,25);
 renderHistory(session)
}
function renderHistory(session){
 const stats=session.stats;
 const nav=stats?`<small>${stats.files} 份快照 · ${size(stats.bytes)}</small><span class="spacer"></span>${stats.files?btn('archiveHistory','归档','FileArchive','clear'):''}${session.offset?btn('historyPage:prev','上页','ChevronLeft'):''}${session.more?btn('historyPage:next','下页','ChevronRight'):''}`:'';
 const status=stats?.checkedAt&&stats.files?'<small>'+esc(fmt(stats.checkedAt))+' · 已检查这篇文章的 '+stats.files+' 份快照</small>':'';
 const alert=stats?.damagedHistory?'<p class="redtext">'+stats.damagedHistory+' 份快照无法读取，已保留原件。可归档后检查，其余版本可以继续使用。</p>':'';
 show('历史版本',status+alert+(versions.length?`<small>第 ${session.offset+1} 至 ${session.offset+versions.length} 个旧版本 · 最新在前</small>`+versions.map((o,i)=>`<div class="hist"><div><b>${esc(o.title||'未命名')}</b><small>${fmt(o.updated)}</small><p>${esc(truncate(readText(o.html),80))}</p></div>${btn('compareVersion:'+i,'对比','','subtle')}${btn('version:'+i,'恢复')}</div>`).join(''):stats?.unreadable?empty('历史快照暂时无法读取','请先归档原始文件，保留整站备份。','','TriangleAlert'):empty('还没有旧版本','编辑时会定期保留历史。手动保存可创建还原点。','','History')),nav,'versionHistory');
 session.modal=$('.versionHistory')
}
async function exportVersions(){
 const session=historySession;
 if(!isHistoryCurrent(session)||!session.modal||session.modal!==$('.versionHistory'))return;
 const dir=await call('pickFolder');if(!dir||!isHistoryCurrent(session)||session.modal!==$('.versionHistory'))return;
 const res=await busy('正在归档当前文章的历史…',()=>call('archiveHistory',{id:session.id,rev:session.rev,dir}));
 show('历史已另存到 Mac',`<p>保留了 ${res.count} 份原始快照。${res.invalid?'其中 '+res.invalid+' 份需要人工核对。':''}未删除本机记录。文件包含私密内容，未加密，不含图片文件。</p><p class="path">${esc(res.path)}</p>`,btn('close','完成','','primary'))
}

// Only escaped text reaches the comparison panel. Retain link destinations
// and image descriptions so that editing an address is visible too.
function historyText(source){
 const template=document.createElement('template');
 template.innerHTML=source;
 for(const el of template.content.querySelectorAll('p,h1,h2,h3,h4,li,blockquote,pre,br,hr,img,a')){
  if(el.tagName==='A')el.append(' 〈'+(el.getAttribute('href')||'')+'〉');
  else if(el.tagName==='IMG')el.replaceWith('\n〔图片 · '+(el.alt||'无说明')+' · '+(el.getAttribute('src')||'').split('/').pop()+'〕\n');
  else el.after('\n')
 }
 return template.content.textContent.trim()
}
function compareVersion(index){
 const session=historySession,entry=versions[index];
 if(!isHistoryCurrent(session)||session.modal!==$('.versionHistory')||!session.modal||entry?.id!==current.id||dirty||savePending)
  throw Error('文章已变化，请重新打开历史版本。');
 const fields=[['title','标题'],['summary','摘要'],['tags','标签'],['category','分类'],['date','文章日期'],['cover','封面'],['coverAlt','封面说明'],['html','正文']];
 const value=(item,k)=>k==='html'?historyText(item.html):k==='tags'?item.tags.join('、'):item[k]||'';
 const cell=(key,text,changed)=>`<div class="revisionCell ${changed?'revisionChange':''}">${key==='cover'&&text?`<img alt="封面" src="${esc(text)}">`:''}${esc(text||'未填写')}</div>`;
 let changes=0;
 const rows=fields.map(([key,label])=>{
  const a=value(current,key),b=value(entry,key),changed=a!==b||key==='html'&&current.html!==entry.html;
  if(!changed&&key!=='title'&&key!=='html')return '';
  if(changed)changes++;
  return `<div class="revisionLabel">${label}${changed?`<small>${a===b?'格式有变化':'有变化'}</small>`:''}</div>${cell(key,a,changed)}${cell(key,b,changed)}`
 }).join('');
 const moment=d=>fmt(d)+':'+String(new Date(d).getSeconds()).padStart(2,'0');
 const summary=changes?changes+' 项有变化':'所列内容一致';
 show('对比历史版本',`<div class="revisionIntro">${summary}。恢复后存为草稿，保留当前文章网址。</div>
 <div class="revisionGrid"><div class="revisionTitle">当前版本<small>${esc(moment(current.updated))}</small></div>
 <div class="revisionTitle">历史版本<small>${esc(moment(entry.updated))}</small></div>${rows}</div>`,
 btn('historyList','返回列表','ChevronLeft','clear')+'<span class="spacer"></span>'+btn('version:'+index,'恢复这个版本','RotateCcw','primary'),'versionHistory comparing');
 session.modal=$('.versionHistory')
}
async function restoreVersion(index,textOnly=false){
 const session=historySession,entry=versions[index];
 const valid=()=>isHistoryCurrent(session)&&!dirty&&!savePending&&session.modal&&session.modal===$('.versionHistory')&&
  entry?.id===session.id&&entry===versions[index];
 if(!valid())throw Error('文章已变化，请重新打开历史版本。');
 const withImages=!!entry.cover||/<img\b/i.test(entry.html);
 if(textOnly&&session.missingEntry!==entry)throw Error('请先核对缺少的图片。');
 if(withImages&&!textOnly){
  const failed=await busy('正在检查这个版本的图片…',()=>call('historyMedia',{id:session.id,rev:session.rev,post:entry}));
  if(!valid())return;
  if(failed.length){
   session.missingEntry=entry;
   const rows=failed.map(item=>'<p class="path">'+(item.status==='missing'?'缺失':'无法使用')+' · '+esc(item.src.slice(7))+'</p>').join('');
   show('有 '+failed.length+' 张图片需要找回',hint('先到素材体检选择原图。也可以只恢复文字和排版，封面与正文图片都不会写入草稿。','TriangleAlert')+
    rows+'<p>已保存的当前文章和历史快照都会保留。修复图片后，请重新打开历史版本。</p>',
    btn('historyList','取消')+btn('versionText:'+index,'只恢复文字','FileText')+btn('historyRepair','找原图','Picture','primary'),'versionHistory');
   session.modal=$('.versionHistory');
   return
  }
 }
 const name=current.title||'未命名草稿';
 if(!await ask(textOnly?'只恢复文字和排版？':'恢复这个版本？','《'+name+'》将恢复为 '+fmt(entry.updated)+' 的版本并存为草稿。'+(textOnly?'不包含封面和正文图片。':'')+'当前内容会保留在历史里，文章网址不变。',textOnly?'只恢复文字':'恢复版本'))return;
 if(!valid())throw Error('文章已变化，请重新打开历史版本。');
 const post={...entry,status:'draft',slug:current.slug};
 const saved=await busy('正在恢复文章…',()=>call('savePost',{post,manual:true,rev:session.rev,...(withImages?{historyRestore:true,textOnly}:{})}));
 if(!valid())return;
 db=saved;historySession=null;
 await go('edit',pick(session.id));toast('已恢复历史版本')
}
async function preview(focus,production=false,style=null){
 if(!style)await flush();let p=focus||current?.id;
 if(current)await savePost(false,true);
 const res=await busy('正在用 Astro 生成本地预览…',()=>call('preview',{focus:p,production,style}));
 previewPath=res.path;
 if(res.retained)toast('旧预览含未识别的文件，已保存在资料库 backups 文件夹。');
 show(style?'试用 · '+themes[style.theme][0]:production?'发布版预览':'本地预览',`<div class="previewbar"><span>${btn('previewHome','网站首页','Globe','clear')}${res.path!=='/'?btn('previewPost','当前文章','FileText','clear'):''}</span><div class="seg">${btn('device:desktop','','Monitor','active','桌面预览')}${btn('device:phone','','Smartphone','','手机预览')}</div><small>${style?btn('useTheme:'+style.theme,'应用这个主题','Check','primary'):production?'仅含 '+res.count+' 篇可发布文章，未上线':'可能包含草稿和示例，未上线'}</small></div><div class="frame"><iframe title="本地预览" sandbox="allow-scripts" src="astrodesk://preview${res.path}?v=${Date.now()}"></iframe></div>`,'','preview');
}
async function mediaList(where){
 const parent=$(where),items=await call('listMedia');
 if(!parent||parent!==$(where))return;
 library=items;
 if(editor)for(const item of items)editorMedia.add(item.src);
 html(where,library.length?`<div class="library">${library.map((m,i)=>`<button class="asset" data-do="asset:${i}"><img loading="lazy" src="${m.src}" alt="素材 ${i+1}"><small>${m.src.includes('scene')?'内置插画':'本地图片'}　${size(m.bytes)}</small></button>`).join('')}</div>`:empty('添加第一张图片','导入后可用于封面、文章和头像。','','Picture'))
}
async function media(){head('素材库',btn('mediaAudit','素材体检','ShieldCheck')+btn('import','导入图片','Plus','primary'));html('#body',`<div class="content">${section('本地图片','导入后自动压缩并移除拍摄位置等元数据，原图保持不变。支持 GIF 和 WebP 动图，最多 300 帧，合计不超过 4800 万像素。只有引用的图片会随站点发布。')}<div id="mediaList"></div></div>`);await mediaList('#mediaList')}
let checkedMedia=null;
async function mediaAudit(filter='all'){
 const result=await busy('正在核对素材、引用和历史版本…',()=>call('mediaAudit',{rev:db.rev}));
 checkedMedia={...result,space:workspaceID,filter};
 renderMediaAudit(filter);
}
function renderMediaAudit(arg){
 const model=checkedMedia;
 if(!model||model.space!==workspaceID||model.rev!==db.rev)throw Error('当前站点已更新，请重新体检。');
 const {items,bytes,damagedHistory}=model;
 const [key,offset]=arg.split('-'),start=Number(offset)||0,limit=32;
 const groups=[['all','全部',()=>true],['problem','待处理',m=>m.status!=='ok'],['idle','闲置',m=>!m.refs.length],['used','使用中',m=>m.refs.length]];
 const counts=groups.map(([,,accept])=>items.filter(accept).length);
 const problem=counts[1],idle=items.reduce((n,m)=>n+(!m.refs.length?m.bytes:0),0);
 const group=groups.find(([k])=>k===key);
 if(!group)return;
 model.filter=arg;
 const filters=groups.map(([k,label],i)=>btn('mediaFilter:'+k,label+' '+counts[i],'',key===k?'active':'','','aria-pressed="'+(key===k)+'"')).join('');
 const selected=items.map((item,index)=>({item,index})).filter(({item})=>group[2](item));
 const label=problem?'有 '+problem+' 项需要处理':'素材检查完成';
 const status={missing:'文件缺失',broken:'图片损坏',unreadable:'无法读取'};
 const list=selected.slice(start,start+limit).map(({item:m,index})=>{
  const ok=m.status==='ok',sample=/^\/media\/scene[123]\.webp$/.test(m.src);
  const thumb=ok?'<img src="'+esc(m.src)+'" alt="" loading="lazy">':ic('TriangleAlert',21);
  const title=sample?'内置插画 '+m.src[12]:m.src.slice(7);
  const locations=m.refs.map(o=>o.status==='site'?'网站头像':(labels[o.status]||'文章')+' · 《'+(o.title||'未命名草稿')+'》 · '+o.role);
  const where=locations.length?locations[0]+(locations.length>1?' 等 '+locations.length+' 处':''):m.history?'仅见于《'+m.historyTitle+'》等历史记录':'当前无引用';
  const history=m.history?' · '+m.history+' 个历史版本':'';
  const refs=locations.length>1?'<details><summary>'+esc(where+history)+'</summary>'+locations.map(x=>'<small>'+esc(x)+'</small>').join('')+'</details>':'<small>'+esc(where+history)+'</small>';
  const warning=ok?'':'<em>'+status[m.status]+'</em>';
  const description=m.status==='unreadable'?'<small>请检查文件权限和大小。</small>':'';
  const repair=['missing','broken'].includes(m.status)?btn('mediaRepair:'+index,sample?'恢复插画':'选择原图','RotateCcw'):'';
  const isolate=!m.refs.length&&m.status==='broken'?btn('mediaIsolate:'+index,'隔离','Folder','clear'):'';
  return '<article class="mCheckRow"><div class="mCheckThumb">'+thumb+'</div><div class="mCheckText"><strong>'+esc(title)+'</strong><div>'+warning+'<small>'+size(m.bytes)+'</small></div>'+refs+description+'</div>'+repair+isolate+'</article>';
 }).join('');
 const prev=start>0?btn('mediaFilter:'+key+'-'+Math.max(0,start-limit),'上一页','ChevronLeft','clear'):'';
 const next=start+limit<selected.length?btn('mediaFilter:'+key+'-'+(start+limit),'下一页','ChevronRight','clear'):'';
 const pager=prev||next?'<div class="row mPages">'+prev+'<small>'+ (start+1)+' – '+Math.min(start+limit,selected.length)+' / '+selected.length+'</small>'+next+'</div>':'';
 const summary='<div class="auditSummary '+(problem?'warn':'')+'">'+ic(problem?'TriangleAlert':'CheckCircle2',27)+'<div><h3>'+label+'</h3><small>站点素材 '+size(bytes)+'　·　闲置 '+size(idle)+'　·　已检查正文、封面、头像与文章历史</small></div></div>';
 const note='闲置表示当前没有引用，已检查草稿、示例和最近删除。修复前会保留旧文件，隔离仅适用于闲置的坏图。';
 const historyAlert=damagedHistory?'<small class="redtext">另有 '+damagedHistory+' 个历史版本无法读取，引用统计可能不完整。</small>':'';
 show('素材体检',summary+'<div class="seg mCheckFilter">'+filters+'</div>'+historyAlert+
   (list||'<div class="mCheckEmpty">'+ic('Inbox',26)+'<span>这里暂时没有素材</span></div>')+pager+'<small class="mCheckNote">'+note+'</small>',
   btn('mediaAudit','重新检查','RefreshCw','clear')+'<span class="spacer"></span>'+btn('close','完成','','primary'),'mediaCheck');
 model.modal=$('.mediaCheck');
}
function checkedItem(index){
 const model=checkedMedia;
 if(!model||model.space!==workspaceID||model.rev!==db.rev||!model.modal||model.modal!==$('.mediaCheck')||!model.items[index])
  throw Error('素材列表已变化，请重新体检。');
 return model.items[index];
}
async function refreshMediaCheck(){
 if(page==='media')await mediaList('#mediaList');
 if($('.mediaCheck'))await mediaAudit();
}
async function repairMedia(index){
 const m=checkedItem(index),sample=/^\/media\/scene[123]\.webp$/.test(m.src);
 const path=sample?'':await call('pickImage');
 if(!sample&&!path)return;
 const effect=m.status==='missing'?'将在原路径重新创建文件。':'将先在本机 backups 目录保留坏图副本，再修复原文件。';
 const message=effect+'只有与原素材匹配的图片才会写入，不会更改文章内容。\n\n'+m.src.slice(7);
 if(m!==checkedItem(index)||!await ask('修复这张图片？',message,'修复')||m!==checkedItem(index))return;
 await busy('正在还原素材…',()=>call('importImage',{path,repair:m.src,rev:db.rev,confirmed:true,stamp:m.stamp}));
 await refreshMediaCheck();
 toast('图片已修复，请重新制作整站备份。');
}
async function isolateMedia(index){
 const m=checkedItem(index);
 if(m.status!=='broken'||m.refs.length)throw Error('只能隔离当前没有引用的坏图。');
 const history=m.history?'有 '+m.history+' 个历史版本用过这张图片。恢复旧文时需要重新导入完好的原图。\n':'';
 const unknown=checkedMedia.damagedHistory?'部分历史版本无法读取，请确认已有资料库副本。\n':'';
 const message=history+unknown+'这张坏图将移到当前资料库的 backups 目录，文件仍会保留，之后的整站备份不再包含它。\n\n'+m.src.slice(7);
 if(!await ask('隔离这张闲置的坏图？',message,'保留并隔离',true)||m!==checkedItem(index))return;
 const result=await busy('正在核对引用…',()=>call('mediaIsolate',{src:m.src,stamp:m.stamp,confirmed:true,rev:db.rev,confirmHistory:!!(m.history||checkedMedia.damagedHistory)}));
 await refreshMediaCheck();
 toast('已移至 backups/'+result.folder+'。请重试备份。');
}
async function choose(type){
 mediaFor=type;show(type==='body'?'插入图片':type==='avatar'?'选择头像':'选择封面',`<div class="row">${btn('import','从 Mac 导入','ImagePlus','primary')}<span class="muted">或从下方选取</span></div><div id="pickList"></div>`,'','picker');
 await mediaList('#pickList');
}
function useImage(src){
 const target=mediaFor;close();
 if(editor)editorMedia.add(src);
 if(target==='cover')setCover(src);
 else if(target==='avatar'){avatar=src;renderAvatar();settingDirty=true}
 else if(target==='body'){editor.chain().focus().setImage({src,alt:''}).run()}
 else show('素材预览',`<img class="fullimg" src="${esc(src)}">`,btn('close','完成'),'picker');
}
// A retry belongs to its original picker/library. Closing it or switching
// sites releases the selected paths without writing them into the database.
const mediaRetries=new WeakMap();
async function importImages(retry=false){
 const where=mediaFor?'#pickList':'#mediaList',host=$(where),space=workspaceID;
 if(!host)return;
 const same=()=>host===$(where)&&space===workspaceID;
 const paths=retry?mediaRetries.get(host):await call('pickImages');
 if(!same()||!paths?.length)return;
 const rows=await busy('正在为博客优化图片…',async()=>{
  const seen=new Set((await call('listMedia')).map(row=>row.src));
  const results=[];
  for(const path of paths){
   if(!same())break;
   try{
    const src=await call('importImage',{path});
    results.push({path,src,status:seen.has(src)?'已存在':'新增'});
    seen.add(src)
   }catch(e){results.push({path,status:'失败',message:e.message||'请检查原图'})}
  }
  for(const path of paths.slice(results.length))results.push({path,status:'未处理'});
  if(same())await mediaList(where);
  return results
 });
 if(!same())return;
 const failed=rows.filter(r=>r.status==='失败');
 mediaRetries.delete(host);
 if(failed.length)mediaRetries.set(host,failed.map(r=>r.path));
 const summary=['新增','已存在','失败','未处理'].map(status=>status+' '+rows.filter(r=>r.status===status).length).join('　');
 if(!retry&&mediaFor&&rows.length===1&&rows[0].src)useImage(rows[0].src);
 else {
  const listing=rows.map((r,i)=>'<div class="hist"><div><b>'+esc((i+1)+' · '+r.path.split('/').pop())+'</b>'+(r.message?'<p>'+esc(r.message)+'</p>':'')+'</div><small>'+r.status+'</small></div>').join('');
  const again=failed.length?btn('retryImages','仅重试失败项','RefreshCw','link'):'';
  host.insertAdjacentHTML('afterbegin','<div class="hint"><details style="min-width:0;flex:1" '+(failed.length?'open':'')+'><summary>'+summary+'</summary>'+listing+'</details>'+again+'</div>')
 }
 toast(summary,!!failed.length)
}
let editorMedia,editorMediaReady,pasteReview=null;
function clipboardImage(raw,known){
 const src=(raw||'').replace(/^astrodesk:\/\/app(?=\/media\/)/,'');
 return /^\/media\/(?:[a-f0-9]{28}|scene[123])\.(?:webp|png|jpg)$/.test(src)&&known.has(src)?src:''
}
function clipboardHTML(source,known,doc){
 if(!/<(?:img|source|a|h[1-4])\b/i.test(source))return {content:source,skipped:0};
 // Template contents are inert. Never attach a clipboard image with its
 // original URL or srcset to the active document.
 const template=document.createElement('template');template.innerHTML=source;
 if(doc)preparePastedHeadings(template.content,doc);
 let skipped=0,total=0,issues=0;
 const rows=[];
 function note(row){
  total++;if(row.check)issues++;
  if(rows.length<120)rows.push(row)
 }
 for(const anchor of template.content.querySelectorAll('a[href]')){
  const raw=anchor.getAttribute('href').trim(),href=normalizeStoredLink(raw);
  const text=anchor.textContent.replace(/\s+/g,' ').trim();
  const relative=!href&&!/^(?:[a-z][\w+.-]*:|\/\/)/i.test(raw);
  const unsupported=relative?'相对地址，已保留文字':'不支持此地址，已保留文字';
  note({text,href,check:!href,status:href?'已保留链接':unsupported,
   address:href||(!relative?'':raw.slice(0,240))});
  // Preserve the words, but never leave an empty anchor in the editor or
  // let the browser resolve a file path against the app's custom scheme.
  if(!href){anchor.removeAttribute('href');continue}
  for(const attr of anchor.getAttributeNames())if(!['href','data-pm-slice'].includes(attr))anchor.removeAttribute(attr);
  anchor.setAttribute('href',href)
 }
 for(const item of template.content.querySelectorAll('source'))item.remove();
 for(const img of template.content.querySelectorAll('img')){
  const src=clipboardImage(img.getAttribute('src'),known);
  note({image:true,src,check:!src,text:(img.getAttribute('alt')||'图片').slice(0,120),
   status:src?'已保留图片':'不在本站素材库，已跳过'});
  if(!src){img.remove();skipped++;continue}
  for(const attr of img.getAttributeNames())if(!['alt','title','data-pm-slice'].includes(attr))img.removeAttribute(attr);
  img.setAttribute('src',src)
 }
 return {content:template.innerHTML,skipped,rows,total,issues}
}
function reviewPaste(result){
 const {rows,total,issues}=result;
 const record=pasteReview={rows,total,issues,instance:editor,pending:true};
 queueMicrotask(()=>{
  if(pasteReview!==record)return;
  record.pending=false;
  // Only the actual post-paste document tells us which targets survived.
  if(rows.some(row=>row.href?.startsWith('#'))){
   const hidden=issues-rows.filter(row=>row.check).length;
   reviewAnchors(record,editor.state.doc);
   record.issues=hidden+rows.filter(row=>row.check).length
  }
  html('#pasteSummary',btn('pasteReview','粘贴结果 · '+total,record.issues?'TriangleAlert':'ClipboardCheck','link'));
  if(record.issues)toast('已保留文字，'+record.issues+' 项需核对。点底部「粘贴结果」查看或修正。',true)
 })
}
function showPasteReview(){
 const report=pasteReview;
 if(!report||report.instance!==editor||editor.isDestroyed)return;
 reviewAnchors(report,editor.state.doc);
 const listing=report.rows.map((row,i)=>{
  const status='<small class="'+(row.check?'redtext':'')+'">'+esc(row.status)+'</small>';
  const address=row.address?'<p>'+esc(truncate(row.address,180))+'</p>':'';
  const locate=row.range?btn('pasteLocate:'+i,'定位','','clear'):'';
  const edit=row.range&&!row.image?btn('pasteEdit:'+i,row.href?'改链接':'补链接','Link','link'):'';
  const keep=row.check&&!row.image&&!row.href?btn('pasteKeep:'+i,'只留文字','','clear'):'';
  const image=row.image&&row.check?btn('pasteImage','选择本地图片','Picture','link'):'';
  return '<div class="hist"><div>'+status+'<b>'+esc(truncate(row.text,90)||'未命名链接')+'</b>'+address+
   (row.message?'<p>'+esc(row.message)+'</p>':'')+'<div class="row">'+locate+edit+keep+image+'</div></div></div>'
 }).join('');
 const more=report.total>report.rows.length?'<p>已列出前 '+report.rows.length+' 项，超出部分请在正文中检查。</p>':'';
 const retry=report.rows.some(row=>row.file)?btn('retryPasteImages','仅重试失败图片','RefreshCw','link'):'';
 show('本次粘贴 · '+report.total+' 项',hint('仅在本机检查，未访问外部地址。补链接时可选择本站文章。重复或已修改的文字请在正文中手动确认。')+listing+more,
  retry+btn('close','继续写作','','primary'),'pasteReview')
}
function actOnPaste(action,index){
 const row=pasteReview?.rows[index];
 if(!row||pasteReview.instance!==editor||editor.isDestroyed||!$('.pasteReview'))return;
 if(action==='pasteKeep'){
  if(row.href||row.image)return;
  row.check=false;row.status='仅保留文字';return showPasteReview()
 }
 if(!row.range)throw Error('选区已变化，请在正文中重新选择。');
 close();
 if(row.image)editor.commands.setNodeSelection(row.range.from);
 else editor.commands.setTextSelection(row.range);
 if(action==='pasteEdit')return format('link');
 editor.chain().focus().scrollIntoView().run()
}
function insertClipboard(data,slice,skipped,dropAt){
 const report=skipped?.rows?skipped:null;
 if(report)skipped=report.skipped;
 const images=Array.from(data?.files||[]).filter(f=>f.type.startsWith('image/'));
 if(!images.length&&!skipped&&!report)return false;
 let hasImage=false;
 slice?.content.descendants(node=>{if(node.type.name==='image')hasImage=true});
 const hasText=!!slice?.content.textBetween(0,slice.content.size).trim();
 // WebKit can expose both HTML and a duplicate image file. Let the editor
 // insert the original rich slice, including its text and image positions.
 if(images.length&&!hasImage&&!hasText){
  // Resolve the drop point before FileReader or the native import can yield.
  // A miss must never fall back to replacing an unrelated selection.
  const position=dropAt?.();
  if(dropAt&&!Number.isInteger(position)){
   toast('请把图片拖到正文中，或用工具栏插入。',true);return true
  }
  addFiles(images,position).catch(error);return true
 }
 if(report)reviewPaste(report);
 else if(skipped)toast('有 '+skipped+' 张图片不在本站素材库，已跳过。请从 Mac 导入后再插入。',true);
 else if(images.length&&!hasImage)toast('已保留粘贴的文字，请单独插入图片。',true);
 // An image-only unsupported paste must not replace the current selection.
 return !hasText&&!hasImage
}
async function addFiles(files,position,libraryOnly=false){
 const active=editor,v=version,rows=[];
 // Clipboard insertion replaces a selection, unlike a drop at a fixed point.
 // A selection-only transaction does not increment the article's version.
 const selection=position===undefined&&!libraryOnly?active.view.state.selection:null;
 const nodes=await busy('正在插入图片…',async()=>{
  const result=[];
  for(const f of files){
   if(editor!==active||active?.isDestroyed)return [];
   const text=f.name||'图片 '+(rows.length+1);
   try{
    if(f.size>24000000)throw Error('超过 24 MB，请通过素材库导入。');
    const data=await new Promise((resolve,reject)=>{
     const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);
     reader.onerror=reader.onabort=()=>reject(Error('无法读取图片，请通过素材库导入。'));reader.readAsDataURL(f)
    });
    if(editor!==active||active?.isDestroyed)return [];
    const src=await call('importImage',{data});
    if(editor!==active||active?.isDestroyed)return [];
    rows.push({image:true,text,src,status:editorMedia.has(src)?'素材已存在':'已导入素材库'});
    editorMedia.add(src);
    result.push({type:'image',attrs:{src,alt:''}})
   }catch(e){rows.push({image:true,text,check:true,file:f,message:e.message,status:'导入失败'})}
  }
  return result
 });
 if(editor!==active||active?.isDestroyed)return;
 if(active.view)reviewPaste({rows,total:rows.length,issues:rows.length-nodes.length});
 if(!nodes.length)return;
 if(libraryOnly){toast('成功的图片已放入素材库，请选择插入位置。');return}
 if(version!==v)throw Error('文章已变化，图片已放入素材库，请重新选择插入位置。');
 if(selection&&!selection.eq(active.view.state.selection))
  throw Error('光标或选区已变化，图片已放入素材库，请重新选择插入位置。');
 // Give a batch its own undo step, separate from typing on either side.
 const boundary=({tr})=>{closeHistory(tr);return true};
 const chain=active.chain().focus().command(boundary);
 const at=selection?{from:selection.from,to:selection.to}:position;
 if(!chain.insertContentAt(at,nodes).run())throw Error('图片已导入素材库，请重新选择插入位置。');
 active.commands?.command(boundary)
}

let avatar='',appearance={},ephemeral={gh:'',cf:''},publishedMessage={},cfURL='';
const hint=(text,icon='Info')=>`<div class="hint">${ic(icon,17)}<span>${esc(text)}</span></div>`;
function renderAvatar(){html('#avatar',`<div class="row profile">${avatar?`<img src="${esc(avatar)}">`:`<span class="bubble">${ic('Feather',21)}</span>`}${btn('pick:avatar',avatar?'更换头像':'添加头像','Picture')}${avatar?btn('noavatar','移除','','clear'):''}</div>`)}
function settings(){
 const s=db.site;avatar=s.avatar;
 head('网站设置',btn('discard','还原修改','RotateCcw','clear')+previewBtn()+btn('save','保存设置','Check','primary'));
 html('#body',`<div class="content narrow">${pane('网站名片',`<div id="avatar"></div>
 <div class="two">${input('siteTitle','博客名称',s.title,'我的博客','','maxlength="70"')}${input('author','作者',s.author,'你的名字','','maxlength="60"')}</div>${input('subtitle','一句话介绍',s.subtitle,'写一句博客介绍','','maxlength="160"')}
 ${area('about','关于我',s.about,'用几句话介绍一下自己。','maxlength="12000" rows="4"')}${input('email','公开联系邮箱（选填）',s.email,'hello@example.com','填写后会展示在「关于」页。','type="email"')}`,'Feather')}
 ${pane('正式网址',input('url','网站地址',s.url,'https://blog.example.com','用于搜索引擎和 RSS 订阅，和实际域名绑定分开设置。')+btn('go:domain','前往绑定域名','Globe','link'),'Globe')}
 ${settingActions()}</div>`);
 renderAvatar();watchSettings()
}
function settingActions(){return `<div class="row muted">${ic('HardDrive',16)}设置自动保存在本机，下次发布后生效。</div>`}
function watchSettings(){$$('#body input,#body textarea,#body select').forEach(e=>e.addEventListener('input',()=>{settingDirty=true}))}
// An explicit save, navigation and a publish request can share one write.
// Compare both form reads against the same base: Swift may reorder object
// keys on the return trip, and the worker may normalise a URL or title.
let formPending=null,formReview=null;
async function reviewSettings(action,base,read){
 const scope=action==='saveSite'?'site':service(),space=workspaceID,tab=connTab;
 const latest=await call('load');
 if(db!==base||space!==workspaceID||tab!==connTab)throw Error('页面已变化，请重新检查设置。');
 const slice=x=>scope==='site'?x.site:x.connections[scope];
 const {changes,result}=mergeSettings(scope,slice(base),slice(read(base)),slice(latest));
 const names={title:'博客名称',author:'作者',subtitle:'一句话介绍',about:'关于我',email:'联系邮箱',url:'网站地址',avatar:'头像',theme:'博客主题',accent:'强调色',font:'字体',showTags:'显示标签',showDate:'显示日期',owner:'仓库所有者',repo:'仓库名',branch:'分支',accountId:'账户',project:'项目',domain:'域名',zoneId:'区域',host:'主机',port:'端口',user:'用户名',path:'网站目录',keyPath:'密钥文件位置',fingerprint:'主机指纹'};
 const value=(k,v)=>esc(typeof v==='boolean'?(v?'开启':'关闭'):k==='theme'?themes[v]?.[0]||v:v||'未填写');
 const fields=changes.map(({key,disk,mine,overlap})=>`<section><b>${esc(names[key])}${overlap?' · 两边都有修改':''}</b>
  <div class="two"><div><small>资料库中</small><p>${value(key,disk)}</p></div><div><small>本窗口</small><p>${value(key,mine)}</p></div></div><label class="mergeChoice"><input type="checkbox" data-merge="${esc(key)}" checked>使用本窗口的${esc(names[key])}</label></section>`).join('');
 formReview={action,base,scope,latest,space,page,tab,result,changes,read};
 show('处理设置冲突',`<p>「${esc(latest.site.title)}」刚刚有了新版本。${changes.length?'只合并勾选的字段。取消勾选即可沿用资料库中的值。':'当前表单与最新版没有待合并的差异。'}</p><div class="formDiff">${fields}</div>${hint('其他设置和文章沿用资料库最新版。不会写入访问令牌，也不会自动发布。','ShieldCheck')}`,
 btn('close','继续编辑','','clear')+(changes.length?btn('formDiscard','放弃本次修改','','redtext'):'')+btn('formKeep',changes.length?'合并所选修改':'载入最新版','Check','primary'),'formReview');
}
async function settleSettings(keep){
 const s=formReview;
 if(!s||s.base!==db||page!==s.page||connTab!==s.tab||workspaceID!==s.space||!$('.formReview'))throw Error('页面已变化，请重新保存。');
 const chosen=keep?$$('.formReview [data-merge]:checked').map(e=>e.dataset.merge):[];
 if(!chosen.length&&s.changes.length&&!await ask('放弃本次修改？','当前表单会重新载入资料库中的值。','放弃并载入',true))return;
 try{
  db=await busy('正在核对最新设置…',async()=>{
   if(!chosen.length)return call('load');
   const selected={...s.result};
   for(const {key,disk} of s.changes)if(!chosen.includes(key))selected[key]=disk;
   const payload=s.scope==='site'?{site:selected}:{connections:{...s.latest.connections,[s.scope]:selected}};
   return call(s.action,{...payload,rev:s.latest.rev});
  });
 }catch(e){
  if(!/资料已由另一个窗口更新/.test(e.message))throw e;
  await reviewSettings(s.action,s.base,s.read);throw Error('有新的修改，请再次核对。');
 }
 if(['gh','cf'].some(k=>Object.keys(db.connections[k]).some(f=>db.connections[k][f]!==s.base.connections[k][f])))ephemeral={gh:'',cf:''};
 formReview=null;settingDirty=false;connDirty=false;close();sidebar();
 if(page==='publish'){cfURL='';repos=[];projects=[];publishedMessage={};publish()}
 else if(page==='themes')themePage();else settings();
 toast(chosen.length?'已合并修改，其他字段保持最新。':'已载入最新设置。');
}
async function saveForm(action,read){
 if(formPending)return formPending;
 const site=action==='saveSite';
 if(site)settingDirty=true;else connDirty=true;
 formPending=(async()=>{
  for(;;){
   const base=db,sent=read(base);
   try{db=await call(action,{...sent,rev:base.rev})}
   catch(e){
    if(!/资料已由另一个窗口更新/.test(e.message))throw e;
    await reviewSettings(action,base,read);
    throw Error('设置有新版本，请在对比窗口选择要保留的修改。')
   }
   // Keep edits made while the worker was saving. Update only acknowledged fields.
   const unchanged=JSON.stringify(read(base))===JSON.stringify(sent);
   if(site&&page==='settings'&&!composing){
    for(const [key,id] of Object.entries({title:'siteTitle',author:'author',subtitle:'subtitle',about:'about',email:'email',url:'url'})){
     const field=$('#'+id);
     if(field&&field.value===sent.site[key]&&db.site[key]!==field.value)field.value=db.site[key];
    }
   }
   if(unchanged)break;
  }
  if(site){settingDirty=false;sidebar()}else connDirty=false;
 })();
 try{await formPending}finally{formPending=null}
}
async function saveSettings(){
 if(page!=='settings'&&!(page==='themes'&&$('#showTags')))return;
 return saveForm('saveSite',base=>{
  const site={...base.site};
  if(page==='settings'){
   if(!$('#email').validity.valid||(val('email').trim()&&!validContact(val('email').trim())))throw Error('请填写正确的联系邮箱或留空。');
   if(!val('siteTitle').trim())throw Error('请给博客起一个名字。');
   Object.assign(site,{title:val('siteTitle'),author:val('author'),about:val('about'),subtitle:val('subtitle'),email:val('email'),url:val('url'),avatar});
  }else Object.assign(site,appearance,{showTags:$('#showTags').checked,showDate:$('#showDate').checked});
  return {site}
 })
}
function oldThemes(){
 appearance={theme:db.site.theme,accent:db.site.accent,font:db.site.font};
 head('外观主题',previewBtn()+btn('save','保存外观','Check','primary'));
 html('#body',`<div class="content">${section('选择博客主题','用同一批文章尝试不同的版式。切换主题会保留正文、封面和标签。')}
 <div class="themegrid"></div>
 ${pane('排版与配色',`<div class="two"><div class="field"><span>强调色</span><div id="swatches"></div></div>
 <div class="field"><span>正文字体</span><div id="fonts" class="seg"></div></div></div>
 ${check('showDate','显示文章日期',db.site.showDate)}${check('showTags','显示文章标签',db.site.showTags)}`,'Brush')}${settingActions()}</div>`);syncThemes();watchSettings();
}
function syncThemes(){
 const t=appearance.theme;
 html('.themegrid',Object.entries(themes).map(([key,[title,desc]])=>`<button data-do="theme:${key}" class="theme ${key===t?'selected':''}"><img src="art/${key}.webp"><div><h3>${title}${key===t?ic('CheckCircle2',19):''}</h3><p>${desc}</p></div></button>`).join(''));
 html('#swatches',`<div class="row">${['','#6c58df','#3269b5','#138073','#ad5134','#af4871'].map(c=>`<button data-do="color:${c}" style="background:${c||themes[t][2]}" class="swatch ${appearance.accent===c?'selected':''}" title="${c||'主题默认色'}">${appearance.accent===c?ic('Check',14):''}</button>`).join('')}<input type="color" id="customColor" value="${appearance.accent||themes[t][2]}" aria-label="自选颜色" title="自选颜色"></div>`);
 $('#customColor').onchange=e=>{appearance.accent=e.target.value;settingDirty=true;syncThemes()};
 localCards();
 html('#fonts',[['default','主题默认'],['serif','宋体'],['sans','黑体']].map(([s,t])=>btn('font:'+s,t,'',appearance.font===s?'active':'')).join(''))
}
const pagesURL={cf:'https://dash.cloudflare.com/profile/api-tokens',gh:'https://github.com/settings/personal-access-tokens/new',cfHelp:'https://developers.cloudflare.com/pages/configuration/custom-domains/',ghHelp:'https://docs.github.com/zh/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens',cfPanel:'https://dash.cloudflare.com/',ghPanel:'https://github.com/new',astro:'https://docs.astro.build/zh-cn/getting-started/'};
const tabTitles={cf:'Cloudflare',gh:'GitHub',ssh:'服务器',domain:'自定义域名',log:'发布记录'};
let repos=[];
const ops={ghList:'获取仓库列表',ghVerify:'重新核验 GitHub',sshVerify:'重新核验服务器',ghTest:'测试连接',ghCreate:'创建私有仓库',ghPush:'同步到 GitHub',cfTest:'连接并获取项目',cfCreate:'创建项目',cfDeploy:'发布到 Cloudflare',cfVerify:'重新核验',cfReconcile:'确认当前部署',cfDomain:'绑定域名',cfDNS:'添加 CNAME',cfCheck:'检查状态',sshTest:'测试连接',sshPush:'上传到服务器'};
const service=()=>connTab==='domain'?'cf':connTab;
const services=(a,icon,primary=false)=>btn('remote:'+a,ops[a],icon,primary?'primary':'');
const divider=()=>'<div class="divider"></div>';
function tokenControl(k){
 return `<div class="token">${input('token',tabTitles[k]+' 访问令牌',ephemeral[k],tokens[k]?'已存入 Mac 钥匙串，留空使用':'在这里粘贴令牌','','type="password" autocomplete="off" spellcheck="false"')}
 <div class="row wrap">${btn('web:'+k,'获取令牌','ArrowUpRight','link')}${btn('store','存入钥匙串','KeyRound','clear')}${tokens[k]?btn('forget','忘记令牌','','clear redtext'):''}</div></div>`;
}
function rememberProject(c,host,source,branch){
 if(!c?.accountId||!c.project||!host)return
 const match=p=>p.name===c.project&&p.accountId===c.accountId
 const prior=projects.find(match)
 const cached={direct:true,...prior,accountId:c.accountId,name:c.project,domain:host,
  checkedAt:new Date().toISOString(),source,branch:branch||prior?.branch}
 projects=prior?projects.map(p=>match(p)?cached:p):[cached,...projects]
 cfURL=host
}
function projectSource(c){
 if(!cfURL)return ''
 const cached=projects.find(p=>p.name===c.project&&p.accountId===c.accountId&&p.domain===cfURL)
 const receipt=publicationList(db).find(r=>r.action==='cfDeploy'&&r.accountId===c.accountId&&r.target===c.project&&!r.pending&&!r.failed&&!r.archived)
 const time=receipt?.checkedAt||receipt?.time
 const remote=cached?.checkedAt&&(!time||cached.checkedAt>=time)
 const stamp=remote?cached.checkedAt:time
 return '<small class="pubSource">'+esc(cfURL)+'　·　'+esc(remote?cached.source||'项目列表':'部署回执')+(stamp?'　'+esc(fmt(stamp)):'')+'</small>'
}
function deploymentPanel(c){
 const waiting=pendingDeployment(db,c);
 if(!waiting)return '';
 if(!waiting.deploymentId)return hint('旧版未保存此次部署的编号。请先在 Pages 控制台核对上线状态。','Info');
 const change=waiting.reconcile;
 if(change?.reason==='address'){
  return `<div class="pubAlert"><b>同名项目的正式地址已改变</b><small>原地址　${esc(waiting.url)}</small><small>现地址　${esc(change.host)}</small><small>原部署　${esc(waiting.deploymentId)}</small><p>原任务仍在暂停。请在控制台核对账户、项目和原部署。如确定无法继续核验，可仅归档本机任务。</p>${btn('web:cfPanel','打开控制台','ArrowUpRight','link')}${btn('cfArchive','归档为结果未知','ArchiveRestore')}</div>`
 }
 if(change?.current){
  const reason=change.reason==='missing'?'原部署记录不可用':'原部署已完成，但正式部署不同';
  return `<div class="pubAlert"><b>${reason}</b><small>原编号　${esc(waiting.deploymentId)}</small><small>正式部署　${esc(change.current)}</small><p>请先在控制台确认正式地址与编号。重新核对后仅更新本机记录，不会再次上传。</p>${btn('web:cfPanel','打开控制台','ArrowUpRight','link')}${services('cfReconcile','ArrowLeftRight')}</div>`
 }
 return hint('上次部署仍待确认（'+fmt(waiting.time)+'）。重新核验只会查询原部署，不会再次上传。','RefreshCw')
}
function deployButton(c){
 return pendingDeployment(db,c)?.deploymentId
  ?services('cfVerify','RefreshCw',true):services('cfDeploy','CloudUpload',true)
}
function publicationHistory(){
 const recent=db.publishLog||[];
 const older=(db.publishTargets||[]).filter(l=>(l.time||l.pending)&&
  !recent.some(r=>r.time===l.time&&r.action===l.action&&r.deploymentId===l.deploymentId&&r.target===l.target&&r.accountId===l.accountId));
 return [...recent,...older]
}
function publishedOrigin(value){
 try{
  const home=new URL(value)
  if(/^https?:$/.test(home.protocol)&&!home.username&&!home.password&&home.pathname==='/'&&!home.search&&!home.hash)return home.origin
 }catch{}
 return ''
}
function publicationFlow(l,tab,origin){
 const fromHistory=l.reconciled||l.legacy
 const official=tab==='cf'&&!l.pending&&!l.failed&&!l.estimated&&(l.generated||l.checkedAt||l.reconciled)
 const transfer=fromHistory?'无本机记录':l.partial?'部分完成':l.pending&&tab!=='cf'?'待核验':l.failed&&tab!=='cf'?'未确认':tab==='gh'?'源码已同步':'已传送'
 const deployment=l.archived?'结果未知':l.superseded?'已被替代':tab==='gh'?'托管平台核对':tab==='ssh'?'需自行核对':l.failed?'未上线':l.pending?'待核验':l.estimated?'清单待核对':official?'正式部署已核验':'历史回执'
 const steps=[['生成',l.generated?'已生成':'历史清单',l.generated],['传输',transfer,!fromHistory&&!l.partial&&(!l.pending&&!l.failed||tab==='cf')],
  ['部署',deployment,official],['网址复核',!origin?'未记录':origin.startsWith('https:')?'本页未查':'仅手动',false]]
 const flow=steps.map(([label,state,done],i)=>'<li class="'+(done?'done':'')+'"><span>'+label+'</span><b'+(i===3?' class="urlStep"':'')+'>'+state+'</b></li>').join('')
 const sample=l.slugs?.find(slug=>/^[a-z0-9-]+$/.test(slug))
 const check=origin.startsWith('https:')?btn('urlCheck:'+encodeURIComponent(origin+'/'),'检查首页','RefreshCw','link')+
  (sample&&!l.estimated&&!l.pending&&!l.failed?btn('urlCheck:'+encodeURIComponent(origin+'/posts/'+sample+'/'),'抽查首篇','RefreshCw','link'):''):''
 return '<ol class="publicationFlow" aria-label="发布进度">'+flow+'</ol>'+
  (origin?'<div class="pubAddress"><small>'+esc(origin)+'</small>'+check+'</div>':'')+
  (origin.startsWith('http:')?'<small>HTTP 地址仅供复制，请在浏览器手动复查。</small>':'')+
  '<output class="pubCheck" aria-live="polite"></output>'
}
function retiredLinks(l,tab,origin){
 if(!l.withdrawn?.length||l.pending||l.failed||l.archived||l.superseded||tab==='gh')return ''
 return l.withdrawn.filter(s=>/^[a-z0-9-]+$/.test(s)).map(slug=>{
  const known=l.withdrawnURLs
  const prior=known?publishedOrigin(known[slug]):origin
  if(!prior)return '<small>/posts/'+esc(slug)+'/ · 原域名未知，无法核实</small>'
  const url=prior+'/posts/'+slug+'/'
  const note=known?'原网址':'旧版记录仅有当时的站点地址，原域名未核实'
  const controls=prior.startsWith('https:')?
    btn('verifyOld:'+encodeURIComponent(url),'浏览器复查','ExternalLink','link')+btn('urlCheck:'+encodeURIComponent(url),'检查响应','RefreshCw','link'):
    '<small>HTTP 地址仅供复制，请手动复查。</small>'
  return '<div class="pubAddress"><small>'+note+'　'+esc(url)+'</small>'+controls+'</div>'
 }).join('')
}
async function checkPublishedURL(arg,el){
 const url=new URL(decodeURIComponent(arg))
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!/^\/(posts\/[a-z0-9-]+\/)?$/.test(url.pathname))throw Error('仅支持发布记录中的 HTTPS 首页和文章。')
 const row=el?.closest('.pubRecord')
 if(!row||!await ask('检查这个网址的响应？',url.href+'\n\n将向此地址发送一次不带令牌的请求，服务商可能计入访问量。仅查看响应状态，不能证明文章已更新或已撤下。结果仅在本页显示。','确认检查'))return
 if(!row.isConnected||page!=='publish'||connTab!=='log')return
 const status=row.querySelector('.urlStep'),output=row.querySelector('.pubCheck')
 status.textContent='检查中'
 try{
  const result=await busy('正在检查网址…',()=>call('publishURLCheck',{url:url.href,confirmed:true}))
  status.textContent=result.status?'HTTP '+result.status:'未核实'
  output.textContent=fmt(new Date().toISOString())+'　'+url.href+'　'+result.message
 }catch(e){
  status.textContent='未核实'
  output.textContent=url.href+'　'+e.message
 }
}
function publicationRow(l){
 const current=db.connections.cf;
 const tab={ghPush:'gh',sshPush:'ssh',cfDeploy:'cf'}[l.action];
 const selected=tab==='cf'?l.target===current.project&&l.accountId===current.accountId:
  !!l.jobId&&pendingTransfer(db,l.action,db.connections[tab])?.jobId===l.jobId;
 const active=l.pending&&tab;
 const status=l.archived?'已归档 · 结果未知':l.superseded?'已被替代':l.failed?'未上线':l.reconcile?'需核对':l.pending?'待核验':l.partial?'部分上传':
  l.estimated?'待补清单':tab==='gh'?'源码已同步':tab==='cf'?(l.checkedAt||l.reconciled?'正式部署已核验':'部署已完成'):l.checkedAt?'服务器文件已核验':'已上传';
 const details=[l.accountId&&'账户　'+l.accountId,l.deploymentId&&'部署　'+l.deploymentId,
  l.commit&&'提交　'+l.commit,l.superseded&&(tab==='gh'?'当前提交　':'当前部署　')+l.superseded,l.url,l.checkedAt&&'核验于 '+fmt(l.checkedAt),
  l.previousPagesURL&&'原 Pages 地址　'+l.previousPagesURL,
  l.observedHost&&'核对时的项目地址　'+l.observedHost,l.observedDeployment&&'当时的正式部署　'+l.observedDeployment,
  l.estimated&&'部署已有变化，以下仅为本机历史网址。',l.pending&&!selected&&'先在对应连接中切回此目标，再重新核验。',
  l.progress&&'核验 '+l.progress.matched+' / '+l.progress.total+' 个文件 · 缺少 '+l.progress.missing+' · 内容变化 '+l.progress.changed,
  l.unrecognized?.length&&'来源待确认，已保留 '+l.unrecognized.join('、')].filter(Boolean);
 const addresses=(rows,title)=>Array.isArray(rows)&&rows.length?`<p><b>${title} · ${rows.length}</b>${rows.map(slug=>'<small>/posts/'+esc(slug)+'/</small>').join('')}</p>`:'';
 const origin=publishedOrigin(l.siteURL||(tab==='cf'?l.url:''))
 const retired=retiredLinks(l,tab,origin)
 const info=details.map(d=>'<small>'+esc(d)+'</small>').join('')+
  addresses(l.slugs,l.estimated?'可能涉及的旧地址':'本次清单')+addresses(l.withdrawn,l.pending||l.failed||l.archived?'计划撤下':'撤下地址')+addresses(l.changes?.retained,'仍可访问')+retired;
 const go=active?btn('tab:'+tab,selected?'去核验':'切回目标','RefreshCw','link'):l.url&&/^https:\/\//.test(l.url)?btn('visit:'+encodeURIComponent(l.url),'查看','ExternalLink','link'):'';
 const channel={ghPush:'GitHub',cfDeploy:'Cloudflare Pages',sshPush:'SFTP'}[l.action]||'网站';
 const counts=l.changes?['新增 '+l.changes.added.length,'更新 '+l.changes.updated.length,'撤下 '+l.changes.removed.length].join('　'):(l.ids?.length||0)+' 篇';
 return `<article class="pubRecord"><div class="row"><span class="badge ${l.failed||l.pending||l.estimated||l.partial?'draft':'ready'}">${status}</span><b>${channel}</b><span class="spacer"></span>${go}</div>
 <strong>${esc(l.target)}</strong>
 <small>${fmt(l.time)}　${l.estimated?'清单待核对':counts}</small>
 ${publicationFlow(l,tab,origin)}
 ${info?'<details><summary>目标与网址清单</summary>'+info+'</details>':''}</article>`
}
function publicationCenter(){
 const items=publicationHistory()
 if(!items.length)return pane('发布记录',empty('还没有发布记录','首次提交后，这里会列出目标、时间、上线状态和网址清单。','','History'),'History')
 const pending=items.filter(l=>l.pending),done=items.filter(l=>!l.pending);
 const group=(rows,label)=>rows.length?`<section class="pubGroup"><small>${label} · ${rows.length}</small>${rows.map(publicationRow).join('')}</section>`:'';
 return pane('发布记录',group(pending,'需要核验')+group(done,'近期提交与各目标最后记录'),'History','按发布目标保留提交、部署和中断记录。源码同步和文件上传完成后，还需核对网站是否已更新。')
}
function renderConnection(selected,controlsOnly=false){
 const k=service(),v=selected||db.connections[k],t=connTab;
 if(t==='log')return publicationCenter();
 const gh=t==='gh',cf=t==='cf',domain=t==='domain';
 let fields='',links='',buttons='',desc='',title='',guide='',state='';
 if(cf||domain){
  title=cf?'Cloudflare Pages':'绑定已有域名';
  desc=cf?'适合首次上线。选择直接上传项目，星笺会生成网站并上传静态文件，无需 GitHub。':'先发布到 Cloudflare Pages，再将你已拥有的域名关联到这个项目。';
  guide='令牌需要账户的 Cloudflare Pages 编辑权限。'+(domain?'自动添加 DNS 还需要区域读取和 DNS 编辑权限。':'填写令牌后点「连接并获取项目」，再选择已有项目或输入新项目名。');
  fields=`<div class="two">${input('accountId','账户 ID',v.accountId,'仅一个账户时可自动查找') }${input('project','Pages 项目名',v.project,'例如 my-first-blog')}</div>`;
  if(projects.some(o=>o.accountId===v.accountId))fields+=label('选择已有项目',`<select id="chooseProject"><option value="">选择一个项目…</option>${projects.filter(o=>o.accountId===v.accountId).map(o=>`<option value="${esc(o.name)}">${esc(o.name)} · ${o.direct?'直接上传':'Git 集成'}</option>`).join('')}</select>`);
  if(domain){
   fields+=`<div class="two">${input('domain','自定义域名',v.domain,'blog.example.com')}${input('zoneId','区域 ID（选填）',v.zoneId,'可自动查找')}</div>`;
   fields+=hint('先绑定域名，再添加解析。外部 DNS 请到域名服务商新增 CNAME，指向项目的实际 pages.dev 地址。根域名需先将区域托管至 Cloudflare。');
   buttons=services('cfCheck','RefreshCw')+services('cfDomain','Link',true)+services('cfDNS','Plus');
   links=btn('setDomain','设为网站正式地址','Globe','link')+btn('web:cfHelp','域名指南','ArrowUpRight','link');
  }else{
   state='<div id="deploymentState">'+deploymentPanel(v)+projectSource(v)+'</div>';
   buttons=services('cfTest','RefreshCw')+services('cfCreate','Plus')+'<span id="deployButton">'+deployButton(v)+'</span>';
   links=btn('tab:domain','绑定域名','Globe','link')+btn('web:cfPanel','打开控制台','ArrowUpRight','link')+btn('setDomain','使用 Pages 网址','Globe','link','',cfURL?'':'hidden');
  }
 }else if(gh){
  title='GitHub 源码仓库';desc='同步可独立构建的 Astro 源码。支持空仓库和由星笺管理的仓库，采用本机向远端单向同步。';
  guide='创建细粒度令牌，限定目标仓库，授予 Contents 读写。若需要新建仓库，还需创建仓库的权限。';
  fields=`<div class="two">${input('owner','用户名或组织',v.owner,'默认使用登录账号')}${input('repo','仓库名称',v.repo,'my-blog')}</div>${input('branch','分支名称',v.branch,'默认分支','初次同步请使用空仓库，不要勾选添加 README。留空时会查找并记住当前默认分支。')}`;
  if(repos.length)fields+=label('选择已有仓库',`<select id="chooseRepo"><option value="">按最近更新排序…</option>${repos.map((o,i)=>`<option value="${i}">${esc(o.owner+'/'+o.repo)} · ${o.private?'私有':'公开'}</option>`).join('')}</select>`);
  fields+=services('ghList','FolderOpen');
  buttons=services('ghTest','RefreshCw')+services('ghCreate','Plus')+services('ghPush','Upload',true);links=btn('web:ghHelp','令牌指南','ArrowUpRight','link')+btn('web:ghPanel','在 GitHub 创建仓库','ArrowUpRight','link');
 }else{
  title='SFTP 服务器';desc='将静态网页上传至你已配置好的网站根目录。支持 SSH 密钥或 Mac 上运行的 SSH 代理。';
  guide='首次连接请向服务器提供商核实主机指纹。网站目录需已存在，且当前用户有写入权限。';
  fields=`<div class="two">${input('host','主机名或 IP',v.host,'example.com')}${input('port','端口',v.port||22,'22')}${input('user','用户名',v.user,'blog')}${input('path','网站目录',v.path,'/var/www/blog')}</div>
  ${input('fingerprint','主机 SHA256 指纹（已信任可留空）',v.fingerprint,'SHA256:…','请从主机服务商处独立核对。')}
  <div class="filepick">${input('keyPath','SSH 私钥位置（可选）',v.keyPath,'默认使用已有密钥或 SSH 代理')}${btn('pickKey','选择','FolderOpen')}</div>`;
  buttons=services('sshTest','RefreshCw')+services('sshPush','Upload',true);
 }
 const channel=gh?'ghPush':cf?'cfDeploy':t==='ssh'?'sshPush':'';
 const waiting=cf?pendingDeployment(db,v):pendingTransfer(db,channel,v);
 if(gh||t==='ssh'){
  const verify=gh?'ghVerify':'sshVerify';
  if(waiting){
   state=`<div class="pubAlert"><b>上次传输还需核验</b><small>${esc(waiting.target)}　·　${fmt(waiting.time)}</small><p>远端可能已经收到部分或全部内容。请先只读核验，再决定是否重新发布或撤下。</p></div>`;
   buttons=services(verify,'RefreshCw',true);
  }else if(publicationList(db).some(e=>e.pending&&e.action===channel))links+=btn('tab:log','其他目标待核验','History','link')
 }
 if(channel&&!waiting&&ready().length)links+=btn('remote:'+channel,'查看发布差异','ArrowLeftRight','link');
 if(channel&&!waiting&&(gh||(channel==='sshPush'&&db.sftpState)||publicationList(db).some(e=>e.action===channel&&!e.failed&&(e.ids?.length||e.slugs?.length)))){
  const recover=gh&&!publicationList(db).some(e=>e.action==='ghPush'&&!e.failed&&e.full?.toLowerCase()===(v.owner+'/'+v.repo).toLowerCase()&&e.branch===v.branch)
  const text=recover?'只读核对仓库与待撤文章':'核对待撤下的文章'
  if(gh&&!ready().length)buttons=services('ghTest','RefreshCw')+services('ghCreate','Plus')+btn('retire:'+channel,text,'ArchiveRestore','primary')
  else links+=btn('retire:'+channel,text,'ArchiveRestore','link')
 }
 const controls=`${state}<div class="row wrap links">${links}</div>${divider()}<div class="row wrap actions">${buttons}</div>`
 if(controlsOnly)return controls
 const msg=publishedMessage[t];
 return pane(title,`${hint(guide,'ShieldCheck')}${t!=='ssh'?tokenControl(k):''}${fields}<div id="publishActions">${controls}</div>${msg?`<div class="result ${msg.error?'failed':''}">${esc(msg.message)}${msg.url?btn('visit:'+encodeURIComponent(msg.url),'打开','ExternalLink','link'):''}${msg.receipt?btn('tab:log','查看进度与网址','History','link'):''}</div>`:''}`,gh?'Folder':cf?'Cloud':domain?'Globe':'Server',desc);
}
function checklist(){
 const r=ready();return `<div class="checklist">${pane('本次发布清单',`<strong>${r.length} <small>篇可发布</small></strong><div class="cleanlist">${r.slice(0,8).map(o=>btn('edit:'+o.id,o.title,'Check','clear')).join('')}${r.length>8?'<small>还有 '+(r.length-8)+' 篇</small>':''}</div>
 <p>${r.length?'只包含上方文章、站点公开资料与被引用的图片。':'在文章编辑器点「设为可发布」即可加入。'}草稿和示例不会上传。</p>
 ${!db.site.url?hint('尚未设置正式网址，RSS 和站点地图暂不可用。','Globe'):`<small class="muted">${esc(db.site.url)}</small>`}
 ${btn('firstRun','首发向导','HelpCircle','full')}${btn('audit','发布检查','ClipboardCheck','full')}${r.length?btn('production','预览发布版','Eye','full'):''}${btn('export','导出静态网站','Download','full')}${btn('go:settings','网站设置','Settings2','clear full')}`,'List')}
 ${hint('点发布时先核对目标与差异，确认后才上传。GitHub 和 Pages 预览会读取远端信息。','Lock')}</div>`
}
function publish(){
 if(!cfURL)cfURL=projectAddress(db.connections.cf,{},projects,publicationList(db));
 head('发布与连接',btn('wizard','连接指南','HelpCircle','clear')+previewBtn()+btn('save','保存配置','Save'));
 html('#body',`<div class="content publishing"><div class="tabs">${Object.entries(tabTitles).map(([k,t])=>btn('tab:'+k,t,'','tab '+(connTab===k?'active':''))).join('')}</div><div class="publishgrid"><div id="account">${renderConnection()}</div>${checklist()}</div></div>`);
 $$('#account select').forEach(enhancePicker);
 function updateTarget(){
  const k=service()
  if(k==='log')return
  const selected={...db.connections[k]}
  for(const id of Object.keys(selected))if($('#'+id))selected[id]=val(id).trim()
  if(k==='cf')cfURL=projectAddress(selected,{},projects,publicationList(db))
  html('#publishActions',renderConnection(selected,true))
 }
 $('#account').refreshTarget=updateTarget
 $('#account').oninput=e=>{
  const id=e.target.id;
  if(id==='token'){ephemeral[service()]=e.target.value;if(service()==='gh'){repos=[];$('#chooseRepo-trigger')?.closest('label')?.remove()}else projects=[]}
  else connDirty=true;
  if(service()==='cf'&&['accountId','project','token'].includes(id)){
   if(id!=='project'){
    projects=[];$('#chooseProject-trigger')?.closest('label')?.remove();
   }
  }
  if(id!=='token'||service()==='cf')updateTarget()
  delete publishedMessage[connTab];$('#account .result')?.remove()
 };
 if($('#chooseRepo'))$('#chooseRepo').onchange=e=>{const r=repos[e.target.value];if(r){for(const f of ['owner','repo','branch'])$('#'+f).value=r[f];connDirty=true;updateTarget();}};
 if($('#chooseProject'))$('#chooseProject').onchange=e=>{if(e.target.value){$('#project').value=e.target.value;updateTarget();connDirty=true}};
}
async function saveConn(){
 const k=service();if(k==='log')return;
 await saveForm('saveConnections',base=>{
  const c=JSON.parse(JSON.stringify(base.connections));
  for(const f in c[k])if($('#'+f))c[k][f]=val(f).trim();
  if($('#token'))ephemeral[k]=val('token');
  return {connections:c}
 })
 $('#account')?.refreshTarget?.()
}
function uploadNote(){
 return '本次包含 '+ready().length+' 篇文章、站点公开资料和引用图片。草稿、示例及未使用的素材不上传。'+(db.site.email?' 联系邮箱也将公开。':'')+'\n'+ready().map(o=>'• '+o.title).join('\n')
}
function publicationChanges(review){
 const r=review.changes
 const indexed=new Map(ready().map(o=>[o.slug,o.title]))
 const groups=[['removed','待撤下','Minus'],['retained','原地址保留','Info'],['added','新增','Plus'],['updated','更新','PenLine'],['unknown','旧版缺少对照','History'],['unchanged','正文与设置未改','Check']];
 const count=(n,label,cls)=>`<div class="${cls}"><b>${n}</b><small>${label}</small></div>`;
 return `<div class="pubCounts">${count(r.added.length,'新增','new')}${count(r.updated.length,'更新','edit')}${count(r.removed.length,'待撤下','remove')}</div><div class="pubChanges">`+
  groups.filter(([name])=>r[name].length).map(([name,label,icon])=>`<details class="${name}" ${['removed','retained'].includes(name)||name!=='unchanged'&&r[name].length<=8?'open':''}>
   <summary>${ic(icon,15)} ${label} · ${r[name].length}</summary>
   ${r[name].map(slug=>`<div>${indexed.has(slug)?'<b>'+esc(indexed.get(slug))+'</b>':''}<small>/posts/${esc(slug)}/</small></div>`).join('')}</details>`).join('')+'</div>'
}
function targetChanges(review){
 if(review.changedHost)return '正式地址已从 '+review.changedHost+' 变为 '+review.resolved.host+'。请确认当前项目归属，原站地址可能继续保留。';
 if(review.changedDeployment&&!review.resolved?.current)return '未能读取正式部署编号，请先在 Pages 控制台核对后再继续。';
 if(review.changedDeployment)return '正式部署已变化，当前编号为 '+review.resolved.current+'。这里只能对照本机上次清单，请先核对其他人修改的内容。';
 if(review.estimated)return '当前部署没有完整的本机记录。下方撤下范围按已知历史估算，其他线上内容也可能被覆盖。';
 return ''
}
function showPublicationReview(action,review,approve){
 const gh=action==='ghPush',cf=action==='cfDeploy',extra=targetChanges(review),remoteInfo=review.resolved;
 const visibility=gh?(remoteInfo.private?'私有仓库':'公开仓库')+'　·　'+(remoteInfo.head?'版本 '+remoteInfo.head.slice(0,7):'空仓库'):
  cf?'账户 '+db.connections.cf.accountId+(remoteInfo.branch?'　·　'+remoteInfo.branch:''):'服务器目录 · 未连接远端';
 const source=gh?'源码包含文章日期、标签和更新记录，即使网站隐藏这些字段。公开仓库中的源码和历史可被所有人查看。':
   cf?'将替换正式站点。部署完成后可在发布记录核验上线状态。':'仅上传当前网站和确认撤下的页面，其他旧文件不会自动移除。';
 const prior=review.recovered?'已根据 GitHub 最新提交重新核对受管文章，以下为更新后的差异。':review.priorTime?'对照 '+fmt(review.priorTime)+' 的本机清单':review.wasPublished?'对照本机保存的历史网址':'首次在本机记录该目标，现有远端内容未计入差异。';
 const style=review.siteChanged===true?'　站点资料或外观有变化，可能影响每个页面。':'';
 const changes=publicationChanges(review);
 show('发布差异',`<div class="pubTarget"><small>${esc(visibility)}</small><b>${esc(review.target)}</b></div>
   ${extra?'<div class="pubAlert">'+esc(extra)+'</div>':''}
   ${changes}
   <p class="pubContext">${esc(prior+style)}</p>${hint(source,gh?'ShieldCheck':'Info')}
   <small>尚未上传。草稿、示例和未引用素材不会上传。${db.site.email?'联系邮箱将公开。':''}</small>`,
   btn('close','取消')+'<button id="pubApprove" class="primary">继续核对</button>','pubReview')
 $('#pubApprove').onclick=()=>{close();approve().catch(error)}
}
async function reviewPublish(action,retire=false){
 const k=service(),t=connTab;
 const read={ghPush:'ghReview',cfDeploy:'cfReview',sshPush:'publicationReview'}[action];
 if(!read||({ghPush:'gh',cfDeploy:'cf',sshPush:'ssh'})[action]!==t)throw Error('请选择对应的发布渠道。');
 await saveConn();
 if(connTab!==t||page!=='publish'||moving||closing)throw Error('连接设置已改变，请重试。')
 const snapshot=db,credential=ephemeral[k],p={...db.connections[k]};
 if(k!=='ssh'&&!credential&&!tokens[k])throw Error('请先填写访问令牌，或从本机钥匙串中读取。');
 if(!ready().length&&!retire)throw Error('没有可发布文章。如需撤下最后一篇，请选择「核对待撤下的文章」。');
 function valid(){
   if(page!=='publish'||connTab!==t||moving||closing||preparing||confirmResolve||connDirty||db!==snapshot||credential!==ephemeral[k])
     throw Error('连接设置已改变，请重新核对目标。')
 }
 const review=await busy(k==='ssh'?'正在比对本机记录…':'正在读取目标并比对本机记录…',()=>call(read,{...p,token:credential||'',rev:snapshot.rev,retire}));
 valid();
 if(k==='cf'){
   rememberProject(p,review.resolved.host,'项目核对',review.resolved.branch)
   $('#account')?.refreshTarget?.()
 }
 showPublicationReview(action,review,async()=>{
   valid();
   const changed=targetChanges(review)
   if(changed&&!await ask('确认正式部署的变化？',changed+'\n\n目标　'+review.target+'\n本次将在新目标上继续核对发布范围。','确认已核对',true))return;
   valid();
   return remote(action,retire,review)
 })
}
async function reconcilePages(){
 await saveConn()
 const snapshot=db,c=db.connections.cf,credential=ephemeral.cf
 const waiting=pendingDeployment(db,c),now=waiting?.reconcile?.current;
 if(!now||!waiting.deploymentId)throw Error('请先重新核验当前项目。');
 if(!credential&&!tokens.cf)throw Error('请先填写 Cloudflare 访问令牌。');
 const msg='账户　'+c.accountId+'\n项目　'+c.project+'\n地址　'+waiting.url+'\n原编号　'+waiting.deploymentId+'\n正式部署　'+now+
   '\n\n请先在 Pages 控制台核对。星笺会重新读取正式部署并保留旧记录。若本机找不到该部署的文章清单，下次会显示已知旧网址并再次提醒。不会上传网站。'
 if(!await ask('按当前正式部署更新本机记录？',msg,'核对并更新'))return;
 if(db!==snapshot||connTab!=='cf'||page!=='publish'||connDirty||credential!==ephemeral.cf||moving||closing)throw Error('连接设置已改变，请重新核验。')
 const result=await busy('正在核对当前正式部署…',()=>call('cfReconcile',{...c,token:credential||'',rev:snapshot.rev,current:now,prior:waiting.deploymentId,confirmed:true}))
 db=result.db;cfURL=projectAddress(c,result,projects,publicationList(db));
 rememberProject(c,cfURL,'部署核对')
 publishedMessage.cf={message:result.message,url:result.url};publish();toast(result.message)
}
async function archivePages(){
 await saveConn()
 const snapshot=db,c=db.connections.cf,job=pendingDeployment(db,c),change=job?.reconcile
 if(connTab!=='cf'||change?.reason!=='address')throw Error('请先重新核验当前项目。')
 const message='账户　'+c.accountId+'\n项目　'+c.project+'\n原地址　'+job.url+'\n原部署　'+job.deploymentId+
  '\n现地址　https://'+change.host+'\n当前正式部署　'+(change.current||'未取得编号')+
  '\n\n请先在 Pages 控制台核对以上信息。归档仅结束本机待核验状态，原部署是否上线仍未知。不会上传或关闭远端部署，下次发布需要重新核对目标。'
 if(!await ask('将旧任务归档为结果未知？',message,'已核对，归档',true))return
 if(db!==snapshot||connTab!=='cf'||page!=='publish'||connDirty||moving||closing)throw Error('连接设置已改变，请重新核验。')
 const result=await busy('正在归档本机记录…',()=>call('cfArchive',{accountId:c.accountId,project:c.project,rev:snapshot.rev,confirmed:true,prior:job.deploymentId,host:change.host,current:change.current}))
 db=result.db
 cfURL=projectAddress(c,{},projects,publicationList(db))
 publishedMessage.cf={message:result.message};publish();toast(result.message)
}
async function remote(action,retire=false,reviewed=null){
 const k=service(),t=connTab;
 if(!reviewed)await saveConn();
 const snapshot=db,credential=ephemeral[k],p={...db.connections[k]};
 function checkTarget(){
  if(page!=='publish'||connTab!==t||moving||closing||preparing||confirmResolve||connDirty||db!==snapshot||credential!==ephemeral[k])
   throw Error('页面或连接设置已改变，请重新核对目标。');
 }
 checkTarget();
 const sendSite=['ghPush','sshPush','cfDeploy'].includes(action);
 if(k!=='ssh'&&!ephemeral[k]&&!tokens[k])throw Error('请先填写访问令牌，或从本机钥匙串中读取。');
 if(sendSite&&!ready().length&&!retire)throw Error('还没有可发布的文章。如需撤下最后一篇，请选择「核对待撤下的文章」。');
 const notes={
  ghVerify:`将只读查询 ${p.owner}/${p.repo} 的提交和托管源码，并更新本机记录。不会推送更改。`,
  sshVerify:`将只读核对 ${p.user}@${p.host} 的 ${p.path} 中上次传输的文件，并更新本机记录。不会上传或删除。`,
  ghCreate:`将在 ${p.owner||'当前账号'} 创建私有空仓库 ${p.repo||'（未填）'}。不上传文章。`,
  ghPush:`将提交到 ${p.owner||'当前账号'}/${p.repo} 的 ${p.branch||'默认'} 分支。公开仓库中的源码可被所有人看到。旧版托管文件将更新或从最新提交移除，历史保留。若已配置自动部署，也可能触发上线。`,
  cfCreate:`将在账户 ${p.accountId} 中创建直接上传项目 ${p.project}，不上传文章。`,
  cfDeploy:`将更新账户 ${p.accountId} 的 ${p.project} 正式站点。公开网页将替换上次版本，原有的其他文件也可能下线。`,
  cfDomain:`将域名 ${p.domain} 绑定到 ${p.project}，可能启动证书验证，解析记录需另行确认。`,
  cfDNS:`将为 ${p.domain} 新建指向 ${p.project} 实际 Pages 子域名的 CNAME。可能改变网站流量去向，已有记录不会覆盖。`,
  sshPush:`将向 ${p.user}@${p.host}:${p.port} 的 ${p.path} 上传网页并覆盖同名文件。上传文件允许公开读取，旧文件不会自动清除，旧文章可能仍能访问。`
 };
 if(['cfCreate','cfDeploy','cfDomain','cfDNS'].includes(action)&&(!p.project||!p.accountId))throw Error('请先连接并获取项目，再输入或选取 Pages 项目名。');
 if(['cfDomain','cfDNS','cfCheck'].includes(action)&&!p.domain)throw Error('请填写要绑定的域名。');
 if(['ghCreate','ghPush'].includes(action)&&!p.repo)throw Error('请选择或填写仓库名称。');
 let plan=reviewed?.withdrawal||null;
 if(reviewed)notes[action]+='\n本次目标　'+reviewed.target;
 if(!reviewed&&(retire||action==='cfDeploy'||action==='ghPush')){
   if(!sendSite)throw Error('请选择要核对的发布渠道。');
   plan=await call('withdrawPlan',{channel:action,rev:db.rev,ifNeeded:!retire});
   checkTarget();
   if(retire&&!plan)throw Error('请重新核对待撤下的网址。');
 }
 if(plan){
   retire=true;
   const urls=plan.removed.map(slug=>'• '+(plan.withdrawnURLs?plan.withdrawnURLs[slug]||'原域名未知　':'')+'/posts/'+slug+'/').join('\n')
   const legacy=plan.legacy?'\n旧版记录未保留完整路径，以下网址按本地文章推算。请先核对线上目标与旧网址。':''
   const effects=action==='sshPush'?'核对服务器上的原文后，文章会替换为下线提示。旧图片和缓存可能仍可访问。':action==='ghPush'?'更新仓库当前分支，历史提交保留。网站是否下线取决于托管平台部署结果。':'重新部署该 Pages 项目。旧部署和缓存可能仍可访问。'
   if(!await ask('核对 '+plan.removed.length+' 个待撤下的网址','站点「'+db.site.title+'」\n目标　'+plan.target+legacy+'\n\n'+urls+'\n\n'+effects+'\n本次也会更新其余 '+ready().length+' 篇可发布文章和网站资料。','继续核对'))return;
   notes[action]+='\n\n本次将撤下 '+plan.removed.length+' 个文章网址。'+(!ready().length?'站点将不再显示文章，主页和关于页仍公开。':'')
 }
 if(sendSite&&ready().length){const review=await call('preflight');checkTarget();if(review.blocked)return auditView(review);const count=review.notes.filter(n=>n.level==='hint').length;if(count)notes[action]+='\n发布检查发现 '+count+' 项建议，可取消后查看「发布检查」。'}
 if(notes[action]&&!await ask(retire?'确认撤下并更新网站？':ops[action]+'？',notes[action]+'\n服务商可能按你的账户套餐计量或收费，星笺无法预估费用。'+(sendSite?'\n\n'+uploadNote():''),retire?'确认撤下并更新':'确认'+ops[action],retire))return;
 checkTarget();
 try{
  const payload={...p,token:credential||'',confirmed:!!notes[action],rev:snapshot.rev};
  if(action==='cfVerify')payload.checkHost=true
  if(reviewed)Object.assign(payload,{review:reviewed.review,retire:reviewed.retire,confirmTarget:!!targetChanges(reviewed)})
  if(plan)Object.assign(payload,{withdrawal:plan.token,withdrawConfirmed:true})
  let result=await busy(ops[action]+'中…',()=>call(action,payload));
  if(result.claimRequired){
    if(action!=='ghPush'||!result.claim)throw Error('无法核对仓库身份，请重新选择目标。')
    if(!await ask('认领旧版星笺仓库？','当前站点「'+db.site.title+'」\n'+result.message+'\n\n请先在 GitHub 核对该仓库确实属于当前站点。认领后会立即执行刚确认的同步。','认领并同步',true))return
    checkTarget();
    result=await busy('正在复核仓库并同步…',()=>call(action,{...payload,claim:result.claim}))
    if(result.claimRequired)throw Error('仓库身份尚未确认，已停止同步。')
  }
  if(result.db)db=result.db;
  if(result.repos)repos=result.repos;if(result.projects)projects=result.projects.map(x=>({...x,accountId:result.accountId||p.accountId,checkedAt:new Date().toISOString(),source:'项目列表'}));
  const c=db.connections[k];
  let saveResolved=!result.db;
  if(k==='gh'){
   if(result.owner&&result.owner!==c.owner){c.owner=result.owner;saveResolved=true}
   if(result.branch&&(!c.branch||action==='ghCreate')&&result.branch!==c.branch){c.branch=result.branch;saveResolved=true}
  }
  if(k==='cf'){
   if(result.accountId)c.accountId=result.accountId;
   if(result.project)c.project=result.project;
   if(result.zoneId)c.zoneId=result.zoneId;
   cfURL=projectAddress(c,result,projects,publicationList(db));
   if(result.reconcile?.reason==='address')rememberProject(c,result.reconcile.host,'项目核对')
   else if(cfURL&&!result.pending&&!result.failed&&!result.projects)rememberProject(c,cfURL,action==='cfDeploy'?'部署回执':'项目核对')
  }
  if(saveResolved)db=await busy('正在保存连接设置…',()=>call('saveConnections',{connections:db.connections,rev:db.rev}));
  publishedMessage[t]={message:result.message,url:result.failed||result.pending?'':result.url,error:result.failed||result.pending,receipt:sendSite||action.endsWith('Verify')};publish();toast(result.message,!!result.failed);
 }catch(e){publishedMessage[t]={error:true,message:e.message};publish();error(e)}
 $('#account .result')?.scrollIntoView({block:'nearest'})
}

async function directory(action,extra={}){
 const rev=db?.rev,site=workspaceID;
 const draft=action==='rescueDraft'&&current?draftIdentity():null;
 const dir=await call('pickFolder');if(!dir)return;
 if(site!==workspaceID)throw Error('站点已切换，请重新选择要导出的内容。');
 const path=await busy(action==='export'?'正在生成 Astro 源码与静态网页…':'正在保存到新文件…',()=>call(action,{...extra,dir,rev}));
 const reload=!!(draft&&path&&sameDraft(draft)&&saveIssue);
 if(reload)exportedDraft={...draft,path};
 const message=action==='export'?'astro 文件夹是完整源码，dist 文件夹可以直接部署到网站根目录。':action==='rescueDraft'?'已导出完整纯文本和含排版的 JSON，图片仍在本机素材库。请核对文件并妥善保管。':'文件已保存在你选择的目录。';
 show('已保存到 Mac',`<p>${message}</p><p class="path">${esc(path)}</p>`,
  (reload?btn('reloadExported','核对后重新载入','RefreshCw'):'')+btn('close',reload?'继续编辑':'完成','','primary'));
}
function reviewBackup(path,info){
 chosenBackup={path,stamp:info.stamp,rev:db?.rev};
 show('恢复到哪里？',`<h3>${esc(info.title)}</h3><p>${info.posts} 篇文章（含最近删除 ${info.trash} 篇） · ${info.media} 张图片</p>
 ${info.bytes?hint((info.verified?'完整性和图片检查通过':'旧版备份未附完整性校验值，请核对正文和图片')+' · '+size(info.bytes),info.verified?'CheckCircle2':'Info'):''}
 ${hint(db?'建议恢复到新站点。当前站点「'+db.site.title+'」将保留，可以随时切回。':'原资料库将保留。此次只会在新站点中恢复。','ShieldCheck')}
 <div class="row">${btn('trialRestore','试恢复','ArchiveRestore','subtle')}<small id="trialResult" aria-live="polite">在临时目录验证，完成后移除临时副本。</small></div>
 <p>备份不含连接信息、密钥和发布记录。恢复后请核对文章及图片，线上网站不会改变。</p>`,
 (db?btn('restoreHere','替换当前站点','','link redtext'):'')+btn('close','取消')+btn('restoreNew','恢复到新站点','Plus','primary'));
}
function rescueList(){
 const linked=(Array.isArray(db.recoveryDrafts)?db.recoveryDrafts:[]).map(x=>({entry:x,post:pick(x?.id)})).filter(x=>x.post?.status==='draft');
 if(!linked.length)return '';
 const row=({entry,post})=>'<div class="hist"><div><b>'+esc(post.title||'未命名草稿')+'</b><small>'+(entry.origin==='conflict'?'保存冲突副本':'应急文件恢复')+'　'+esc(fmt(post.updated))+'</small></div>'+btn('edit:'+post.id,'继续写','PenLine')+'</div>';
 return pane('最近找回的草稿',linked.slice(0,3).map(row).join('')+(linked.length>3?'<details><summary>再显示 '+(linked.length-3)+' 篇</summary>'+linked.slice(3).map(row).join('')+'</details>':''),'FileText')
}
let backupTicker,backupRunning=false;
function scheduleBackup(){
 clearInterval(backupTicker);
 async function tick(){
  if(!db||backupRunning||$('#autoStatus')?.checking||closing||preparing||moving||dirty||composing||savePending||formPending)return;
  const space=workspaceID;
  backupRunning=true;
  try{
   const result=await call('autoTick');
   if(space!==workspaceID)return;
   if(result.issue)toast('请检查自动备份。'+result.issue,true);
   else if(result.written&&result.failed)toast('已写入新备份。仍有 '+result.failed+' 份异常文件，请在恢复中心核对。',true);
   if(page==='backup'&&!$('#autoStatus')?.checking)paintAutomatic(result);
  }catch{if(space===workspaceID)toast('自动备份暂不可用，请打开恢复中心检查。',true)}
  finally{backupRunning=false}
 }
 backupTicker=setInterval(tick,30*60*1000);
 tick();
}
function diskSize(bytes){return bytes>=1073741824?(bytes/1073741824).toFixed(1)+' GB':size(bytes)}
function paintAutomatic(c){
 const host=$('#autoStatus');
 if(!host)return;
 const open=host.querySelector('details')?.open;
 const limit=c.limit?'满 '+c.limit+' 份暂停':'全部保留';
 const storage=c.freeBytes!=null?'可用 '+diskSize(c.freeBytes)+'，下次写入需约 '+diskSize(c.neededBytes)+'（含 64 MB 余量）':'磁盘空间暂不可用';
 const stamp=d=>d?fmt(d):'尚无记录';
 const readings=[[c.recoverable,'可恢复','ok'],[c.unchecked,'待核验','unknown'],[c.failed,'异常','failed']];
 const metrics=readings.map(([n,t,k])=>'<div class="'+k+'"><b>'+(n??'—')+'</b>'+t+'</div>').join('');
 const files=(c.items||[]).map(item=>{
  const status={ok:'可恢复',failed:'异常',unknown:'待核验'}[item.status];
  return '<div class="backupFile"><div><b>'+esc(item.name)+'</b><small class="'+item.status+'">'+status+' · '+stamp(item.checkedAt)+' '+esc(item.issue)+'</small></div>'+btn('autoFile:'+item.name,'核验与恢复','','link')+'</div>'
 }).join('');
 const info=c.enabled?`<div class="backupMetrics">${metrics}</div>
 <div class="backupTimes"><span>上次写入　${stamp(c.when)}</span><span>最近核验　${stamp(c.checkedAt)}</span></div>
 <small class="backupDisk">${esc(storage)} · ${limit}</small><p class="path">${esc(c.dir)}</p>
 ${c.freeBytes!=null&&c.freeBytes<c.neededBytes?hint('空间不足，暂时无法写入新备份。请更换位置或释放磁盘空间。','TriangleAlert'):''}
 ${c.limit&&c.count>=c.limit&&!c.issue?.includes('上限')?hint('已达到保留上限。请移走旧备份或更改规则，所有文件都会保留。','TriangleAlert'):''}
 ${c.failed?hint('异常文件会保留并计入上限。请先核对可恢复的备份，再移走异常文件。','TriangleAlert'):''}
 ${files?'<details '+(open?'open':'')+'><summary>查看 '+c.count+' 份自动备份</summary>'+files+'</details>':''}`:
 '<p>自动备份已关闭。开启后只在使用本站时检查，备份不会自动删除。</p>';
 const actions=c.enabled?btn('autoNow','立即备份','Download')+btn('autoCheck','核验上次备份','ShieldCheck','link')+(c.count?btn('autoVerifyAll','核验全部','','link'):''):'';
 html('#autoStatus',info+(c.issue?hint(c.issue,'TriangleAlert'):'')+
  '<div class="row wrap autoActions">'+actions+btn('autoSet',c.enabled?'更改位置与规则':'设置自动备份','FolderOpen',c.enabled?'link':'')+(c.enabled?btn('autoOff','关闭','','link redtext'):'')+'</div>');
}
async function verifyAllBackups(){
 const host=$('#autoStatus'),space=workspaceID;
 if(!host||host.checking)return;
 const active=()=>host===$('#autoStatus')&&space===workspaceID&&page==='backup';
 const scan={stop:false};host.checking=scan;
 try{
  let c=await call('autoInfo');
  if(!active())return;
  if(!c.items?.length){paintAutomatic(c);return}
  const names=c.items.map(item=>item.name);
  for(const [i,name] of names.entries()){
   if(!active()||scan.stop)break;
   html('#autoStatus','<div class="row wrap"><span>正在核验第 '+(i+1)+' / '+names.length+' 份备份…</span>'+btn('autoStop','本份完成后停止','','link')+'</div>');
   c=await call('autoVerify',{name});
   if(!c.enabled||c.count===null)break;
  }
  if(active()){
   paintAutomatic(c);
   if(c.enabled&&c.count!==null)toast((scan.stop?'已停止核验。':'核验完成。')+c.recoverable+' 份可恢复，'+c.unchecked+' 份待核验，'+c.failed+' 份异常。',!!c.failed)
  }
 }catch(e){
  if(active())html('#autoStatus',hint(e.message,'TriangleAlert')+btn('go:backup','刷新','RefreshCw'))
 }finally{host.checking=null}
}
async function configureAuto(){
 const space=workspaceID;
 const dir=await call('pickFolder');
 if(!dir||workspaceID!==space||page!=='backup')return;
 const limit=Number(val('backupLimit'));
 const b=await call('backupSize',{dir});
 if(b.freeBytes<b.estimatedBytes+64*1024*1024)throw Error('所选磁盘空间不足。请选择其他备份位置。');
 if(!await ask('开启并立即写入备份？',dir+'\n\n会在这里新建专属文件夹。磁盘可用 '+diskSize(b.freeBytes)+'，每份预计 '+size(b.estimatedBytes)+'，'+(limit?'存满 '+limit+' 份后暂停。':'全部保留，请定期检查磁盘空间。')+'仅在打开此站点时检查，满 24 小时后有更改或上次备份失效才写入。备份含草稿和图片，未加密。请避开公开或同步目录。','开启并备份'))return;
 if(workspaceID!==space||page!=='backup')return;
 const c=await busy('正在创建和核对备份…',()=>call('autoEnable',{dir,limit,confirmed:true,rev:db.rev}));
 close();paintAutomatic(c);toast('已开启，第一份备份已通过回读检查。');
}
async function autoAction(key,arg){
 if(key==='autoSet'){
  show('自动备份',`<p>仅对「${esc(db.site.title)}」生效。打开时和使用期间每半小时检查一次。满一天后核验上次备份，有更改或上次备份失效时写入新文件。</p>
  ${label('保留方式','<select id="backupLimit"><option value="3">满 3 份暂停</option><option value="7" selected>满 7 份暂停</option><option value="14">满 14 份暂停</option><option value="0">全部保留</option></select>')}
  ${hint('更换位置会新建备份目录，旧文件保持原样。建议使用有足够空间的独立磁盘。')}`,btn('close','取消')+btn('autoChoose','选择备份位置','FolderOpen','primary'));
  enhancePicker($('#backupLimit'));return;
 }
 if(key==='autoChoose')return configureAuto();
 if(key==='autoVerifyAll')return verifyAllBackups();
 if(key==='autoStop'){const scan=$('#autoStatus')?.checking;if(scan)scan.stop=true;return}
 if(key==='autoOff'&&!await ask('关闭自动备份？','已有文件全部保留。','关闭自动备份'))return;
 if(key==='autoCheck'||key==='autoFile'){
  const c=await busy('正在核验备份…',()=>call('autoVerify',{name:arg}));
  paintAutomatic(c);
  if(!c.preview)throw Error(c.verifyError||c.issue||'还没有可以核验的备份。');
  return reviewBackup(arg?c.dir+'/'+arg:c.last,c.preview)
 }
 const c=await busy('正在处理备份…',()=>call(key==='autoOff'?'autoDisable':'autoNow'));
 paintAutomatic(c);
 if(c.written)toast('已写入并核对新备份。')
}
async function backups(){
 head('恢复中心',btn('openData','打开数据文件夹','FolderOpen'));
 html('#body',`<div class="content narrow">
 <div class="recoverHero"><div id="recoveryInfo" aria-live="polite"></div></div>
 <div class="recoverGrid">${[
 ['restore','整站恢复','在独立站点打开备份','ArchiveRestore'],
 ['importRescue','找回应急稿','将未保存稿 JSON 恢复为草稿','FilePlus'],
 ['mediaAudit','素材体检','查找损坏图片和闲置素材','ShieldCheck']
 ].map(([key,t,sub,icon])=>`<button data-do="${key}"><div class="roundIcon">${ic(icon,21)}</div><b>${t}</b><small>${sub}</small>${ic('ChevronRight',16)}</button>`).join('')}</div>
 ${rescueList()}
 ${pane('备份健康中心','<div id="autoStatus" aria-live="polite"><small>正在查看自动备份…</small></div>','ShieldCheck','只统计当前自动备份文件夹中通过核验、且核验后未变动的文件。')}
 ${pane('备份容量','<div id="backupUsage" aria-live="polite"></div>','Database','保存文章、最近删除、示例、图片和博客设置。先检查缺图与损坏的图片，再写入备份。未加密的 JSON 不含令牌、连接配置或历史版本。')}
 ${pane('找回文章',btn('go:trash','最近删除','Trash2')+' '+btn('go:home','查看文章','NotebookPen'),'History','点编辑器上方的历史图标，对比、恢复或归档此前的版本。发生冲突时，可在编辑器里另存副本，双方稿件都会保留。')}
 ${pane('导出网站',btn('export','导出源码和静态网页','FileArchive'),'FileArchive','生成独立 Astro 工程和可直接上线的 dist 文件夹。示例与草稿不导出。单篇文章可在文章列表的更多菜单中导出 Markdown。')}
 ${hint('数据保存在 Mac 的「资源库 / Application Support / AstroDesk2」中。建议将备份另存到独立磁盘，妥善保管。','HardDrive')}</div>`)
 try{
  const autoEl=$('#autoStatus');
  call('autoInfo').then(r=>{if(autoEl===$('#autoStatus'))paintAutomatic(r)}).catch(()=>{if(autoEl===$('#autoStatus'))html('#autoStatus',hint('无法读取自动备份配置，请检查资料库和磁盘权限。','TriangleAlert')+btn('autoSet','重新设置','FolderOpen'))});
  await recoveryInfo();if(page!=='backup')return;
  const b=await call('backupSize');
  const used=Math.max(b.mediaBytes/b.maxMediaBytes,b.estimatedBytes/b.maxBytes);
  const pct=Math.min(100,Math.ceil(used*100));
  const mb=n=>(n/1e6).toFixed(1)+' MB';
  html('#backupUsage',`<div class="usage ${used>=.9?'warn':''}"><div class="row"><b>${b.media} 张图片</b><span class="spacer"></span>预计备份 ${mb(b.estimatedBytes)}</div><progress max="100" value="${pct}" aria-label="备份容量使用比例"></progress><small>图片 ${mb(b.mediaBytes)} / ${mb(b.maxMediaBytes)}　·　备份上限 ${mb(b.maxBytes)}${used>=.9?'　请另存完整资料库副本。':''}</small></div>`)
 }catch{html('#backupUsage',hint('暂时无法估算容量，请先保留完整资料库副本。','TriangleAlert'))}
}
let lesson=null,updateNotice=null,updateGeneration=0;
function learn(step='one'){
 if(!lesson||lesson.space!==workspaceID)lesson={space:workspaceID,blog:'午后的散步',author:'小禾',theme:'wheat',title:'今天，开始写博客',text:'路过街角的花店，看见第一枝春天。\n以后就把这些小事记在这里。'};
 if(step!=='one'&&!lesson.blog.trim()){
  if(!$('#learnBlog'))learn('one');
  $('#learnBlog')?.focus();throw Error('请先给博客起个名字。')
 }
 const path=['one','two','three'],index=path.indexOf(step);
 const progress=`<div class="learnSteps">${['给博客起名','选个主题','写一篇文章'].map((t,i)=>`<span class="${i<=index?'selected':''}">${ic(i<index?'CheckCircle2':'CircleDot',15)}${t}</span>`).join('')}</div>`;
 let body='';
 if(step==='one'){
  body=`<div class="learnArt"><b>从一篇随笔开始</b><p>不需要账号、域名或服务器。</p></div>`+input('learnBlog','博客名称',lesson.blog,'我的博客','','maxlength="70"')+input('learnAuthor','作者',lesson.author,'你的昵称','','maxlength="60"')
 }else if(step==='two'){
  body=`<div class="learnGrid">${Object.keys(themes).map(k=>`<button type="button" aria-pressed="${lesson.theme===k}" data-do="learnTheme:${k}"><img src="art/${k}.webp" alt=""><span>${esc(themes[k][0])}${lesson.theme===k?ic('CheckCircle2',15):''}</span></button>`).join('')}</div>`
 }else{
  body=input('learnTitle','文章标题',lesson.title,'第一篇文章','','maxlength="120"')+area('learnText','正文',lesson.text,'写一点今天的新发现…','rows="6" maxlength="3000"')
 }
 const back=index?btn('learn:'+path[index-1],'上一步','ChevronLeft','clear'):btn('close','稍后再试','', 'clear');
 show('第一次建站',progress+body+`<small class="learnNote">练习只用于本地预览，不更换当前博客的名称或主题。退出前请将想保留的文章另存为草稿。</small>`,back+'<span class="spacer"></span>'+btn(index===2?'learnPreview':'learn:'+path[index+1],index===2?'预览练习网站':'下一步',index===2?'Eye':'ArrowRight','primary'),'learning');
 for(const key of ['blog','author','title','text']){
  const field=$('#learn'+key[0].toUpperCase()+key.slice(1));
  if(field)field.oninput=()=>{lesson[key]=field.value;if(key==='title'||key==='text')lesson.edited=true}
 }
}
async function lessonPreview(){
 if(!lesson||lesson.space!==workspaceID)return;
 if(!lesson.blog.trim()){learn('one');$('#learnBlog').focus();throw Error('请先给博客起个名字。')}
 if(!lesson.title.trim()||!lesson.text.trim())throw Error('请先填写文章标题和正文。');
 const sheet=$('.learning');if(!sheet)return;
 let result;
 sheet.inert=true;
 try{result=await busy('正在生成练习网站…',()=>call('preview',{practice:{...lesson},focus:'astro-exercise',rev:db.rev}))}
 finally{sheet.inert=false}
 if(sheet!==$('.learning'))return;
 previewPath=result.path;
 if(result.retained)toast('旧预览含未识别的文件，已保存在资料库 backups 文件夹。');
 show('练习预览 · '+themes[lesson.theme][0],`<div class="previewbar"><span>${btn('previewHome','网站首页','Globe','clear')}${btn('previewPost','文章','FileText','clear')}</span><div class="seg">${btn('device:desktop','','Monitor','active','桌面预览')}${btn('device:phone','','Smartphone','','手机预览')}</div><small>练习内容 · 未上线</small></div><div class="frame"><iframe title="练习预览" sandbox="allow-scripts" src="astrodesk://preview/?v=${Date.now()}"></iframe></div>`,btn('learn:three','返回修改','ChevronLeft','clear')+'<span class="spacer"></span>'+btn('learnDone','完成练习','CheckCircle2','primary'),'preview learnPreview')
}
function lessonDone(){
 if(!lesson||lesson.space!==workspaceID)return;
 show('完成第一次建站',`<div class="learnArt"><b>网站已在本机生成</b><p>接下来可以继续写，或选择上线方式。</p></div><p>转为新站会保留「${esc(lesson.blog)}」的名称、作者、主题与第一篇草稿。若只想把文章留在「${esc(db.site.title)}」，选「另存为草稿」。</p>
 <div class="learnPaths">${[['cf','Cloud','没有服务器','用 Cloudflare Pages 发布网站'],['gh','FileArchive','想保存源码','在 GitHub 同步 Astro 工程'],['ssh','Server','已经有主机','将网页上传到自己的服务器']].map(([k,i,t,d])=>`<button data-do="learnPath:${k}">${ic(i,20)}<span><b>${t}</b><small>${d}</small></span>${ic('ChevronRight',15)}</button>`).join('')}</div><small>上方选项只打开当前站点的发布设置，练习文不会加入清单。请先另存想保留的草稿。</small>`,btn('learn:three','返回修改','ChevronLeft','clear')+'<span class="spacer"></span>'+btn('learnDiscard','结束练习')+btn('learnSave','另存为草稿','FilePlus')+btn('learnSite','转为新站','Globe','primary'),'learning')
}
async function convertLesson(){
 const entry=lesson;
 if(!entry||entry.space!==workspaceID)return;
 if(!await ask('把练习转为新站？','将在本机创建「'+entry.blog+'」，使用「'+themes[entry.theme][0]+'」主题并保存《'+entry.title+'》为草稿。原站不变，不复制连接或密钥，不会自动上线。','创建并打开'))return;
 if(!await confirmSiteName(entry.blog)||entry!==lesson||entry.space!==workspaceID)return;
 const result=await busy('正在保存新站点和第一篇草稿…',()=>call('workspaceCreate',{confirmed:true,practice:entry}));
 lesson=null;
 if(!await openCreated(result.id,null))return;
 const post=posts().find(p=>p.status==='draft');
 show('新站点已就绪',`<div class="learnArt"><b>${esc(db.site.title)}</b><p>${esc(db.site.author)} · ${esc(themes[db.site.theme][0])} · 仅在本机</p></div>
 <p>先打开草稿，用编辑器的「预览网站」查看效果。满意后备份，再将文章设为可发布并选择发布方式。发布后到「发布记录」核对网址。</p>
 <div class="row wrap">${btn('go:backup','备份新站','Database')}${btn('firstRun','首发向导','CloudUpload')}${btn('learnLog','查看发布记录','History')}</div>`,
 btn('close','稍后再说')+(post?btn('edit:'+post.id,'打开第一篇草稿','PenLine','primary'):''),'learning');
}
async function saveLesson(){
 if(!lesson||lesson.space!==workspaceID)return;
 const post=newPost();
 post.title=lesson.title.trim();
 post.html=lesson.text.split(/\r?\n/).filter(Boolean).map(s=>'<p>'+esc(s)+'</p>').join('');
 db=await busy('正在保存独立草稿…',()=>call('savePost',{post,manual:true,rev:db.rev}));
 lesson=null;
 await go('edit',pick(post.id));toast('已另存为草稿，网站设置保持原样。')
}
async function updatePanel(){
 const pref=await busy('读取版本设置…',()=>call('updatePrefs'));
 show('版本与更新',`<div class="releaseBadge"><img src="art/icon.png" alt=""><div><b>星笺 ${esc(releaseInfo.version.replace(/-rc\./i,' RC'))}</b><small>Apple 芯片 · macOS 14 或更高版本</small></div></div>
 ${check('notifyAuto','启动时自动检查更新',pref.auto)}${check('notifyPreview','包含预发行版',pref.channel==='preview')}
 <p class="learnNote">自动检查每天最多一次。检查时只向 GitHub 请求星笺的公开发行信息，不附带令牌、站点内容或本机版本。不会自动下载或替换应用。</p>
 <div id="releaseResult" aria-live="polite"></div>`,btn('releaseNow','立即检查','RefreshCw')+'<span class="spacer"></span>'+btn('close','取消')+btn('saveUpdates','保存设置','','primary'),'updatePanel')
 $('#notifyPreview').onchange=()=>html('#releaseResult','');
 if(updateNotice)renderUpdate(updateNotice)
}
const chosenChannel=()=>$('#notifyPreview')?.checked?'preview':'stable';
function renderUpdate(result){
 html('#releaseResult',hint(!result.tag?'所选通道尚无可用发行版。':result.available?'发现新版本 '+result.tag:'当前无更新。通道最新版本为 '+result.tag,'Info')+(result.available?btn('visit:'+encodeURIComponent(result.url),'查看 GitHub 发行页','ExternalLink','link'):''))
}
async function automaticUpdate(){
 const serial=updateGeneration;
 try{
  const pref=await call('updatePrefs');
  if(serial!==updateGeneration||!pref.auto||!await call('updateTick')||serial!==updateGeneration)return;
  const res=await call('releaseCheck',{current:releaseInfo.version,channel:pref.channel,confirmed:true});
  if(serial!==updateGeneration||!res.available)return;
  updateNotice=res;
  if(page==='home'&&!$('.modal')&&!moving&&!preparing)paintUpdate()
 }catch{/* Offline writing must stay available. */}
}
function paintUpdate(){
 if(updateNotice?.available)html('#releaseNotice',`<div class="row releaseNotice">${ic('Download',16)}<b>新版本 ${esc(updateNotice.tag)} 可用</b><span class="spacer"></span>${btn('updates','查看更新','','link')}${btn('dismissUpdate','','X','clear','本次不再提醒')}</div>`)
}
function reviewRescue(state){
 const {missing,roles,replacements}=state;
 const complete=missing.every(name=>replacements[name]);
 const rows=missing.map((name,i)=>{
  const path=replacements[name];
  return '<div class="hist"><div><b>'+esc(roles[name]||'图片')+' · '+(i+1)+'</b><small class="path">'+esc(name)+'</small>'+(path?'<small class="selectedImage">已选　'+esc(path.split('/').pop())+'</small>':'')+'</div>'+btn('rescueImage:'+i,path?'重新选择':'选择图片','Picture','subtle')+'</div>'
 }).join('');
 show('还有 '+missing.length+' 张图片需要补齐','<p>「'+esc(state.title||'未命名草稿')+'」暂未写入。选好替代图再恢复，或保留文字和排版，去掉所有图片。</p>'+rows+hint('导入只会创建独立草稿，原始文件保持不变。取消不会导入选中的图片。','ShieldCheck'),
  btn('close','取消')+btn('rescueText','仅恢复文字')+btn('rescueReplace','补图并恢复','ImagePlus','primary','',complete?'':'disabled'),'draftRepair');
 $('.draftRepair').review=state;
}
async function rescueChoice(key,arg){
 const sheet=$('.draftRepair'),state=sheet?.review;
 if(!state||state.initial!==db||page!=='backup')return;
 if(key==='rescueImage'){
  const name=state.missing[Number(arg)];
  if(!name)return;
  const path=await call('pickImage');
  if(path&&sheet===$('.draftRepair')&&state.initial===db){
   state.replacements[name]=path;
   const scroll=sheet.querySelector('.modalbody').scrollTop;
   reviewRescue(state);$('.draftRepair .modalbody').scrollTop=scroll
  }
  return
 }
 const text=key==='rescueText';
 if(!await ask(text?'仅恢复文字和排版？':'使用所选图片恢复草稿？',text?'将去掉封面和所有正文图片，选中的替代图也不会导入。原始应急稿保留。':'替代图会加入本机素材库，同一张图片的重复引用一起更新。原始应急稿保留。',text?'仅恢复文字':'补图并恢复'))return;
 if(sheet!==$('.draftRepair'))return;
 return commitRescue(state,text?'text':'replace')
}
async function commitRescue(state,mode){
 const {initial,path,stamp,replacements}=state;
 if(initial!==db||page!=='backup')return;
 const r=await busy('正在恢复应急稿…',()=>call('importDraft',{path,stamp,rev:initial.rev,confirmed:true,mode,replacements}));
 db=r.db;await go('edit',pick(r.id));
 toast(mode==='text'?'已恢复文字和排版，原应急稿保持不变。':'已恢复到一篇新草稿。')
}
async function importRescue(){
 const initial=db;
 const path=await call('pickDraft');
 if(!path||initial!==db||page!=='backup')return;
 const info=await busy('正在核对应急稿和图片…',()=>call('importDraft',{preview:true,path,rev:initial.rev}));
 if(initial!==db||page!=='backup')return;
 const state={initial,path,...info,replacements:{}};
 if(info.missing.length)return reviewRescue(state);
 if(await ask('恢复为新的独立草稿？','将导入「'+(info.title||'未命名草稿')+'」的正文和排版，保留原文章。','恢复为草稿'))return commitRescue(state,'full')
}
async function recoveryInfo(){
 const bind=$('#recoveryInfo');
 if(!bind)return;
 const marker=Symbol(),rev=db.rev;
 bind.scan=marker;
 const active=()=>bind===$('#recoveryInfo')&&bind.scan===marker;
 bind.innerHTML='<small>正在读取备份记录，历史快照尚未检查…</small>';
 try{
  const r=await call('recoveryInfo',{rev});
  if(!active())return;
  const last=r.lastBackup;
  bind.innerHTML=`<div class="safetyPanel"><div class="roundIcon">${ic(last?'ShieldCheck':'Database',21)}</div><div><b>${last?'上次手动备份写入时已核验':'尚无手动备份记录'}</b><small>${last?esc(fmt(last.time)+' · '+last.name+' · '+size(last.bytes)):'建议先将整站备份另存到独立磁盘。'}</small></div>${btn('backup',last?'再次备份':'检查并备份','Download','primary')}</div><div class="historySize"><span>历史快照　<b>${r.files} 份</b>　${size(r.bytes)}</span><span id="historyScan"></span></div>`;
  const label=bind.querySelector('#historyScan');
  const progress=(checked,damagedHistory,time,more)=>{
   const damage=damagedHistory?' · '+damagedHistory+' 份无法读取':'';
   label.classList.toggle('redtext',damagedHistory>0);
   label.textContent=more?'已检查 '+checked+' / '+r.files+damage:
    r.files?fmt(time)+' · 已检查全部快照'+(damage||'，均可读取'):'在文章编辑器中查看并对比旧版本'
  };
  progress(r.checked,r.damagedHistory,r.checkedAt,r.more);
  if(!r.more)return;
  // Let the capacity panel, navigation and saves run between batches.
  const next=async(offset,damaged)=>{
   if(!active())return;
   try{
    const batch=await call('recoveryInfo',{rev,offset});
    if(!active())return;
    if(!batch.checked||batch.files!==r.files||batch.bytes!==r.bytes)throw Error();
    offset+=batch.checked;damaged+=batch.damagedHistory;
    progress(offset,damaged,batch.checkedAt,batch.more);
    if(batch.more)setTimeout(()=>next(offset,damaged),50)
   }catch{
    if(active())label.textContent='检查中断，已检查 '+offset+' 份，发现 '+damaged+' 份异常。请重新进入恢复中心检查。'
   }
  };
  setTimeout(()=>next(r.checked,r.damagedHistory),50)
 }catch{if(active())bind.innerHTML=hint('暂时无法读取本机备份记录。请保留资料库副本。','TriangleAlert')+btn('backup','检查并备份','Download','primary')}
}


async function diagnose(){
 const snapshot=db,space=workspaceID;
 const info={app:releaseInfo.version,astro:releaseInfo.dependencies.astro,...lastFailure,
  library:snapshot?'loaded':'failed',backup:'unknown',check:'unknown',pending:'unknown'};
 if(snapshot)await busy('正在检查本机资料和发布清单…',async()=>{
  info.pending=snapshot.publishTargets?.some(r=>r.pending)?'pending':'clear';
  try{
   const a=await call('autoInfo');
   info.backup=!a.enabled?'off':a.issue||a.failed||a.unchecked||!a.recoverable?'attention':'ok'
  }catch{info.backup='failed'}
  try{
   const r=await call('preflight');
   info.check=!r.count?'empty':r.blocked||r.notes?.length?'attention':'ok'
  }catch{info.check='failed'}
 });
 if(space!==workspaceID||snapshot!==db)return;
 const preview=diagnosticText(info);
 show('本地诊断','<div class="diagnosticIntro">'+ic('ShieldCheck',25)+'<div><b>导出前先看一眼</b><p>下方是文件的全部内容。仅检查本机已保存的资料，不联网，不含正文、图片、账号、密钥、域名或路径。</p></div></div><pre class="diagnosticPreview">'+esc(preview)+'</pre><small>仅显示本次打开站点后最近一次操作失败的类别。文件由你保管，可自行决定是否分享。</small>',
 btn('close','关闭')+btn('exportDiagnosis','存为文本文件','FileDown','primary'),'diagnosis');
 $('.diagnosis').review={info,preview,space}
}
async function exportDiagnosis(){
 const review=$('.diagnosis')?.review;
 if(!review||workspaceID!==review.space)return;
 const dest=await busy('正在准备本地诊断…',async()=>{
  const dir=await call('pickFolder');
  if(!dir||review!==$('.diagnosis')?.review)return;
  return call('diagnosticExport',{dir,info:review.info,preview:review.preview,confirmed:true})
 });
 if(dest){close();toast('已保存至 '+dest)}
}
async function firstRun(step=''){
 await flush();
 const {site,connections:c}=db,selected=ready(),drafts=posts().filter(x=>x.status==='draft');
 const banner='<div class="firstBanner"><small>当前站点</small><h3>'+esc(site.title)+'</h3><span>'+esc(site.url||'暂未设置正式网址')+'</span></div>';
 const choices=[
  ['local','Eye','只在本机看','离线预览，草稿和示例也能看到'],
  ['gh','FileArchive','保存源码','把可发布内容同步到 GitHub 仓库'],
  ['cf','Cloud','公开网站','通过 Cloudflare Pages 直接发布'],
  ['ssh','Server','已有服务器','用 SFTP 上传到网站目录']
 ];
 const choice=choices.find(x=>x[0]===step);
 if(!choice){
  const options=choices.map(([k,i,t,d])=>'<button data-do="firstRun:'+k+'"><i>'+ic(i,21)+'</i><span><b>'+t+'</b><small>'+d+'</small></span>'+ic('ChevronRight',15)+'</button>').join('');
  return show('首发向导',banner+'<h3>你想先做什么？</h3><div class="firstChoices">'+options+'</div><small>选择后会先显示操作清单。不会自动上传、开通服务或修改网站。</small>',
   btn('firstTarget:log','查看发布记录','History','clear')+'<span class="spacer"></span>'+btn('close','稍后再说'),'firstSteps')
 }
 const local=step==='local',git=step==='gh',cf=step==='cf';
 const pageHost=projectAddress(c.cf,{},projects,publicationList(db));
 const target=local?'仅这台 Mac':git?(c.gh.repo?(c.gh.owner||'待确认用户')+'/'+c.gh.repo+' · '+(c.gh.branch||'默认分支'):'待选择 GitHub 仓库'):
  cf?(c.cf.project?'Pages · '+c.cf.project+(pageHost?' · '+pageHost:' · 地址待确认'):'待选择 Pages 项目'):
  (c.ssh.host?c.ssh.host+' · '+(c.ssh.path||'目录待填写'):'待设置服务器与网站目录');
 const pending=!local&&(cf?pendingDeployment(db,c.cf):pendingTransfer(db,git?'ghPush':'sshPush',c[step]));
 const row=(n,title,desc,button='')=>'<div class="firstRow"><i>'+n+'</i><div><b>'+esc(title)+'</b><p>'+esc(desc)+'</p></div>'+button+'</div>';
 const next=drafts[0]?btn('edit:'+drafts[0].id,'打开草稿','PenLine'):btn('new','写文章','Plus');
 const manifest=selected.length?'<details class="firstList"><summary>查看全部 '+selected.length+' 篇可发布文章</summary>'+selected.map(p=>'<div>'+esc(p.title)+'<small>/posts/'+esc(p.slug)+'/</small></div>').join('')+'</details>':'';
 let body=banner+'<div class="firstGoal">'+ic(choice[1],18)+'<b>'+esc(target)+'</b></div>';
 if(local){
  body+=row(1,'准备文章','第一篇文章可以先存为草稿。',next)+row(2,'预览网站','查看桌面和手机效果，未发布的文章也会显示。',btn('preview','本地预览','Eye'))+
   row(3,'备份到本机','更换电脑前，另存一份含图片的完整备份。',btn('go:backup','恢复中心','Database'))
 }else{
  body+=row(1,'检查公开内容',selected.length?'仅包含可发布文章和网站公开资料。草稿、示例和最近删除不会传出。':'先在编辑器里打开文章，点「设为可发布」。这一步仍保存在本机。',selected.length?btn('production','预览发布版','Eye'):next)+manifest+
   row(2,'留一份完整备份','保留草稿和站内图片，方便之后恢复。',btn('go:backup','去备份','Database'))+
   row(3,pending?'先核验上一次操作':git?'核对仓库和分支':cf?'连接 Pages 并选择项目':'核对主机指纹与网站目录',
    pending?'已有待核验任务，请先查询原结果，避免重复上传。':git?'首次使用空仓库。公开仓库中的内容可由任何人下载，建议先选择私有仓库。':cf?'先连接账户，选择直接上传项目。正式域名可在上线后绑定。':'先测试连接，确认目录中没有其他网站的文件。',selected.length?btn('audit','发布检查','ClipboardCheck'):'')+
   row(4,'核对结果',git?'源码同步完成后，仍需在托管平台部署网站。':'确认上传和部署结果，再访问网址核对文章。',btn('firstTarget:log','查看记录','History'))
 }
 body+='<small>随时可以从「新手指南」或「发布与连接」重新打开向导。</small>';
 show('首发向导 · '+choice[2],body,btn('firstRun','重选方式','ChevronLeft','clear')+'<span class="spacer"></span>'+
  (local?btn('go:home','返回文章列表','NotebookPen','primary'):btn('firstTarget:'+step,pending?'前往核验':'前往连接设置','ArrowRight','primary')),'firstSteps')
}
function guide(){
 head('新手指南',btn('diagnose','本地诊断','ClipboardCheck','clear')+btn('updates','版本与更新','RefreshCw','clear')+btn('new','写第一篇文章','Plus','primary'));
 const parts=[['settings','先给博客起个名字','填写博客名称、作者和简介。没有域名也可以先写，正式网址日后再补。'],['themes','选一套你喜欢的主题','除了内置主题，在「在线主题库」里还可以从 Astro 官方目录查找、收藏、预览主题。切换主题只改变网站的样式，随时能换回来。'],['home','像使用文稿编辑器一样写作','点「写文章」后直接输入，选中文字再点粗体或标题。可以拖入照片或粘贴图片，不需要学习 Markdown。示例会以副本打开。'],['media','为文章添加图片','可在素材库多选导入照片。点编辑器中的图片按钮插入正文，或在右侧「文章设置」添加封面和摘要。'],['publish','预览并发布','「设为可发布」只将文章加入本机清单。打开「发布与连接」，推荐首次使用 Cloudflare 直接上传。测试连接、创建或选择项目，再确认发布。GitHub 是可选的源码同步，已有服务器可选择 SFTP。'],['domain','在自己的域名上打开','先从域名提供商获得域名，再绑定到 Pages。确认解析生效后将域名设为正式地址，再发布一次。'],['ai','按需连接 AI 服务','可选功能，默认关闭。设置兼容接口和模型，密钥可存入 Mac 钥匙串。编辑文章时先确认发送内容和可能的费用，再选择要采纳的建议。'],['backup','记得做备份','修改旧文后重新发布即可更新网站。本机数据可随时导出，建议在更换电脑前保存一份整站备份。']];
 html('#body',`<div class="content narrow guide">${section('欢迎来到星笺','左上角可以切换站点或导入旧版博客。写作、内置主题和预览支持离线使用，在线目录和 AI 接口按需连接。')}
 <div class="learnArt startLesson"><div><b>第一次做博客？</b><p>试试三步演练。选主题、写文章，再看看真实的网页效果。</p></div>${btn('learn',lesson?.edited?'继续练习':'开始练习','ArrowRight','primary')}</div>
 <button class="wizardIntro" data-do="firstRun">${ic('CloudUpload',21)}<span><b>首发向导</b><small>选择只在本机看、保存源码或公开网站，逐步核对文章和目标。</small></span>${ic('ChevronRight',17)}</button>
 ${parts.map(([key,t,d],i)=>`<button class="step" data-do="go:${key}"><b>${i+1}</b><div><h3>${esc(t)}</h3><p>${esc(d)}</p></div>${ic('ChevronRight')}</button>`).join('')}
 <p class="muted">⌘N 写文章　 ⌘S 保存　 ⌘P 预览　 ⌘F 搜索　 ⌘, 网站设置</p>
 <div class="row">${btn('web:astro','Astro 官方文档','ExternalLink','link')}<span class="spacer"></span><small>星笺 ${esc(releaseInfo.version.replace(/-rc\./i,' RC'))}　·　Astro ${esc(releaseInfo.dependencies.astro)}</small></div></div>`)
}
async function flush(){
 if(page==='ai'){
  if(aiDisabling)await aiDisabling;
  if(aiDirty)throw Error('AI 设置有更改。请点「保存设置」或「还原修改」后再离开。');
 }
 if(page==='edit'){
  while(dirty||savePending){
   if(!current||editor?.isDestroyed)throw Error('文章尚未保存，请返回编辑器再试。');
   if(composing||editor?.view?.composing)throw Error('请先确认输入法中的文字，再切换或退出。');
   await savePost(false);
  }
 }
 if(formPending)await formPending;
 if(settingDirty)await saveSettings();
 if(connDirty)await saveConn();
}
window.flushBeforeClose=async()=>{
 if(preparing||confirmResolve||moving||closing)return false;
 if(typeof lesson!=='undefined'&&lesson?.edited&&!await ask('练习文章尚未另存','退出后练习文字会丢失。取消后可从新手指南继续练习，并在完成时另存为草稿。','放弃练习并退出',true))return false;
 let resume;
 try{
  closing=true;resume=pauseEditing();
  await flush();
  if(dirty||savePending||composing)throw Error('仍有未保存的文字，请稍后再试。');
  return true
 }catch(e){closing=false;resume?.();error(e);return false}
};
async function go(k,post){
 if(moving||closing)return;moving=true;
 let resume;
 try{
  resume=pauseEditing();
  await flush();
  if(dirty||savePending)throw Error('请等待文章保存完成。');
  resume();resume=null;
  closePicker();close();html('#popup','');cancelCatalog();if(editor){editor.destroy();editor=null}document.body.classList.remove('zen');current=null;dirty=false;
  if(k!=='ai')aiReturn=null;
  if(k==='domain'){k='publish';connTab='domain'}
  if(k!==page){lastPage=page;q='';if(k==='home')filter='all'}
  page=k;settingDirty=false;connDirty=false;sidebar();$('#body').scrollTop=0;
  if(k==='edit'){editPost(post);return}
  const fn={home,trash:home,media,themes:themePage,settings,publish,ai:aiPage,backup:backups,guide}[k];await fn()
 }finally{resume?.();moving=false}
}
async function action(a,el){
 const i=a.indexOf(':'),key=i<0?a:a.slice(0,i),arg=i<0?'':a.slice(i+1);
 if(preparing||closing||moving)return;
 if(confirmResolve){if(key==='yes'||key==='no')respond(key==='yes');return}
 if(!db&&!['restore','restoreNew','trialRestore','diagnose','exportDiagnosis','close','openData','space','retryLoad','rescueSpace'].includes(key))return;
 switch(key){
  case 'diagnose':return diagnose();
  case 'exportDiagnosis':return exportDiagnosis();
  case 'firstRun':return firstRun(arg);
  case 'firstTarget':
   if(['cf','ssh','gh','log'].includes(arg)){await flush();connTab=arg;await go('publish')}return;
  case 'retryLoad':return busy('正在重新打开资料库…',()=>start().catch(rescuePage));

 case 'formKeep':case 'formDiscard':return settleSettings(key==='formKeep');
 case 'learn':return learn(arg||(lesson?.edited?'three':'one'));
 case 'learnTheme':if(Object.hasOwn(themes,arg)&&lesson){lesson.theme=arg;learn('two')}return;
 case 'learnPreview':return lessonPreview();
 case 'learnLog':connTab='log';return go('publish');
 case 'learnDone':return lessonDone();
 case 'learnPath':if(['cf','ssh','gh'].includes(arg)){connTab=arg;return go('publish')}return;
 case 'learnDiscard':
  if(lesson?.edited&&!await ask('放弃这篇练习文章？','结束后无法找回未另存的练习文字。','放弃并结束',true))return;
  lesson=null;close();return;
 case 'autoChoose':case 'autoSet':case 'autoOff':case 'autoCheck':case 'autoNow':
 case 'autoVerifyAll':case 'autoStop':case 'autoFile':return autoAction(key,arg);
 case 'learnSite':return convertLesson();
 case 'learnSave':return saveLesson();
 case 'updates':return updatePanel();
 case 'saveUpdates':{
  await busy('保存更新设置…',()=>call('setUpdatePrefs',{auto:$('#notifyAuto').checked,channel:chosenChannel()}));
  updateGeneration++;updateNotice=null;html('#releaseNotice','');close();toast('已保存更新设置。');return}
 case 'dismissUpdate':updateGeneration++;updateNotice=null;html('#releaseNotice','');return;
 case 'releaseNow':{
  const channel=chosenChannel();
  const result=await busy('正在查看 GitHub 发行信息…',()=>call('releaseCheck',{current:releaseInfo.version,channel,confirmed:true}));
  if($('.updatePanel')&&channel===chosenChannel())renderUpdate(result);return}
 case 'mediaAudit':return mediaAudit();
 case 'mediaFilter':return renderMediaAudit(arg);
 case 'mediaRepair':return repairMedia(arg);
 case 'mediaIsolate':return isolateMedia(arg);
 case 'importRescue':return importRescue();
 case 'rescueImage':case 'rescueText':case 'rescueReplace':return rescueChoice(key,arg);
 case 'rescueSpace':{
  if(db||page!=='rescue'||!await ask('创建独立空站点？','将在本机新建并打开「新博客」，不会修改故障站点或发布网站。以后可在网站设置中改名。','新建空站点'))return;
  const r=await busy('正在创建独立站点…',()=>call('workspaceCreate',{title:'新博客',rescue:true,confirmed:true,sample:false}));
  return switchSpace(r.id)
 }
 case 'historyPage':if(historySession)return readVersionPage(historySession,historySession.offset+(arg==='next'?25:-25));return;
 case 'archiveHistory':return exportVersions();

  case 'go':return go(arg);
  case 'discard':if(settingDirty&&!await ask('还原修改？','放弃本页尚未保存的修改，恢复为上次保存的网站设置。','还原修改',true))return;settingDirty=false;return settings();
  case 'wizard':return wizard();
  case 'setup':await flush();close();connTab=arg;return go('publish');
  case 'new':return go('edit',newPost());
  case 'edit':case 'copy':{const o=pick(arg);if(!o)return;const copy=key==='copy'||o.status==='sample';const v=copy?newPost(o):o;if(key==='copy')v.title+='（副本）';await go('edit',v);if(copy){dirty=true;await savePost(true);toast('已另存为草稿，可以自由修改。')}return}
  case 'filter':filter=arg;home();return;
  case 'layout':layout=arg;home();return;
  case 'sort':return popup(el,[['order:edited','最近修改',sort==='edited'?'Check':'Clock3'],['order:date','文章日期',sort==='date'?'Check':'History'],['order:title','标题顺序',sort==='title'?'Check':'Type']]);
  case 'order':sort=arg;results();return;
  case 'more':return showMore(el,arg);
  case 'trash':{
   const o=pick(arg),back=o.status==='trash';
   if(!back&&!await ask('移到最近删除？','《'+(o.title||'未命名草稿')+'》将从本机文章列表和下次发布清单移除，可以随时恢复。当前线上内容不受影响。','移到最近删除',true))return;
   db=await call('status',{id:arg,rev:db.rev});await go(back?'trash':'home');toast(back?'文章已恢复':'已移到最近删除');return}
  case 'mode':setMode(arg);sidebar();return call('appearance',{mode});
  case 'find':{
   if(composing)return;
   if(!$('.search input'))await go('home');
   const field=$('.search input');if(field){field.focus();field.select()}
   return}
  case 'save':if(page==='edit')await savePost(true);else if(page==='ai')return saveAI();else if(page==='publish'){await saveConn();if(ephemeral[service()]){toast('连接配置已保存。令牌仅本次有效，点「存入钥匙串」可长期保留。');return}}else if(page==='settings'||page==='themes')await saveSettings();else return;toast('已保存到本机');return;
  case 'toggleReady':return toggleReady();
  case 'format':return format(arg);
  case 'pasteReview':return showPasteReview();
  case 'pasteLocate':case 'pasteEdit':case 'pasteKeep':return actOnPaste(key,arg);
  case 'pasteImage':close();return choose('body');
  case 'retryPasteImages':{
   if(pasteReview?.instance!==editor||!$('.pasteReview'))return;
   const files=pasteReview.rows.map(r=>r.file).filter(Boolean);
   if(!files.length)return;
   close();return addFiles(files,undefined,true)
  }
  case 'unlink':close();editor.chain().focus().extendMarkRange('link').unsetLink().run();return;
  case 'applyLink':{
   const link=normalizeLink(val('linkURL'));
   if(!link)throw Error('请填写网址、mailto: 邮箱、tel: 电话、# 锚点或以 / 开头的站内路径，也可直接选择本站文章。');
   if(!normalizeStoredLink(val('linkURL'))&&!await ask('将按外部网址插入',link+'\n\n如果是文档路径，请改为以 / 开头的站内路径或选择本站文章。','插入外部网址'))return;
   let heading;
   if(link.startsWith('#')&&!isPageAnchor(fragmentId(link))){
    const id=fragmentId(link);
    heading=headingChoices(editor.state.doc).find(h=>id&&(h.id===id||(!h.id&&h.href===val('linkPost')&&h.href==='#'+id)));
    if(!heading)throw Error('没有找到这个页内目标。请从下拉框选择本篇标题，或先在正文中设置一个大标题或小标题。')
   }
   const field=$('#linkText'),text=field.value.trim()||link;
   const keepSelection=!editor.state.selection.empty&&field.value===field.defaultValue;
   close();
   const chain=editor.chain().focus();
   if(heading&&!heading.id)chain.command(({tr})=>{
    const {pos,href}=heading;
    tr.setNodeMarkup(pos,null,{...tr.doc.nodeAt(pos).attrs,anchor:href.slice(1)});
    return true
   });
   if(keepSelection)chain.setLink({href:link}).run();
   else chain.insertContent({type:'text',text,marks:[{type:'link',attrs:{href:link}}]}).run();
   return}
  case 'panel':if(document.body.classList.contains('zen')){document.body.classList.remove('zen');$('#panel').classList.remove('hide')}else $('#panel').classList.toggle('hide');return;
  case 'focus':document.body.classList.toggle('zen');el.innerHTML=ic(document.body.classList.contains('zen')?'Minimize2':'Maximize2');return;
  case 'resolveConflict':return resolveConflict();
  case 'discardDraftConflict':return discardDraftConflict();
  case 'conflictCopy':return conflictCopy();
  case 'reloadExported':return reloadExported();
  case 'rescue':{
   if(!current||!editor)return;
   const {html,title,...fields}=formPost();
   return directory('rescueDraft',{title,html,text:editor.getText({blockSeparator:'\n'}),fields})
  }
  case 'editorMore':return popup(el,[...(saveIssue==='保存冲突'?[['resolveConflict','处理冲突','TriangleAlert']]:[]),['exportPost','导出 Markdown','Download'],['rescue','导出未保存的全文','FileDown'],['go:publish','发布与连接','CloudUpload'],['go:guide','新手指南','BookOpen']]);
  case 'history':return history();
  case 'compareVersion':return compareVersion(Number(arg));
  case 'historyList':if(isHistoryCurrent(historySession)&&historySession.modal===$('.versionHistory'))renderHistory(historySession);return;
  case 'version':return restoreVersion(Number(arg));
  case 'versionText':return restoreVersion(Number(arg),true);
  case 'historyRepair':return mediaAudit('problem');
  case 'pick':return choose(arg);
  case 'clearCover':return setCover('');
  case 'undoCover':if(previousCover)setCover(previousCover.src,true);return;
  case 'noavatar':avatar='';renderAvatar();settingDirty=true;return;
  case 'asset':return useImage(library[Number(arg)].src);
  case 'import':return importImages();
  case 'retryImages':return importImages(true);
  case 'preview':return preview(arg);case 'production':return preview('',true);
  case 'previewHome':case 'previewPost':$('iframe').src='astrodesk://preview'+(key==='previewHome'?'/':previewPath)+'?v='+Date.now();return;
  case 'device':$('.frame').classList.toggle('mobile',arg==='phone');$$('.previewbar .seg button').forEach(b=>b.classList.toggle('active',b===el));return;
  case 'theme':appearance.theme=arg;appearance.accent='';settingDirty=true;syncThemes();return;
  case 'color':case 'font':appearance[key==='font'?'font':'accent']=arg;settingDirty=true;syncThemes();return;
  case 'tab':await flush();connTab=arg;publish();return;
  case 'web':return call('openURL',{url:pagesURL[arg]});
  case 'cfArchive':return archivePages();
  case 'urlCheck':return checkPublishedURL(arg,el);
  case 'verifyOld':{
   const target=new URL(decodeURIComponent(arg));
   if(target.protocol!=='https:'||target.username||target.password||target.search||target.hash||!/^\/posts\/[a-z0-9-]+\/$/.test(target.pathname))return;
   const url=target.href;
   if(await ask('用浏览器复查旧网址？',url+'\n\n将访问发布记录中的地址。请先核对域名，再查看是否仍能读到原文。','打开网址'))return call('openURL',{url});
   return}
  case 'visit':return call('openURL',{url:decodeURIComponent(arg)});
  case 'remote':
   if(arg==='cfReconcile')return reconcilePages();
   return ['ghPush','cfDeploy','sshPush'].includes(arg)?reviewPublish(arg):remote(arg);
  case 'retire':return reviewPublish(arg,true);
  case 'setDomain':{
   await saveConn();const domain=connTab==='domain'?db.connections.cf.domain:cfURL||projectAddress(db.connections.cf,{},projects,publicationList(db));
   if(!domain)throw Error('请先填写并确认域名。');
   if(!await ask('设为正式网址？','将把网站地址改为 https://'+domain+'，用于下次发布时生成站点地图和订阅链接。','设为正式网址'))return;
   db=await call('saveSite',{site:{...db.site,url:domain},rev:db.rev});publish();toast('已保存网站地址，请重新发布网站。');return}
  case 'store':{
   const k=service();if(!val('token').trim())throw Error('请先粘贴访问令牌。');
   if(!await ask('保存到 Mac 钥匙串？','将保存 '+tabTitles[k]+' 令牌，并替换星笺此前保存的同类令牌。','保存'))return;
   await call('storeToken',{service:k,token:val('token').trim()});ephemeral[k]='';$('#token').value='';tokens=await call('tokens');await saveConn();publish();toast('已保存到钥匙串');return}
  case 'forget':{
   const k=service();if(!await ask('忘记已保存的令牌？','将从此 Mac 钥匙串移除星笺保存的 '+tabTitles[k]+' 令牌。远端令牌仍然有效。','移除',true))return;
   await call('forgetToken',{service:k});tokens=await call('tokens');ephemeral[k]='';$('#token').value='';await saveConn();publish();return}
  case 'pickKey':{const path=await call('pickKey');if(path){$('#keyPath').value=path;connDirty=true}return}
  case 'openData':return call('openData');
  case 'markdown':return directory('markdown',{id:arg});
  case 'exportPost':await savePost(true);return directory('markdown',{id:current.id});
  case 'backup':await directory('backup');if(page==='backup')await recoveryInfo();return;
  case 'restore':{
   const file=await call('pickBackup');if(!file)return;
   const info=await busy('正在核对备份与图片…',()=>call('previewBackup',{path:file,rev:db?.rev}));
   return reviewBackup(file,info)}
  case 'trialRestore':{
   const request=chosenBackup,label=$('#trialResult');
   if(!request||!label)throw Error('请重新选择备份。');
   label.textContent='正在核对…';
   try{
    const result=await busy('正在隔离目录中试恢复…',()=>call('previewRestore',request));
    if(request===chosenBackup&&label===$('#trialResult'))label.textContent='试恢复通过 · '+result.posts+' 篇文章，'+result.media+' 张图片。未改变任何站点。'
   }catch(e){
    if(request===chosenBackup&&label===$('#trialResult'))label.textContent='试恢复未通过。'+e.message
   }
   return}
  case 'restoreNew':case 'restoreHere':{
   if(!chosenBackup)throw Error('请重新选择备份。');
   const newSpace=key==='restoreNew',request={...chosenBackup,newSpace};
   if(lesson?.edited)throw Error('请先从新手指南打开练习，另存文章或结束练习后再恢复备份。');
   if(!newSpace&&!await ask('替换「'+db.site.title+'」？','当前站点的设置、文章与素材将被替换。原站备份、素材与历史保留在本机 backups 文件夹。连接和发布记录会重置，AI 与自动备份将关闭。此前的自动备份文件会保留。钥匙串中的密钥和原站的 GitHub 身份会保留。若要导入另一个网站，请取消后选择「恢复到新站点」。\n\n'+request.path,'替换当前站点',true))return;
   const r=await busy('正在验证并恢复备份…',()=>call('restore',request));close();
   if(newSpace){spaceInfo=null;return switchSpace(r.id)}
   db=r.db;lesson=null;checkedMedia=null;clearAIState();ephemeral={gh:'',cf:''};publishedMessage={};projects=[];repos=[];cfURL='';await go('home');toast('恢复成功，原站点备份已保留。');return}
  case 'export':await flush();if(!ready().length)throw Error('请先在编辑器中将文章设为可发布。');return directory('export');
  case 'close':close();return;
  default:return extraAction(key,arg,el)
 }
}
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-do]');if(!e.target.closest('.menu')||el)html('#popup','');
 if(el){
  e.preventDefault();
  if(el.dataset.do==='toggleReady'&&e.detail>1)return;
  action(el.dataset.do,el).catch(error)
 }
 else if(e.target.id==='overlay')close()
});
document.addEventListener('mousedown',e=>{if(!e.target.closest('.menu'))html('#popup','');if(e.target.closest('.drag')&&!e.target.closest('button,input'))call('drag').catch(()=>{})});
document.addEventListener('keydown',e=>{
 if(e.repeat&&['Enter',' '].includes(e.key)&&e.target.closest?.('[data-do="toggleReady"]')){e.preventDefault();return}
 if(e.key==='Escape'&&!e.isComposing&&!preparing&&!moving&&!closing){
  if(confirmResolve)respond(false);else if($('.menu'))html('#popup','');else if($('.modal'))close();else if(document.body.classList.contains('zen'))document.body.classList.remove('zen');else if(page==='edit')go('home').catch(error);
 }
 if(e.key==='Enter'&&!e.isComposing){if(e.target.matches('.entry'))e.target.click();else if(e.target.id==='postTitle'){e.preventDefault();editor.commands.focus('start')}else if(e.target.id==='linkURL')action('applyLink').catch(error)}
 if(e.metaKey&&e.key==='k'&&editor&&!$('.modal')){e.preventDefault();format('link')}
});
window.addEventListener('menu',e=>{if(!$('.modal')&&!preparing)action(e.detail==='settings'?'go:settings':e.detail).catch(error)});
async function start(){
 const identity=await call('workspaceID');
 workspaceID=identity.id;
 if(identity.missing){
  if(!identity.retryID)throw Error('上次使用的站点暂时无法定位。');
  db=await call('switchSpace',{id:identity.retryID});workspaceID=identity.retryID;
 }else db=await call('load');
 setMode(db.mode||'auto');await go('home');tokens=await call('tokens').catch(()=>({}));scheduleBackup();
}
async function rescuePage(){
 db=null;page='rescue';spaceInfo=null;
 html('#sidebar',`<div class="brand"><img src="art/icon.png" width="44"><div><b>星笺</b><small>资料库恢复</small></div></div>`);
 head('资料库恢复',btn('diagnose','本地诊断','ClipboardCheck')+btn('retryLoad','重新读取','RefreshCw'));
 html('#body',`<div class="content narrow recovery">
 ${section('暂时无法打开上次的站点','已停止编辑。可以先查看其他站点，或从备份恢复到独立的新站点。')}
 ${hint('请保留原资料库，检查磁盘空间、文件权限和外部磁盘连接。','ShieldCheck')}
 ${pane('从备份恢复',btn('restore','选择星笺备份','ArchiveRestore','primary'),'Database','核对文章和图片后只创建新站点，原文件不会被替换。')}
 ${pane('先从空站点开始',btn('rescueSpace','新建空站点','Plus'),'Globe','单独新建站点继续写作，保留原目录，稍后再找回旧资料。')}
 <div id="healthySites"></div>
 <div class="row">${btn('openData','查看数据文件夹','FolderOpen','clear')}</div></div>`);
 try{
  const info=await call('workspaceList');
  if(page!=='rescue')return;
  const rows=info.items.map(s=>btn('space:'+s.id,s.title+' · '+s.posts+' 篇','Globe','subtle')).join('');
  if(rows)html('#healthySites',pane('打开已有站点','<div class="row wrap">'+rows+'</div>','Globe'))
 }catch{}
}
const loaded=start().catch(rescuePage);
loaded.then(()=>{if(db)automaticUpdate()}).catch(()=>{});

matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{if(mode==='auto')setMode('auto')});
if(typeof __ASTRODESK_QA__!=='undefined'&&__ASTRODESK_QA__)window.selfTest=async()=>{
 const report=[];const check=(x,t)=>{if(!x)throw Error(t);report.push(t)};
 const shot=async name=>{$('#toast').className='';await wait(410);await call('capture',{name})};
 try{
 await loaded;
 const otherID='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 if(page==='rescue'){
  check(!db&&$('#healthySites [data-do="space:'+otherID+'"]')&&$('[data-do="restore"]'),'damaged library offers healthy sites and backup');
  check(!!$('[data-do="rescueSpace"]'),'rescue can create separate site');
  await action('diagnose');check($('.diagnosis')?.textContent.includes('无法读取'),'local diagnosis available in rescue');close();
  await shot('rescue');
  reviewBackup('example.json',{title:'完整备份',posts:5,trash:1,media:3,stamp:'example'});
  check(!$('#overlay [data-do="restoreHere"]')&&!!$('#overlay [data-do="restoreNew"]'),'no destructive restore from rescue');close();
  await action('restore');
  if(chosenBackup){
   check(!!$('#overlay [data-do="restoreNew"]')&&!$('#overlay [data-do="restoreHere"]'),'real verified backup preview in rescue');
   await action('restoreNew');
   check(db.site.title==='原样恢复'&&db.posts.length===3&&workspaceID!==otherID&&workspaceID!=='main'&&page==='home','recover verified library as new site');
   check(!(await call('aiLoad')).enabled&&!(await call('load')).connections.gh.repo,'recovered site has no service bindings');
  }
  await action('space:'+otherID);
  check(workspaceID===otherID&&db.workspaceID===otherID&&db.site.title==='模拟乙站'&&page==='home','opened healthy site');
  await call('testDone',{ok:true,report});return
 }

 if(db.site.title==='RC8-Check'){
  const edit=(id,v)=>{const field=$('#'+id);field.value=v;field.dispatchEvent(new Event('input',{bubbles:true}))};
  const fits=selector=>{const e=$(selector);return e&&e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1};
  const reply=async (operation,yes=false)=>{
   for(let j=0;j<150&&!confirmResolve;j++)await wait(40);
   check(!!confirmResolve,'confirmation offered before write');respond(yes);await operation
  };
  setMode('wheat');await go('settings');edit('url','notes.example.org');await action('save');
  check(val('url')===db.site.url&&db.site.url==='https://notes.example.org','canonical URL reflected after save');
  await call('saveSite',{rev:db.rev,site:{...db.site,url:'https://new.example.org'}});
  edit('siteTitle','燕子来时');try{await action('save')}catch{}
  check(!!formReview&&formReview.changes.length===1&&formReview.changes[0].key==='title','only actual local changes reviewed');
  await action('formKeep');check(db.site.url==='https://new.example.org'&&db.site.title==='燕子来时','new URL survives title edit');
  await call('saveSite',{rev:db.rev,site:{...db.site,author:'小禾'}});
  edit('author','叶舟');edit('siteTitle','山野来信');try{await action('save')}catch{}
  $('.formReview [data-merge="author"]').checked=false;await shot('field-choice');await action('formKeep');
  check(db.site.author==='小禾'&&db.site.title==='山野来信','per-field selection respected');
  await go('guide');check(fits('#head')&&!!$('[data-do="firstRun"]'),'guide header fits');
  await action('learn');edit('learnBlog','   ');try{await action('learn:two')}catch{}
  check(!!$('#learnBlog')&&!$('.learnGrid'),'empty blog name stops at first step');
  edit('learnBlog','春日');await action('learn:three');edit('learnText','保留练习');close();
  await action('spaces');await action('newSpace');edit('spaceTitle','试验站点');
  const before=(await call('workspaceList')).items.length;
  for(let n=0;n<2;n++)await reply(action('createSpace'));
  check(lesson.edited&&before===(await call('workspaceList')).items.length&&!!$('#spaceTitle'),'two cancels leave lesson and site count unchanged');
  edit('spaceTitle',db.site.title);await reply(action('createSpace'));
  check(before===(await call('workspaceList')).items.length,'duplicate site warning cancelled without write');
  close();await action('learn:three');check(val('learnText')==='保留练习','cancel preserves practice text');
  await reply(action('learnDiscard'),true);
  await go('home');await action('new');await editorMediaReady;edit('postTitle','风中的旅人');
  const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#70A67D';ctx.fillRect(0,0,32,32);
  const file=new File([await new Promise(resolve=>canvas.toBlob(resolve))],'test.png',{type:'image/png'});
  for(const mode of ['normal','selectall','move','type','undo']){
   editor.commands.setContent('<p>第一段很重要。</p><p>还有第二段。</p>');
   editor.commands.focus('end');await wait(560);
   if(mode==='undo')editor.commands.insertContent('刚写的一句');
   const promise=addFiles([file]);
   if(mode==='selectall')editor.commands.selectAll();
   if(mode==='move')editor.commands.setTextSelection(2);
   if(mode==='type')editor.commands.insertContent('我还在继续写');
   let failure='';
   try{await promise}catch(e){failure=e.message}
   const inserted=['normal','undo'].includes(mode),body=editor.getHTML();
   check(inserted===body.includes('<img')&&body.includes('第一段')&&body.includes('第二段')&&(inserted?!failure:failure.includes('素材库')),'safe image import '+mode);
   if(mode==='type')check(body.includes('我还在继续写'),'typing preserved');
   if(mode==='selectall'){
    await wait(1200);const saved=(await call('load')).posts.find(o=>o.id===current.id)?.html;
    check(saved?.includes('第一段')&&saved.includes('第二段')&&!saved.includes('<img'),'selected text retained after autosave');
   }
   if(mode==='undo'){editor.commands.undo();check(editor.getText().includes('刚写的一句')&&!editor.getHTML().includes('<img'),'undo just the image')}
  }
  editor.commands.setContent('<p>一段文字</p>');editor.commands.focus('end');await wait(80);
  editor.view.pasteHTML('<p><a href="#intro">查看简介</a></p><h2 id="intro">这里是简介</h2>');
  await wait(160);await savePost(true);
  check(!!$('#composer [data-astrodesk-anchor="intro"]')&&pick(current.id).html.includes('id="intro"'),'heading target retained in saved article');
  await go('home');
  for(const [id,title] of [['spring','午后，山里的一场雨'],['dist','沿着湖岸散步']]){
   db=await call('savePost',{post:{id:'story-'+id,title,status:'ready',slug:id,html:'<p>一篇公开文章</p>'},rev:db.rev});
  }
  setMode('bamboo');await go('guide');await action('firstRun');
  check($$('.firstChoices button').length===4&&fits('.firstSteps .modalbody'),'all four beginner paths fit');await shot('first');
  for(const step of ['local','gh','ssh','cf']){
   await action('firstRun:'+step);
   check(fits('.firstSteps .modalbody')&&fits('.firstSteps footer')&&$('.firstSteps').textContent.includes(db.site.title),'guided path '+step);
  }
  check($$('.firstList div').length===2&&!$('.firstList').textContent.includes('风中的旅人'),'drafts omitted from manifest');
  await shot('first-cf');await action('firstTarget:cf');
  check(connTab==='cf'&&page==='publish'&&!!$('[data-do="firstRun"]'),'wizard returns to matching connection');
  setMode('dark');await go('guide');await action('diagnose');
  const preview=$('.diagnosticPreview').textContent;
  check(preview.includes(releaseInfo.version)&&!preview.includes('山野')&&!preview.includes('example')&&!preview.includes('小禾'),'diagnostic preview private');
  await shot('diagnosis');await action('exportDiagnosis');
  check(!!$('.diagnosis'),'cancel export stays in preview');close();
  setMode('wheat');await go('backup');await wait(350);
  paintAutomatic({enabled:true,count:3,recoverable:2,failed:1,unchecked:0,when:Date.now()-3600000,checkedAt:Date.now(),limit:7,dir:'移动硬盘 / 星笺自动备份',freeBytes:48000000000,neededBytes:125000000,items:[]});
  check(fits('#autoStatus')&&!!$('[data-do="autoVerifyAll"]'),'backup health controls fit');
  $('#autoStatus').scrollIntoView({block:'center'});await shot('health');
  await go('home');check(await window.flushBeforeClose(),'quit after RC8 checks');
  await call('testDone',{ok:true,report});return
 }
 if(db.site.title==='RC7-Review'){
  const edit=(id,v)=>{const e=$('#'+id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};
  setMode('wheat');await go('publish');await action('tab:gh');
  edit('repo','my-notes');edit('token','temporary-test');
  await call('saveConnections',{rev:db.rev,connections:{...db.connections,gh:{owner:'other-editor',repo:'disk-version',branch:'trunk'}}});
  try{await go('home')}catch{}
  check(!!$('.formReview')&&!$('.formReview').textContent.includes('temporary-test')&&$('.formReview').textContent.includes('disk-version'),'GitHub conflict shows diff without token');
  await shot('rc7-conflict');await action('formKeep');
  check(db.connections.gh.repo==='my-notes'&&db.connections.gh.owner==='other-editor'&&db.connections.gh.branch==='trunk'&&!JSON.stringify(db).includes('temporary-test'),'merge keeps hidden changes');
  await go('themes');await action('theme:bamboo');
  await call('saveSite',{site:{...db.site,author:'另一个窗口'},rev:db.rev});
  check(!await window.flushBeforeClose()&&!!$('.formReview'),'quit offers theme comparison');
  const discard=action('formDiscard');respond(true);await discard;
  check(!settingDirty&&db.site.author==='另一个窗口'&&db.site.theme!=='bamboo','discard restores newest data');
  await go('settings');edit('siteTitle','风吹麦田');await call('saveSite',{site:{...db.site,author:'新作者'},rev:db.rev});
  try{await action('save')}catch{}
  check(!!$('.formReview'),'site settings conflict');
  await action('formKeep');check(db.site.author==='新作者'&&db.site.title==='风吹麦田','save edited field only');
  await go('guide');await action('learn');edit('learnBlog','清晨手记');edit('learnAuthor','小羽');
  await action('learn:two');await action('learnTheme:bamboo');await action('learn:three');edit('learnTitle','窗前的树');edit('learnText','练习时的一段文字');
  await action('learnDone');await shot('rc7-new-site');
  const create=action('learnSite');respond(true);await create;
  check(workspaceID!=='main'&&db.site.title==='清晨手记'&&db.site.theme==='bamboo'&&db.site.author==='小羽','practice independent site');
  check(db.posts.length===1&&db.posts[0].status==='draft'&&!db.connections.gh.repo&&!ready().length,'draft only without bindings');
  await shot('rc7-start');await action('edit:'+db.posts[0].id);await editorMediaReady;
  const before=db.rev;
  $('#postTitle').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));edit('postTitle','zhong');await wait(1300);
  check((await call('load')).rev===before,'composition holds autosave');
  edit('postTitle','中文');$('#postTitle').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));await wait(1150);
  check((await call('load')).posts[0].title==='中文','confirmed candidate persisted');
  const originalPaste='<p><a href="#summary">摘要</a> <a href="../posts/travel/">旅途</a> <a href="tel:12345">电话</a> <a href="/about/">关于我</a> <a href="guide.md">指南</a></p>';
  const links=clipboardHTML(originalPaste,new Set());
  check(links.total===5&&links.issues===2&&!links.content.includes('https://guide.md'),'paste does not rewrite relative paths');
  editor.commands.focus('end');await wait(80);editor.view.pasteHTML(originalPaste);await wait(80);
  await action('pasteReview');
  check(!!$('.pasteReview')&&$$('.pasteReview .hist').length===5&&!!$('.pasteReview [data-do^="pasteEdit:"]'),'actual paste report offers link repair');
  await shot('rc7-paste');close();await savePost(true);const postId=current.id;
  await go('home');await action('edit:'+postId);await editorMediaReady;
  const content=editor.getHTML();
  check(content.includes('#summary')&&content.includes('tel:12345')&&content.includes('/about/')&&!content.includes('guide.md'),'links survive editing and reload');
  await go('backup');await action('autoSet');await shot('rc7-auto');
  check(!!$('#backupLimit')&&!(await call('autoInfo')).enabled,'automatic backup has an explicit opt-in');close();
  await go('publish');await action('tab:gh');
  const live=db;
  db={...live,connections:{...live.connections,gh:{owner:'garden',repo:'notes',branch:'main'}},publishTargets:[
   {time:new Date().toISOString(),action:'ghPush',target:'garden/notes · main',full:'garden/notes',branch:'main',pending:true,jobId:'example',slugs:['summer']},
   {time:new Date().toISOString(),action:'sshPush',target:'user@server.example:22/site',partial:true,progress:{matched:3,total:4,changed:0,missing:1},slugs:['spring'],withdrawn:['old'],siteURL:'https://old.example.org'}
  ]};
  publish();check(!!$('[data-do="remote:ghVerify"]')&&!$('[data-do="remote:ghPush"]'),'pending GitHub prompts verification before retry');
  await action('tab:log');check(!!$('#account [data-do="tab:gh"]')&&$('#account').textContent.includes('部分上传')&&$('#account [data-do^="verifyOld:"]').dataset.do.includes('old.example.org'),'recovery records include partial state and original URLs');
  await shot('rc7-publication');db=live;
  await go('home');check(await window.flushBeforeClose(),'normal quit after conflict handling');
  await call('testDone',{ok:true,report});return
 }
 if(db.site.title==='RC6-Flow'){
  const snapshot={...db.site},rev=db.rev;
  const edit=(id,v)=>{const field=$('#'+id);field.value=v;field.dispatchEvent(new Event('input',{bubbles:true}))};
  const visible=(selector,name)=>{
   const box=$(selector),bounds=box?.getBoundingClientRect();
   check(box&&bounds.width>1&&bounds.left>=-1&&bounds.right<=innerWidth+1&&box.scrollWidth<=box.clientWidth+1,name)
  };
  setMode('bamboo');sidebar();await go('guide');await shot('guide');
  await action('updates');check(!$('#notifyAuto').checked&&!$('#notifyPreview').checked,'release check is opt-in');await shot('updates');close();
  await action('learn');edit('learnBlog','湖畔慢记');await action('learn:two');await action('learnTheme:bamboo');
  check($$('.learnGrid button').length===9&&lesson.blog==='湖畔慢记','nine local themes with retained name');visible('.learnGrid','theme grid fits');await shot('choose-theme');
  await action('learn:three');edit('learnTitle','雨后在湖边');edit('learnText','第一段你好\n目标位置在第二段末尾');
  await action('learnPreview');await wait(500);check($('.learnPreview iframe')&&(await call('load')).rev===rev,'real practice preview has no write');await shot('exercise-preview');
  await action('learnDone');await shot('exercise-end');await action('learnSave');await editorMediaReady;
  check(page==='edit'&&current.status==='draft'&&editor.getText().includes('目标位置'),'practice saved as draft only');
  check(Object.keys(snapshot).every(k=>snapshot[k]===db.site[k])&&Object.keys(db.site).length===Object.keys(snapshot).length,'no field changed in site');
  const own=current.id,v=editor.view;
  editor.commands.setTextSelection({from:1,to:4});
  const dest=v.coordsAtPos(v.state.doc.content.size-1);
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=72;
  const c=canvas.getContext('2d');c.fillStyle='#916635';c.fillRect(0,0,128,72);
  const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));
  const file=new File([blob],'lake.png',{type:'image/png'});
  const handled=v.props.handleDrop(v,{clientX:dest.left,clientY:(dest.top+dest.bottom)/2,dataTransfer:{files:[file]}},v.state.doc.slice(0,0),false);
  for(let i=0;i<200&&preparing;i++)await wait(40);await wait(1100);
  const disk=(await call('load')).posts.find(p=>p.id===own);
  check(handled&&disk.html.includes('第一段你好')&&disk.html.indexOf('<img')>disk.html.indexOf('第二段末尾'),'drag at end preserves original selection on disk');
  await shot('drop-fixed');
  check(editor.commands.undo()&&!editor.getHTML().includes('<img')&&editor.commands.redo()&&editor.getHTML().includes('<img'),'undo and redo inserted image');
  await savePost(true);
  await action('toggleReady');close();
  editor.commands.insertContent('修改');
  const toggle=$('#readybutton button');toggle.click();toggle.click();
  await wait(850);check(pick(own).status==='draft'&&(await call('load')).posts.find(x=>x.id===own).status==='draft','double click removes from publish list once');
  await call('aiSave',{baseURL:'http://127.0.0.1:45678/v1',model:'offline',enabled:true});
  const suggest=()=>suggestions({model:'本地模拟',summary:'湖上风景',category:'随笔',tags:['春日'],title:'雨天'});
  await action('assist');check(!!$('#aiExcerpt'),'first confirmation shown');close();
  suggest();await action('assist');check(!!$('#aiExcerpt')&&!$('#out-summary'),'return to request without new call');close();
  suggest();$('#take-tags').checked=true;edit('out-tags','甲'.repeat(45));await action('applyAI');
  check($('#out-tags')?.getAttribute('aria-invalid')==='true'&&!pick(own).tags.length,'refuse silent trimming');await shot('tags');
  edit('out-tags','春日，湖畔');await action('applyAI');check(pick(own).tags.join('，')===val('tags'),'valid tags same after save');
  await action('toggleReady');close();
  await go('backup');visible('.recoverGrid','recovery layout fits');await shot('recovery');
  await action('mediaAudit');check($$('.mCheckRow').length>=4,'media audit counts all');await shot('media-check');
  await action('mediaFilter:used');check($$('.mCheckRow').length>=1,'usage filter');close();
  const restore=action('importRescue');
  for(let i=0;i<120&&!confirmResolve;i++)await wait(25);
  if(confirmResolve)respond(true);await restore;
  check(current?.title==='导入测试'&&current.status==='draft','import exported JSON independently');
  await go('publish');await action('tab:ssh');
  edit('host','demo.invalid');edit('user','writer');edit('path','/var/www/blog');
  await action('remote:sshPush');check(!!$('.pubReview .pubChanges')&&$('.pubReview').textContent.includes('雨后在湖边'),'local publication diff excludes drafts');
  check(!$('.pubReview').textContent.includes('导入测试'),'draft name not in diff');visible('.pubReview','publication sheet fits');await shot('publication');close();
  await go('edit',pick(own));await editorMediaReady;
  await call('saveSite',{site:{...db.site,title:'湖边的风'},rev:db.rev});
  editor.commands.setContent('<p>我在本窗口修改的文字</p>');
  try{await action('save')}catch{}
  check(saveIssue==='保存冲突'&&!!$('#saved button'),'conflict detected');
  visible('#saved','conflict action visible');await action('resolveConflict');await shot('conflict');
  await action('conflictCopy');
  const done=await call('load');
  check(done.site.title==='湖边的风'&&current.id!==own&&current.status==='draft'&&done.posts.find(p=>p.id===own).html.includes('第一段你好')&&current.html.includes('本窗口修改'),'both revisions retained');
  await go('backup');check($$('#body .hist').length===2,'both drafts in recovery center');await shot('recovered');
  await go('home');check(await window.flushBeforeClose(),'normal exit after conflict');
  await call('testDone',{ok:true,report});return
 }

 if(db.site.title==='RC5-Fault'){
  let refused=false;
  try{await window.webkit.messageHandlers.bridge.postMessage({action:'load',workspace:otherID,payload:{}})}catch{refused=true}
  check(refused,'reject wrong workspace at native boundary');
  await action('spaces');
  let reason='';
  try{await action('space:'+otherID)}catch(e){reason=e.message}
  check(reason.includes('已保留原站点')&&workspaceID==='main'&&db.workspaceID==='main'&&(await call('workspaceID')).id==='main','failed switch stays in original site');
  close();await action('new');$('#postTitle').value='RC5-A-only';
  editor.commands.setContent('<p>甲站新稿</p>');await savePost(true);
  check((await call('load')).posts.some(o=>o.title==='RC5-A-only'),'new draft goes to original site');
  await call('testDone',{ok:true,report});return
 }
 setMode('light');sidebar();
 check($('.banner')&&document.querySelectorAll('.entry').length===3,'initial articles');await shot('home');
 for(const kind of ['wheat','bamboo']){
    await action('mode:'+kind);check(document.body.dataset.theme===kind&&(await call('load')).mode===kind&&db.site.theme==='ink','local appearance independent of blog '+kind);
    check($('#sidebar').scrollWidth<=$('#sidebar').clientWidth,'sidebar fits '+kind);
    await shot(kind);
 }
 const inputValue=(el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}))};
 const escapeField=el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
 const verifySearch=async (el,name)=>{
    const box=el.closest('.search');
    el.blur();await wait(45);
    const resting=parseFloat(getComputedStyle(el,'::placeholder').textIndent);
    box.click();await wait(245);
    const style=getComputedStyle(el),hint=getComputedStyle(el,'::placeholder');
    const bounds=el.getBoundingClientRect(),icon=box.querySelector('svg').getBoundingClientRect();
    check(document.activeElement===el&&style.borderRadius==='0px'&&bounds.left-icon.right>=7,'focus and edge clearance '+name);
    check(resting>=6&&parseFloat(hint.textIndent)===resting&&parseFloat(style.textIndent)===0,'placeholder offset only '+name);
    if(document.hasFocus())check(el.matches(':focus'),'foreground search focus '+name);
    check(box.scrollWidth<=box.clientWidth+1&&bounds.right<innerWidth,'search fits '+name);
    await shot('search-'+name)
 };
 for(const mode of ['light','dark','bamboo','wheat']){
  await action('mode:'+mode);await verifySearch($('#query'),mode)
 }
 const query=$('#query');
 query.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
 inputValue(query,'guang');escapeField(query);
 check(query.value==='guang'&&$$('.entry').length===3,'composition waits and Escape preserves uncommitted text');
 query.value='光与影';query.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
 check($$('.entry').length===1,'committed Chinese query');
 await shot('search-typed');
 await action('find');check(query.selectionStart===0&&query.selectionEnd===3,'find selects current query');
 escapeField(query);check(!query.value&&$$('.entry').length===3,'escape clears search');
 escapeField(query);check(document.activeElement!==query,'second escape leaves search');
 await go('trash');await verifySearch($('#query'),'trash');await go('home');
 await action('mode:light');
 $('#query').value='光与影';$('#query').dispatchEvent(new Event('input'));check(document.querySelectorAll('.entry').length===1,'filtering');$('#query').value='';$('#query').dispatchEvent(new Event('input'));
 $('[data-do="filter:sample"]').click();check(filter==='sample','clicked filter');await action('filter:all');
 await action('go:themes');await shot('themes');
 check($$('.themegrid .theme').length===9,'nine themes');
 for(const kind of ['wheat','bamboo']){
   await action('tryTheme:'+kind);await wait(550);await shot('web-'+kind);close();
   check(db.site.theme==='ink','site preview does not modify theme '+kind)
 }
 await action('lib:online');check(cachedRows.length>0,'gallery');await shot('catalog');
 const themeInput=$('#themeQuery');
 await verifySearch(themeInput,'themes');
 inputValue(themeInput,'astro paper');await action('find');
 check(page==='themes'&&document.activeElement===themeInput&&themeInput.selectionEnd===11,'find stays in gallery');
 await wait(650);check(cachedRows.some(o=>o.id==='astropaper')&&catalogQuery.page===1,'filtered themes stay on first page');
 escapeField(themeInput);await action('lib:mine');await wait(310);
 check(!$('#themeQuery')&&gtab==='mine','switch cancels scheduled gallery search');
 await action('lib:online');
 await action('favorite:astropaper');check(favorites.includes('astropaper'),'favorite added');
 await action('lib:star');check(cachedRows.length===1,'favorite filter');await action('detail:astropaper');check($('.themeDetail'),'theme detail');close();
 await action('tryTheme:astropaper');check(db.site.theme==='ink','try leaves settings unchanged');await shot('try');close();
 await action('lib:mine');

 await action('theme:lens');await action('save');$('#toast').className='';
 await action('preview');await wait(650);await shot('preview');await action('device:phone',$('[data-do="device:phone"]'));await shot('mobile');close();
 await action('go:settings');await shot('settings');$('#siteTitle').value='本机测试';$('#siteTitle').dispatchEvent(new Event('input'));await action('save');check(db.site.title==='本机测试','site saved');$('#siteTitle').value='我的博客';$('#siteTitle').dispatchEvent(new Event('input'));await action('save');await action('go:media');await shot('media');
 await action('go:publish');await shot('connections');await action('wizard');check(!!$('.modal'),'guide sheet');close();
 for(const t of ['gh','domain','ssh','log']){await action('tab:'+t);check(!!$('#account .pane'),'tab '+t)}
 await action('go:ai');check($('#apiEnabled')&&!$('#apiEnabled').checked,'AI default off');await shot('ai');
 const pickService=$('#providerName-trigger');
 for(const kind of ['dark','light','wheat','bamboo']){
   await action('mode:'+kind);
   pickService.click();await wait(200);
   const box=pickService.getBoundingClientRect(),urlBox=$('#providerBase').getBoundingClientRect(),list=$('#providerName-list').getBoundingClientRect();
   const difference=Math.max(Math.abs(box.left-list.left),Math.abs(box.right-list.right),Math.abs(box.top-urlBox.top),Math.abs(box.height-urlBox.height),Math.abs(box.bottom+6-list.top));
   check(difference<.6,'provider alignment '+kind+' '+difference+'px');
   check($$('#providerName-list [role=option]').length===4,'provider choices '+kind);
   await shot('select-'+kind);
   const layer=$('#providerName-list');
   check(layer&&getComputedStyle(layer).opacity==='1'&&layer.contains(document.elementFromPoint(list.left+30,list.top+16)),'visible menu '+kind);
   pickService.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
   check(!$('#providerName-list'),'escape '+kind)
 }
 await action('mode:light');
 $('#providerKey').value='temporary-test';
 pickService.click();$$('#providerName-list [role=option]')[1].click();
 check(!$('#providerName-list')&&val('providerBase')===servicesAI[1][1]&&!val('providerKey'),'select changes address without reusing credentials');
 $('#providerBase').value='https://example.invalid/v1';$('#providerBase').dispatchEvent(new Event('input'));check(pickService.textContent==='自定义兼容接口','manual address updates displayed name');
 const sampleBase='https://test.invalid/v1';await call('storeToken',{service:'ai',baseURL:sampleBase,token:'offline-sample'});await call('aiSave',{baseURL:sampleBase,model:'demo',enabled:false});await aiPage();check(!!$('#keyButtons [data-do=apiForget]'),'saved key recognized');check(!await call('aiHas',{baseURL:'https://other.invalid/v1'}),'API key scoped to address');await call('forgetToken',{service:'ai',baseURL:sampleBase});
 $('#providerBase').value='http://127.0.0.1:8021/v1';$('#providerModel').value='Demo-Only';$('#apiEnabled').checked=true;await saveAI();$('#toast').className='';
 await action('new');check(!!editor,'editor opened');
 setMode('wheat');sidebar();$('#postTitle').focus();await shot('empty-title');
 $('#summary').focus();await shot('empty-summary');
 editor.commands.focus('start');await shot('empty-text');
 setMode('light');sidebar();
 $('#postTitle').value='写在新一年的第一天';changed();await wait(1400);await flush();check(pick(current.id)?.title==='写在新一年的第一天','autosave');
 editor.commands.setContent('<p>清晨推开窗，远处的山刚刚露出轮廓。今天，想把生活里这些细小的发现记下来。</p><h2>在湖边散步</h2><p>风很轻。沿着湖岸向前走，水面上有一条细长的光。</p>');
 await action('pick:cover');useImage('/media/scene1.webp');await savePost(true);
 await action('format:image');useImage('/media/scene1.webp');await savePost(true);await action('history');check(versions.length>0,'history');
 await action('compareVersion:0');
 check($('.comparing .revisionChange')&&$('.revisionGrid').textContent.includes('在湖边散步'),'version comparison includes changes');
 const comparison=$('.revisionGrid').textContent;
 check(comparison.includes('\n在湖边散步')&&!comparison.includes('\\n'),'history paragraphs render as separate lines');
 await shot('versions');
 const cancelRestore=action('version:0');
 for(let i=0;i<150&&!confirmResolve;i++)await wait(20);
 check(!!confirmResolve,'restore confirmation follows media check');
 respond(false);await cancelRestore;
 check($('.versionHistory.comparing')&&current.status==='draft','cancelling restoration retains comparison');
 await action('historyList');check($('.versionHistory .hist'),'back to versions');close();
 const id=current.id;check(pick(id).html.includes('img'),'inline image');await shot('editor');await action('mode:bamboo');await shot('editor-bamboo');await action('mode:wheat');await shot('editor-wheat');await action('mode:light');
 let photo;editor.state.doc.descendants((node,pos)=>{if(node.type.name==='image')photo=pos});editor.commands.setNodeSelection(photo);let rejected=false;try{await assist()}catch(e){rejected=e.message.includes('所选区域没有文字')}check(rejected&&!$('#aiExcerpt'),'image-only selection never falls back to full article');
 editor.commands.setTextSelection({from:1,to:6});await assist();check(val('aiExcerpt')==='清晨推开窗','selection sends only specified text');close();editor.commands.setTextSelection(1);await action('assist');check($('#aiExcerpt')&&!$('#includeTitle').checked,'AI consent sheet');await shot('consent');close();
 suggestions({model:'仅用于界面回归',summary:'清晨沿湖散步时，山的轮廓和水面上的微光，让我想把生活中细小的发现一一记下来。',category:'随笔',tags:['湖边','散步','日记'],title:'清晨，沿湖散步'});await shot('suggestions');await action('applyAI');check(val('summary').startsWith('清晨沿湖')&&val('postTitle')==='写在新一年的第一天','apply checked AI suggestions only');
 await action('undoAI');check(!val('summary'),'undo AI suggestion');$('#toast').className='';
 await action('shareCard');check($('.social'),'share card');close();

 await action('toggleReady');check(pick(id).status==='ready','ready');close();await go('publish');await action('audit');check(!!$('.audit'),'preflight report');await shot('audit');close();await action('production');check(!!$('.preview'),'production preview');close();
 await go('home');await action('edit:'+id);check(editor.getHTML().includes('在湖边'),'reopen');await action('preview');await wait(600);await shot('article');close();
 await go('home');await action('layout:grid');setMode('dark');sidebar();await shot('dark');await action('mode:auto');
 await action('go:backup');await action('go:guide');check(!!$('.step'),'guide');
 await action('spaces');check(!!$('.spaces'),'site selector');await action('newSpace');$('#spaceTitle').value='新的独立站点';$('#spaceSample').checked=false;await action('createSpace');check(!db.posts.length&&db.site.title==='新的独立站点','isolated new workspace');check(!(await call('aiLoad')).enabled,'API preferences isolated');await action('spaces');$('#toast').className='';await shot('spaces');await action('space:main');check(db.posts.length===4,'return to initial workspace');
 await go('edit',newPost());
 const newId=current.id,first=pick(id),tag='春'.repeat(35)+'🌱';
 $('#postTitle').value='站内链接与自动保存';$('#tags').value=tag;
 editor.commands.setContent('<p><a href="/posts/old/"><strong>打开春日游记</strong></a></p>');
 for(const pos of [4,{from:3,to:5}]){
  editor.commands.setTextSelection(pos);
  await action('format:link');
  check(val('linkText')==='打开春日游记','existing whole link label');
  const path=typeof pos==='number'?'/posts/spring/':'/posts/green/';
  $('#linkURL').value=path;await action('applyLink');await wait(60);
  check(editor.getText()==='打开春日游记'&&editor.getHTML().includes('<strong>')&&editor.getHTML().includes('href="'+path+'"'),'edit URL preserves text and bold');
 }
 editor.commands.setContent('<p>这是一篇介绍。</p>');changed();
 editor.commands.focus('end');await wait(80);
 await action('format:link');check($('#linkPost-trigger'),'article picker');
 $('#linkPost-trigger').click();await wait(120);
 const row=$('#linkPost-list [data-index="1"]');
 const rect=row.getBoundingClientRect();
 check(row.contains(document.elementFromPoint(rect.x+15,rect.y+8)),'visible article picker above modal');
 await shot('link-picker');
 row.click();check(val('linkURL')==='/posts/'+first.slug+'/','local URL selected');
 await action('applyLink');await savePost(true);
 check(pick(newId).html.includes('href="/posts/'+first.slug+'/"')&&pick(newId).tags[0]===tag,'link and complete emoji saved through native bridge');
 await editorMediaReady;
 editor.commands.setTextSelection(editor.state.doc.content.size-1);
 editor.view.pasteHTML('<p>粘贴前段</p><img src="/media/scene2.webp" alt="山景"><p>粘贴后段</p><img src="https://external.invalid/remote.jpg">');
 const mixed=editor.getHTML();
 check(mixed.includes('粘贴前段')&&mixed.includes('粘贴后段')&&mixed.includes('scene2.webp')&&!mixed.includes('external.invalid'),'mixed clipboard keeps text and known image only');
 setCover('/media/scene1.webp');inputValue($('#coverAlt'),'原图说明');setCover('/media/scene2.webp');
 check(!val('coverAlt'),'replace cover clears description');await action('undoCover');
 check(current.cover==='/media/scene1.webp'&&val('coverAlt')==='原图说明','undo restores cover and description');
 const oldSlug=current.slug;$('#slug').focus();inputValue($('#slug'),'by-the');await wait(1200);await savePost(false);
 check(pick(newId).slug===oldSlug&&val('slug')==='by-the'&&pick(newId).html.includes('scene2.webp'),'autosave while typing slug preserves committed URL');
 inputValue($('#slug'),'by-the-lake-rc5');$('#slug').blur();await savePost(false);
 check(pick(newId).slug==='by-the-lake-rc5','blur commits complete URL');
 $('#slug').focus();inputValue($('#slug'),first.slug);$('#slug').blur();await savePost(true);
 check(pick(newId).slug==='by-the-lake-rc5'&&val('slug')==='by-the-lake-rc5','duplicate URL reverts to committed value');
 const holds=Array.from({length:3},()=>call('load')),stale=action('history');
 await wait(20);await go('home');await action('edit:'+id);await stale;await Promise.all(holds);
 check(!$('.versionHistory')&&current.id===id&&editor.getHTML().includes('在湖边'),'ignore delayed history after switching posts');
 await go('ai');check($('#apiEnabled').checked,'AI enabled for isolated mock site');
 const oldModel=val('providerModel'),delayed=aiFields().then(()=>false,e=>e.message.includes('配置已改变'));
 inputValue($('#providerModel'),'new-model');
 check(await delayed,'stale service validation discarded');
 let blocked=false;try{await go('home')}catch(e){blocked=e.message.includes('AI 设置')}
 check(blocked&&page==='ai'&&!$('#revertAI').hidden,'edits cannot silently disappear');
 inputValue($('#providerModel'),oldModel);$('#apiEnabled').click();await go('home');
 check(!(await call('aiLoad')).enabled,'powering AI off survives immediate navigation');
 await go('backup');check(!!$('#backupUsage progress')&&!$('#backupUsage').textContent.includes('NaN'),'backup capacity loaded');
 await shot('backup-capacity');
 await go('guide');check($('#body').textContent.includes('星笺 2.0.1　·　Astro '),'release version');
 await go('backup');reviewBackup('example.json',{title:'恢复预览',posts:5,trash:1,media:3,stamp:'example'});
 check(!!$('#overlay .primary[data-do="restoreNew"]')&&$('.modalbody').textContent.includes('3 张图片'),'default to restore in a new space');
 await shot('restore-review');
 const replace=action('restoreHere');check(!!$('#confirm .danger'),'replace needs separate confirmation');
 respond(false);await replace;check(!!chosenBackup&&!!$('#overlay .modal'),'cancelling replacement preserves choice');close();
 await go('publish');await action('tab:cf');
 check(!(await call('withdrawPlan',{channel:'cfDeploy',rev:db.rev,ifNeeded:true})),'no automatic withdrawal on a new site');
 db.publishLog=[{action:'cfDeploy',target:'test-project',ids:['offline-only'],accountId:'test-acc',url:'https://test-project.pages.dev',time:new Date().toISOString()}];
 db.connections.cf.accountId='test-acc';db.connections.cf.project='test-project';publish();
 check(!!$('#account [data-do="retire:cfDeploy"]')&&!$('#account [data-do="setDomain"]').hidden,'withdraw link and published Pages address');
 $('#accountId').value='different';$('#accountId').dispatchEvent(new Event('input',{bubbles:true}));
 check($('#account [data-do="setDomain"]').hidden,'previous account address hidden');connDirty=false;cfURL='';db=await call('load');
 await go('edit',pick(newId));check(editor.getHTML().includes('href="/posts/')&&val('tags')===tag,'reopen local link and emoji');
 $('#tags').value=tag+'末';$('#tags').dispatchEvent(new Event('input',{bubbles:true}));
 check($('#tags').nextElementSibling.classList.contains('redtext'),'warn for long tags');
 $('#tags').value=tag;$('#tags').dispatchEvent(new Event('input',{bubbles:true}));
 check(!$('#tags').nextElementSibling.classList.contains('redtext'),'emoji fits the tag limit');
 $('#postTitle').value='退出前的最后一次输入';changed();
 check(await window.flushBeforeClose()&&$('#shell').inert&&!dirty,'flush blocks edits until close');
 check((await call('load')).posts.find(p=>p.id===newId).title==='退出前的最后一次输入','last edit persisted');
 await call('testDone',{ok:true,report})
 }catch(e){await call('testDone',{ok:false,report,error:String(e),stack:String(e.stack).slice(0,1700)})}
};

function wizard(){
 const t=connTab==='log'?'cf':connTab;
 const data={
  cf:['首次上线博客',['获取访问令牌','点击下方「获取令牌」打开 Cloudflare 官网。登录后创建自定义 API 令牌，选择 Account → Cloudflare Pages → Edit，仅授权你要使用的账户。'],['连接账户','复制令牌，粘贴回星笺。点「连接并获取项目」。只有一个可读取的账户时，星笺会尝试帮你填好账户 ID。'],['选择或创建项目','可以从列表选择直接上传项目，也可以填一个新的小写英文项目名，再点「创建项目」。无需先连接 GitHub。'],['检查并发布','将文章设为可发布，点「预览发布版」。确认后发布到 Cloudflare，首次获得 pages.dev 地址后设为正式网址并重新发布。']],
  gh:['将源码同步到 GitHub',['准备仓库','建议先创建私有空仓库，保持 README、.gitignore 和许可证为空。星笺会拒绝接管已有其他内容的仓库。'],['创建访问令牌','创建细粒度令牌，选择目标仓库，将 Contents 设为读写。若需要直接在星笺新建仓库，令牌还需具备创建仓库权限。'],['选择仓库','粘贴令牌，点「获取仓库列表」，选择目标并测试连接。列表最多显示最近的 100 个，也可以手动填写。'],['同步代码','确认仓库可见性和分支后同步。只上传可发布内容和 Astro 源码。要保留所有草稿，请另存整站备份。']],
  domain:['让域名指向博客',['准备一个域名','先完成 Pages 部署。建议用 blog.example.com 这样的空闲子域名。根域名需托管在 Cloudflare。'],['关联 Pages 项目','确认账户和项目，填入域名，点「绑定域名」。此步骤不会覆盖任何解析记录。'],['添加 DNS 解析','域名在 Cloudflare 时，可在星笺新建 CNAME。令牌需具备该区域的 Zone 读取和 DNS 编辑权限。其他服务商需前往其控制台设置。'],['检查状态','等待验证和证书生效，再点「检查状态」。激活后将域名设为网站正式地址，重新发布以更新订阅和站点地图。']],
  ssh:['使用已有网站服务器',['向主机商确认信息','准备主机名、SFTP 端口、登录账号、网站根目录和 SSH 主机指纹。网站需已指向该目录。'],['选择密钥','选择已获得该服务器访问权限的 SSH 私钥，或使用已有 SSH 代理。私钥不会作为站点文件上传。'],['验证主机身份','首次连接时从主机商可信渠道复制主机 SHA256 指纹。点「测试连接」，提示不匹配时先核实主机信息。'],['上传网站','确认目标是单独的网站目录。同名文件将更新，其他旧文件不会自动删除。']]
 };
 const [title,...steps]=data[t];
 show(title,`<div class="howto">${steps.map(([a,b],i)=>`<div><strong>${i+1}　${esc(a)}</strong><p>${esc(b)}</p></div>`).join('')}</div>`,(t==='gh'||t==='cf'?btn('web:'+t,'获取令牌','ExternalLink','link'):'')+btn('close','知道了','','primary'),'how')
}

// Starleaf 2. Site-local preferences and optional integrations.
let catalogSerial=0,gSearchTimer,gtab='mine',favorites=[],cachedRows=[],catalogOnline=false,gDetail=null,gPreview=null,previousAI=null;
let catalogQuery={q:'',page:1,price:'all',category:'blog'}, spaceInfo;
const adapters=['astropaper','blog','fuwari','astronano'];
const libraryTabs=()=>`<div class="tabs libTabs">${[['mine','我的主题','Palette'],['online','在线主题库','Globe2'],['star','我的收藏','Heart']].map(([id,t,i])=>btn('lib:'+id,t,i,'tab '+(gtab===id?'active':''))).join('')}</div>`;
function themePage(){
 gtab='mine';cancelCatalog();oldThemes();
 const wrap=$('#body>.content');wrap.insertAdjacentHTML('afterbegin',libraryTabs());
 $('.intro').remove();
 $('.themegrid').insertAdjacentHTML('beforebegin',`<div class="row localtop"><span class="muted">${Object.keys(themes).length} 款可离线使用，选择后点「预览网站」查看自己的文章。</span><span class="spacer"></span>${db.previousStyle?btn('undoTheme','还原上次外观','RotateCcw','link'):''}</div>`);
}
function localCards(){
 $$('.themegrid .theme').forEach(b=>{
  const key=b.dataset.do.split(':')[1];if(!adapters.includes(key)||b.querySelector('.adaptorLabel'))return;
  b.insertAdjacentHTML('beforeend',`<small class="adaptorLabel">星笺适配版</small>`)
 })
}
function libraryHead(){
 head('外观主题',btn('visit:'+encodeURIComponent('https://astro.build/themes/'),'Astro 官网','ArrowUpRight','clear')+btn('refreshCatalog','联网刷新','RefreshCw','primary'));
 html('#body',`<div class="content gallery">${libraryTabs()}
 <div class="filters">${searchField('themeQuery','搜索主题','搜索主题、作者或标签',catalogQuery.q)}
 <select id="gCat" aria-label="用途"><option value="blog">博客</option><option value="all">所有用途</option><option value="compatible">星笺已适配</option></select>
 <select id="gPrice" aria-label="价格"><option value="all">所有价格</option><option value="free">免费</option><option value="paid">付费</option></select>
 <span class="spacer"></span><div id="paginator"></div></div>
 <div id="galleryStatus"></div><div id="galleryResults"></div><div id="bottomBar"></div></div>`);
 $('#gCat').value=catalogQuery.category;$('#gPrice').value=catalogQuery.price;
 $$('.filters select').forEach(enhancePicker);
 bindSearch($('#themeQuery'),value=>{
  cancelCatalog();catalogQuery.q=value;catalogQuery.page=1;
  html('#paginator','');html('#bottomBar','');
  gSearchTimer=setTimeout(()=>getThemes(false,false).catch(error),280)
 },cancelCatalog);
 for(const [key,name] of [['gCat','category'],['gPrice','price']])$('#'+key).onchange=e=>{catalogQuery[name]=e.target.value;catalogQuery.page=1;getThemes(false,false).catch(error)};
}
function catalogArt(o,local=false){
 if(!local&&o.cover)return `<img src="${esc(o.cover)}" alt="${esc(o.name)}" loading="lazy">`;
 if(adapters.includes(o.id))return `<img src="art/${o.id}.webp" alt="星笺适配版">`;
 const choice=[...o.id].reduce((s,x)=>s+x.charCodeAt(0),0)%6;
 return `<div class="fallback style${choice}"><span>${esc(o.name.slice(0,32))}</span><small>封面未缓存</small></div>`
}
const heart=o=>btn('favorite:'+o.id,'','Heart','heart '+(favorites.includes(o.id)?'liked':''),favorites.includes(o.id)?'取消收藏':'收藏主题');
function paintGrid(){
 const rows=cachedRows;
 html('#galleryResults',rows.length?`<div class="gallerygrid">${rows.map(o=>`<article class="gcard"><button class="poster" data-do="detail:${o.id}">${catalogArt(o)}</button>
 <div class="meta"><div><b title="${esc(o.name)}">${esc(o.name)}</b><small>${esc(o.author)}</small></div>${heart(o)}</div>
 <div class="gactions"><small class="${o.free?'free':'paid'}">${esc(o.price)}</small><span class="spacer"></span>${adapters.includes(o.id)?btn('tryTheme:'+o.id,'试用适配版','Eye','link'):btn('detail:'+o.id,'查看详情','ChevronRight','clear')}</div></article>`).join('')}</div>`:empty(gtab==='star'&&!favorites.length?'还没有收藏':'未找到匹配的主题','切换用途或价格筛选，也可以刷新 Astro 官方目录。',btn('lib:online','浏览在线主题','Globe'),'Heart'))
}
function cancelCatalog(){
 clearTimeout(gSearchTimer);
 return ++catalogSerial
}
async function getThemes(refresh=false,fetchCovers=catalogOnline){
 if(page!=='themes'||gtab==='mine')return;
 const serial=cancelCatalog();
 const f={...catalogQuery,limit:12,refresh,covers:refresh||fetchCovers};
 if(gtab==='star')f.ids=favorites;
 if(f.category==='compatible'){f.category='all';f.ids=adapters.filter(x=>!f.ids||f.ids.includes(x))}
 html('#galleryStatus',`<div class="gstatus">${ic('RefreshCw')}${refresh?'正在连接 Astro 官方目录并获取本页封面…':'正在读取主题…'}</div>`);
 let r;
 try{r=await call('catalogList',f)}
 catch(e){if(serial!==catalogSerial)return;html('#galleryStatus','');throw e}
 if(serial!==catalogSerial||page!=='themes'||gtab==='mine')return;
 if(refresh)catalogOnline=r.source==='live';
 cachedRows=r.items;catalogQuery.page=r.page;
 const nav=`<div class="row pager">${btn('gpage:'+(r.page-1),'','ChevronLeft','clear','上一页',r.page===1?'disabled':'')}<small>${r.page} / ${r.pages}</small>${btn('gpage:'+(r.page+1),'','ChevronRight','clear','下一页',r.page===r.pages?'disabled':'')}</div>`;
 html('#paginator',nav);
 html('#bottomBar',r.pages>1?nav:'');
 const source=r.source==='live'?'官网最新':r.source==='cache'?'本机缓存':'离线精选';
 html('#galleryStatus',`<div class="gstatus"><span class="badge ${r.source==='live'?'ready':''}">${source}</span><b>${r.total.toLocaleString()} 款</b>${r.message?esc(r.message):r.source==='bundled'?'点「联网刷新」浏览 Astro 最新目录和封面。':'可试用带有星笺适配版的主题，其他项目可浏览和收藏。'}<span class="spacer"></span>${r.source==='bundled'?'':`<small>${fmt(r.updated)}</small>`}${r.source!=='bundled'&&r.items.some(x=>!x.cover)?btn('covers','加载封面','Picture','link'):''}</div>`);
 paintGrid()
}
async function openCatalog(tab){
 const serial=cancelCatalog();
 if(gtab==='mine'&&settingDirty)await saveSettings();
 if(page!=='themes'||serial!==catalogSerial)return;
 if(tab==='mine')return themePage();
 const items=await call('favoriteList');
 if(page!=='themes'||serial!==catalogSerial)return;
 favorites=items;gtab=tab;catalogQuery={q:'',page:1,price:tab==='star'?'all':'free',category:tab==='star'?'all':'blog'};libraryHead();await getThemes()
}
async function detail(id,refresh=false){
 const o=await busy(refresh?'正在获取官方主题详情…':'正在打开主题…',()=>call('catalogDetail',{id,refresh}));
 gDetail=o;let paletteColors=[];
 if(o.free&&o.cover)paletteColors=await call('palette',{cover:o.cover}).catch(()=>[]);
 const out=(url,name)=>url?btn('visit:'+encodeURIComponent(url),name,'ArrowUpRight','link',new URL(url).hostname):'';
 show(o.name,`<div class="dcover">${catalogArt(o)}</div><div class="row by"><span>${esc(o.author)}　·　${esc(o.price)}</span><span class="spacer"></span>${heart(o)}</div>
 ${o.cachedAt?`<small class="muted">详情获取于 ${esc(fmt(o.cachedAt))}</small>`:''}
 ${o.description?`<p class="gdesc">${esc(o.description)}</p>`:''}
 ${o.message?hint(o.message):''}
 <div class="row wrap gurls">${out(o.url,'官方详情')+out(o.preview,'作者演示')+out(o.repo,'源码')}</div>
 ${adapters.includes(o.id)?hint('已适配。试用会用你的文章在本机构建，不改变当前网站。适配版保留星笺的编辑、归档与发布方式。','CheckCircle2'):hint('暂未适配该主题的文章结构。可以收藏或前往作者页面了解详情，星笺不会安装或运行第三方代码。','ShieldCheck')}
 ${paletteColors.length?`<div class="row paint"><small>借用封面强调色</small>${paletteColors.map(c=>`<button data-do="palette:${c}" class="swatch" title="试用 ${c}" style="background:${c}"></button>`).join('')}</div>`:''}`,
 btn('onlineDetail:'+id,'联网更新详情','RefreshCw')+(adapters.includes(id)?btn('tryTheme:'+id,'用我的文章试用','Eye','primary'):btn('close','完成','','primary')),'themeDetail')
}
function styleProps(){const {theme,accent,font,showDate,showTags}=db.site;return {theme,accent,font,showDate,showTags}}
async function tryTheme(key,color=''){
 if(!Object.hasOwn(themes,key))throw Error('没有可用的适配版本。');
 gPreview={...styleProps(),theme:key,accent:color};
 close();await preview('',false,gPreview)
}
async function useTheme(key){
 if(!gPreview||gPreview.theme!==key)return;
 const st=gPreview;
 if(!await ask('应用到本机博客？',`「${db.site.title}」将使用 ${themes[key][0]}${st.accent?' 和新强调色':''}。可在「我的主题」还原上次外观。云端网站不会改变。`,'应用外观'))return;
 db=await call('saveSite',{site:{...db.site,...st},rev:db.rev});close();gPreview=null;settingDirty=false;themePage();toast('已应用到本机。')
}
async function spacesDialog(){
 await flush();spaceInfo=await call('workspaceList');
 show('我的站点',`<p>每个站点独立保存文章、素材、主题、连接配置和钥匙串记录。</p><div class="spacelist">${spaceInfo.items.map(s=>`<button data-do="space:${s.id}" class="space ${s.id===spaceInfo.current?'selected':''}"><div class="roundIcon">${ic('Globe',20)}</div><span><b>${esc(s.title)}</b><small>${esc(s.url||'本机')} · ${s.posts} 篇文章 · ${esc(themes[s.theme]?.[0]||'')}</small></span>${ic(s.id===spaceInfo.current?'Check':'ChevronRight')}</button>`).join('')}</div>`,
 (spaceInfo.legacy?btn('legacy','从星笺 1 导入','ArchiveRestore'):'')+btn('newSpace','新建站点','Plus','primary'),'spaces')
}
async function allowSwitch(){
 return !lesson?.edited||await ask('练习文章尚未另存','切换站点将放弃本次练习。可以先到新手指南继续练习并另存为草稿。','放弃练习并切换',true)
}
async function confirmSiteName(title){
 const key=s=>s.trim().normalize('NFKC').toLowerCase();
 const info=await busy('正在核对站点名称…',()=>call('workspaceList'));
 return !info.items.some(s=>key(s.title)===key(title))||await ask('已有同名站点','「'+title+'」已存在。继续会新建另一份独立资料库，原站点保持不变。','仍然新建')
}
async function openCreated(id,approved){
 try{await switchSpace(id,approved)}
 catch{
  show('站点已创建',hint('新站已保存在本机，暂时无法打开。请重试或稍后从「我的站点」选择它，无需再次创建。','Info'),btn('close','稍后打开')+btn('space:'+id,'重试打开','RefreshCw','primary'));
  return false
 }
 return workspaceID===id
}
async function switchSpace(id,approved){
 if(db&&workspaceID===id){close();return}
 if(lesson!==approved&&!await allowSwitch())return;
 await busy('正在切换独立资料库…',async()=>{
  if(db)await flush();
  const loadedSite=await call('switchSpace',{id});
  workspaceID=id;lesson=null;db=loadedSite;lastFailure={stage:'none',code:'NONE'};spaceInfo=null;
  clearTimeout(saveTimer);editor?.destroy();editor=null;current=null;page='home';
  ephemeral={gh:'',cf:''};tokens={};clearAIState();catalogQuery={q:'',page:1,price:'all',category:'blog'};
  projects=[];cfURL='';repos=[];publishedMessage={};connTab='cf';favorites=[];library=[];versions=[];gPreview=null;gDetail=null;catalogOnline=false;cachedRows=[];gtab='mine';catalogSerial++;
  tokens=await call('tokens').catch(()=>({}));setMode(db.mode||'auto');settingDirty=false;connDirty=false;dirty=false;filter='all';q='';
  await go('home')
 });
 scheduleBackup();toast('已切换到 '+db.site.title)
}
async function createSpace(){
 const title=val('spaceTitle').trim();
 if(!title)throw Error('先给新站点起个名字。');
 if(!await confirmSiteName(title))return;
 const approved=lesson;
 if(!await allowSwitch()||approved!==lesson)return;
 const r=await busy('正在创建新站点…',()=>call('workspaceCreate',{title,author:val('spaceAuthor'),sample:$('#spaceSample')?.checked}));
 await openCreated(r.id,approved)
}
async function reviewLegacy(){
 const r=await busy('正在检查旧站文章和图片…',()=>call('workspaceImportPreview'));
 const summary='<h3>'+esc(r.title)+'</h3><p>共 '+r.total+' 篇文章 · 完好 '+(r.count-r.rescued)+' 篇 · 缺图 '+r.rescued+' 篇 · 跳过 '+r.skipped+' 篇</p><p>可复制 '+r.media+' 张图片，另有 '+r.damagedMedia+' 张不可用。</p>';
 const issues=r.partial?hint('仅复制可用内容。缺图文章会去掉不可用的图片，可发布文章有缺图时会先存为草稿。','TriangleAlert')+
  '<details><summary>查看待处理项目</summary>'+r.issues.map(issue=>'<p class="path">'+esc(issue)+'</p>').join('')+'</details>':
  hint('文章与图片检查通过。','CheckCircle2');
 const canCopy=!r.skipped||r.count>0;
 show('从星笺 1 导入',summary+issues+'<p>将创建新站点，保留旧版原件。密钥、连接、历史版本与发布记录不会复制，线上网站保持不变。</p>'+
  (canCopy?'':hint('暂时没有可复制的文章，请先在旧版核对。','TriangleAlert')),
  btn('close','取消')+btn('legacy','重新检查','RefreshCw','clear')+
   (canCopy?btn('copyLegacy',r.partial?'仅复制可用内容':'复制到新站点','Plus','primary'):''),'legacyReview');
 $('.legacyReview').review={space:workspaceID,stamp:r.stamp,partial:r.partial}
}
async function copyLegacy(){
 const review=$('.legacyReview')?.review;
 if(!review||review.space!==workspaceID)throw Error('请重新检查旧版资料库。');
 const approved=lesson;
 if(!await allowSwitch()||approved!==lesson)return;
 const r=await busy('正在复制并核对内容…',()=>call('workspaceImport',{stamp:review.stamp,partial:review.partial,confirmed:true}));
 if(!await openCreated(r.id,approved))return;
 if(r.partial)toast('已部分迁移 '+r.count+' 篇，其中 '+r.rescued+' 篇缺图。另跳过 '+r.skipped+' 篇。原件仍在旧版。')
}
async function auditView(r){
 if(!r){await flush();r=await call('preflight')}
 const text=r.blocked?'有项目需要先处理':r.notes.length?'可以发布，建议再检查一下':'发布检查通过';
 show('发布检查',`<section class="auditSummary ${r.blocked?'warn':''}">${ic(r.blocked?'TriangleAlert':'CheckCircle2',29)}<div><h3>${text}</h3><small>${r.count} 篇文章　${r.assets} 张图片　${r.links} 条链接</small></div></section>
 <div class="reviewList">${r.notes.map(n=>`<div class="review"><div>${ic(n.level==='block'?'TriangleAlert':'Info',16)}</div><span><b>${esc(n.issue)}</b>${n.title?' · '+esc(n.title):''}<small>${esc(n.detail)}</small></span>${btn(n.id?'edit:'+n.id:n.level==='block'?'go:home':'go:settings','去检查','ChevronRight','clear')}</div>`).join('')}</div>
 <small>仅检查准备发布的内容和本地资源，不会联网访问正文链接或验证远端可用性。</small>`,btn('close','完成')+(r.blocked?'':btn('production','预览发布版','Eye','primary')),'audit')
}
function pictureAlt(){
 const src=editor.getAttributes('image').src;
 show('正文图片说明',`<img class="altImage" src="${esc(src)}">`+input('pictureAlt','描述图片',editor.getAttributes('image').alt||'','例如，夕阳下一只帆船经过湖面','供使用读屏软件的访客了解图片内容。','maxlength="240"'),btn('close','取消')+btn('applyAlt','保存说明','Check','primary'));$('#pictureAlt').focus()
}
function shareCard(){
 const o=formPost();show('分享卡片预览',`<div class="social">${o.cover||db.site.avatar?`<img src="${esc(o.cover||db.site.avatar)}">`:''}<div><small>${esc(db.site.url||db.site.title)}</small><h3>${esc(o.title||'未命名文章')}</h3><p>${esc(o.summary||autoSummary(readText(o.html)))}</p></div></div>${hint('根据博客元数据模拟，实际显示由分享平台决定。正式网址和封面图有助于生成完整的链接卡片。')}`,btn('close','完成','','primary'))
}

let apiConfig=null,apiTemp=null,aiSession=null,apiModels=[],aiSuggestion=null,aiReturn=null,aiStored=false;
let aiDirty=false,aiDisabling=null,aiRevision=0;
function markAI(value=true){
 aiRevision++;aiDirty=value;
 const b=$('#revertAI');if(b)b.hidden=!value;
 html('#aiStatus',value?'有修改，保存后生效':apiConfig?.enabled?'已启用 · 发送前仍需确认':'已关闭 · 未发送内容')
}
function clearAIState(){aiRevision++;aiDirty=false;apiTemp=null;apiConfig=null;aiSession=null;previousAI=null;aiReturn=null;apiModels=[];aiSuggestion=null;aiStored=false}
const servicesAI=[['DeepSeek','https://api.deepseek.com'],['通义百炼','https://dashscope.aliyuncs.com/compatible-mode/v1'],['OpenAI','https://api.openai.com/v1'],['自定义兼容接口','']];
const pickDefault=base=>servicesAI.findIndex(x=>x[1]===base);
const localAI=base=>{try{return ['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname)}catch{return false}};
async function aiPage(){
 const rev=++aiRevision;
 const loadedConfig=await call('aiLoad');
 if(page!=='ai'||rev!==aiRevision)return;
 apiConfig=loadedConfig;
 aiStored=apiConfig.baseURL?await call('aiHas',{baseURL:apiConfig.baseURL}).catch(()=>false):false;
 const cfg=apiConfig;
 head('AI 服务',(aiReturn?btn('returnEditor','返回文章','ChevronLeft','clear'):'')+btn('apiGuide','连接说明','HelpCircle','clear')+btn('revertAI','还原修改','RotateCcw','clear','','id="revertAI" hidden')+btn('save','保存设置','Check','primary'));
 const index=cfg.baseURL?pickDefault(cfg.baseURL):0;
 html('#body',`<div class="content narrow aipage">
 <div class="ailead"><div class="gradicon">${ic('Sparkles',25)}</div><div><h2>写作助手</h2><p id="aiStatus" aria-live="polite"></p></div><span class="spacer"></span>${check('apiEnabled','启用 API',cfg.enabled)}</div>
 ${pane('连接服务',`<div class="two">${label('服务商',`<select id="providerName">${servicesAI.map(([n],i)=>`<option value="${i}" ${i===(index<0?3:index)?'selected':''}>${n}</option>`).join('')}</select>`)}
 ${input('providerBase','API 基础地址',cfg.baseURL||servicesAI[0][1],'https://example.com/v1','','spellcheck="false" autocapitalize="off"')}
 </div>
 <div class="apiPassword">${input('providerKey','API 密钥','','仅本次会话有效','','type="password" autocomplete="off" spellcheck="false"')}<div id="keyButtons"></div></div>
 <div class="row apiControls">${btn('apiTest','测试并获取模型','RefreshCw')}<small id="testStatus">查询模型列表不会发送文章。</small></div>
 <div id="apiSelect"></div>${input('providerModel','模型 ID',cfg.model,'选择模型或粘贴服务商给出的模型 ID','填写支持 Chat Completions 的对话模型。无法列出模型时，可直接填写。','spellcheck="false" maxlength="200"')}
 `,'Globe2')}
 ${pane('发送之前',`<ul class="privacy"><li>默认关闭，不附带本地模型。启用后也只有你点击「AI 助手」并确认，才会提交文章。</li><li>可预览和缩减要发出的纯文本，最多 6,000 个字符。图片、其他文章、发布凭据不会随请求发送。</li><li>请求由你选择的服务商处理，可能产生费用。不会自动重试，也不会自动应用建议。</li></ul>`,'ShieldCheck')}

 </div>`);
 if(apiTemp?.baseURL===cfg.baseURL)$('#providerKey').value=apiTemp.token;
 const changeURL=()=>{markAI();$('#providerKey').value='';$('#providerModel').value='';apiModels=[];aiStored=false;html('#apiSelect','');html('#testStatus','请确认服务地址后再填入对应密钥。');showKeys()};
 const syncProvider=enhancePicker($('#providerName'));
 $('#providerName').onchange=e=>{$('#providerBase').value=servicesAI[+e.target.value][1];changeURL();if(!val('providerBase'))$('#providerBase').focus();findKeys().catch(()=>{})};
 $('#providerBase').oninput=()=>{changeURL();const n=pickDefault(val('providerBase').trim());$('#providerName').value=String(n<0?3:n);syncProvider()};
 $('#providerBase').onblur=()=>findKeys().catch(()=>{});
 $('#providerKey').oninput=()=>markAI();
 $('#providerModel').oninput=()=>markAI();
 $('#apiEnabled').onchange=()=>{
  const toggle=$('#apiEnabled');
  if(toggle.checked){markAI();return}
  // Powering off does not validate or implicitly enable an edited service.
  apiTemp=null;$('#providerKey').value='';
  const changed=val('providerBase').trim()!==(apiConfig.baseURL||servicesAI[0][1])||val('providerModel').trim()!==apiConfig.model;
  markAI(changed);
  if(!apiConfig.enabled)return;
  toggle.disabled=true;
  aiDisabling=call('aiDisable').then(saved=>{
   apiConfig=saved;markAI(aiDirty);toast('AI 已关闭，未发送内容。')
  }).catch(e=>{toggle.checked=true;markAI(true);error(e)}).finally(()=>{toggle.disabled=false;aiDisabling=null});
 };
 markAI(false);showKeys();
}
function showKeys(){
 if(!$('#providerKey'))return;
 $('#providerKey').placeholder=aiStored?'已存入本机钥匙串，留空使用':localAI(val('providerBase'))?'本机服务可留空':'在此粘贴，只在本次会话中使用';
 html('#keyButtons',btn('apiStore','存入钥匙串','KeyRound','clear')+(aiStored?btn('apiForget','移除','','clear redtext'):''))
}
async function findKeys(){
 const input=val('providerBase');if(!input.trim())return;
 const {baseURL}=await call('aiValidate',{baseURL:input});
 const stored=await call('aiHas',{baseURL}).catch(()=>false);
 if(page==='ai'&&input===val('providerBase')){aiStored=stored;showKeys()}
}
// Read the complete form before the first asynchronous validation. A
// response may only be used with the same editor, site and credentials.
async function aiFields(allowBlank=false){
 const revision=aiRevision,site=workspaceID,field=$('#providerBase');
 const raw=val('providerBase'),model=val('providerModel').trim(),token=val('providerKey').trim(),enabled=$('#apiEnabled').checked;
 const verify=()=>{
  if(page!=='ai'||revision!==aiRevision||site!==workspaceID||field!==$('#providerBase')||
     raw!==val('providerBase')||model!==val('providerModel').trim()||token!==val('providerKey').trim()||
     enabled!==$('#apiEnabled').checked||moving||closing||aiDisabling)
   throw Error('AI 服务配置已改变，请核对当前地址和模型后再试。')
 };
 const {baseURL}=allowBlank&&!enabled&&!raw.trim()?{baseURL:''}:await call('aiValidate',{baseURL:raw});
 verify();
 return {baseURL,model,token,enabled,verify}
}
async function manageKey(remove){
 const {baseURL,token,verify}=await aiFields();if(!remove&&!token)throw Error('请先填入此地址对应的 API 密钥。');
 if(!await ask(remove?'移除已保存的密钥？':'保存到 Mac 钥匙串？',`站点「${db.site.title}」\n${baseURL}\n\n${remove?'仅移除星笺为此站点和地址保存的密钥，服务商处仍然有效。':'只在这个站点和地址下使用。若已经保存过，会替换之前的密钥。'}`,remove?'移除密钥':'确认保存',remove))return;
 verify();
 await busy('正在更新钥匙串…',()=>call(remove?'forgetToken':'storeToken',{service:'ai',baseURL,token}));apiTemp=null;$('#providerKey').value='';await findKeys();toast(remove?'已移除钥匙串记录':'已保存密钥，请再保存服务设置。')
}
async function saveAI(){
 if(aiDisabling)await aiDisabling;
 const v=await aiFields(true),{enabled,baseURL,model,token}=v;
 if(enabled&&!token&&!localAI(baseURL)&&!await call('aiHas',{baseURL}))throw Error('此服务还没有密钥，请先填写。');
 v.verify();
 const panel=$('.aipage');
 panel.inert=true;
 try{
  apiConfig=await busy('正在保存服务设置…',()=>call('aiSave',{baseURL,model,enabled}));
  apiTemp=enabled&&token?{baseURL,token}:null;
  $('#providerBase').value=apiConfig.baseURL||servicesAI[0][1];
  $('#providerModel').value=apiConfig.model;
  if(!enabled)$('#providerKey').value='';
  markAI(false);
  toast(!enabled?'AI 已关闭，未发送内容。':token?'服务已启用。密钥仅在本次会话中有效。':'已保存 AI 服务设置。')
 }finally{panel.inert=false}
}
async function modelList(){
 const v=await aiFields();
 if(!v.token&&!localAI(v.baseURL)&&!await call('aiHas',{baseURL:v.baseURL}))throw Error('请先填写 API 密钥。');
 v.verify();
 if(!await ask('获取可选模型？',`将向 ${v.baseURL}/models 发起一次查询。若设有密钥，将用于本次身份验证。不会发送文章或请求生成。服务商可能按其规则计量。`,'查询模型'))return;
 try{
  v.verify();
  const res=await busy('正在读取服务商的模型列表…',()=>call('aiModels',{baseURL:v.baseURL,token:v.token,confirmed:true}));
  v.verify();
  apiModels=res.models;html('#testStatus',esc(res.message));
  html('#apiSelect',apiModels.length?label('可用模型',`<select id="selectedModel"><option value="">请从列表选择对话模型</option>${apiModels.map((m,i)=>`<option value="${i}">${esc(m)}</option>`).join('')}</select>`):'');
  enhancePicker($('#selectedModel'));
  if($('#selectedModel'))$('#selectedModel').onchange=e=>{if(e.target.value!==''){$('#providerModel').value=apiModels[Number(e.target.value)];markAI()}}
 }catch(e){html('#testStatus',esc(e.message));throw e}
}
function apiGuide(){
 show('连接 AI 服务',`<div class="howto"><div><strong>1　准备自己的 API 密钥</strong><p>选择已开通的服务。密钥只填在密钥栏，不要写进网址、模型名称或正文。网页聊天会员与 API 额度可能分开计费。</p></div><div><strong>2　填写基础地址</strong><p>可用预设地址，也可按服务商说明修改地区或工作空间。填写到版本路径即可，不要添加 /chat/completions。只允许 HTTPS 或本机回环 HTTP 地址。</p></div><div><strong>3　选择模型并启用</strong><p>点「测试并获取模型」，或者手动填入对话模型 ID。打开「启用 API」，点「保存设置」。想在下次启动后继续使用，可以选择存入钥匙串。</p></div><div><strong>4　回到文章</strong><p>点「AI 助手」，核对发送范围和费用后生成。手动修改、勾选需要的字段再应用。不会改写正文。</p></div></div>`,btn('close','知道了','','primary'),'how')
}
async function assist(){
 const instance=editor,postID=current?.id,site=workspaceID;
 let retry;
 if($('.aiModal [data-do="applyAI"]')){
  if(!sameDraft(aiSuggestion))throw Error('文章已改变，请关闭建议后重新选择。');
  retry=aiSuggestion.retry;
  close()
 }
 const valid=()=>page==='edit'&&editor===instance&&current?.id===postID&&workspaceID===site&&!moving&&!closing&&!$('.modal');
 await savePost(false,true);
 if(!valid())return;
 const cfg=await call('aiLoad');
 if(!valid())return;
 if(!cfg.enabled||!cfg.baseURL||!cfg.model){
  return show('启用写作助手',`<div class="aicenter">${ic('Sparkles',32)}<h2>连接自己的 AI 服务</h2><p>用你选择的 API 生成摘要、分类、标签和标题。默认关闭，开启后每次发送前都会请你核对。</p></div>`,btn('close','稍后')+btn('connectAI','去设置','Settings2','primary'))
 }
 const key=apiTemp?.baseURL===cfg.baseURL?apiTemp.token:'';
 if(!key&&!localAI(cfg.baseURL)&&!await call('aiHas',{baseURL:cfg.baseURL})){
  if(!valid())return;
  return show('请重新填写密钥','<p>该服务未保存长期密钥。填写后即可继续，正文已存到本机。</p>',btn('close','取消')+btn('connectAI','去设置','KeyRound','primary'))
 }
 if(!valid())return;
 const selection=editor.state.selection,selected=editor.state.doc.textBetween(selection.from,selection.to,'\n').trim();
 if(!selection.empty&&!selected)throw Error('所选区域没有文字。请重新选择一段正文，或取消选择后再试。');
 const full=selected||editor.getText({blockSeparator:'\n'}).trim();if(!full)throw Error('先写一点正文，再生成建议。');
 // Only restore text the author already reviewed, never a token or another provider's request.
 if(retry&&(cfg.baseURL!==retry.baseURL||cfg.model!==retry.model||retry.version!==version))retry=null;
 const chars=Array.from(retry?.text??full),excerpt=chars.slice(0,6000).join('');
 const cats=[...new Set(posts().filter(p=>p.status!=='sample'&&p.category).map(p=>p.category))].slice(0,25);
 aiSession={cfg,...draftIdentity(),cats};
 const labelText=retry?'上次核对的文字':selected?'当前选中文字':'正文纯文本';
 show('核对本次 AI 请求',`<div class="dest"><div class="gradicon">${ic('Sparkles',20)}</div><div><b>${esc(cfg.model)}</b><small>${esc(cfg.baseURL)}/chat/completions</small></div></div>
 ${area('aiExcerpt',labelText+' · 可编辑发送范围',excerpt,'输入本次要发送的内容','rows="6"')}
 <div class="row"><small id="charCount"></small><span class="spacer"></span>${chars.length>6000?'<small class="redtext">长文仅选取前 6,000 个字符</small>':''}</div>
 ${val('postTitle').trim()?check('includeTitle','附带标题「'+truncate(val('postTitle').trim(),160)+'」',!!retry?.includeTitle):''}
 ${cats.length?check('includeCats','附带已有分类名，让建议更统一',!!retry?.includeCats):''}
 <small id="catNames"></small>${hint('发送以上文字和标题、摘要、分类、标签生成要求。服务商可能留存内容并按量计费，最多请求 2,048 个输出 token。请先移除隐私信息。','ShieldCheck')}`,btn('close','取消')+btn('requestAI','确认发送并生成','Send','primary'),'aiModal');
 const count=()=>html('#charCount',Array.from(val('aiExcerpt').trim()).length.toLocaleString()+' / 6,000 个字符');
 $('#aiExcerpt').oninput=count;count();
 const includeCats=$('#includeCats');
 if(includeCats){
  includeCats.onchange=()=>html('#catNames',includeCats.checked?esc(cats.join('、')):'');
  includeCats.onchange()
 }
}
async function sendAI(){
 const a=aiSession;if(!sameDraft(a)||!$('#aiExcerpt'))throw Error('文章有变化，请重新打开 AI 助手。');
 const text=val('aiExcerpt').trim();if(!text||Array.from(text).length>6000)throw Error('请将本次正文控制在 1 至 6,000 个字符。');
 const payload={baseURL:a.cfg.baseURL,model:a.cfg.model,confirmed:true,text,title:$('#includeTitle')?.checked?truncate(val('postTitle').trim(),160):'',categories:$('#includeCats')?.checked?a.cats:[],token:apiTemp?.baseURL===a.cfg.baseURL?apiTemp.token:''};
 close();aiSession=null;
 const output=await busy('正在等待所选 AI 服务生成建议…',()=>call('aiGenerate',payload));
 if(!sameDraft(a))throw Error('文章已变化，建议未应用。');
 suggestions(output,{baseURL:a.cfg.baseURL,model:a.cfg.model,version:a.version,text,includeTitle:!!payload.title,includeCats:payload.categories.length>0})
}
const aiNames={summary:'文章摘要',category:'分类',tags:'标签',postTitle:'文章标题'};
function suggestions(out,retry=null){
 aiSuggestion={...draftIdentity(),retry};
 const values={summary:out.summary,category:out.category,tags:out.tags.join('，'),postTitle:out.title};
 show('AI 建议',`<p class="muted">${esc(out.model)}　·　请核实内容后勾选采用，已有内容默认保留。</p>
 ${Object.entries(values).map(([k,v])=>`<div class="proposal"><label><input type="checkbox" id="take-${k}" ${val(k).trim()?'':'checked'}>${aiNames[k]}</label>
 ${val(k).trim()?`<small>当前　${esc(val(k).trim())}</small>`:''}
 ${k==='summary'?`<textarea rows="3" maxlength="500" id="out-${k}">${esc(v)}</textarea>`:`<input value="${esc(v)}" ${k==='tags'?'aria-describedby="suggestedTagHint"':'maxlength="'+(k==='category'?36:160)+'"'} id="out-${k}">${k==='tags'?'<small id="suggestedTagHint" aria-live="polite"></small>':''}`}</div>`).join('')}`,btn('close','放弃')+btn('assist','重新选择内容','RefreshCw')+btn('applyAI','应用所选','Check','primary'),'aiModal');
 $('#out-tags').oninput=suggestedTagHint;
 $('#take-tags').onchange=suggestedTagHint;
 suggestedTagHint()
}
function suggestedTagHint(){
 const {tags,over}=tagValues(val('out-tags')),hint=$('#suggestedTagHint');
 const invalid=$('#take-tags').checked&&(over||!tags.length);
 hint.classList.toggle('redtext',invalid);
 hint.textContent=invalid?'请填写 1 至 16 个标签，每个不超过 36 字，或取消勾选。':tags.length+' / 16 个标签，每个不超过 36 字。';
 $('#out-tags').setAttribute('aria-invalid',String(invalid));
 return {tags,invalid}
}
async function applyAI(){
 const session=aiSuggestion;
 if(!sameDraft(session))throw Error('文章已改变，请重新核对。');
 const {tags,invalid}=suggestedTagHint();
 if(invalid){$('#out-tags').focus();return}
 const selected=Object.keys(aiNames).filter(k=>$('#take-'+k).checked&&val('out-'+k).trim());
 if(!selected.length)throw Error('请先勾选要应用的项目。');
 const before={},after={};
 for(const k of selected){before[k]=val(k);after[k]=k==='tags'?tags.join('，'):val('out-'+k).trim()}
 const overwrite=selected.filter(k=>before[k].trim()&&before[k]!==after[k]);
 if(overwrite.length&&!await ask('替换所选字段？','会更新已有的'+overwrite.map(k=>aiNames[k]).join('、')+'，正文保持不变。可在编辑器底部撤销。','替换所选'))return;
 if(!sameDraft(session)||session!==aiSuggestion)throw Error('文章已改变，请重新核对。');
 for(const k of selected)$('#'+k).value=after[k];
 if(selected.includes('tags'))updateTagHint();
 close();changed();
 // A body edit changes the document revision, but it does not invalidate
 // the author's right to undo a summary, title, tag or category change.
 const applied=previousAI={...draftIdentity(),before,after};
 $('.aiUndo')?.remove();
 $('.editorfoot').insertAdjacentHTML('afterbegin',btn('undoAI','撤销 AI 建议','Undo2','link aiUndo'));
 await savePost(true);
 if(!canUndoAI(applied))return;
 if(selected.includes('tags')&&val('tags')===after.tags){
  after.tags=pick(applied.id).tags.join('，');$('#tags').value=after.tags;updateTagHint()
 }
 toast('已保存所选建议，正文保持原样。')
}
function canUndoAI(record){
 return !!record&&previousAI===record&&record.site===workspaceID&&record.id===current?.id&&
  record.instance===editor&&!editor?.isDestroyed&&page==='edit'&&!moving&&!closing
}
async function undoAI(){
 const record=previousAI;
 if(!canUndoAI(record))return;
 if(composing||editor.view.composing)throw Error('请先确认输入法中的文字，再撤销。');
 const keys=Object.keys(record.after);
 const now=Object.fromEntries(keys.map(k=>[k,val(k)]));
 const edits=keys.filter(k=>now[k]!==record.after[k]);
 if(edits.length){
  const diff=edits.map(k=>aiNames[k]+' · 当前\n'+(now[k]||'（空）')+'\n将还原为\n'+(record.before[k]||'（空）')).join('\n\n');
  if(!await ask('这些字段又被修改过',diff+'\n\n确认后将撤销上次采用的全部字段，正文不变。','还原所选字段'))return
 }
 if(!canUndoAI(record)||keys.some(k=>now[k]!==val(k)))throw Error('字段有变化，请重新核对。');
 for(const [k,v] of Object.entries(record.before))$('#'+k).value=v;
 if('tags' in record.before)updateTagHint();
 previousAI=null;$('.aiUndo')?.remove();changed();await savePost(true);toast('已撤销上次 AI 建议。')
}
async function extraAction(k,a,el){
 switch(k){
  case 'spaces':return spacesDialog();
  case 'space':return switchSpace(a);
  case 'newSpace':show('新建独立站点',input('spaceTitle','博客名称','','给新站点起个名字','','maxlength="70"')+input('spaceAuthor','作者',db.site.author,'作者昵称','','maxlength="60"')+check('spaceSample','加入三篇示例，方便试用主题',true),btn('spaces','返回')+btn('createSpace','创建并切换','Plus','primary'));$('#spaceTitle').focus();return;
  case 'createSpace':return createSpace();
  case 'legacy':return reviewLegacy();
  case 'copyLegacy':return copyLegacy();
  case 'audit':return auditView();
  case 'shareCard':return shareCard();
  case 'applyAlt':{const alt=val('pictureAlt').trim();close();editor.chain().focus().updateAttributes('image',{alt}).run();return}
  case 'lib':return openCatalog(a);
  case 'gpage':catalogQuery.page=Number(a);$('#body').scrollTop=0;return getThemes();
  case 'refreshCatalog':catalogQuery.page=1;return busy('正在从 Astro 获取主题和封面…',()=>getThemes(true,true));
  case 'covers':return getThemes(false,true);
  case 'favorite':favorites=await call('favoriteSet',{id:a,on:!favorites.includes(a)});if(gtab==='star')await getThemes(false,false);else paintGrid();if($('.by .heart'))$('.by .heart').outerHTML=heart(gDetail);return;
  case 'detail':return detail(a);
  case 'onlineDetail':return detail(a,true);
  case 'palette':return tryTheme(db.site.theme,a);
  case 'tryTheme':return tryTheme(a);
  case 'useTheme':return useTheme(a);
  case 'undoTheme':if(!db.previousStyle)return;if(!await ask('还原上次保存的外观？','将恢复之前的主题、配色、字体和日期标签显示选项。','还原'))return;db=await call('saveSite',{site:{...db.site,...db.previousStyle},rev:db.rev});settingDirty=false;themePage();return;
  case 'aiSettings':return go('ai');
  case 'revertAI':if(aiDisabling)await aiDisabling;if(!aiDirty||await ask('还原 AI 设置？','放弃未保存的修改，已关闭的服务会保持关闭。','还原修改'))return busy('正在读取服务设置…',aiPage);return;
  case 'apiGuide':return apiGuide();
  case 'apiTest':return modelList();
  case 'apiStore':return manageKey(false);
  case 'apiForget':return manageKey(true);
  case 'connectAI':aiReturn=current.id;return go('ai');
  case 'returnEditor':{const post=pick(aiReturn);return post&&post.status!=='trash'?go('edit',post):go('home')}
  case 'assist':return assist();
  case 'requestAI':return sendAI();
  case 'applyAI':return applyAI();
  case 'undoAI':return undoAI()
 }
}
