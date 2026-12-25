import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'astrodesk-media-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const root=join(dir,'main')
  function run(action,payload={}) {
    const worker=spawnSync(process.execPath,[join(import.meta.dirname,'../engine/run.mjs')],{
      input:JSON.stringify({root,action,payload}),encoding:'utf8',timeout:135000,
      env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1'}
    })
    assert.equal(worker.status,0,worker.stderr)
    const reply=JSON.parse(worker.stdout)
    if(!reply.ok)throw Error(reply.error)
    return reply.data
  }
  return {dir,root,run}
}

function animation(frames=2) {
  const raw={width:12,height:frames*8,pageHeight:8,channels:3}
  const data=Buffer.concat(Array.from({length:frames},(_,i)=>Buffer.alloc(12*8*3,i%2?225:35)))
  return sharp(data,{raw}).gif({delay:frames===2?[180,320]:100,loop:3}).toBuffer()
}

test('动图文件导入和粘贴保留帧、时长与循环次数，静态网站归档按连续中文搜索',async t=>{
  const {dir,root,run}=fixture(t)
  const gif=await animation()
  const path=join(dir,'动图.gif')
  writeFileSync(path,gif)
  const src=run('importImage',{path})
  const webp=readFileSync(join(root,src))
  assert.deepEqual(readFileSync(path),gif)
  const pasted=run('importImage',{data:webp.toString('base64')})
  for(const file of [src,pasted]){
    const meta=await sharp(join(root,file)).metadata()
    assert.equal(meta.format,'webp')
    assert.equal(meta.pages,2)
    assert.deepEqual(meta.delay,[180,320])
    assert.equal(meta.loop,3)
    const pixels=await sharp(join(root,file),{animated:true}).raw().toBuffer()
    assert.ok(pixels[0]<80 && pixels[pixels.length/2]>180)
  }
  const html='<p>春风<strong>又绿</strong><a href="https://example.org">江南</a>岸</p>'+
    '<p>Ast<em>ro</em> Desk<br>白<code>日</code>梦</p><img src="'+src+'" alt="动图">'
  run('savePost',{post:{id:'rc3-search',slug:'journal',title:'日记',status:'ready',summary:'自定义摘要',html}})
  const out=run('export',{dir})
  assert.deepEqual(readFileSync(join(out,'dist',src)),webp)
  const archive=readFileSync(join(out,'dist/archive/index.html'),'utf8')
  const query=archive.match(/data-search="([^"]*日记[^"]*)"/)?.[1]
  assert.ok(query?.includes('春风又绿江南岸 astro desk 白日梦'),query)
  assert.ok(!query.includes('example.org'))
})

test('超过 300 帧的动图会收到明确提示，不产生静态副本',async t=>{
  const {run}=fixture(t)
  const before=run('listMedia')
  const data=(await animation(301)).toString('base64')
  assert.throws(()=>run('importImage',{data}),/动图超过 300 帧/)
  assert.deepEqual(run('listMedia'),before)
})

test('静态照片仍校正旋转方向、去除 EXIF 且不放大',async t=>{
  const {run,root}=fixture(t)
  const jpeg=await sharp({create:{width:16,height:8,channels:3,background:'#f0d2b0'}})
    .withMetadata({orientation:6}).jpeg().toBuffer()
  const src=run('importImage',{data:jpeg.toString('base64')})
  const meta=await sharp(join(root,src)).metadata()
  assert.equal(meta.width,8)
  assert.equal(meta.height,16)
  assert.equal(meta.exif,undefined)
  assert.equal(meta.orientation,undefined)
})
