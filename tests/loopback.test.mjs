// Test-only HTTP fixture on an ephemeral loopback port. No external network or model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
test('真实 HTTP 回环接口验证模型查询、生成、鉴权、拒绝无确认请求与不重试', {timeout:15000}, async t=>{
 const work=mkdtempSync(join(tmpdir(),'astrodesk-http-'))
 const secret='fictional-local-value'
 const calls=[]
 const result={title:'山中的清晨',summary:'清晨看到了一座山。',category:'随笔',tags:['清晨','山景']}
 const server=createServer(async(req,res)=>{
  let body=''
  for await (const c of req.setEncoding('utf8'))body+=c
  calls.push({method:req.method,url:req.url,auth:req.headers.authorization,body})
  res.setHeader('Content-Type','application/json')
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'mock-chat'}]}))
  if(calls.length>2){res.writeHead(429);return res.end(secret)}
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(result)},finish_reason:'stop'}]}))
 })
 t.after(()=>{server.close();rmSync(work,{recursive:true,force:true})})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const baseURL='http://127.0.0.1:'+server.address().port+'/v1'
 const settings={baseURL,model:'mock-chat',enabled:true}
 async function run(action,payload={}){
  const child=spawn(process.execPath,[join(import.meta.dirname,'../engine/run.mjs')])
  let out=''
  child.stdout.setEncoding('utf8').on('data',c=>out+=c)
  child.stdin.end(JSON.stringify({action,payload,root:work,secret}))
  const [status]=await once(child,'close')
  assert.equal(status,0)
  assert.ok(!out.includes(secret))
  const r=JSON.parse(out)
  if(!r.ok)throw Error(r.error)
  return r.data
 }
 await run('aiSave',settings)
 const params={...settings,text:'清晨看到了一座山。',confirmed:true}
 await assert.rejects(run('aiGenerate',{...params,confirmed:false}),/核对/)
 assert.equal(calls.length,0)
 assert.deepEqual((await run('aiModels',params)).models,['mock-chat'])
 const reply=await run('aiGenerate',params)
 assert.deepEqual(reply.tags,result.tags)
 assert.equal(reply.summary,result.summary)
 assert.deepEqual(calls.map(c=>[c.method,c.url]),[['GET','/v1/models'],['POST','/v1/chat/completions']])
 assert.equal(calls[0].body,'')
 assert.ok(calls.every(c=>c.auth==='Bearer '+secret&&!c.body.includes(secret)))
 const actual=JSON.parse(calls[1].body)
 assert.deepEqual(JSON.parse(actual.messages[1].content),{text:params.text,title:'',categories:[]})
 await assert.rejects(run('aiGenerate',params),/429/)
 assert.equal(calls.length,3)
 assert.ok(!readFileSync(join(work,'api-settings.json'),'utf8').includes(secret))
})
