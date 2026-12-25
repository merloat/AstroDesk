import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,mkdirSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {newestRelease,releaseCheck} from '../engine/updates.mjs'
import {sizeHints,writeSiteData} from '../engine/size.mjs'
const tag=(v,pre=false)=>({tag_name:v,prerelease:pre,draft:false})
test('RC6 更新通道只接收公开版本，区分正式版、数字版号和候选版',()=>{
 const rows=[tag('v2.0.1-rc.10',true),tag('v2.0.1-rc.6',true),tag('v2.0.0'),tag('v2.0.2',true),{...tag('v4.0.0'),draft:true},tag('v5.6.9/path')]
 assert.equal(newestRelease(rows,'2.0.1-rc.6','stable').available,false)
 assert.equal(newestRelease(rows.slice(0,3),'2.0.1-rc.6','preview').tag,'v2.0.1-rc.10')
 assert.equal(newestRelease([tag('v2.0.1')],'2.0.1-rc.6','stable').available,true)
 assert.equal(newestRelease([tag('v2.0.1-rc.9',true)],'2.0.1','preview').available,false)
 assert.equal(newestRelease([tag('v2.0.1-rc.9',true)],'2.0.1','stable').tag,'')
})
test('RC6 更新检查没有账号信息或站点内容，未确认时不发请求',async()=>{
 let seen=0
 const fake=async(url,options)=>{
   seen++
   assert.equal(url,'https://api.github.com/repos/merloat/AstroDesk/releases?per_page=100')
   assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit')
   assert.doesNotMatch(JSON.stringify(options),/secret|Authorization|2.0.1/i)
   return Response.json([tag('v2.1.0')])
 }
 const payload={current:'2.0.1-rc.6',channel:'stable',token:'secret'}
 await assert.rejects(releaseCheck(payload,fake));assert.equal(seen,0)
 assert.equal((await releaseCheck({...payload,confirmed:true},fake)).url,'https://github.com/merloat/AstroDesk/releases/tag/v2.1.0')
 assert.equal(seen,1)
})
test('RC6 小站维持原格式，大站分片后文章无遗漏且顺序和正文不变',()=>{
 const read=p=>JSON.parse(readFileSync(p,'utf8'))
 const base=mkdtempSync(join(tmpdir(),'rc6-site-'))
 const save=(name,data)=>{const d=join(base,name,'src');mkdirSync(d,{recursive:true});writeSiteData(join(base,name),data);return {d,m:read(join(d,'data.json'))}}
 const small={site:{},posts:[{title:'小站',html:'<p>你好</p>'}]}
 assert.deepEqual(save('small',small).m,small);assert.deepEqual(sizeHints(small),[])
 const large={site:{},posts:Array.from({length:10},(_,i)=>({id:i,html:'<p>'+'汉'.repeat(900000)+'</p>'}))}
 assert.match(sizeHints(large)[0].issue,/分片/)
 const {m,d}=save('large',large)
 assert.ok(m.parts.length>1)
 const joined=m.parts.flatMap(f=>{const p=join(d,'articles',f);assert.ok(statSync(p).size<25*1024*1024);return read(p)})
 assert.deepEqual(joined,large.posts)
})

import {exercise} from '../engine/exercise.mjs'
import {archiveHistory} from '../engine/archive.mjs'
import {writeFileSync} from 'node:fs'
test('演练只接收临时文章和主题，不读站点资料，不解析练习中的 HTML',()=>{
 const s=exercise({blog:'试一试',title:'你好',author:'作者',theme:'bamboo',text:'第一行\n<script>第二行</script>',email:'private@invalid.test',url:'secret.invalid'})
 assert.equal(s.site.theme,'bamboo');assert.equal(s.site.title,'试一试')
 assert.equal(s.posts.length,1);assert.equal(s.posts[0].slug,'first-day')
 assert.match(s.posts[0].html,/第一行<\/p><p>&lt;script&gt;第二行/)
 assert.doesNotMatch(JSON.stringify(s),/private@|secret\.invalid/)
 assert.throws(()=>exercise({title:'',text:'正文'}),/标题/)
})
test('按文归档保留原快照及损坏字节，同时标记异常，不夹带其他文章',()=>{
 const dir=mkdtempSync(join(tmpdir(),'rc6-archive-')),p={id:'first-1',slug:'safe',title:'测试',html:'<p>正文</p>'}
 const records=join(dir,'history'),data=join(records,p.id)
 mkdirSync(data,{recursive:true})
 writeFileSync(join(data,'10001.json'),JSON.stringify(p));writeFileSync(join(data,'10002.json'),Buffer.from([255]))
 writeFileSync(join(data,'unrelated.txt'),'private')
 const r=archiveHistory(records,p,dir)
 assert.equal(r.count,2);assert.equal(r.invalid,1)
 assert.deepEqual(readFileSync(join(data,'10002.json')),readFileSync(join(r.path,'10002.json')))
 assert.equal(JSON.parse(readFileSync(join(r.path,'index.json'))).rows.length,2)
 assert.throws(()=>readFileSync(join(r.path,'unrelated.txt')))
 assert.notEqual(archiveHistory(records,p,dir).path,r.path)
})
test('大站全文检索只在输入时加载，加载失败有提示，重试后仍能按多个关键词筛选',async()=>{
 const src=readFileSync(new URL('../site/src/pages/archive.astro',import.meta.url),'utf8')
 const script=src.match(/<script is:inline>([\s\S]+?)<\/script>/)[1]
 const run=new Function('document','location','history','fetch','setTimeout','clearTimeout',script)
 let retry={},prompt={},requests=0,scheduled
 const search={addEventListener(name,fn){this[name]=fn}},status={querySelector:k=>k==='span'?prompt:retry}
 const ids={search,total:{},searchStatus:status,filters:{},none:{}}
 const rows=['a','b'].map(key=>({lazy:true,dataset:{tags:'[]',search:'标题'},hasAttribute(){return this.lazy},removeAttribute(){this.lazy=false},getAttribute:()=>'/posts/'+key+'/'}))
 const document={getElementById:k=>ids[k],querySelectorAll:k=>k==='.record'?rows:[],createElement:()=>{const holder={};holder.content={querySelector:()=>({textContent:holder.innerHTML,querySelectorAll:()=>[]})};return holder}}
 const fetch=async href=>{requests++;if(requests===1)throw Error('offline');return Response.json(href==='/posts/a/'?'湖边':'梅花')}
 run(document,new URL('https://garden.invalid/archive/'),{},fetch,fn=>{scheduled=fn},()=>{})
 assert.equal(requests,0)
 search.value='标题 湖边';search.input();await scheduled()
 assert.equal(requests,2);assert.match(prompt.textContent,/部分/)
 retry.onclick();await scheduled()
 assert.equal(requests,3);assert.equal(status.hidden,true)
 assert.deepEqual(rows.map(r=>r.hidden),[false,true])
 search.value='梅花';search.input();assert.deepEqual(rows.map(r=>r.hidden),[true,false])
})
