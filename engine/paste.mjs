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
