import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {automatic} from '../engine/automatic.mjs'
import {mergeSettings} from '../engine/merge.mjs'
import {spaces} from '../engine/studio.mjs'
import {seed,loadLibrary,previewBackup,restore} from '../engine/data.mjs'

function fixture(t){
 const parent=fs.mkdtempSync(join(tmpdir(),'astrodesk-rc7-'))
 t.after(()=>fs.rmSync(parent,{recursive:true,force:true}))
 const root=join(parent,'main'),db=seed()
 db.posts=[]; db.connections.gh.repo='never-copy'
 fs.mkdirSync(root)
 for(const f of ['media','history','backups'])fs.mkdirSync(join(root,f))
 fs.writeFileSync(join(root,'studio.json'),JSON.stringify(db))
 return {root,db,parent,settings:{dir:parent,limit:3,confirmed:true}}
}
test('练习必须经确认，转为独立新站后仅保存草稿和自选设置',t=>{
 const {root,db,parent}=fixture(t)
 const practice={blog:'湖畔',author:'小羽',theme:'bamboo',title:'第一天',text:'<br>\n第二段',token:'never-copy'}
 assert.throws(()=>spaces('workspaceCreate',{practice},{root,app:root}),/确认/)
 const site=spaces('workspaceCreate',{practice,confirmed:true},{root,app:root})
 const current=loadLibrary(join(parent,site.id,'studio.json'))
 assert.deepEqual(loadLibrary(join(root,'studio.json')),db)
 assert.equal(current.site.author,'小羽')
 assert.equal(current.site.title,'湖畔')
 assert.equal(current.site.theme,'bamboo')
 assert.equal(current.posts.length,1)
 assert.equal(current.posts[0].status,'draft')
 assert.match(current.posts[0].html,/&lt;br&gt;/)
 assert.ok(!JSON.stringify(current).includes('never-copy'))
})
test('设置冲突仅合并修改的字段，保留远端分支，忽略令牌和 SSH 默认显示值',()=>{
 const gh={owner:'A',repo:'demo',branch:'main'}
 const result=mergeSettings('gh',gh,{...gh,repo:'notes',token:'private'},{...gh,repo:'disk',branch:'new'})
 assert.deepEqual(result.result,{owner:'A',repo:'notes',branch:'new'})
 assert.deepEqual(result.changes,[{key:'repo',mine:'notes',disk:'disk',overlap:true}])
 assert.equal(mergeSettings('ssh',{port:''},{port:'22'},{port:'2024'}).result.port,'2024')
 const site=seed().site
 const merged=mergeSettings('site',site,{...site,showDate:false},{...site,theme:'wheat'})
 assert.equal(merged.result.showDate,false);assert.equal(merged.result.theme,'wheat')
})
test('自动备份默认关闭，需确认且不接受当前资料库，回读验证通过后一天内不会重复写入',async t=>{
 const {root,db,settings}=fixture(t)
 const run=(action,p,at)=>automatic(root,db,action,p,at)
 assert.deepEqual(await run('autoTick'),{enabled:false})
 await assert.rejects(run('autoEnable',{...settings,confirmed:false}),/确认/)
 await assert.rejects(run('autoEnable',{...settings,dir:root}),/之外/)
 const first=await run('autoEnable',settings,1000)
 assert.equal(first.written,true)
 assert.ok((await previewBackup(first.last)).verified)
 assert.ok(!fs.readFileSync(first.last,'utf8').includes('never-copy'))
 const day=86400000
 assert.equal((await run('autoTick',{},1000+day)).written,undefined)
 db.site.title='第二天'
 assert.equal((await run('autoTick',{},day)).written,undefined)
 const second=await run('autoTick',{},day+1001)
 assert.equal(second.written,true)
 assert.equal(second.count,2)
 await run('autoNow')
 assert.match((await run('autoNow')).issue,/上限/)
 assert.equal(fs.readdirSync(first.dir).length,3)
 await run('autoDisable')
 assert.deepEqual(await run('autoTick'),{enabled:false})
 assert.equal(fs.readdirSync(first.dir).length,3)
})
test('自动备份拒绝被换掉的目录，原位恢复后停用旧配置',async t=>{
 const {root,db,settings}=fixture(t)
 const first=await automatic(root,db,'autoEnable',settings)
 fs.renameSync(first.dir,first.dir+'-saved')
 fs.mkdirSync(first.dir)
 assert.match((await automatic(root,db,'autoNow')).issue,/更换/)
 assert.equal(fs.readdirSync(first.dir).length,0)
 const src=first.last.replace(first.dir,first.dir+'-saved')
 const preview=await previewBackup(src)
 await restore(root,src,db,{stamp:preview.stamp})
 assert.deepEqual(await automatic(root,db,'autoInfo'),{enabled:false})
})
function archive(fetch,count=100){
 const src=fs.readFileSync(new URL('../site/src/pages/archive.astro',import.meta.url),'utf8')
 const script=src.match(/<script is:inline>([\s\S]+?)<\/script>/)[1]
 const run=new Function('document','location','history','fetch','setTimeout','clearTimeout',script)
 const retry={},prompt={},search={addEventListener(n,f){this[n]=f}}
 const ids={search,total:{},searchStatus:{querySelector:k=>k==='span'?prompt:retry},filters:{},none:{}}
 const rows=Array.from({length:count},(_,key)=>({lazy:true,dataset:{tags:'[]',search:'标题'},hasAttribute(){return this.lazy},removeAttribute(){this.lazy=false},getAttribute:()=>'/posts/'+key+'/'}))
 const document={getElementById:k=>ids[k],querySelectorAll:k=>k==='.record'?rows:[],createElement:()=>{const holder={};holder.content={querySelector:()=>({textContent:holder.innerHTML,querySelectorAll:()=>[]})};return holder}}
 let start
 run(document,new URL('https://garden.invalid/archive/'),{},fetch,(fn,ms)=>{if(ms===320){start=fn;return}return setTimeout(fn,ms===8000?180:ms)},clearTimeout)
 const type=s=>{search.value=s;search.input()}
 type('湖边')
 return {type,ids,rows,retry,prompt,run:()=>start()}
}
test('清空大站搜索后中止三个在途请求，迟到响应不得继续排队或改写结果',async()=>{
 const pause=Promise.withResolvers(),signals=[]
 const search=archive(async (url,{signal})=>{signals.push(signal);await pause.promise;return new Response('湖边')})
 const job=search.run()
 assert.ok(search.ids.none.hidden)
 search.type('')
 assert.ok(signals.every(s=>s.aborted))
 pause.resolve()
 await job
 assert.equal(signals.length,3)
 assert.equal(search.ids.total.textContent,'共 100 篇')
 assert.ok(search.rows.every(r=>r.lazy))
})
test('最后一页超时前先显示已命中正文，重试仅请求缺失内容',async()=>{
 let requests=0
 const search=archive(async (url,{signal})=>{
  requests++
  if(requests===100)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))))
  return new Response(url==='/posts/0/'?'湖边':'梅花')
 })
 const job=search.run()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(search.ids.total.textContent,'共 1 篇');assert.ok(search.ids.none.hidden)
 await job
 assert.match(search.prompt.textContent,/部分文章/)
 search.retry.onclick();await search.run()
 assert.equal(requests,101);assert.ok(search.ids.searchStatus.hidden)
})
