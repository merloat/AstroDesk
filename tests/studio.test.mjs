import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
const cmd=join(import.meta.dirname,'../engine/run.mjs')
function create(t){
 const base=mkdtempSync(join(tmpdir(),'astrodesk-next-'))
 t.after(()=>rmSync(base,{recursive:true,force:true}))
 const run=(action,payload={},sub='main')=>{
  const result=spawnSync(process.execPath,[cmd],{input:JSON.stringify({action,payload,root:join(base,sub),legacy:join(base,'v1')}),encoding:'utf8'})
  assert.equal(result.status,0)
  const obj=JSON.parse(result.stdout)
  if(!obj.ok)throw Error(obj.error)
  return obj.data
 }
 run('load')
 return {run,base}
}
test('multi-site operations, separate settings and opt-in legacy migration',t=>{
 const {base,run}=create(t)
 const old=run('load',{},'v1')
 run('saveConnections',{connections:{cf:{accountId:'excluded-01'}}},'v1')
 const before=readFileSync(join(base,'v1','studio.json'),'utf8')
 assert.throws(()=>run('workspaceImport'))
 const imported=run('workspaceImport',{confirmed:true})
 assert.equal(readFileSync(join(base,'v1','studio.json'),'utf8'),before)
 assert.equal(run('load',{},imported.id).posts.length,old.posts.length)
 assert.ok(!JSON.stringify(run('load',{},imported.id)).includes('excluded-01'))
 const w=run('workspaceCreate',{title:'另一个站点',author:'作者',sample:false})
 assert.equal(run('load',{},w.id).posts.length,0)
 assert.equal(run('workspaceList').items.length,3)
 run('favoriteSet',{id:'astropaper',on:true})
 assert.deepEqual(run('favoriteList',{},w.id),[])
 assert.deepEqual(run('favoriteList'),['astropaper'])
 assert.throws(()=>run('favoriteSet',{id:'../x',on:true}))
})
test('AI service off by default, settings and export never contain keys, no unapproved requests',t=>{
 const {run,base}=create(t)
 assert.equal(run('aiLoad').enabled,false)
 const cfg={baseURL:'https://example.org/v1',model:'example-model',enabled:true}
 assert.throws(()=>run('aiGenerate',{...cfg,confirmed:true}),/变更/)
 run('aiSave',{...cfg,token:'fake-secret'})
 assert.deepEqual(run('aiLoad'),cfg)
 assert.throws(()=>run('aiGenerate',{...cfg,confirmed:false}),/核对/)
 assert.throws(()=>run('aiGenerate',{...cfg,baseURL:'https://localhost/v1',confirmed:true}),/变更/)
 const backup=run('backup',{dir:base})
 assert.ok(!/example-model|fake-secret/.test(readFileSync(backup,'utf8')))
 assert.ok(!/fake-secret/.test(readFileSync(join(base,'main','api-settings.json'),'utf8')))
 assert.ok(!/example-model|fake-secret/.test(readFileSync(join(base,'main','studio.json'),'utf8')))
 assert.throws(()=>run('aiSave',{...cfg,baseURL:'https://example.org/v1?key=fake-secret'}))
})
test('publication check and rollback data are local to a site',t=>{
 const {run}=create(t);const db=run('load')
 assert.ok(run('preflight').blocked)
 const edited=run('saveSite',{site:{...db.site,theme:'fuwari'}})
 assert.equal(edited.previousStyle.theme,'ink')
 run('savePost',{post:{id:'ready-001',status:'ready',slug:'post',title:'试读',html:'<p>待核实内容 <a href="https://example.org/">参考</a></p>'}})
 let a=run('preflight')
 assert.ok(!a.blocked&&a.notes.length>2&&a.links===1&&a.count===1)
 run('savePost',{post:{id:'ready-001',status:'ready',slug:'post',title:'试读',html:'<img src="/media/0000000000000000000000000000.webp">'}})
 assert.ok(run('preflight').blocked)
})


test('successful restore clears AI settings, invalid backup leaves them alone',t=>{
 const {run,base}=create(t)
 const cfg={baseURL:'https://example.org/v1',model:'example-model',enabled:true}
 run('aiSave',cfg)
 assert.throws(()=>run('restore',{path:join(base,'main','studio.json')}))
 assert.deepEqual(run('aiLoad'),cfg)
 const path=run('backup',{dir:base})
 run('restore',{path})
 assert.deepEqual(run('aiLoad'),{baseURL:'',model:'',enabled:false})
})
