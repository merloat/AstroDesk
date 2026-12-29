import {siteInfo,postInfo} from './data.mjs'
import {truncate} from './limits.mjs'

// This builder has no reference to the live workspace and cannot publish.
export function exercise(input){
 const text=truncate(input.text,3000).trim(),title=truncate(input.title,120).trim()
 if(!title||!text)throw Error('请先填写练习文章标题和正文。')
 if(!truncate(input.blog,70).trim())throw Error('请先填写博客名称。')
 const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 const site=siteInfo({title:input.blog,author:input.author,theme:input.theme,subtitle:'这里记录我的小发现。'})
 const html=text.split(/\r?\n/).filter(Boolean).map(line=>'<p>'+escape(line)+'</p>').join('')
 const post=postInfo({id:'astro-exercise',slug:'first-day',title,html,status:'ready',category:'随笔'})
 return {site,posts:[post]}
}
