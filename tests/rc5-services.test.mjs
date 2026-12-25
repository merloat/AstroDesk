import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {validContact,mailtoHref} from '../site/src/contact.mjs'
import {inspect} from '../engine/studio.mjs'
import {isModel} from '../engine/provider.mjs'

const app=join(import.meta.dirname,'..')
function setup(t){
 const dir=fs.mkdtempSync(join(tmpdir(),'rc5-services-')),root=join(dir,'main')
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 function run(action,payload={}){
  const p=spawnSync(process.execPath,[join(app,'engine/run.mjs')],{encoding:'utf8',input:JSON.stringify({action,root,payload})})
  assert.equal(p.status,0,p.stderr)
  const data=JSON.parse(p.stdout)
  if(!data.ok)throw Error(data.error)
  return data.data
 }
 return {dir,root,run}
}

test('保存和请求使用同样的模型 ID 校验，关闭不依赖待输入的地址',t=>{
 const {run}=setup(t)
 const good={baseURL:'https://test.invalid/v1',model:'org/demo:free',enabled:true}
 assert.deepEqual(run('aiSave',good),good)
 for(const model of ['some name','abc\nxyz','<id>','x\u200b','sk-fixture','a'.repeat(201)]){
  assert.ok(!isModel(model))
  assert.throws(()=>run('aiSave',{...good,model}),/模型/)
 }
 assert.deepEqual(run('aiLoad'),good)
 run('aiDisable',{baseURL:'...',model:' '})
 assert.deepEqual(run('aiLoad'),{...good,enabled:false})
 assert.throws(()=>run('aiGenerate',{...good,confirmed:true}),/模型已变更/)
})

test('验证服务地址过程中修改输入、重绘或切站，会作废旧的 AI 请求',async()=>{
 const src=fs.readFileSync(join(app,'app-src.js'),'utf8')
 const start=src.indexOf('async function aiFields('),end=src.indexOf('async function manageKey(',start)
 assert.ok(start>0&&end>start)
 const simulate=new Function('edit',`
  const fields={providerBase:{value:'https://example.invalid'},providerModel:{value:'old'},providerKey:{value:'test-only'},apiEnabled:{checked:true}}
  const $=sel=>fields[sel.slice(1)],val=k=>fields[k].value
  let aiRevision=0,workspaceID='main',page='ai',moving=false,closing=false,aiDisabling=null
  const call=async (_,payload)=>{await Promise.resolve();if(edit==='switch')workspaceID='other';else edit(fields);return payload}
  ${src.slice(start,end)}
  return aiFields()`)
 for(const edit of ['switch',f=>f.providerBase={...f.providerBase},f=>f.providerModel.value='new',f=>f.providerKey.value='',f=>f.apiEnabled.checked=false]){
  await assert.rejects(simulate(edit),/配置已改变/)
 }
 assert.equal((await simulate(()=>{})).model,'old')
})

test('特殊邮箱在实际网站和关于页可用，错误的旧设置会提示修正',t=>{
 const {dir,root,run}=setup(t)
 const email='first#last+tag?x&y@example.net'
 assert.ok(validContact(email))
 const href='mailto:first%23last%2Btag%3Fx%26y@example.net'
 assert.equal(mailtoHref(email),href)
 const initial=run('load')
 for(const bad of ['name@invalid','user@-example.net','.first@example.net','foo..bar@example.net','ok@example.net\nbcc:unexpected','x'.repeat(161)+'@example.net']){
  assert.equal(mailtoHref(bad),'')
  assert.throws(()=>run('saveSite',{site:{...initial.site,email:bad}}),/联系邮箱/)
 }
 assert.equal(run('load').rev,initial.rev)
 initial.site.email='legacy@invalid'
 assert.ok(inspect(initial,root,{allowEmpty:true}).notes.some(n=>n.level==='block'&&n.issue.includes('邮箱')))
 run('saveSite',{site:{...initial.site,email,theme:'astropaper'}})
 run('savePost',{post:{id:'contact',slug:'contact',title:'测试',html:'<p>Hi</p>',status:'ready'}})
 assert.equal(run('preflight').blocked,false)
 const output=run('export',{dir})
 for(const path of ['index.html','about/index.html']){
  const page=fs.readFileSync(join(output,'dist',path),'utf8')
  assert.ok(page.includes('href="'+href+'"'))
 }
})
