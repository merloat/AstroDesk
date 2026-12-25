import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {mkdtempSync,readFileSync,writeFileSync,readdirSync,symlinkSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {catalog} from '../engine/catalog.mjs'

const app=join(import.meta.dirname,'..')
const base='https://portal.astro.build/api/themes'
const imageRoot='https://storage.googleapis.com/dev-portal-bucket/'
function setup(t,fetch) {
  const root=mkdtempSync(join(tmpdir(),'astrodesk-catalog-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const ctx={root,app,fetch}
  return {ctx,root,list:p=>catalog('catalogList',p,ctx),detail:p=>catalog('catalogDetail',p,ctx)}
}
function item(slug,paid=false,attrs={}) {
  return {Theme:{slug,title:'Demo '+slug,image:imageRoot+slug+'.webp',paid,updatedAt:'2026-12-23T08:01:14Z',...attrs},Author:{name:'River Designer'}}
}
const response=v=>Response.json(v)
const api=[item('paper-one'),item('some-theme',true),item('portfolio-other'),item('blog'),item('astropaper')]
const image=await sharp({create:{width:80,height:45,channels:3,background:'#7658c3'}}).webp().toBuffer()

test('精选目录离线可查，支持收藏、价格、分页与两款适配',async t=>{
  let calls=0
  const f=setup(t,()=>{calls++;throw Error()})
  const result=await f.list({limit:2})
  assert.equal(result.source,'bundled')
  assert.deepEqual(result.items.map(r=>r.id),['astropaper','blog'])
  assert.equal((await f.detail({id:'blog'})).repo,'https://github.com/withastro/astro/tree/main/examples/blog')
  assert.equal((await f.list({ids:[]})).total,0)
  assert.equal((await f.list({price:'paid',category:'blog'})).items[0].price,'付费 · 以官网为准')
  assert.equal((await f.list({q:'astro paper',price:'free'})).items[0].id,'astropaper')
  assert.equal((await f.list({ids:['astropaper','blog','fuwari'],limit:2,page:12})).items[0].id,'fuwari')
  assert.equal(calls,0)
})

test('在线刷新只请求官方接口及当前页，搜索词和文章正文留在本机',async t=>{
  const calls=[]
  const f=setup(t,async(url,opt)=>{
    calls.push([url,opt])
    if(url===base)return response(api)
    if(url===base+'?categories%5B%5D=blog')return response(api.slice(0,2))
    if(url.startsWith('https://astro.build/_image?'))return new Response(image,{headers:{'content-type':'image/webp'}})
    throw Error()
  })
  const results=await f.list({refresh:true,limit:1,q:'river designer',text:'不要上传'})
  assert.equal(results.source,'live')
  assert.equal(results.total,5)
  assert.equal(calls.length,3)
  assert.match(results.items[0].cover,/^\/catalog\/[a-f0-9]{32}\.webp$/)
  for(const [url,opt] of calls){
    assert.equal(opt.method,'GET')
    assert.equal(opt.redirect,'error')
    assert.equal(opt.credentials,'omit')
    assert.doesNotMatch(url+JSON.stringify(opt),/river|designer|不要上传/i)
  }
  const served=await f.list({category:'blog',price:'paid'})
  assert.deepEqual(served.items.map(r=>r.id),['some-theme'])
  assert.equal(served.source,'cache')
  assert.equal(calls.length,3)
  assert.equal((await f.list({limit:1,covers:true})).items[0].cover,results.items[0].cover)
  assert.equal(calls.length,3)
  await f.list({limit:1,page:2,covers:true})
  assert.equal(calls.length,4)
  assert.equal(readdirSync(join(f.root,'catalog')).filter(n=>n.endsWith('.webp')).length,2)
})

test('错误响应、离线和损坏缓存均能回退，不替换成功目录',async t=>{
  const f=setup(t,url=>response(url===base?api:api.slice(0,2)))
  const a=await f.list({refresh:true,covers:false})
  const old=readFileSync(join(f.root,'catalog/index-v1.json'),'utf8')
  f.ctx.fetch=()=>response({error:'bad response'})
  const b=await f.list({refresh:true})
  assert.equal(b.source,'cache')
  assert.equal(b.total,a.total)
  assert.ok(b.message)
  assert.equal(readFileSync(join(f.root,'catalog/index-v1.json'),'utf8'),old)
  writeFileSync(join(f.root,'catalog/index-v1.json'),'{malformed')
  f.ctx.fetch=async()=>{throw Error('network offline')}
  const c=await f.list({refresh:true})
  assert.equal(c.source,'bundled')
  assert.ok(c.message)
})

test('拒绝目录注入和危险外链，付费购买链接不会变成源码链接',async t=>{
  const urls=[]
  const f=setup(t,async url=>{
    urls.push(url)
    if(url===base)return response([item('foo',true,{image:'https://example.org/file.webp'}),item('bar',false,{image:imageRoot+'../../some-file.webp'})])
    if(url.includes('categories%'))return response([item('foo')])
    if(url.endsWith('slug=foo'))return response(item('foo',true,{repoUrl:'https://github.com/fake/shop',image:'',demoUrl:'https://127.0.0.1/'}))
    if(url.endsWith('slug=bar'))return response(item('bar',false,{repoUrl:'https://github.com.evil.com/fake/shop',image:'',demoUrl:'javascript:alert(1)'}))
    throw Error()
  })
  const a=await f.list({refresh:true})
  assert.equal(a.items.length,2)
  assert.equal(urls.length,2)
  assert.equal(a.items[0].cover,'')
  for(const id of ['foo','bar']){
    const d=await f.detail({id,refresh:true})
    assert.equal(d.repo,'')
    assert.equal(d.preview,'')
  }
  await assert.rejects(f.detail({id:'../threat',refresh:true}),/无效/)
  assert.equal(urls.length,4)
})

test('详情仅在主动加载时联网，识别源码与预览地址并缓存',async t=>{
  let count=0
  const f=setup(t,url=>{
    count++
    assert.equal(url,base+'/details?slug=fuwari')
    return response(item('fuwari',false,{repoUrl:'https://github.com/example/repo',demoUrl:'https://example.org/demo?utm_source=test',image:''}))
  })
  assert.equal((await f.detail({id:'fuwari'})).repo,'')
  const d=await f.detail({id:'fuwari',refresh:true})
  assert.equal(d.preview,'https://example.org/demo')
  assert.equal(d.repo,'https://github.com/example/repo')
  assert.equal((await f.detail({id:'fuwari'})).repo,d.repo)
  assert.equal(count,1)
})
test('缓存目录为符号链接时停止，不写入外部位置',async t=>{
  const f=setup(t,()=>{throw Error()})
  symlinkSync(f.root,join(f.root,'catalog'))
  await assert.rejects(f.list({}),/缓存路径/)
})

test('目录截断超长主题名和作者名时保留完整表情，不影响 Mac 载入',async t=>{
  const title='春'.repeat(159)+'🌱'
  const name='青'.repeat(95)+'🌿'
  const row=item('green-paper',false,{title:title+'多'})
  row.Author.name=name+'多'
  const f=setup(t,async()=>response([row]))
  const r=await f.list({refresh:true,covers:false})
  assert.equal(r.source,'live')
  assert.equal(r.items[0].name,title)
  assert.equal(r.items[0].author,name)
  assert.deepEqual((await f.list({q:'🌱'})).items.map(i=>i.id),['green-paper'])
})
