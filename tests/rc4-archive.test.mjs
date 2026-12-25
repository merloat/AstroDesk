import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const template=readFileSync(new URL('../site/src/pages/archive.astro',import.meta.url),'utf8')
const script=template.match(/<script is:inline>([\s\S]+?)<\/script>/)[1]
const run=new Function('document','location','history',script)

// Exercise the same inline script used by all themes, with no browser or network.
function archive(address,denyHistory=false) {
  const location=new URL(address)
  const changes=[]
  const history={state:{saved:1},replaceState(state,_,url) {
    changes.push({state,url})
    if(denyHistory)throw Error('History unavailable')
    location.href=url
  }}
  const events={addEventListener(name,fn){this[name]=fn}}
  const nodes={search:{...events},none:{},filters:{hidden:true},total:{}}
  const tags=['','春','夏 & 海+风']
  const buttons=tags.map(tag=>({...events,dataset:{tag},setAttribute(k,v){this[k]=v}}))
  const rows=tags.slice(1).map(tag=>({dataset:{tags:JSON.stringify([tag]),search:tag+'日记'}}))
  const year={querySelector:()=>rows.find(r=>!r.hidden)}
  const document={
    getElementById:id=>nodes[id],
    querySelectorAll:key=>({'.record':rows,'[data-tag]':buttons,'.year':[year]})[key]
  }
  run(document,location,history)
  return {
    location,changes,year,nodes,
    select:tag=>buttons.find(b=>b.dataset.tag===tag).click(),
    type:q=>{nodes.search.value=q;nodes.search.input()},
    visible:()=>rows.filter(r=>!r.hidden).map(r=>r.dataset.search)
  }
}

test('切换归档标签和点全部后，刷新结果一致，保留其他参数、锚点与历史状态',()=>{
  const a=archive('https://example.org/archive/?tag=春&q=日记&src=a%2Bb#search')
  assert.deepEqual(a.visible(),['春日记'])
  assert.equal(a.changes.length,0)
  a.select('夏 & 海+风')
  assert.deepEqual(a.visible(),['夏 & 海+风日记'])
  assert.equal(a.location.searchParams.get('tag'),'夏 & 海+风')
  assert.equal(a.location.searchParams.get('q'),'日记')
  assert.equal(a.location.searchParams.get('src'),'a+b')
  assert.equal(a.location.hash,'#search')
  assert.deepEqual(a.changes[0].state,{saved:1})
  assert.deepEqual(archive(a.location.href).visible(),a.visible())
  a.select('')
  assert.equal(a.location.searchParams.has('tag'),false)
  assert.equal(archive(a.location.href).visible().length,2)
})

test('首次修改关键词移除旧 q，不把新输入写入地址或历史',()=>{
  const a=archive('http://example.org/archive/?q=日记&tag=春#search')
  a.type('私人搜索')
  assert.equal(a.year.hidden,true)
  assert.equal(a.nodes.none.hidden,false)
  assert.equal(a.location.searchParams.has('q'),false)
  assert.equal(a.location.searchParams.get('tag'),'春')
  a.type('春')
  assert.deepEqual(a.visible(),['春日记'])
  assert.equal(a.changes.length,1)
  a.select('')
  a.type('')
  assert.equal(a.location.href,'http://example.org/archive/#search')
  assert.ok(a.changes.every(({url})=>!new URL(url).searchParams.has('q')))
})

test('预览、离线文件和受限历史记录均保留即时标签筛选与搜索',()=>{
  for(const src of ['astrodesk://preview/archive/','file:///archive/index.html','https://example.org/archive/']){
    const a=archive(src+'?tag=春&q=日记',true)
    a.select('夏 & 海+风')
    assert.deepEqual(a.visible(),['夏 & 海+风日记'])
    a.type('春')
    assert.equal(a.nodes.total.textContent,'共 0 篇')
    a.select('')
    assert.deepEqual(a.visible(),['春日记'])
    if(!src.startsWith('https:'))assert.equal(a.changes.length,0)
  }
})
