import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'

const worker=join(import.meta.dirname,'../engine/run.mjs')

test('Markdown 仅改写封面和正文图片地址，保留原文、代码与同路径链接',t=>{
  const dir=fs.mkdtempSync(join(tmpdir(),'astrodesk-rc4-markdown-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const root=join(dir,'main')
  function run(action,payload={}){
    const result=spawnSync(process.execPath,[worker],{
      input:JSON.stringify({root,action,payload}),encoding:'utf8'
    })
    assert.equal(result.status,0,result.stderr)
    const reply=JSON.parse(result.stdout)
    assert.ok(reply.ok,reply.error)
    return reply.data
  }

  const image='/media/scene1.webp',cover='/media/scene2.webp'
  const url='https://demo.example'+image
  const post={
    id:'test-image',slug:'photo',title:'标题 '+cover,summary:'摘要 '+image,
    category:image,tags:[cover],cover,
    html:`<p>保留 ${image} 和 .${cover}</p><pre><code>${cover}</code></pre>
      <p><a href="${url}">外部图片链接</a> <a href="${image}">站内链接</a></p>
      <img alt="注释 ${image}" title="原图 ${cover}" src="${image}">
      <img src="${image}" alt="重复图片">`
  }
  run('savePost',{post})
  const state=fs.readFileSync(join(root,'studio.json'))
  const path=run('markdown',{id:post.id,dir})
  const md=fs.readFileSync(path,'utf8')
  for(const field of ['title','summary','category','tags']){
    assert.ok(md.includes(field+': '+JSON.stringify(post[field])+'\n'),field)
  }
  assert.ok(md.includes('cover: ".'+cover+'"\n'))
  assert.ok(md.includes('保留 '+image+' 和 .'+cover))
  assert.ok(md.includes('```\n'+cover+'\n```'))
  assert.ok(md.includes('[外部图片链接]('+url+')'))
  assert.ok(md.includes('[站内链接]('+image+')'))
  assert.ok(md.includes('![注释 '+image+'](.'+image+' "原图 '+cover+'")'))
  assert.ok(md.includes('![重复图片](.'+image+')'))
  const media=join(dirname(path),'media')
  assert.deepEqual(fs.readdirSync(media).sort(),['scene1.webp','scene2.webp'])
  for(const name of fs.readdirSync(media)){
    assert.deepEqual(fs.readFileSync(join(media,name)),fs.readFileSync(join(root,'media',name)))
  }
  assert.deepEqual(fs.readFileSync(join(root,'studio.json')),state)
})
