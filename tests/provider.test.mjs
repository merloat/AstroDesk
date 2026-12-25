// Synthetic fixtures only. None of these tests use the network or a real key.
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeBase, provider } from '../engine/provider.mjs'

const key='synthetic-key-AstroDesk-345'
const open='https://api.openai.com/v1', deep='https://api.deepseek.com'
const dash='https://dashscope.aliyuncs.com/compatible-mode/v1'
const baseURL='https://ai.example.invalid/v1'
const article={baseURL,model:'demo-chat',title:'南方的冬天',text:'今天沿着湖边走了三公里。',categories:['散文','旅行'],confirmed:true}
const output={title:'在湖边散步',category:'旅行',tags:['湖边','散步'],summary:'沿湖边步行三公里。'}
function mock(result,secret=key) {
  const calls=[]
  const fetch=async (url,options)=>{
    calls.push({url,...options})
    if (result instanceof Error) throw result
    if (result instanceof Response) return result
    return Response.json(result)
  }
  return {calls,fetch,secret}
}
function reply(content,reason='stop') {return {choices:[{message:{content},finish_reason:reason}]}}
test('基础地址标准化及 HTTPS 限制',()=>{
  assert.equal(normalizeBase(' https://API.OpenAI.com:443/v1/// '),open)
  assert.equal(normalizeBase(deep+'/'),deep)
  assert.equal(normalizeBase(dash),dash)
  assert.equal(normalizeBase('https://wc-72.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/'),'https://wc-72.cn-beijing.maas.aliyuncs.com/compatible-mode/v1')
  for(const s of ['http://localhost:11111','http://127.0.0.1:8080/v1','http://[::1]:1234/v1'])
    assert.equal(normalizeBase(s),s)
  for(const s of ['https://example.invalid:0','ftp://example.invalid','javascript:alert(1)','//example.invalid','http://127.1:8080','http://127.0.0.2','http://localhost.invalid','http://[::2]','https://user:pass@host.invalid','https://host.invalid/../v1',baseURL+'?api_key=test',baseURL+'#api',baseURL+'/chat/completions',baseURL+'/models',baseURL+'/sk-secret',baseURL+'/%2F','',null]) assert.throws(()=>normalizeBase(s))
})
test('模型查询只 GET 模型列表，支持不需要密钥的本机地址',async()=>{
  const d={data:[{id:'z'},{id:'z'},{id:'invalid model'},{id:'a'},{id:7},{}]}
  for (const base of [deep,dash,open,'http://localhost:1234/v1']) {
    const local=base.startsWith('http:')
    const ctx=mock(d,local?'':key)
    const r=await provider('aiModels',{...article,baseURL:base},ctx)
    assert.deepEqual(r.models,['a','z'])
    assert.equal(ctx.calls.length,1)
    const req=ctx.calls[0]
    assert.equal(req.url,base+'/models')
    assert.equal(req.method,'GET')
    assert.equal(req.body,undefined)
    assert.equal(req.headers.Authorization,local?undefined:'Bearer '+key)
    assert.equal(req.redirect,'error')
    assert.equal(req.credentials,'omit')
    assert.doesNotMatch(JSON.stringify(r),/synthetic-key/)
    assert.doesNotMatch(JSON.stringify(req),/南方的冬天|湖边/)
  }
})
test('未经明确批准、未指定模型或缺少密钥时不发出请求',async()=>{
 const ctx=mock({})
 for(const change of [{confirmed:false},{confirmed:'true'},{confirmed:undefined},{model:''},{text:'  '},{text:key},{model:key}]) {
   await assert.rejects(provider('aiGenerate',{...article,...change},ctx))
 }
 for (const secret of ['','Bearer not-a-key','fake\nnot-a-key']) {
   await assert.rejects(provider('aiGenerate',article,{...ctx,secret}),/密钥/)
 }
 await assert.rejects(provider('unknown',article,ctx))
 assert.equal(ctx.calls.length,0)
})
test('兼容对话只发送限定字段，正文按 Unicode 字符截断',async()=>{
 for (const base of [open,deep,dash,baseURL]) {
   const ctx=mock(reply(JSON.stringify({...output,tags:['湖边','散步','散步'],extra:'untrusted'})))
   const answer=await provider('aiGenerate',{...article,text:'🌅'.repeat(6000)+'未批准片段',baseURL:base,unrelated:'不应上传',image:'私人图片',secret:'不应上传'},ctx)
   assert.equal(answer.elapsedMs>=0,true)
   const {elapsedMs,...rest}=answer
   assert.deepEqual(rest,{...output,model:article.model})
   assert.equal(ctx.calls.length,1)
   const req=ctx.calls[0]
   assert.equal(req.method,'POST')
   assert.equal(req.url,base+'/chat/completions')
   assert.equal(req.headers.Authorization,'Bearer '+key)
   assert.equal(req.redirect,'error')
   assert.doesNotMatch(req.body,/未批准片段|不应上传|私人图片|synthetic-key/)
   const body=JSON.parse(req.body)
   assert.equal(body.stream,false)
   assert.equal(body[base===open?'max_completion_tokens':'max_tokens'],2048)
   assert.deepEqual(body.messages.map(m=>m.role),['system','user'])
   assert.deepEqual(JSON.parse(body.messages[1].content),{title:article.title,text:'🌅'.repeat(6000),categories:article.categories})
 }
})
test('兼容 Markdown JSON 和内容分段，不执行模型返回的额外字段',async()=>{
  const fence=String.fromCharCode(96).repeat(3)
  const json=JSON.stringify(output)
  for(const content of [fence+'json\n'+json+'\n'+fence,'<think>跳过</think>'+json,[{type:'text',text:json}]]){
    const result=await provider('aiGenerate',article,mock(reply(content)))
    assert.equal(result.category,output.category)
  }
})
test('响应超限、截断、重定向、凭据回显与网络错误不会触发重复计费或泄露信息',async()=>{
 const large=' '.repeat(2*1024*1024+2)
 const fixtures=[new Error(key),new Response(key,{status:401}),new Response(key,{status:429}),new Response(null,{status:302,headers:{Location:'https://redirect.invalid/'}}),new Response(key,{status:502}),new Response(large),new Response('<html>'+key+'</html>'),{error:{message:key}},reply('non-json'),reply('{"title":"不完整"}'),reply(JSON.stringify(output),'length'),reply(JSON.stringify({...output,title:key})),reply(JSON.stringify({...output,category:['a']})),reply(JSON.stringify({...output,tags:[]})),reply(JSON.stringify({...output,summary:'超'.repeat(510)}))]
 for(const result of fixtures){
   const ctx=mock(result)
   await assert.rejects(provider('aiGenerate',article,ctx),e=>!e.message.includes(key)&&!e.message.includes(article.text))
   assert.equal(ctx.calls.length,1)
 }
 const ctx=mock({data:[{id:key}]})
 await assert.rejects(provider('aiModels',{baseURL},ctx),e=>!e.message.includes(key))
 assert.equal(ctx.calls.length,1)
})
