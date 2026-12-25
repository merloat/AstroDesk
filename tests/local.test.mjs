// Run with bin/node --test tests/local.test.mjs. Only disposable local data is used.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { tmpdir } from 'node:os'

const app = join(import.meta.dirname, '..')
const text = path => readFileSync(path, 'utf8')
const json = path => JSON.parse(text(path))
const note = { id:'local-1', slug:'first-note', title:'初稿', status:'draft', html:'<p>第一段</p>' }

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'astrodesk-local-'))
  t.after(() => rmSync(dir, {recursive:true, force:true}))
  const root = join(dir, '本地 资料库')
  function run(action, payload={}) {
    const result = spawnSync(process.execPath, [join(app,'engine/run.mjs')], {
      input:JSON.stringify({root,action,payload}), encoding:'utf8', timeout:135000,
      env:{...process.env, ASTRO_TELEMETRY_DISABLED:'1', DO_NOT_TRACK:'1'}
    })
    assert.equal(result.status, 0, String(result.error || result.stderr))
    const reply = JSON.parse(result.stdout)
    if (!reply.ok) throw new Error(reply.error)
    return reply.data
  }
  return {dir,root,run}
}

test('文章保存、冲突保护、历史记录与回收站恢复', t => {
  const {run} = fixture(t)
  const {id} = note
  const current = () => run('load').posts.find(p => p.id===id)
  const {rev} = run('savePost',{post:note})
  assert.equal(current().title, '初稿')
  const changed = {...note,title:'修订稿',status:'ready'}
  run('savePost',{post:changed,manual:true,rev})
  assert.equal(run('history',{id})[0].title, '初稿')
  assert.throws(() => run('savePost',{post:note,rev}), /另一个窗口|更新/)
  assert.throws(() => run('savePost',{post:{...note,id:'local-2'}}), /网址相同/)
  assert.equal(current().title, '修订稿')
  run('status',{id})
  assert.equal(current().status, 'trash')
  run('status',{id})
  assert.equal(current().status, 'draft')
  assert.equal(current().title, '修订稿')
})

test('净化富文本，预览与公开导出隔离，Markdown 附带所用图片', t => {
  const {run,dir,root} = fixture(t)
  const initial = run('load')
  const cover = run('importImage',{path:join(app,'ui/art/icon.png')})
  const image = '/media/scene1.webp'
  const assets = [basename(cover),basename(image)].sort()
  run('saveSite',{site:{...initial.site,url:'blog.example.org',theme:'orbit'}})
  run('saveConnections',{connections:{gh:{repo:'private-repo-123'}}})
  run('savePost',{post:{...note,title:'未公开的草稿',cover:'/media/scene2.webp'}})
  assert.throws(() => run('export',{dir}), /可发布/)
  const html = '<h2>小标题</h2><p onclick="event()">正文<strong>重点</strong></p>' +
    '<script>badScript()</script><a href="javascript:void(0)">链接</a>' +
    '<img src="https://example.org/remote.png"><img src="'+image+'" alt="封面" onerror="bad()">'
  const post = {...note,id:'local-2',slug:'public-note',title:'公开文章',status:'ready',cover,html}
  const saved = run('savePost',{post}).posts.find(p => p.id===post.id)
  assert.doesNotMatch(saved.html, /script|onclick|onerror|remote\.png/i)
  assert.match(saved.html, /<strong>重点<\/strong>/)
  assert.equal(run('preview',{focus:note.id}).path, '/posts/first-note/')
  assert.match(text(join(root,'preview/posts/first-note/index.html')), /未公开的草稿/)
  assert.equal(run('preview',{production:true}).count,1)
  assert.doesNotMatch(text(join(root,'preview/index.html')), /未公开的草稿/)
  assert.deepEqual(readdirSync(join(root,'preview/posts')), [post.slug])
  const md = run('markdown',{id:post.id,dir})
  assert.match(text(md), /## 小标题/)
  assert.match(text(md), /\*\*重点\*\*/)
  assert.ok(text(md).includes(`![封面](.${image})`))
  assert.deepEqual(readdirSync(join(dirname(md),'media')).sort(), assets)
  const out = run('export',{dir})
  const data = json(join(out,'astro/src/data.json'))
  assert.deepEqual(data.posts.map(p=>p.id), [post.id])
  assert.deepEqual(readdirSync(join(out,'dist/posts')), [post.slug])
  for (const path of ['astro/public/media','dist/media']) {
    assert.deepEqual(readdirSync(join(out,path)).sort(), assets)
  }
  const hidden = ['未公开的草稿','private-repo-123',...initial.posts.map(p=>p.title)]
  for (const file of readdirSync(out,{recursive:true}).filter(f=>/\.(html|xml|json)$/.test(f))) {
    const content = text(join(out,file))
    assert.ok(!hidden.some(value=>content.includes(value)), file)
  }
  assert.match(text(join(out,'dist/posts/public-note/index.html')), /<strong>重点<\/strong>/)
  for (const file of ['rss.xml','sitemap.xml']) {
    assert.ok(text(join(out,'dist',file)).includes('https://blog.example.org/posts/public-note/'))
  }
})

test('跨资料库恢复备份，保留恢复前副本且不带连接配置', t => {
  const a = fixture(t), b = fixture(t)
  const cover = a.run('importImage',{path:join(app,'ui/art/icon.png')})
  a.run('saveConnections',{connections:{gh:{repo:'private-repo-123'}}})
  a.run('saveSite',{site:{title:'备份网站'}})
  const original = a.run('savePost',{post:{...note,cover}})
  const file = a.run('backup',{dir:a.dir})
  assert.doesNotMatch(text(file), /private-repo-123/)
  b.run('saveSite',{site:{title:'恢复前的网站'}})
  const {db,safety} = b.run('restore',{path:file})
  assert.equal(json(safety).site.title, '恢复前的网站')
  assert.equal(db.site.title, '备份网站')
  assert.deepEqual(b.run('load').posts, original.posts)
  assert.equal(db.connections.gh.repo, '')
  assert.deepEqual(readFileSync(join(a.root,cover)), readFileSync(join(b.root,cover)))
})
