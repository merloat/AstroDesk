// Runs in a disposable workspace. This invokes Astro directly through the local bridge engine.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import test from 'node:test'

const app=join(import.meta.dirname,'..')
const read=(...p)=>readFileSync(join(...p),'utf8')
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'astrodesk-adapt-'))
  const root=join(dir,'未公开 测试')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const run=(action,payload={})=>{
    const result=spawnSync(process.execPath,[join(app,'engine/run.mjs')],{
      input:JSON.stringify({root,action,payload}),encoding:'utf8',timeout:135000,
      env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1'}
    })
    assert.equal(result.status,0,result.stderr)
    const reply=JSON.parse(result.stdout)
    assert.ok(reply.ok,reply.error)
    return reply.data
  }
  const initial=run('load')
  run('savePost',{post:{id:'adapted-01',status:'ready',slug:'first-post',title:'第一篇文章',html:'<p>段落</p><img src="/media/scene2.webp" alt="小木屋">',tags:['公开标签'],date:'2024-06-14',category:'摄影',cover:'/media/scene1.webp',coverAlt:'湖面上的帆船'}})
  run('savePost',{post:{id:'adapted-02',status:'ready',slug:'no-hero',title:'没有封面',html:'<p>这篇文章没有封面。</p>',date:'2023-06-11'}})
  run('savePost',{post:{id:'adapted-03',status:'draft',slug:'secret',title:'不应出现的草稿',html:'<p>未公开测试</p>'}})
  return {run,dir,root,initial}
}

for(const theme of ['astropaper','blog','fuwari','astronano','wheat','bamboo']){
  test('主题适配 '+theme+' · 临时试用、正式构建、许可及草稿隔离',t=>{
    const {run,dir,root,initial}=fixture(t)
    const style={theme,showTags:false,showDate:false,font:'serif',accent:'#866231'}
    run('preview',{style,production:true})
    const page=read(root,'preview/index.html')
    assert.ok(page.includes('class="'+theme+'"'))
    assert.match(page,/data-font="serif"/)
    assert.match(page,/#866231/)
    assert.doesNotMatch(page,/<time\b|不应出现的草稿/)
    assert.doesNotMatch(read(root,'preview/posts/first-post/index.html'),/<time\b|公开标签/)
    assert.deepEqual(run('load').site, initial.site, '试用不得更改当前配置')
    run('saveSite',{site:{...initial.site,theme,url:'https://blog.example.org'}})
    const output=run('export',{dir})
    const home=read(output,'dist/index.html')
    assert.ok(home.includes('class="'+theme+'"'))
    assert.match(home, /<time\b/)
    assert.match(home,/没有封面/)
    if(theme==='wheat'||theme==='bamboo'){
      assert.ok(home.includes('/'+theme+'-banner.svg'))
      const banner=read(output,'dist',theme+'-banner.svg')
      assert.match(banner,/<svg/)
      assert.doesNotMatch(banner,/<script\b|\bhref="https?:/)
    }else if(theme==='astronano'){
      assert.match(home,/class="nano-arrow"/)
    }else if(theme==='fuwari'){
      assert.match(home,/class="fu-profile"/)
      assert.match(home,/alt="湖面上的帆船"/)
    }else if(theme==='blog'){
      assert.match(home, /class="blog-home"/)
      assert.match(home,/alt="湖面上的帆船"/)
    }else{
      assert.match(home, /class="paper-hero"/)
      assert.match(home, /id="color-mode"/)
    }
    assert.deepEqual(readdirSync(join(output,'dist/posts')).sort(),['first-post','no-hero'])
    const post=read(output,'dist/posts/first-post/index.html')
    assert.match(post,/alt="湖面上的帆船"/)
    assert.match(post,/alt="小木屋"/)
    assert.match(post,/og:image:alt/)
    assert.match(post,/公开标签/)
    assert.match(read(output,'dist/archive/index.html'),/id="search"/)
    assert.match(read(output,'dist/about/index.html'),/关于作者/)
    assert.match(read(output,'dist/sitemap.xml'),/\/posts\/first-post\//)
    for(const file of ['astro-MIT.txt','astropaper-MIT.txt','fuwari-MIT.txt','astronano-MIT.txt']){
      const source=read(app,'site/public/licenses',file)
      assert.match(source,/Permission is hereby granted/)
      assert.equal(read(output,'astro/public/licenses',file),source)
      assert.equal(read(output,'dist/licenses',file),source)
    }
  })
}
