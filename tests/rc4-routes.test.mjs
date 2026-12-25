import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {normalizeLink, restoreLegacyLinks} from '../engine/link.mjs'

// Run the exact native resolver, without starting the GUI or reading user data.
test('本地预览打开无尾斜杠的文章、归档和关于页，保留锚点、参数与文件链接', {skip: process.platform !== 'darwin'}, t=>{
  const dir=mkdtempSync(join(tmpdir(),'astrodesk-routes-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const legacy = restoreLegacyLinks('<a href="https:///posts/spring-day?q=1#section">春</a>')
  const cases = new Map([
    ['index.html',['/']],
    ['archive/index.html',['/archive','/archive/?tag=spring','/archive?q=1#search']],
    ['about/index.html',['/about','/about/','/about/index.html']],
    ['posts/spring-day/index.html',[legacy.match(/href="([^"]+)"/)[1],normalizeLink('/posts/spring-day'),'/posts/spring-day/','/posts/spring-day/index.html']],
    ['posts/other.html',['/posts/other.html']],
    ['media/image.webp',['/media/image.webp?v=2']],
    ['rss.xml',['/rss.xml']]
  ])
  for(const file of cases.keys()){
    const full=join(dir,'preview',file)
    mkdirSync(dirname(full),{recursive:true})
    writeFileSync(full,file)
  }
  const source=readFileSync(join(import.meta.dirname,'../mac/Main.swift'),'utf8')
  const loader=source.match(/private struct LocalFile \{[\s\S]*?\n\}/)?.[0]
  assert.ok(loader)
  const probe=`import Foundation
import UniformTypeIdentifiers
${loader}
let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
for path in CommandLine.arguments.dropFirst() {
    let url = URL(string: "astrodesk://preview" + path)!
    let local = try LocalFile(url: url, resources: root, root: root)
    let (response, bytes) = try local.load()
    precondition(response.url == url)
    print(String(decoding: bytes, as: UTF8.self))
}`
  const paths=[...cases.values()].flat()
  const cache=resolve(process.env.CLANG_MODULE_CACHE_PATH||join(dir,'modules'))
  const result=spawnSync('swift',['-module-cache-path',cache,'-',...paths],{cwd:dir,input:probe,encoding:'utf8',timeout:120000})
  assert.equal(result.status,0,result.stderr)
  assert.deepEqual(result.stdout.trim().split('\n'),[...cases].flatMap(([file,urls])=>urls.map(()=>file)))
})
