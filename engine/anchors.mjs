// Heading IDs live on exported article pages. Keep editor IDs out of the UI
// document and reserve IDs belonging to the site shell and browser objects.
const reserved = new Set(['top','content','color-mode','__proto__','constructor','prototype'])
export function headingId(value){
 return typeof value==='string'&&value.length<=96&&!reserved.has(value)
  &&/^[\p{L}\p{N}_-][\p{L}\p{N}\p{M}_.:-]*$/u.test(value)?value:''
}
export function fragmentId(href){
 if(!href?.startsWith('#'))return ''
 try{return decodeURIComponent(href.slice(1))}catch{return ''}
}
export function isPageAnchor(id){
 return id==='top'||id==='content'
}
