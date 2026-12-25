import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const source=readFileSync(new URL('../app-src.js',import.meta.url),'utf8')
function part(begin,end){
  const from=source.indexOf(begin),until=source.indexOf(end,from)
  assert.ok(from>=0&&until>from)
  return source.slice(from,until)
}

// Exercise the handlers that run in WebKit. Deliver replies out of order on
// purpose, with a manually advanced timer and an offline catalog.
function setup(){
 const calls=[],queue=[],paints=[]
 const field={value:'old',isConnected:true,addEventListener(k,fn){this[k]=fn},blur(){this.blurred=true}}
 const schedule=fn=>{queue.push(fn);return queue.length-1}
 const clear=i=>{if(i!==undefined)queue[i]=null}
 const call=(method,body)=>new Promise((done,fail)=>calls.push({method,body,done,fail}))
 const factory=new Function('field','call','setTimeout','clearTimeout','paints',`
  let page='themes',gtab='online',catalogSerial=0,gSearchTimer,catalogOnline=false,favorites=[],cachedRows=[],composing=false
  let catalogQuery={price:'free',category:'blog',page:4,q:'old'}
  const enhancePicker=()=>{},html=()=>{},ic=()=>'',btn=()=>'',error=e=>{throw e},$=k=>k==="#themeQuery"?field:{},$$=()=>[]
  const head=name=>paints.push(name),libraryTabs=()=>'',searchField=()=>'',paintGrid=()=>paints.push('results')
  `+part('function bindSearch(', 'function home(')+part('function libraryHead()', 'function catalogArt(')+
  part('function cancelCatalog()', 'async function detail(')+`
  libraryHead();paints.length=0
  return {getThemes,openCatalog,leave(){page='home';cancelCatalog()},state:()=>({page:catalogQuery.page,rows:cachedRows})}`)
 const api=factory(field,call,schedule,clear,paints)
 return {...api,field,calls,paints,tick:()=>queue.splice(0).map(fn=>fn?.()),
  input(text,isComposing=false){field.value=text;field.input({isComposing})}}
}
const reply=(page,id)=>({page,pages:5,total:60,source:'bundled',items:[{id}]})

test('第 4 页旧回复在下一次搜索发出前到达，不能覆盖新查询的页码',async()=>{
 const f=setup(),old=f.getThemes()
 f.input('新词')
 f.calls[0].done(reply(4,'stale'))
 await old
 assert.deepEqual(f.paints,[])
 assert.equal(f.state().page,1)
 const pending=f.tick()
 assert.equal(f.calls[1].body.page,1)
 assert.equal(f.calls[1].body.q,'新词')
 f.calls[1].done(reply(1,'fresh'))
 await Promise.all(pending)
 assert.equal(f.state().rows[0].id,'fresh')
})

test('正在读取收藏时切回文章，不允许后台回复重画主题页',async()=>{
 const f=setup(),opening=f.openCatalog('star')
 f.leave()
 f.calls[0].done(['spring'])
 await opening
 assert.deepEqual(f.paints,[])
 assert.deepEqual(f.calls.map(c=>c.method),['favoriteList'])
})

test('输入法候选词与重复 input 不会触发额外查询，离开后取消未发请求',async()=>{
 const f=setup()
 f.field.compositionstart()
 f.input('chun',true)
 f.field.keydown({key:'Escape',isComposing:true})
 assert.equal(f.field.value,'chun')
 f.tick()
 assert.equal(f.calls.length,0)
 f.field.value='春'
 f.field.compositionend()
 f.input('春')
 const pending=f.tick()
 assert.equal(f.calls.length,1)
 assert.equal(f.calls[0].body.q,'春')
 f.calls[0].done(reply(1,'spring'))
 await Promise.all(pending)
 f.input('夏')
 f.leave()
 f.tick()
 assert.equal(f.calls.length,1)
})
