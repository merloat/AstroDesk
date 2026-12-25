import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {seed,postInfo} from '../engine/data.mjs'
import {inspect} from '../engine/studio.mjs'

const app=join(import.meta.dirname,'..')
const origin='https://blog.example.test'
const article={id:'blue-sky',slug:'blue-sky',title:'蓝天',status:'ready'}
const links=paths=>paths.map(path=>'<a href="'+path+'">查看</a>').join('')
const hints=audit=>audit.notes.filter(row=>row.issue.includes('链接'))

test('站内路径检查兼容目录、参数、锚点和同域名链接，不猜测其他域名或端口的内容',()=>{
 const db=seed()
 db.site.url=origin+'/'
 const good=['/','/index.html','/about','/about/','/archive/?tag=夜景#search','/archive/index.html',
  '/posts/blue-sky','/posts/blue-sky/','/posts/%62lue-sky/index.html#top',
  'http://blog.example.test/about/index.html',origin+'/archive',
  'https://other.example.test/not-here/',origin+':444/also-not-here/','mailto:hello@example.test']
 const bad=['/archivee/',origin+'/missing/?foo=1#bar',origin+'/posts/hidden/index.html','/posts/blue-sky/missing.html']
 db.posts=[postInfo({...article,html:links([...good,...bad])}),postInfo({title:'未发布',slug:'hidden',status:'draft'})]
 const audit=inspect(db,app)
 assert.equal(audit.blocked,false)
 assert.equal(audit.links,good.length+bad.length)
 const warnings=hints(audit)
 assert.deepEqual(warnings.map(row=>row.detail.split(' ')[0]),['/archivee/','/missing/','/posts/hidden/index.html','/posts/blue-sky/missing.html'])
 assert.ok(warnings.every(row=>row.level==='hint'&&row.id===article.id))
 assert.equal(warnings.filter(row=>row.issue==='站内文章链接可能失效').length,2)
})

test('已输出的链接与实际 Astro 导出目录一致，普通图片链接不使私人素材公开',t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'astrodesk-rc5-links-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const root=join(dir,'main')
 function run(action,payload={}){
  const result=spawnSync(process.execPath,[join(app,'engine/run.mjs')],{
   input:JSON.stringify({action,payload,root}),encoding:'utf8',timeout:135000,
   env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1'}
  })
  assert.equal(result.status,0,String(result.error||result.stderr))
  const reply=JSON.parse(result.stdout)
  assert.equal(reply.ok,true,reply.error)
  return reply.data
 }
 const {site}=run('load')
 run('saveSite',{site:{...site,url:origin,avatar:'/media/scene2.webp'}})
 run('savePost',{post:{...article,id:'draft-one',slug:'secret',html:'<p>草稿</p>',status:'draft',cover:'/media/scene1.webp'}})
 const privatePath='/media/scene1.webp',absent='/media/'+'f'.repeat(28)+'.webp'
 const valid=['/archive/index.html','/about/index.html','/posts/blue-sky/index.html','/404.html','/rss.xml','/sitemap.xml',
  '/robots.txt','/wheat-banner.svg','/licenses/fuwari-MIT.txt','/media/scene2.webp','/media/scene3.webp']
 const all=[...valid,origin+'/media/scene3.webp?v=2#img',privatePath,origin+absent,'/archivee/']
 run('savePost',{post:{...article,cover:'/media/scene3.webp',html:links(all)}})
 const audit=run('preflight')
 assert.equal(audit.blocked,false)
 assert.equal(audit.assets,2)
 assert.equal(audit.links,all.length)
 const warnings=hints(audit)
 assert.deepEqual(warnings.map(row=>row.issue),['链接指向未发布的图片','站内图片链接可能失效','站内链接可能失效'])
 assert.ok(warnings[0].detail.includes(privatePath)&&warnings[1].detail.includes(absent))
 const dist=join(run('export',{dir}),'dist')
 for(const path of valid)assert.equal(fs.statSync(join(dist,path)).isFile(),true,path)
 assert.deepEqual(fs.readdirSync(join(dist,'media')).sort(),['scene2.webp','scene3.webp'])
 for(const path of [privatePath,absent,'/archivee/'])assert.ok(!fs.existsSync(join(dist,path)))
})
