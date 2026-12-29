// AstroDesk publishing adapters. Each action is independent. Never forward raw
// HTTP bodies, external command output or credentials to the web view.
import { createHash, randomUUID } from 'node:crypto'
import { spawn, execFile } from 'node:child_process'
import { readdir, readFile, lstat, mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { join, extname, isAbsolute } from 'node:path'
import { domainToASCII } from 'node:url'
import { isIP } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'

const MiB = 1024 * 1024
const clean = v => typeof v === 'string' ? v.trim() : ''
function check(ok, message) { if (!ok) throw new Error(message) }
const validLabel = value => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(value)
const validDomain = value => value.length <= 253 && value.includes('.') && value.split('.').every(validLabel) && !isIP(value)
const cfID = id => /^[0-9a-f]{32}$/i.test(id)
const isSHA = id => /^[a-f0-9]{40}$/.test(id)
const sourceRoot = new Set(['package.json', 'package-lock.json', 'astro.config.mjs', 'tsconfig.json', 'README.md'])
const hidden = name => name.startsWith('.') || name === 'node_modules' || name === 'dist'
// In a static build, "dist" below the root is ordinary route content.
const hiddenAsset=(name,index)=>hidden(name)&&(index===0||name!=='dist')
const isSource = path => sourceRoot.has(path) ||
  (/^(src|public)\//.test(path) && !path.split('/').some(hidden) && !/\.(pem|p12|pfx|key|crt|cer|env|db|sqlite|log|bak)$/i.test(path))
const safePath = path => path.split('/').every(part => part && part !== '.' && part !== '..') && !/[\x00-\x1f\x7f\\]/.test(path)
async function filesFrom(dir, source = false, channel='网站') {
  check(dir && isAbsolute(dir) && dir !== '/' && (await lstat(dir)).isDirectory(), '本地目录无效，请重新生成站点。')
  const files = new Map()
  async function visit(prefix) {
    const entries = await readdir(join(dir, prefix), {withFileTypes:true})
    for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name))) {
      const name = prefix + entry.name
      if (source?hidden(entry.name):hiddenAsset(entry.name,prefix?1:0)) continue
      if (source && !prefix && !sourceRoot.has(name) && name !== 'src' && name !== 'public') continue
      check(safePath(name) && (entry.isFile() || entry.isDirectory()), '发现链接、特殊文件或不支持的路径，请重新生成站点。')
      if (entry.isDirectory()) { await visit(name + '/'); continue }
      check(!source || isSource(name), '发现不应发布的源码文件，请重新生成站点。')
      const path = join(dir, name)
      const {size} = await lstat(path)
      check(size <= 25*MiB, channel+' 的文件 '+name+'（'+(size/MiB).toFixed(2)+' MiB，'+size+' 字节）超过 25 MiB 单文件上限。'+
        (/\.(png|jpe?g|webp|gif|avif|mp4)$/i.test(name)?'请压缩该素材后重试。':'请拆分过长的文章或减少同一页内容。'))
      files.set(name, {path, size})
    }
  }
  await visit('')
  check(source ? files.has('package.json') && files.has('src/data.json') : files.has('index.html'), '未找到完整站点，请先重新构建。')
  return files
}
// Compare the final transport manifest, not just the build directory, with
// the reviewed library snapshot. No credentials or UI-supplied paths here.
function checkArticles(ctx,files,manifest,prefix=''){
  if(!ctx.expectedArticles)return
  const expected=new Set()
  for(const {slug,title} of ctx.expectedArticles){
    check(validSlug(slug)&&!expected.has(slug),'文章网址重复或无效，请核对发布清单。')
    expected.add(slug)
    const path='posts/'+slug+'/index.html'
    check(files.get(path)?.size>0&&Object.hasOwn(manifest,prefix+path),
      '正文页缺失或为空「'+(title||slug)+'」 /posts/'+slug+'/，已停止上传。请重新生成网站。')
  }
  for(const name of Object.keys(manifest)){
    const slug=pageSlug(name.slice(prefix.length))
    check(!slug||expected.has(slug),'生成了未列入发布清单的文章 /posts/'+slug+'/，已停止上传。')
  }
}

function apiClient(ctx, github = false) {
  const secret = clean(ctx.secret)
  check(secret && !/[^\x21-\x7e]/.test(secret), '请先填写有效的访问令牌。')
  const base = github ? 'https://api.github.com' : 'https://api.cloudflare.com/client/v4'
  const service = github ? 'GitHub' : 'Cloudflare'
  const fetch = ctx.fetch || globalThis.fetch
  return async function request(path, method='GET', value, auth=secret) {
    const headers = {
      'User-Agent':'AstroDesk-Mac/1.0', Authorization:'Bearer ' + auth,
      Accept: github ? 'application/vnd.github+json' : 'application/json'
    }
    let body
    if (value instanceof FormData) body = value
    else if (value !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(value)
    }
    let res, data
    try {
      res = await fetch(base + path, {method, headers, body, redirect:'error', signal: AbortSignal.timeout(90000)})
      data = await res.json()
    } catch {
      throw new Error(service + ' 连接中断或返回异常，请检查网络。' + (method === 'GET' ? '' : '重试前请先检查远端是否已完成。'))
    }
    if (!res.ok || (!github && data?.success !== true)) {
      const advice = {
        400:'请核对名称、参数和当前项目设置。',
        401:'请确认令牌有效。',
        403:'请核对令牌权限、资源范围或调用额度。',
        404:'目标不存在或令牌无权访问，请核对账号与名称。',
        409:'目标状态已更改，请检查远端后再试。',
        413:'上传内容过大，请压缩图片后再试。',
        422:'名称已占用、目标分支受保护或配置有误，请检查后再试。',
        429:'已达到请求上限，请稍后再试。'
      }
      const code = data?.errors?.[0]?.code
      const error = new Error(service + ' 请求失败（' + res.status + (Number.isInteger(code) ? ' / ' + code : '') + '）。' +
        (advice[res.status] || '请稍后重试，并先检查当前远端状态。'))
      error.status = res.status
      error.emptyRepo = github && res.status === 409 && /^(?:git )?repository is empty\.?$/i.test(clean(data?.message))
      throw error
    }
    return github ? data : data.result
  }
}

// GitHub uses a managed-file manifest. Refuse incoming changes to managed
// files. Keep every unrelated file and always advance refs without force.
const marker = '.astrodesk.json'
const validSiteId = id => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
const manifestText = (files,siteId) => JSON.stringify({format:'AstroDesk/2', siteId, files}) + '\n'
function blobID(buffer) {
  return createHash('sha1').update('blob ' + buffer.length + '\0').update(buffer).digest('hex')
}
const validRepo = name => /^[\w.-]{1,100}$/.test(name) && name !== '.' && name !== '..' && !name.endsWith('.git')
async function githubList(api, login) {
  // Query only metadata for the most recently updated repositories. Do not
  // pass through clone URLs, descriptions, other user details or API fields.
  const rows = await api('/user/repos?sort=updated&direction=desc&per_page=100')
  check(Array.isArray(rows),'无法读取 GitHub 仓库列表，请核对令牌。')
  const repos = []
  for (const row of rows.slice(0,100)) {
    const owner = clean(row?.owner?.login), repo = clean(row?.name)
    if (!validLabel(owner) || !validRepo(repo) || row.archived || row.disabled) continue
    if (owner.toLowerCase() !== login.toLowerCase() && row.permissions?.push !== true) continue
    repos.push({owner,repo,branch:clean(row.default_branch) || 'main',private:row.private === true})
  }
  const message = repos.length ?
    '已连接 GitHub 账号 ' + login + '。找到 ' + repos.length + ' 个候选仓库，请选空仓库或由星笺管理的仓库。' :
    '已连接 GitHub 账号 ' + login + '。暂无候选仓库，请新建私有仓库或检查令牌的仓库范围。'
  return {login,repos,message}
}
async function githubBranches(api,base) {
  let branches
  try { branches = await api(base + '/branches?per_page=1') }
  catch(error) {
    if (!error.emptyRepo) throw error
    branches = []
  }
  check(Array.isArray(branches), '无法确认仓库是否为空。')
  return branches
}
async function githubSnapshot(api,base,branch,info,siteId,allowInit,expectedHead) {
  const branches = await githubBranches(api,base)
  if (typeof expectedHead==='string') check(!!branches.length===!!expectedHead,'仓库已改变，请重新核对同步范围。')
  if (!branches.length) {
    check(allowInit, '目标仓库已为空，无法继续认领或撤下文章。请核对仓库和分支。')
    const defaultBranch = clean(info.default_branch) || 'main'
    check(branch === defaultBranch && (info.size == null || info.size === 0), '空仓库首次同步请使用默认分支 ' + defaultBranch + '，并检查仓库为空。')
    // GitHub cannot create refs directly in an empty repo. PUT the marker
    // once and use that first commit as the parent to avoid ref propagation lag.
    const initial = Buffer.from(manifestText({},siteId))
    const {commit,content} = await api(base + '/contents/' + marker, 'PUT',
      {message:'Initialize AstroDesk',content:initial.toString('base64')})
    check(!commit?.parents?.length, '仓库在同步期间已有其他提交。为保护已有内容，未上传站点，请先核对仓库。')
    if (Array.isArray(commit?.parents) && isSHA(commit.sha) && isSHA(commit.tree?.sha) &&
        content?.path === marker && content.sha === blobID(initial)) {
      return {head:commit.sha,baseTree:commit.tree.sha,previous:new Map(),managed:{format:'AstroDesk/2',siteId,files:{}}}
    }
  }
  // Some installations do not return full commit metadata. Retry reads only
  // for a brand-new ref that is not visible yet. Never retry a write here.
  const read = async path => {
    for (let attempt=0;;attempt++) {
      try { return await api(base + path) } catch(error) {
        if (branches.length || attempt >= 3 || !(error.status === 404 || error.emptyRepo)) throw error
        await delay(250 * 2**attempt)
      }
    }
  }
  const head = (await read('/git/ref/heads/' + branch))?.object?.sha
  check(isSHA(head), '无法确认当前分支版本。')
  if (expectedHead) check(expectedHead===head,'远端分支版本已改变，请重新核对同步范围。')
  const baseTree = (await read('/git/commits/' + head))?.tree?.sha
  check(isSHA(baseTree), '无法确认仓库目录版本。')
  const listing = await read('/git/trees/' + baseTree + '?recursive=1')
  check(!listing.truncated && Array.isArray(listing.tree), '仓库过大，无法安全比对。请使用独立的小型博客仓库。')
  const previous = new Map(listing.tree.map(item => [item.path,item]))
  const mark = previous.get(marker)
  check(mark?.mode === '100644' && isSHA(mark.sha) && mark.size < 4*MiB,
    '该分支已有其他内容或没有星笺标记。为保护原文件，请新建一个空仓库。')
  const raw = await read('/git/blobs/' + mark.sha)
  let managed
  try {
    const bytes=Buffer.from(raw.content,'base64')
    if(blobID(bytes)===mark.sha)managed=JSON.parse(bytes.toString())
  } catch {}
  const legacy = managed?.format === 'AstroDesk/1' && !Object.hasOwn(managed, 'siteId')
  check((legacy || (managed?.format === 'AstroDesk/2' && validSiteId(managed.siteId))) &&
    managed.files && typeof managed.files === 'object' && !Array.isArray(managed.files),
    '仓库标记与星笺不匹配，已停止同步。')
  check(legacy || managed.siteId === siteId,
    '该 GitHub 分支已绑定其他星笺站点，已停止同步。请切换到原站点或为当前站点选择独立的空仓库。')
  check(Object.keys(managed.files).length || previous.size === 1,
    '初始化标记以外已出现其他文件。请先核对仓库，星笺已停止同步。')
  return {head,baseTree,previous,managed,legacy}
}
// Reconstruct only addresses from files bound to this site and this exact Git
// tree. Never read an arbitrary path supplied by the UI or the remote JSON.
async function githubAddresses(api,base,{managed,previous}) {
  if(!Object.keys(managed.files).length)return []
  const invalid='无法核实 GitHub 托管的文章清单，已暂停同步。请核对仓库和远端文件。'
  async function read(name){
    const file=previous.get(name),id=managed.files[name]
    check(isSHA(id)&&file?.sha===id&&file.mode==='100644'&&file.size<=25*MiB,invalid)
    const data=await api(base+'/git/blobs/'+id)
    let value
    try {
      const buf=Buffer.from(data.content,'base64')
      if(buf.length===file.size&&blobID(buf)===id)value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf))
    }catch{}
    check(value,invalid)
    return value
  }
  const manifest=await read('src/data.json'),slugs=new Set()
  function append(posts){
    check(Array.isArray(posts),invalid)
    for(const post of posts){
      const slug=typeof post==='string'?post:post?.slug
      check(validSlug(slug)&&!slugs.has(slug),invalid)
      slugs.add(slug)
    }
  }
  append(manifest.posts)
  if(Object.hasOwn(manifest,'parts')){
    check(Array.isArray(manifest.parts)&&!manifest.posts.length&&manifest.parts.length>0&&
      manifest.parts.length<=Object.keys(managed.files).length,invalid)
    for(const [i,name] of manifest.parts.entries()){
      check(name==='part-'+String(i+1).padStart(5,'0')+'.json',invalid)
      append(await read('src/articles/'+name))
    }
  }
  return [...slugs]
}
async function github(action, p, ctx) {
  const api = apiClient(ctx, true)
  const login = clean((await api('/user')).login)
  check(validLabel(login), '请检查 GitHub 账号或令牌。')
  if (action === 'ghList') return githubList(api,login)
  const owner = clean(p.owner) || login
  const repo = clean(p.repo)
  check(validLabel(owner), '请检查 GitHub 用户名或组织名。')
  if (action === 'ghTest' && !repo) return {message:'已连接 GitHub，登录为 ' + login + '。',owner:login,login}
  check(validRepo(repo), '请只填仓库名称，例如 my-blog，不含网址和 .git。')
  const full = owner + '/' + repo
  const url = 'https://github.com/' + full
  if (action === 'ghCreate') {
    check(owner.toLowerCase() === login.toLowerCase(), '仅可在当前登录的个人账号下新建私有仓库。')
    const result = await api('/user/repos', 'POST', {name:repo, private:true, auto_init:false})
    check(result.private && result.full_name?.toLowerCase() === full.toLowerCase(), '仓库返回信息不符，请先在 GitHub 查看实际状态。')
    return {message:'已创建空的私有仓库 ' + full + '，尚未推送源码。',url,owner:login,branch:result.default_branch || 'main'}
  }
  const base = '/repos/' + full
  const info = await api(base)
  check(info.full_name?.toLowerCase() === full.toLowerCase(), '目标仓库与填写信息不符。')
  const branch = clean(p.branch) || info.default_branch || 'main'
  const vis = info.private ? '私有' : '公开'
  if (action === 'ghTest') {
    return {owner,login,branch:info.default_branch,private:!!info.private,url,
      message:'已连接 ' + full + '（' + vis + '），默认分支 ' + info.default_branch + '。' +
        (info.permissions?.push === false ? '当前账号没有推送权限。' : '同步时会复核分支和星笺标记。')}
  }
  check(/^[a-zA-Z0-9_][a-zA-Z0-9_.\/-]{0,159}$/.test(branch) && !branch.includes('..') &&
    !branch.split('/').some(s=>!s || s.startsWith('.') || s.endsWith('.') || s.endsWith('.lock')), '请检查分支名称。')
  check(!info.archived && !info.disabled && info.permissions?.push !== false, '仓库已只读或缺少写入权限，请核对仓库状态和令牌范围。')
  check(!info.hash_algorithm || info.hash_algorithm === 'sha1','暂不支持预览版 SHA-256 仓库，请使用 GitHub 默认格式的新仓库。')
  const {siteId,expectedGitHub} = ctx
  check(validSiteId(siteId),'缺少当前站点标识，已停止同步。请重新打开站点。')
  const target = {owner,repo,full,branch}
  if(action==='ghReview'||action==='ghVerify'){
    const branches=await githubBranches(api,base)
    if(!branches.length)check(branch===(info.default_branch||'main')&&(!info.size),'空仓库首次同步请使用默认分支，并检查仓库为空。')
    const head=branches.length?(await api(base+'/git/ref/heads/'+branch))?.object?.sha:''
    check(!branches.length||isSHA(head),'无法确认当前分支版本。')
    const infoAtHead={...target,head,private:info.private===true}
    const prior=ctx.githubRecord?.(target)
    if(action==='ghVerify')check(prior?.pending,'此仓库和分支没有待核验的同步。')
    if(prior?.pending&&action!=='ghVerify')throw Error('上次同步结果待确认，请先点「重新核验」。')
    if(!head&&prior?.commit)throw Error('上次同步的分支已不可用，请在 GitHub 核对，未创建分支。')
    if(head&&head!==prior?.commit){
      const snapshot=await githubSnapshot(api,base,branch,info,siteId,false,head)
      const remoteSlugs=await githubAddresses(api,base,snapshot)
      check((await api(base+'/git/ref/heads/'+branch))?.object?.sha===head,
        '核对时远端分支已改变，请重新查看同步范围。')
      return {...infoAtHead,remoteSlugs}
    }
    return infoAtHead
  }
  if (expectedGitHub != null) {
    if(typeof expectedGitHub.private==='boolean')check(expectedGitHub.private===(info.private===true),'仓库公开范围已改变，请重新核对。')
    check(clean(expectedGitHub.full).toLowerCase() === full.toLowerCase() && expectedGitHub.branch === branch,
      '当前仓库或分支与上次发布不一致，已停止撤下。请核对 GitHub 目标。')
  }
  if (p.claim != null) check(p.confirmed === true && p.claim.full === full &&
    p.claim.branch === branch && p.claim.siteId === siteId && isSHA(p.claim.head),
    '认领目标已变更，请重新核对仓库、分支和站点。')
  const files = await filesFrom(ctx.site, true, 'GitHub')
  const {head,baseTree,previous,managed,legacy} = await githubSnapshot(api,base,branch,info,siteId,
    (expectedGitHub == null || expectedGitHub.allowInit===true) && p.claim == null, expectedGitHub?.head)
  if (p.claim != null) check(legacy && p.claim.head === head,'远端版本已变更，请重新核对后再认领。')
  const edits = []
  for (const [name,id] of Object.entries(managed.files)) {
    check(isSource(name) && safePath(name) && isSHA(id) && previous.get(name)?.sha === id && previous.get(name)?.mode === '100644',
      '星笺管理的文件在 GitHub 上被修改过。为保护远端修改，已停止同步。')
    if (!files.has(name)) edits.push({path:name,mode:'100644',type:'blob',sha:null})
  }
  const next = Object.create(null)
  for (const [name,file] of files) {
    check(!previous.has(name) || Object.hasOwn(managed.files,name), '仓库有同名的非星笺文件，已停止同步。')
    const parts = name.split('/')
    while (parts.length>1) {
      parts.pop()
      const ancestor = previous.get(parts.join('/'))
      check(!ancestor || ancestor.type === 'tree', '远端目录与本地站点冲突，已停止同步。')
    }
    next[name] = blobID(await readFile(file.path))
  }
  // Upgrade the old manifest in the same commit as the approved sync. The first
  // pass is read-only. Re-read the remote head and recompute the full diff on
  // confirmation, even if only the marker needs updating.
  if (legacy) {
    const removed = edits.length
    const updated = Object.keys(next).filter(name=>next[name] !== managed.files[name]).length
    if (p.claim == null) {
      const claim = {head,full,branch,siteId,removed,updated}
      return {...target,claimRequired:true,claim,url:url + '/tree/' + head,
        message:'旧版仓库尚未绑定站点。请确认 ' + full + ' · ' + branch + '（' + vis + '，版本 ' + head.slice(0,7) +
          '）属于当前博客。\n认领后会将本分支绑定到当前站点，同时新增或更新 ' + updated + ' 个文件、移除 ' +
          removed + ' 个旧版受管文件。其他站点将无法同步到此分支。若不确定，请取消并先在 GitHub 核对。'}
    }
    check(p.claim.removed === removed && p.claim.updated === updated,'同步清单已变化，请重新确认认领范围。')
  }
  for (const [name,file] of files) {
    if (next[name] === managed.files[name]) continue
    const content = (await readFile(file.path)).toString('base64')
    const {sha} = await api(base + '/git/blobs','POST',{encoding:'base64',content})
    check(sha === next[name], '上传期间有文件变化，已停止提交。')
    edits.push({path:name,mode:'100644',type:'blob',sha})
  }
  if (!edits.length && !legacy) return {...target,message:'GitHub 已是最新版本。',url,sha:head}
  edits.push({path:marker,mode:'100644',type:'blob',content:manifestText(next,siteId)})
  const tree = (await api(base + '/git/trees','POST',{tree:edits,base_tree:baseTree})).sha
  check(isSHA(tree),'GitHub 未确认站点目录版本。')
  const {sha} = await api(base + '/git/commits','POST',{message:'Sync AstroDesk journal',tree,parents:[head]})
  check(isSHA(sha),'GitHub 未确认提交版本。')
  if(typeof expectedGitHub?.head==='string'){
    const latest=await api(base)
    check(latest?.full_name?.toLowerCase()===full.toLowerCase() && (expectedGitHub.private==null||(latest.private===true)===expectedGitHub.private) &&
      (clean(p.branch)||latest.default_branch||'main')===branch &&
      (await api(base+'/git/ref/heads/'+branch))?.object?.sha===head,
      '仓库、公开范围或分支版本已改变。未更新分支，请重新核对。')
  }
  ctx.submitted?.({...target,sha,url:url+'/commit/'+sha,pending:true})
  const result = await api(base + '/git/refs/heads/' + branch, 'PATCH', {sha,force:false})
  check(result?.object?.sha === sha,'GitHub 未确认分支更新，请检查仓库。')
  return {...target,message:'已同步到' + vis + '仓库 ' + full + ' · ' + branch + '，版本 ' + sha.slice(0,7) + '。',url:url + '/commit/' + sha,sha}
}

// Cloudflare Pages direct upload follows the asset protocol used by Wrangler.
// Reference: workers-sdk/packages/wrangler/src/pages/upload.ts
const contentType = {
  html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',
  mjs:'text/javascript; charset=utf-8',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',
  gif:'image/gif',webp:'image/webp',avif:'image/avif',svg:'image/svg+xml',ico:'image/x-icon',
  xml:'application/xml; charset=utf-8',txt:'text/plain; charset=utf-8',json:'application/json',
  woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf',pdf:'application/pdf',
  mp4:'video/mp4',webm:'video/webm',mp3:'audio/mpeg',webmanifest:'application/manifest+json'
}
async function deploy(api, base, project, ctx) {
  check(!project.source?.type, '这个项目已连接 Git。请通过其仓库发布，或单独创建直接上传项目。')
  const files = await filesFrom(ctx.dist,false,'Cloudflare Pages')
  check(files.size <= 20000,'静态文件超过 20,000 个，请精简后再试。')
  const {createBLAKE3} = await import('hash-wasm')
  const hasher = await createBLAKE3()
  const assetKey = (data,ext) => hasher.init().update(data).update(ext).digest('hex').slice(0,32)
  const manifest = Object.create(null), assets = new Map()
  for (const [name,file] of files) {
    check(!/^(_worker\.js|_redirects|_headers|_routes\.json|functions)(\/|$)/i.test(name),
      '发现服务端脚本或特殊路由文件。仅支持纯静态站点。')
    const ext = extname(name).slice(1)
    const key = assetKey(await readFile(file.path,'base64'),ext)
    assets.set(key,{...file,ext})
    manifest['/' + name] = key
  }
  checkArticles(ctx,files,manifest,'/')
  const {jwt} = await api(base + '/upload-token')
  check(typeof jwt === 'string' && jwt && !/\s/.test(jwt), 'Cloudflare 未签发有效的临时上传令牌。')
  const hashes = [...assets.keys()]
  const missing = await api('/pages/assets/check-missing','POST',{hashes},jwt)
  check(Array.isArray(missing) && missing.every(k=>assets.has(k)), 'Cloudflare 返回的文件清单异常，已停止上传。')
  let batch = [], size = 0
  async function flush() {
    if (batch.length) await api('/pages/assets/upload','POST',batch,jwt)
    batch = []
    size = 0
  }
  for (const key of new Set(missing)) {
    const file = assets.get(key)
    if (size+file.size > 8*MiB || batch.length >= 100) await flush()
    const value = await readFile(file.path,'base64')
    check(assetKey(value,file.ext) === key, '本地站点有变化，请重新构建。')
    const mime = Object.hasOwn(contentType,file.ext.toLowerCase()) ? contentType[file.ext.toLowerCase()] : 'application/octet-stream'
    batch.push({key,value,base64:true,metadata:{contentType:mime}})
    size += file.size
  }
  await flush()
  // Upsert only refreshes the cache. A failure need not block publication.
  await api('/pages/assets/upsert-hashes','POST',{hashes},jwt).catch(()=>{})
  const form = new FormData()
  form.append('manifest',JSON.stringify(manifest))
  if (project.production_branch) form.append('branch',project.production_branch)
  if(ctx.reviewedPages){
    const latest=await api(base)
    check(latest?.name===project.name&&latest.subdomain===ctx.reviewedPages.host&&
      (latest.canonical_deployment?.id||'')===ctx.reviewedPages.current&&
      clean(latest.production_branch)===ctx.reviewedPages.branch,
      '上传期间 Pages 地址、正式部署或分支已改变。未提交部署，请重新核对。')
  }
  const release = await api(base + '/deployments','POST',form)
  check(validDeploymentId(release?.id), '部署响应未确认，请先在 Pages 查看发布状态。')
  const id=release.id
  let state=deploymentState(release,project,id)
  // Record the original slugs and ID before the first slow GET. A restart
  // during polling must not leave the next launch thinking nothing was sent.
  if(!state.failed)ctx.submitted?.({...state,pending:true})
  for (let attempt=0; attempt<4 && state.pending; attempt++) {
    await delay(1200)
    try { state=deploymentState(await api(base+'/deployments/'+id),project,id) }
    catch { break }
  }
  if(!state.pending&&!state.failed){
    state=await checkLivePages(api,base,project,id)
    if(!state.pending)state.message='Pages 已核验当前正式部署，共 '+files.size+' 个静态文件。'
  }
  return state
}
// The deployment status and the project's production alias are separate
// observations. Always read the alias last, even on immediate POST success.
async function checkLivePages(api,base,project,id) {
  const url='https://'+project.subdomain
  const uncertain={id,url,pending:true}
  let latest
  try {latest=await api(base)} catch {
    return {...uncertain,message:'部署完成，暂时无法核对正式地址。请稍后重新核验，无需重复发布。'}
  }
  if(latest?.name!==project.name||latest.subdomain!==project.subdomain)
    return {...uncertain,message:'Pages 项目或正式地址已改变，请先到控制台核对，未确认上线。'}
  const current=latest.canonical_deployment?.id
  if(!validDeploymentId(current))
    return {...uncertain,message:'未读到当前正式部署编号，请稍后重新核验，无需重复发布。'}
  if(current!==id)return {...uncertain,reconcile:{current,reason:'replaced'},
    message:'这次部署已完成，当前正式部署编号不同。请核对后确认当前部署，或稍后再查。'}
  return {id,url,pending:false,message:'已核验当前正式部署，发布清单已更新。'}
}
const validDeploymentId = id => typeof id==='string' && /^[a-z0-9-]{1,128}$/i.test(id)
function deploymentState(release,project,id,verify=false) {
  check(release?.id===id && (!release.project_name || release.project_name===project.name),
    '部署编号或项目不匹配，请先到 Pages 控制台核对。')
  const url='https://'+project.subdomain
  const stage=release.latest_stage
  const complete=stage?.name==='deploy' && stage.status==='success'
  const failed=!!release.is_skipped || ['failure','canceled','cancelled','failed'].includes(stage?.status)
  if(failed || (complete && release.environment==='preview')){
    return {id,url,pending:false,failed:true,message:failed?
      '部署失败、已取消或被跳过。请到 Pages 检查日志。保留上次成功发布的清单。':
      '此次部署仅用于预览，正式站点没有更新。请核对正式分支。'}
  }
  if(complete && release.environment==='production'){
    // The project response obtained before submitting a deployment can still
    // point at the previous release. Check it only on an explicit later read.
    if(verify && project.canonical_deployment?.id!==id)
      return {id,url,pending:true,message:'本次部署已完成，但项目当前的正式部署编号不同。请到 Pages 核对，稍后再试。'}
    return {id,url,pending:false,message:'已核验这次正式部署，发布清单已更新。'}
  }
  return {id,url,pending:true,message:'正式上线状态待确认。稍后点「重新核验」即可查看进度，无需重复发布。'}
}
function siteDomain(value) {
  const raw = clean(value).toLowerCase().replace(/\.$/,'')
  check(!/[\s:/?@%#\\]/.test(raw), '请只填写域名，例如 blog.example.com，不要包含 https://、端口或路径。')
  const name = domainToASCII(raw)
  check(validDomain(name) && !name.endsWith('.pages.dev') && name !== 'pages.dev', '请填写自己拥有的有效域名。')
  return name
}
async function accountID(api, field, allowDiscovery) {
  let id = clean(field)
  if (!id && allowDiscovery) {
    let accounts
    try { accounts = await api('/accounts?per_page=2') }
    catch { throw new Error('令牌无法自动读取账户，请从 Cloudflare 控制台复制 Account ID 后再测试。') }
    check(Array.isArray(accounts) && accounts.length === 1,
      '未找到唯一的可用账户，请从 Cloudflare 控制台复制目标账户的 Account ID。')
    id = clean(accounts[0].id)
  }
  check(cfID(id),'请填写 32 位 Cloudflare 账户 ID（Account ID）。')
  return id
}
async function projectList(api,list) {
  const projects = []
  for (let page=1; page<=50; page++) {
    const rows = await api(list + '?per_page=10&page=' + page)
    check(Array.isArray(rows),'未能取得 Pages 项目列表。')
    projects.push(...rows)
    if (rows.length < 10) break
  }
  return projects
}
async function zoneForDomain(api,id,domain) {
  // Only query exact suffixes of this domain; use the most specific visible
  // zone in the selected account. The caller then verifies the actual ID.
  const parts = domain.split('.')
  for (let i=0;i<Math.min(parts.length-1,8);i++) {
    const name = parts.slice(i).join('.')
    const rows = await api('/zones?account.id=' + id + '&name=' + name + '&per_page=5')
    check(Array.isArray(rows) && rows.length < 2, '无法确认唯一的区域，请填写区域 ID。')
    if (rows[0]?.account?.id === id && rows[0].name === name) return clean(rows[0].id)
  }
  return ''
}
async function cloudflare(action,p,ctx) {
  const api = apiClient(ctx)
  const id = await accountID(api,p.accountId,['cfTest','cfCheck'].includes(action))
  const list = '/accounts/' + id + '/pages/projects'
  if (action === 'cfTest') {
    const projects = (await projectList(api,list)).map(r=>({name:r.name,domain:r.subdomain,branch:r.production_branch,direct:!r.source?.type}))
    return {accountId:id,projects,message:'已连接 Cloudflare，读取到 ' + projects.length + ' 个 Pages 项目。'}
  }
  let project = clean(p.project)
  if (action === 'cfCheck' && !project) {
    const requested = siteDomain(p.domain)
    const matches = (await projectList(api,list)).filter(r=>Array.isArray(r.domains) && r.domains.includes(requested))
    check(matches.length === 1, '未能从域名确定唯一的 Pages 项目，请选择项目并确认已绑定域名。')
    project = clean(matches[0].name)
  }
  check(validLabel(project) && project === project.toLowerCase(),'Pages 项目名请使用小写字母、数字和中间的短横线，最多 63 字符。')
  const base = list + '/' + project
  const info = action === 'cfCreate' ?
    await api(list,'POST',{name:project,production_branch:'main',deployment_configs:{production:{},preview:{}}}) : await api(base)
  const target = clean(info?.subdomain).toLowerCase()
  check(info?.name === project && /^[a-z0-9-]+\.pages\.dev$/.test(target), '请在 Cloudflare 检查 Pages 项目名和默认域名。')
  if (action === 'cfCreate') return {message:'直接上传项目已创建。首次部署后即可访问 ' + target + '。',domain:target,project}
  const current=info.canonical_deployment?.id
  if(action==='cfReview') {
    check(!info.source?.type,'这个项目已连接 Git。请通过其仓库发布，或单独创建直接上传项目。')
    check(current==null||validDeploymentId(current),'正式部署编号无效，请到 Pages 核对。')
    return {host:target,current:current||'',branch:clean(info.production_branch)}
  }
  if (action === 'cfVerify'||action==='cfReconcile') {
    // Both fields come from the saved submission, never from a pasted URL.
    const deploymentId=ctx.expectedDeploymentId
    check(validDeploymentId(deploymentId),'缺少可核验的部署编号，请在 Pages 控制台检查。')
    if(action==='cfVerify'&&ctx.reviewChangedHost&&ctx.expectedPagesHost&&ctx.expectedPagesHost!==target){
      return {id:deploymentId,pending:true,reconcile:{reason:'address',host:target,
        current:validDeploymentId(current)?current:''},message:'Pages 正式地址已改变，未将新地址当作原部署。请先在控制台核对，再选择重新核验或归档。'}
    }
    check(ctx.expectedPagesHost===target,'Pages 正式地址与保存记录不一致，已停止核验。')
    const candidate=validDeploymentId(current)&&current!==deploymentId?current:''
    const url='https://'+target
    if(action==='cfReconcile'){
      check(candidate&&candidate===ctx.expectedCurrent,'正式部署已经改变，请先重新核验。')
      const active=await api(base+'/deployments/'+candidate)
      const state=deploymentState(active,info,candidate,true)
      check(!state.failed&&!state.pending,'无法确认当前正式部署已经成功，保留原记录。')
      const latest=await api(base)
      check(latest?.name===project&&latest.subdomain===target&&latest.canonical_deployment?.id===candidate,
        '核对期间正式部署有变化，已停止更新记录。')
      return {id:deploymentId,url,current:candidate}
    }
    let result
    try {result=await api(base+'/deployments/'+deploymentId)}
    catch(error){
      if(error.status!==404)throw error
      return {id:deploymentId,url,pending:true,
        ...(candidate?{reconcile:{current:candidate,reason:'missing'}}:{}),
        message:candidate?'原部署记录不可用，当前正式部署编号不同。请在控制台核对后再确认当前部署。':
          '原部署记录不可用或令牌无权读取，尚未核实新的正式部署。请先核对账户权限和 Pages 控制台。'}
    }
    const state=deploymentState(result,info,deploymentId)
    if(!state.failed&&!state.pending)return checkLivePages(api,base,info,deploymentId)
    return state
  }
  if (action === 'cfDeploy') {
    if (ctx.expectedPagesHost != null) check(target === ctx.expectedPagesHost,
      'Pages 正式地址与上次发布不一致，已暂停上传。请重新核对账户和项目。')
    if(ctx.reviewedPages)check((current||'')===ctx.reviewedPages.current&&clean(info.production_branch)===ctx.reviewedPages.branch,
      'Pages 正式部署或分支已改变，请重新核对发布差异。')
    return deploy(api,base,info,ctx)
  }
  const domain = siteDomain(p.domain)
  let zoneId = clean(p.zoneId)
  if (action === 'cfDomain') {
    const added = await api(base + '/domains','POST',{name:domain})
    check(added?.name === domain, '请在 Cloudflare 确认自定义域名状态。')
    return {domain,target,zoneId:cfID(added.zone_tag) ? added.zone_tag : '',message:'已关联 ' + domain + '。还需添加指向 ' + target + ' 的 CNAME，并等待验证。'}
  }
  const currentDomain = await api(base + '/domains/' + domain).catch(error => {
    if (error.status === 404) throw new Error('尚未找到此域名，请先绑定到当前 Pages 项目。')
    throw error
  })
  check(currentDomain?.name === domain,'域名未匹配当前项目，请先完成 Pages 域名绑定。')
  const statusText = new Map([['active','已激活'],['pending','待验证'],['initializing','正在初始化'],['deactivated','已停用'],['blocked','受限'],['error','验证异常']])
  const status = statusText.get(currentDomain.status) || '状态未知'
  let dns
  try {
    if (cfID(currentDomain.zone_tag)) {
      check(!zoneId || zoneId === currentDomain.zone_tag, '区域 ID 与 Pages 绑定域名不匹配。')
      zoneId = currentDomain.zone_tag
    }
    if (!zoneId) zoneId = await zoneForDomain(api,id,domain)
    check(cfID(zoneId),'请填写这个域名在 Cloudflare 的 32 位区域 ID（Zone ID）。')
    const zoneURL = '/zones/' + zoneId
    const zone = await api(zoneURL)
    check(zone?.account?.id === id && validDomain(clean(zone.name)) && (zone.name === domain || domain.endsWith('.' + zone.name)), '区域、账户与域名不匹配，请检查区域 ID。')
    const recordsURL = zoneURL + '/dns_records'
    const records = await api(recordsURL + '?name=' + encodeURIComponent(domain) + '&per_page=100')
    check(Array.isArray(records) && records.length < 100 && records.every(r=>r.name === domain), '当前 DNS 记录过多或名称不匹配，请到 Cloudflare 核对。')
    const matches = records.some(r=>r.type === 'CNAME' && clean(r.content).toLowerCase().replace(/\.$/,'') === target)
    const conflict = records.some(r=>['A','AAAA','CNAME','NS','SVCB','HTTPS'].includes(r.type))
    dns = matches ? 'CNAME 已指向 ' + target + '。' : conflict ? '存在同名的其他解析记录，未做修改。' : '尚未设置指向 ' + target + ' 的 CNAME。'
    if (action === 'cfDNS' && !matches) {
      check(!conflict, '该域名已有其他解析，星笺不会覆盖。请换用空闲子域名或到 Cloudflare 核对。')
      check(zone.status === 'active' && ['active','pending','initializing'].includes(currentDomain.status), '域名或区域状态异常，请先在 Cloudflare 核对。')
      const created = await api(recordsURL,'POST',{type:'CNAME',name:domain,content:target,ttl:1,proxied:true})
      check(created?.name === domain && created.type === 'CNAME','创建请求已提交，请在 Cloudflare 检查记录。')
      dns = '已新建代理 CNAME，指向 ' + target + '，请稍后检查域名状态。'
    }
  } catch(error) {
    if (action !== 'cfCheck') throw error
    dns = '未能核对 DNS。请检查区域 ID 和读取权限，或在域名服务商确认 CNAME 指向 ' + target + '。'
  }
  return {accountId:id,project,zoneId:cfID(zoneId) ? zoneId : '',domain,target,status:currentDomain.status,message:domain + ' 在 Pages 中' + status + '。' + dns,
    ...(currentDomain.status === 'active' ? {url:'https://' + domain} : {})}
}

// Use local OpenSSH in noninteractive batch mode. No shell, dynamic command,
// SSH config hooks, host key enrollment or removal of remote files.
async function hostKeys(host,port) {
  // A single user-selected host and port only. Obtaining its public key does
  // not establish trust; the out-of-band fingerprint comparison below does.
  const {stdout} = await promisify(execFile)('/usr/bin/ssh-keyscan',
    ['-T','8','-p',String(port),'-t','ed25519,ecdsa,rsa',host],
    {timeout:15000,maxBuffer:65536,env:{PATH:'/usr/bin:/bin',LC_ALL:'C'}})
  return stdout
}
async function pinnedHost(host,port,expected,probe,run) {
  check(/^SHA256:[a-zA-Z0-9+/]{43}=?$/.test(expected), '请从主机服务商控制台复制完整的 SSH 主机指纹，格式为 SHA256:…，不要填写登录私钥。')
  let keys
  try { keys = await probe(host,port) }
  catch { throw new Error('无法验证服务器公钥。请检查地址、端口和网络，尚未登录。') }
  for (const line of keys.split('\n')) {
    const [,type,encoded] = line.trim().split(/\s+/)
    if (!/^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)|ssh-rsa)$/.test(type) ||
        !/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded)) continue
    const key = Buffer.from(encoded,'base64')
    const digest = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=$/,'')
    if (digest !== expected.replace(/=$/,'')) continue
    const label = port === 22 ? host : '[' + host + ']:' + port
    const algorithm = type === 'ssh-rsa' ? 'rsa-sha2-512,rsa-sha2-256' : type
    const dir = await mkdtemp(join(process.platform === 'darwin' ? '/private/tmp' : tmpdir(),'astrodesk-host-'))
    const path = join(dir,'known_hosts')
    try {
      await writeFile(path,label + ' ' + type + ' ' + encoded + '\n',{flag:'wx',mode:0o600})
      return await run(['-oUserKnownHostsFile=' + path,'-oGlobalKnownHostsFile=/dev/null','-oHostKeyAlgorithms=' + algorithm])
    } finally {
      await unlink(path).catch(()=>{})
      await rmdir(dir).catch(()=>{})
    }
  }
  throw new Error('主机指纹不匹配，已停止连接。请向服务商核对服务器的 SSH 主机指纹和地址。')
}
function sftpError(err) {
  return /REMOTE HOST IDENTIFICATION|host key.*changed/i.test(err) ?
    '主机指纹已变化，请暂停连接并联系服务商确认服务器身份。' :
    /host key verification failed|host key is known/i.test(err) ?
    '首次连接请从服务商控制台复制 SSH 主机指纹（SHA256:…），粘贴到「主机指纹」后再测试。请通过可信渠道核实。' :
    /permission denied|publickey/i.test(err) ? '没有权限，请检查 SSH 密钥、用户和目标目录权限。' :
    /no such file|couldn.t canonicalize|not a directory/i.test(err) ? '找不到指定目录，请先在服务器创建站点专用目录。' :
    'SFTP 连接或传输失败，请检查地址、端口、磁盘空间和服务器重命名支持。'
}
function runSFTP(args, commands, cwd, start=spawn) {
  return new Promise((resolve,reject)=>{
    const env = {PATH:'/usr/bin:/bin',HOME:homedir(),LC_ALL:'C',SSH_ASKPASS_REQUIRE:'never'}
    if (process.env.SSH_AUTH_SOCK) env.SSH_AUTH_SOCK = process.env.SSH_AUTH_SOCK
    const proc = start('/usr/bin/sftp',args,{env,cwd,stdio:['pipe','ignore','pipe'],timeout:300000})
    let err = '',readFailure=false
    const inspecting=commands.includes('\n-get ')
    proc.stderr.on('data',data=>{
      err = (err + data).slice(-8192)
      if(inspecting&&/permission denied|read failed|write failed|no space|failure|cannot open|connection (lost|closed)|not a regular file/i.test(err))readFailure=true
    })
    proc.on('error',()=>reject(new Error('无法启动 macOS 自带的 SFTP。')))
    proc.stdin.on('error',()=>{})
    proc.on('close',code=>{
      if (code === 0 && !readFailure) return resolve()
      const message = sftpError(err)
      reject(new Error(message + (commands.includes('put ') ? '如已传输部分文件，请核对站点后重试。' : '')))
    })
    proc.stdin.end(commands)
  })
}
export function sftpTarget(p) {
  return clean(p.user) + '@' + clean(p.host).toLowerCase() + ':' + Number(p.port || 22) +
    clean(p.path).replace(/\/+$/,'')
}
const validSlug = s => typeof s === 'string' && s.length <= 90 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)
const htmlDigest = data => createHash('sha256').update(data).digest('hex')
const offlinePage = Buffer.from('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
  '<meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>文章已下线</title></head><body><main><h1>文章已下线</h1><a href="/">返回首页</a></main></body></html>\n')
const offlineDigest = htmlDigest(offlinePage)
const sftpPath = name=>safePath(name)&&/^[\p{L}\p{N} _./%+-]+$/u.test(name)&&!name.split('/').some(hiddenAsset)
const pageSlug = name=>/^posts\/([a-z0-9-]+)\/index\.html$/.exec(name)?.[1]
// These hashes identify our own offline pages. Keep them in the confirmed
// target index only, never inflate the list of files in a new transfer.
function previousStubs(prior,siteId,target){
  if(!prior||prior.pending||prior.siteId!==siteId||prior.target!==target)return {}
  const stubs=Object.fromEntries(Object.entries(prior.files||{}).filter(([name,hash])=>
    hash===offlineDigest&&validSlug(pageSlug(name))))
  for(const slug of prior.legacyRetired||[]){
    const path='posts/'+slug+'/index.html'
    if(validSlug(slug)&&!prior.files?.[path]&&!Object.hasOwn(prior.pages,slug))stubs[path]=offlineDigest
  }
  return stubs
}
// Read back only recorded files, in bounded groups. A disconnect aborts the
// check without changing the stored intent. Never issue put/rename on verify.
async function inspectTransfer(dir,target,ctx,transfer) {
  const {previousSFTP:prior,pendingSFTP:job,siteId}=ctx
  check(!prior||prior.siteId===siteId&&prior.target===target&&!prior.pending,'此目录与上次上传记录不一致，已停止核验。')
  check(job?.pending&&job.siteId===siteId&&job.target===target&&job.files?.['index.html'],
    '此站点与目录没有待核验的上传。')
  const files=Object.entries(job.files)
  check(files.every(([name,hash])=>sftpPath(name)&&/^[a-f0-9]{64}$/.test(hash)),'上次上传清单异常，已停止核验。')
  const pages=Object.assign(Object.create(null),prior?.pages)
  const stubs=previousStubs(prior,siteId,target)
  const actual=Object.assign(Object.create(null),stubs),retired=[],verified=[],unrecognized=[]
  const progress={total:files.length,matched:0,missing:0,changed:0,previous:0}
  const scratch=await mkdtemp(join(ctx.root,'.astrodesk-verify-'))
  try {
    for(let offset=0;offset<files.length;offset+=32){
      const group=files.slice(offset,offset+32)
      const reads=group.map(([name],i)=>'-get "./'+name+'" "'+i+'"')
      await transfer(['cd "'+dir+'"',...reads,'bye',''].join('\n'),scratch)
      for(const [i,[name,expected]] of group.entries()){
        const path=join(scratch,String(i))
        const info=await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e})
        const slug=pageSlug(name)
        if(!info){
          progress.missing++
          delete actual[name]
          if(slug)delete pages[slug]
          continue
        }
        check(info.isFile()&&info.size<=25*MiB,'服务器文件异常，请核对后重试。')
        const hash=htmlDigest(await readFile(path))
        await unlink(path)
        if(hash===expected){
          progress.matched++
          actual[name]=hash
          if(slug&&hash===offlineDigest){delete pages[slug];retired.push(slug)}
          else if(slug){pages[slug]=hash;verified.push(slug)}
        }else if(hash===stubs[name]||hash===prior?.files?.[name]||(slug&&hash===prior?.pages?.[slug])){
          progress.previous++
          actual[name]=hash
        }else{
          progress.changed++
          if(unrecognized.length<10)unrecognized.push(name)
        }
      }
    }
  }finally{
    for(let i=0;i<32;i++)await unlink(join(scratch,String(i))).catch(()=>{})
    await rmdir(scratch).catch(()=>{})
  }
  const partial=progress.matched!==progress.total
  const message='只读核验完成。'+progress.matched+' / '+progress.total+' 个文件与上传清单相符。'+
    (progress.changed?'另有 '+progress.changed+' 个文件与记录不符，已暂停上传。请先在服务器核对并恢复原件或更换专用目录。':
     partial?'仍有未上传或保留旧版的文件。已记录核实的文章，可核对差异后再上传或撤下。':'已核对服务器文件，公开网址还需单独查看。')
  return {message,pending:!!progress.changed,partial,progress,unrecognized,verified,retired,
    sftpState:{siteId,target,pages,files:actual}}
}
// SFTP has no atomic compare-and-swap. Read back *all* explicitly selected
// articles first, refuse changed content, then use the normal rename batch.
// Never delete a remote directory, page, asset or unrecognised file.
async function verifyRetiredPages(dir,slugs,pages,transfer,dist) {
  const scratch = await mkdtemp(join(dist,'.astrodesk-review-'))
  const paths = slugs.map((_,i)=>join(scratch,String(i)))
  try {
    const reads = slugs.map((slug,i)=>'get "./posts/'+slug+'/index.html" "' + i + '"')
    try { await transfer(['cd "' + dir + '"',...reads,'bye',''].join('\n'),scratch) }
    catch (error) { throw new Error('无法读取需要撤下的旧文章，上传已暂停。' + error.message) }
    for (const [i,path] of paths.entries()) {
      const info = await lstat(path).catch(()=>null)
      check(info?.isFile() && info.size <= 25*MiB,'旧文章文件不符合上次上传记录，已停止撤下。')
      const hash = htmlDigest(await readFile(path))
      // Retrying after a partial batch can encounter an already retired page.
      check(hash === pages[slugs[i]] || hash === offlineDigest,
        '服务器上的 /posts/' + slugs[i] + '/ 已被其他操作修改。为保护远端内容，本次没有上传。')
    }
  } finally {
    for (const path of paths) await unlink(path).catch(()=>{})
    await rmdir(scratch).catch(()=>{})
  }
}
async function sftp(action,p,ctx) {
  const host = clean(p.host).toLowerCase(), user = clean(p.user), port = Number(p.port || 22)
  const dir = clean(p.path).replace(/\/+$/,'')
  check(host && host.length <= 253 && host.split('.').every(validLabel), '请填写服务器域名或 IPv4 地址，端口单独填写。')
  check(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$/.test(user), '请检查服务器用户名。')
  check(Number.isInteger(port) && port >= 1 && port <= 65535,'服务器端口应为 1 到 65535 的整数。')
  const args = ['-b','-','-F','/dev/null','-S','/usr/bin/ssh','-P',String(port),
    '-oBatchMode=yes','-oStrictHostKeyChecking=yes','-oUpdateHostKeys=no','-oForwardAgent=no','-oVerifyHostKeyDNS=no',
    '-oClearAllForwardings=yes','-oPreferredAuthentications=publickey','-oConnectTimeout=12','-oServerAliveInterval=15','-oServerAliveCountMax=3']
  const key = clean(p.keyPath).replace(/^~\//,homedir()+'/')
  if (key) {
    check(isAbsolute(key) && safePath(key.slice(1)) && !/[%$]/.test(key) && (await lstat(key).catch(()=>null))?.isFile(),'请选择已有的 SSH 私钥文件，或留空使用默认密钥。')
    args.push('-oIdentitiesOnly=yes','-i',key)
  }
  const commands = []
  if (dir || action === 'sshPush' || action==='sshVerify') {
    check(dir && isAbsolute(dir) && safePath(dir.slice(1)) && /^\/[\p{L}\p{N} _./-]+$/u.test(dir) &&
      !dir.split('/').some(part=>part.startsWith('.')), '目标必须是服务器中已存在的站点专用绝对目录，例如 /var/www/blog。')
    commands.push('cd "' + dir + '"')
  }
  commands.push('pwd')
  const push = action === 'sshPush'
  const target = sftpTarget(p)
  const pages = Object.create(null),manifest=Object.create(null)
  const stubs=previousStubs(ctx.previousSFTP,ctx.siteId,target)
  const returning=[]
  let inspected
  const retired = p.retireSlugs ?? []
  const stub = '.astrodesk-offline-' + randomUUID() + '.html'
  let retained = 0
  let count = 0
  if (push) {
    check(validSiteId(ctx.siteId),'缺少当前站点标识，已停止上传。请重新打开站点。')
    check(Array.isArray(retired) && retired.every(validSlug) && new Set(retired).size === retired.length,
      '待撤下的文章地址有误，请重新核对。')
    const prev = ctx.previousSFTP
    check(!prev?.pending,'请先重新核验上次上传的文件。')
    if (prev?.target === target && prev.siteId === ctx.siteId) {
      for (const [slug,hash] of Object.entries(prev.pages || {})) {
        if (validSlug(slug) && /^[0-9a-f]{64}$/.test(hash)) pages[slug] = hash
      }
    }
    const files = await filesFrom(ctx.dist,false,'SFTP')
    for (const slug of retired) {
      check(p.confirmed === true && Object.hasOwn(pages,slug) && !files.has('posts/'+slug+'/index.html'),
        '只能撤下本站在同一服务器目录上传过、且本次不再发布的文章。请重新核对清单。')
    }
    retained = Object.keys(pages).filter(slug=>!files.has('posts/'+slug+'/index.html')).length - retired.length
    const folders = new Set(), uploads = []
    const nonce = randomUUID()
    function upload(source,name) {
      const tmp = './.astrodesk-' + nonce + '-' + count++
      uploads.push('put "./' + source + '" "' + tmp + '"','chmod 0644 "' + tmp + '"','rename "' + tmp + '" "./' + name + '"')
    }
    // Transfer images and styles first; replace the front page last.
    const rank = file => file === 'index.html' ? 2 : file.endsWith('.html') ? 1 : 0
    for (const name of [...files.keys()].sort((a,b)=>rank(a)-rank(b))) {
      check(sftpPath(name),'站点里有不适合 SFTP 的特殊文件名，请检查文章路径。')
      const parts = name.split('/')
      for (let i=1;i<parts.length;i++) folders.add(parts.slice(0,i).join('/'))
      const page = /^posts\/([^/]+)\/index\.html$/.exec(name)
      manifest[name]=htmlDigest(await readFile(files.get(name).path))
      if(stubs[name])returning.push(page[1])
      if (page && validSlug(page[1])) pages[page[1]] = manifest[name]
      if (name === 'index.html') for (const slug of retired) {
        const path='posts/'+slug+'/index.html'
        upload(stub,path)
      }
      upload(name,name)
    }
    checkArticles(ctx,files,manifest)
    for(const slug of retired)manifest['posts/'+slug+'/index.html']=offlineDigest
    for (const folder of folders) commands.push('-mkdir "./' + folder + '"')
    commands.push(...uploads)
  }
  commands.push('bye','')
  const run = async extra => {
    const transfer = (batch,cwd) => (ctx.runSFTP || runSFTP)([...args,...extra,user + '@' + host],batch,cwd,ctx.startSFTP)
    if(action==='sshVerify'){
      inspected=await inspectTransfer(dir,target,ctx,transfer)
      return
    }
    if(!push)return transfer(commands.join('\n'),ctx.root)
    if(retired.length)await verifyRetiredPages(dir,retired,pages,transfer,ctx.dist)
    if(returning.length)await verifyRetiredPages(dir,returning,{},transfer,ctx.dist)
    ctx.submitted?.({pending:true,progress:{total:count,matched:0,missing:0,changed:0},
      sftpState:{target,siteId:ctx.siteId,pages:{...pages},files:manifest}})
    if(!retired.length)return transfer(commands.join('\n'),ctx.dist)
    const path = join(ctx.dist,stub)
    await writeFile(path,offlinePage,{flag:'wx',mode:0o600})
    try { await transfer(commands.join('\n'),ctx.dist) }
    finally { await unlink(path).catch(()=>{}) }
    for (const slug of retired) delete pages[slug]
  }
  const fingerprint = clean(p.fingerprint)
  if (fingerprint) await pinnedHost(host,port,fingerprint,ctx.hostKeys || hostKeys,run)
  else await run([])
  if(inspected)return inspected
  if (!push) return {message:'已通过密钥验证 SFTP 连接' + (dir ? '和目标目录' : '') + '。尚未测试写入权限。'}
  return {sftpState:{target,siteId:ctx.siteId,pages},files:{...stubs,...manifest},message:'已通过 SFTP 上传 ' + count + ' 个文件。' +
    (retired.length ? '已将 ' + retired.length + ' 篇文章替换为下线页。' : '') +
    (retained ? '另有 ' + retained + ' 篇旧文章未撤下。' : '') +
    '未清除旧图片等文件，原网址仍可能访问。'}
}

export async function remote(action,payload,ctx) {
  const p = payload || {}
  if (['ghTest','ghList','ghCreate','ghPush','ghReview','ghVerify'].includes(action)) return github(action,p,ctx)
  if (['cfTest','cfCreate','cfDeploy','cfDomain','cfDNS','cfCheck','cfVerify','cfReview','cfReconcile'].includes(action)) return cloudflare(action,p,ctx)
  if (['sshTest','sshPush','sshVerify'].includes(action)) return sftp(action,p,ctx)
  throw new Error('不支持的连接操作。')
}
