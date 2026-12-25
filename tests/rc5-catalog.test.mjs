import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import sharp from 'sharp'
import {catalog} from '../engine/catalog.mjs'

const app=join(import.meta.dirname,'..')
const portal='https://portal.astro.build/api/themes'
const id='fuwari'
const first='2026-12-23T11:30:00.000Z',next='2026-12-24T11:30:00.000Z'
const webp=await sharp({create:{width:80,height:45,channels:3,background:'#427a64'}}).webp().toBuffer()
function theme(changes={}) {
  return {Theme:{slug:id,title:'雨后花园',paid:false,updatedAt:first,description:'花草\u202e 写意\n  博客',
    image:'https://storage.googleapis.com/dev-portal-bucket/garden.webp',...changes},Author:{name:'Garden'}}
}
function setup(t){
  const root=mkdtempSync(join(tmpdir(),'rc5-catalog-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const state={detail:theme(),index:theme(),calls:[]}
  const fetch=async (url,options)=>{
    state.calls.push([url,options.method])
    if(state.offline)throw Error('offline')
    if(url===portal+'/details?slug='+id)return Response.json(state.detail)
    if(url.startsWith('https://astro.build/_image?'))return new Response(webp,{headers:{'content-type':'image/webp'}})
    if(url===portal||url.startsWith(portal+'?categories'))return Response.json([state.index])
    throw Error('Unexpected request')
  }
  const dir=join(root,'catalog')
  const detailPath=()=>join(dir,readdirSync(dir).find(file=>file.startsWith('detail-')))
  return {state,detailPath,
    detail:(refresh=false)=>catalog('catalogDetail',{id,refresh},{root,app,fetch}),
    list:()=>catalog('catalogList',{refresh:true,covers:false},{root,app,fetch})}
}

test('主题详情离线重开和刷新失败均保留清理过的简介、封面、名称和获取时间',async t=>{
  const {detail,state,detailPath}=setup(t)
  const live=await detail(true)
  assert.equal(live.source,'live')
  assert.equal(live.description,'花草 写意 博客')
  assert.equal(live.name,'雨后花园')
  assert.equal(live.updated,first)
  assert.ok(Number.isFinite(Date.parse(live.cachedAt)))
  assert.match(live.cover,/^\/catalog\/[a-f0-9]{32}\.webp$/)
  const saved=readFileSync(detailPath(),'utf8')
  assert.equal(JSON.parse(saved).item.description,live.description)
  state.offline=true
  const calls=state.calls.length
  assert.deepEqual(await detail(),{...live,source:'cache'})
  assert.equal(state.calls.length,calls)
  const retry=await detail(true)
  assert.match(retry.message,/本机/)
  assert.deepEqual(retry,{...live,source:'cache',message:retry.message})
  assert.equal(state.calls.length,calls+1)
  assert.equal(readFileSync(detailPath(),'utf8'),saved)
})

test('过期详情不会覆盖更新的目录，旧响应也不会回退已缓存的详情',async t=>{
  const {state,detail,list,detailPath}=setup(t)
  const live=await detail(true)
  const saved=readFileSync(detailPath(),'utf8')
  state.detail=theme({updatedAt:'2025-01-01',description:'旧内容'})
  assert.equal((await detail(true)).description,live.description)
  assert.equal(readFileSync(detailPath(),'utf8'),saved)
  state.index=theme({updatedAt:next,title:'新版花园',image:''})
  await list()
  for(const refresh of [false,true]){
    const newer=await detail(refresh)
    assert.equal(newer.name,'新版花园')
    assert.equal(newer.description,'')
    assert.equal(newer.cachedAt,'')
    assert.equal(newer.cover,'')
    assert.equal(newer.updated,next)
  }
  state.detail=theme({updatedAt:next,title:'新版花园',description:'新版介绍'})
  assert.equal((await detail(true)).source,'live')
  assert.equal((await detail()).description,'新版介绍')
  state.index=theme({updatedAt:next,paid:true,title:'付费版'})
  await list()
  const paid=await detail()
  assert.equal(paid.name,'付费版')
  assert.equal(paid.description,'')
  assert.equal(paid.repo,'')
})

test('兼容 RC4 无简介的缓存，重新清理本地数据并保留同版本已获取的简介和封面',async t=>{
  const {state,detail,detailPath}=setup(t)
  const live=await detail(true)
  const cache=JSON.parse(readFileSync(detailPath(),'utf8'))
  delete cache.item.description
  delete cache.cachedAt
  writeFileSync(detailPath(),JSON.stringify(cache))
  assert.deepEqual(await detail(),{...live,source:'cache',description:'',cachedAt:''})
  const expected='文'.repeat(379)+'🌱'
  cache.item.description='  \u0000\u202e '+expected+'多余'
  writeFileSync(detailPath(),JSON.stringify(cache))
  assert.equal((await detail()).description,expected)
  state.detail=theme({description:undefined,image:''})
  const partial=await detail(true)
  assert.equal(partial.cover,live.cover)
  assert.equal(partial.description,expected)
  assert.deepEqual(await detail(),{...partial,source:'cache'})
})
