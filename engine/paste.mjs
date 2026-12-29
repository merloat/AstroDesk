import {Extension} from '@tiptap/core'
import {headingId,fragmentId,isPageAnchor} from './anchors.mjs'

// Paste may contain an ID such as "summary" that is also a field in the
// native app. Only the saved and published HTML should have a real ID.
const dataAnchor='data-astrodesk-anchor'
const readHeading=el=>headingId(el.getAttribute(dataAnchor)||el.getAttribute('id'))
export const HeadingAnchor=Extension.create({
 name:'headingAnchor',
 addGlobalAttributes(){
  return [{types:['heading'],attributes:{anchor:{
   default:null,keepOnSplit:false,
   parseHTML:el=>readHeading(el)||null,
   renderHTML:attrs=>headingId(attrs.anchor)?{[dataAnchor]:attrs.anchor}:{}
  }}}]
 }
})

function existingHeadings(doc){
 const headings=[]
 doc.descendants((node,pos)=>{
  if(node.type.name==='heading')headings.push({pos,title:node.textContent,id:headingId(node.attrs.anchor)})
  if(node.isTextblock)return false
 })
 return headings
}
function allocate(used){
 let n=0
 return ()=>{
  let id
  do{id='section-'+(++n)}while(used.has(id))
  used.add(id)
  return id
 }
}
// Suggest IDs without mutating the article. Only a confirmed link to a
// heading that has no ID assigns one, in the same transaction as the link.
export function headingChoices(doc){
 const headings=existingHeadings(doc)
 const next=allocate(new Set(headings.map(h=>h.id)))
 return headings.filter(h=>h.title.trim()).map(h=>({...h,href:'#'+(h.id||next())}))
}
export function preparePastedHeadings(fragment,doc){
 const headings=Array.from(fragment.querySelectorAll('h1,h2,h3,h4'))
 if(!headings.length)return
 const used=new Set(existingHeadings(doc).map(h=>h.id))
 const next=allocate(new Set([...used,...headings.map(readHeading)]))
 const aliases=new Map()
 for(const el of headings){
  const raw=el.getAttribute(dataAnchor)||el.getAttribute('id')
  el.removeAttribute('id')
  el.removeAttribute(dataAnchor)
  if(!raw)continue
  const id=headingId(raw)&&!used.has(raw)?raw:next()
  used.add(id)
  el.setAttribute(dataAnchor,id)
  if(!aliases.has(raw))aliases.set(raw,id)
 }
 // When another copy of a section already exists, keep the pasted links
 // pointing at the pasted copy, even for percent-encoded Chinese fragments.
 for(const link of fragment.querySelectorAll('a[href]')){
  const id=fragmentId(link.getAttribute('href').trim())
  if(aliases.has(id))link.setAttribute('href','#'+aliases.get(id))
 }
}
export function reviewAnchors(report,doc){
 const links=report.rows.filter(row=>row.href?.startsWith('#'))
 if(!links.length)return
 const found=new Set(existingHeadings(doc).map(h=>h.id).filter(Boolean))
 for(const row of links){
  const id=fragmentId(row.href)
  row.check=!isPageAnchor(id)&&!found.has(id)
  row.status=row.check?'找不到目标，请重新指定标题':'已找到页内目标'
 }
}

// Positions never enter the saved HTML. Only locate a unique match inside
// the pasted range; do not offer edits to similar text elsewhere.
export function trackPastedItems(review, tr) {
 const {doc,mapping}=tr;
 if(!review.pending){
  for(const row of review.rows){
   if(!row.range)continue;
   const from=mapping.map(row.range.from,1),to=mapping.map(row.range.to,-1);
   if(from>=to){row.range=null;continue}
   if(row.image){
    if(doc.nodeAt(from)?.attrs.src!==row.src){row.range=null;continue}
   }else{
    if(doc.textBetween(from,to)!==row.text){row.range=null;continue}
    const href=doc.nodeAt(from)?.marks.find(m=>m.type.name==='link')?.attrs.href||'';
    if(href!==row.href){
     row.href=href;row.address=href;
     row.status=href?'已更新':'仅保留文字';row.check=false
    }
   }
   row.range={from,to}
  }
  return
 }
 review.pending=false;
 if(!['paste','drop'].includes(tr.getMeta('uiEvent')))return;
 const spans=[];
 mapping.maps.forEach((step,index)=>step.forEach((a,b,start,end)=>{
  const tail=mapping.slice(index+1);
  const lo=tail.map(start,1),hi=tail.map(end,-1);
  if(lo>=hi)return;
  doc.nodesBetween(lo,hi,(node,pos)=>{
   if(node.type.name==='image'){spans.push({src:node.attrs.src,from:pos,to:pos+node.nodeSize});return}
   if(!node.isText)return;
   const from=Math.max(lo,pos),to=Math.min(hi,pos+node.nodeSize);
   const text=node.text.slice(from-pos,to-pos);
   const href=node.marks.find(m=>m.type.name==='link')?.attrs.href||'';
   const last=spans.at(-1);
   if(last?.to===from&&last.href===href){last.text+=text;last.to=to}
   else spans.push({text,href,from,to})
  })
 }));
 for(const row of review.rows){
  if(row.image&&!row.src||!row.image&&!row.text)continue;
  let match=null;
  for(const span of spans){
   if(row.image){
    if(span.src!==row.src)continue;
    if(match){match=null;break}
    match={from:span.from,to:span.to}
   }else{
    if(span.href!==row.href)continue;
    const i=span.text.indexOf(row.text);
    if(i<0)continue;
    if(match||span.text.indexOf(row.text,i+1)>=0){match=null;break}
    match={from:span.from+i,to:span.from+i+row.text.length}
   }
  }
  row.range=match
 }
}
