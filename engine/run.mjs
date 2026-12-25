import {validContact} from '../site/src/contact.mjs';
import fs from 'node:fs';
import {localSiteId,withdrawalPlan,publishEntry} from './publication.mjs';
import {recoverRestore,loadLibrary,backupSize} from './data.mjs';
import {withLibraryLock} from './library.mjs';
import {spaces,favorite,palette,inspect} from './studio.mjs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {id,now,uid,siteInfo,postInfo,connections,seed,checkPosts,mediaList,mediaRE,publicData,atomic,json,backup,restore,previewBackup} from './data.mjs';
const {join}=path, app=fileURLToPath(new URL('../',import.meta.url));
process.umask(0o077);
let buf='',secret='';
for await(const chunk of process.stdin.setEncoding('utf8'))buf+=chunk;
try{const req=JSON.parse(buf);secret=req.secret||'';const data=await main(req);process.stdout.write(JSON.stringify({ok:true,data:data??null}));}
catch(e){let msg=String(e.message||e).slice(-1500);if(secret)msg=msg.replaceAll(secret,'••••');
 if(e.code==='ENOSPC')msg='磁盘空间不足。请先释放空间。';
 if(['EACCES','EPERM'].includes(e.code))msg='无法访问该文件。请检查 Mac 的文件访问权限。';
 process.stdout.write(JSON.stringify({ok:false,error:msg}));}
async function main({action,payload:p={},root,legacy}){
 if(!path.isAbsolute(root))throw Error('数据路径无效。');
 // These rescue paths never modify or require the current library.
 if(action==='workspaceList')return spaces(action,p,{root,app,legacy});
 if(action==='previewBackup')return previewBackup(p.path);
 if(action==='restore'&&p.newSpace===true)return restore(root,p.path,null,{newSpace:true,stamp:p.stamp});
 if(action==='rescueDraft'){
  if(typeof p.html!=='string'||!path.isAbsolute(p.dir))throw Error('请先选择一个本机文件夹。');
  const dest=fs.mkdtempSync(join(p.dir,'星笺未保存稿-'));
  // Preserve the exact editor contents and metadata, not a truncated or executed document.
  const target=join(dest,'未保存稿.json')
  fs.writeFileSync(target,JSON.stringify({format:'AstroDesk-draft',title:p.title||'',html:p.html,text:p.text||'',fields:p.fields||{}},null,2),{flag:'wx',mode:0o600})
  fs.writeFileSync(join(dest,'全文.txt'),(p.title||'')+'\n\n'+(p.text||''),{flag:'wx',mode:0o600})
  return dest
 }
 return withLibraryLock(root,()=>locked(action,p,root,legacy));
}
async function locked(action,p,root,legacy){
 recoverRestore(root);
 if(['aiValidate','aiSave','aiLoad','aiDisable','aiModels','aiGenerate'].includes(action)){
   const {normalizeBase,provider,isModel}=await import('./provider.mjs')
   const pref=join(root,'api-settings.json')
   const set=fs.existsSync(pref)?json(pref):{enabled:false,baseURL:'',model:''}
   if(action==='aiDisable'){
    const cfg={enabled:false,baseURL:set.baseURL||'',model:isModel(set.model)?set.model:''};
    atomic(pref,JSON.stringify(cfg));return cfg
   }
   if(action==='aiLoad')return {enabled:!!set.enabled,baseURL:set.baseURL||'',model:set.model||''}
   const baseURL=(action==='aiSave'&&!p.enabled&&!p.baseURL)?'':normalizeBase(p.baseURL)
   const model=String(p.model||'').trim().toWellFormed()
   if(model.length>200)throw Error('模型名称过长，请核对服务商提供的模型 ID。')
   if(action==='aiValidate')return {baseURL}
   if(action==='aiSave'){
    if(p.enabled&&!model)throw Error('请选择或输入模型名称。')
    if(model&&!isModel(model))throw Error('模型 ID 无效。请核对空格、特殊字符，勿在此填写密钥。')
    const cfg={enabled:!!p.enabled,baseURL,model};atomic(pref,JSON.stringify(cfg));return cfg
   }
   if(!p.confirmed||baseURL!==p.baseURL)throw Error('请先核对服务地址。')
   if(action==='aiGenerate'&&(!set.enabled||set.baseURL!==baseURL||model!==set.model))throw Error('AI 服务或模型已变更，请核对后重试。')
   return provider(action,{...p,baseURL,model},{secret,fetch:globalThis.fetch})
 }
 if(action==='catalogList'||action==='catalogDetail'){
   const {catalog}=await import('./catalog.mjs')
   return catalog(action,p,{root,app})
 }
 if(action==='favoriteList'||action==='favoriteSet')return favorite(action,p,root)
 if(action==='palette')return palette(p,root)
 if(action.startsWith('workspace'))return spaces(action,p,{root,app,legacy})
 const file=join(root,'studio.json'),history=join(root,'history'),media=join(root,'media');
 const existing=fs.lstatSync(file,{throwIfNoEntry:false});
 if(existing&&!existing.isFile())throw Error('站点资料文件异常，请保留原文件，选择其他站点或从备份恢复。');
 if(!existing){
  const previous=fs.readdirSync(root).some(name=>name!=='.DS_Store'&&!/^\.astrodesk-write\.sqlite(?:-(?:journal|shm|wal))?$/.test(name));
  if(previous||p.rev!==undefined)throw Error('原站点缺少资料文件，已停止初始化。请保留目录，并从整站备份恢复。');
 }
 for(const dir of [root,history,media,join(root,'backups')])fs.mkdirSync(dir,{recursive:true});
 if(!existing){
  for(let i=1;i<=3;i++){let f='scene'+i+'.webp';if(!fs.existsSync(join(media,f)))fs.copyFileSync(join(app,'ui/art',f),join(media,f))}
  atomic(file,JSON.stringify(seed()));
 }
 const db=loadLibrary(file);
 if(p.rev!==undefined&&db.rev!==p.rev)throw Error('资料已由另一个窗口更新。请先复制未保存的内容，再重新启动星笺。');
 function persist(){
  checkPosts(db.posts);db.rev++;atomic(file,JSON.stringify(db));return db;
 }
 function oldPost(){const a=db.posts.find(q=>q.id===p.id);if(!a)throw Error('找不到这篇文章。');return a}
 const samePost=(a,b)=>JSON.stringify({...a,updated:0})===JSON.stringify({...b,updated:0});
 function readSnapshot(file,o){
  try{
   const row=json(file);
   if(row?.id===o.id&&typeof row.html==='string'&&typeof row.title==='string')return row;
  }catch(e){if(e.code)throw e}
  // A torn snapshot must not prevent saving the current draft or accessing
  // older versions. Leave the damaged file in place for manual recovery.
  return null;
 }
 function snap(o,explicit=false){
  if(!o||o.status==='sample'||(!o.title&&!o.html))return;
  const dir=join(history,o.id);fs.mkdirSync(dir,{recursive:true});
  const files=fs.readdirSync(dir).filter(f=>/^\d{1,15}\.json$/.test(f)).sort().reverse();
  const last=files[0];
  if(!explicit&&last&&Date.now()-parseInt(last)<90000)return;
  for(const name of files){
   const previous=readSnapshot(join(dir,name),o);
   if(!previous)continue;
   if(samePost(previous,o))return;
   break;
  }
  // Explicit saves can create two distinct snapshots in the same millisecond.
  const stamp=Math.max(Date.now(),last?parseInt(last)+1:0);
  fs.writeFileSync(join(dir,stamp+'.json'),JSON.stringify(o),{flag:'wx'});
 }
 if(action==='load'){const pref=join(root,'appearance.txt');return {...db,mode:fs.existsSync(pref)?fs.readFileSync(pref,'utf8'):'auto'}}
 if(action==='appearance'){if(['auto','light','dark','wheat','bamboo'].includes(p.mode))atomic(join(root,'appearance.txt'),p.mode);return true}
 if(action==='savePost'){
   const v=postInfo({...p.post,updated:now()});const at=db.posts.findIndex(o=>o.id===v.id);
   const before=db.posts[at];
   if(at<0)db.posts.unshift(v);else db.posts[at]=v;
   checkPosts(db.posts);
   if(before)snap(before,p.manual||v.status!==before.status);
   // Keep the explicit revision even when the next autosave is <90s away.
   if(p.manual)snap(v,true);
   return persist();
 }
 if(action==='status'){
  const o=oldPost();snap(o,true);
  if(o.status==='trash'){o.status=o.previous==='sample'?'sample':'draft';if(db.posts.some(a=>a!==o&&a.slug===o.slug&&a.status!=='trash'))o.slug='note-'+id().slice(0,8)}
  else{o.previous=o.status;o.status='trash'}o.updated=now();return persist();
 }
 if(action==='history'){
  const o=oldPost(),dir=join(history,o.id);
  if(!fs.existsSync(dir))return [];
  const files=fs.readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort().reverse();
  const versions=[];
  for(const name of files){
   const row=readSnapshot(join(dir,name),o);
   if(row)try{versions.push(postInfo(row))}catch{continue}
   if(versions.length===101)break;
  }
  if(files.length&&!versions.length)throw Error('历史版本无法读取。当前文章仍可保存，请保留原文件并检查整站备份。');
  return versions.filter((v,i)=>i!==0||!samePost(v,o)).slice(0,100);
 }
 if(action==='saveSite'){
   const email=String(p.site?.email??'').trim()
   if(email&&!validContact(email))throw Error('请填写正确的联系邮箱或留空。')
   const next=siteInfo(p.site)
   if(['theme','accent','font','showTags','showDate'].some(k=>db.site[k]!==next[k])){
    const {theme,accent,font,showTags,showDate}=db.site
    db.previousStyle={theme,accent,font,showTags,showDate}
   }
   db.site=next;return persist()
 }
 if(action==='preflight')return inspect(db,root)
 if(action==='saveConnections'){db.connections=connections(p.connections);return persist()}
 if(action==='listMedia')return fs.readdirSync(media).filter(f=>mediaRE.test('/media/'+f)).map(f=>{const s=fs.statSync(join(media,f));return {src:'/media/'+f,bytes:s.size,mtime:s.mtimeMs}}).sort((a,b)=>b.mtime-a.mtime);
 if(action==='importImage'){
   const sharp=(await import('sharp')).default;
   if(!p.data&&(!path.isAbsolute(p.path)||!/\.(png|jpg|jpeg|webp|heic|heif|avif|gif|tiff?)$/i.test(p.path)))throw Error('请选择 JPG、PNG、WebP 等图片。');
   if(!p.data&&fs.statSync(p.path).size>60000000)throw Error('图片超过 60 MB，请先缩小。');
   let src=p.data?Buffer.from(p.data,'base64'):p.path;
   if(p.data&&src.length>25000000)throw Error('粘贴的图片过大，请通过文件选择器导入。');
   const options={limitInputPixels:100000000,failOn:'error'};
   const unreadable='这张图片无法读取。请用「预览」导出成 JPG 或 PNG 后再试。';
   let meta,out;
   try{meta=await sharp(src,options).metadata()}catch{throw Error(unreadable)}
   if(!['png','jpeg','webp','gif','heif','tiff'].includes(meta.format))throw Error(unreadable);
   const animated=meta.pages>1&&['gif','webp'].includes(meta.format);
   // Read the first page's dimensions before decoding the full animation.
   if(animated&&(meta.pages>300||meta.width*meta.height*meta.pages>48000000)){
    throw Error('动图超过 300 帧或所有帧合计超过 4800 万像素。请缩短动图或缩小画面后重试。');
   }
   const animationError='无法完整保留动图，请缩短动画或调整尺寸后再试。';
   try{
    const image=animated?sharp(src,{...options,animated:true,limitInputPixels:48000000}):sharp(src,options).rotate();
    out=await image.resize(2400,2400,{fit:'inside',withoutEnlargement:true}).webp({quality:86}).toBuffer();
    if(animated&&(await sharp(out).metadata()).pages!==meta.pages)throw Error();
   }catch{throw Error(animated?animationError:unreadable)}
   const key=uid(out)+'.webp';if(!fs.existsSync(join(media,key)))fs.writeFileSync(join(media,key),out,{flag:'wx'});
   return '/media/'+key;
 }
 if(action==='backupSize')return backupSize(root,db);
 if(action==='backup')return backup(root,db,p.dir);
 if(action==='restore')return restore(root,p.path,db,{stamp:p.stamp});
 if(action==='markdown'){
  const o=oldPost(),dir=fs.mkdtempSync(join(p.dir,'星笺文章-'));
  const Turndown=(await import('turndown')).default;
  const md=new Turndown({headingStyle:'atx',codeBlockStyle:'fenced'});md.addRule('line',{filter:['s','del'],replacement:c=>'~~'+c+'~~'});
  md.addRule('underline',{filter:'u',replacement:c=>'<u>'+c+'</u>'});
  // Rewrite only image destinations. The same paths may be quoted in prose,
  // code, metadata or external links, all of which must remain untouched.
  const localImage=src=>mediaRE.test(src)?'.'+src:src;
  md.addRule('localImage',{filter:'img',replacement(content,node,options){
    const src=node.getAttribute('src');
    if(src)node.setAttribute('src',localImage(src));
    return options.rules.image.replacement(content,node,options);
  }});
  const text='---\n'+['title','summary','date','category','tags','cover','coverAlt'].map(k=>k+': '+JSON.stringify(k==='cover'?localImage(o.cover):o[k]??'')).join('\n')+'\n---\n\n'+md.turndown(o.html)+'\n';
  fs.mkdirSync(join(dir,'media'));
  for(const f of mediaList({site:{},posts:[o]}))fs.copyFileSync(join(media,f),join(dir,'media',f));
  const dest=join(dir,o.slug+'.md');fs.writeFileSync(dest,text);return dest;
 }
 if(action==='cfVerify'){
  const {pagesHost,pendingDeployment}=await import('./pages.mjs')
  const {resolveDeployment}=await import('./publication.mjs')
  const {remote}=await import('./remote.mjs')
  const c=db.connections.cf
  if(p.rev!==db.rev||c.project!==p.project||c.accountId!==p.accountId)
    throw Error('项目或账户已改变，请重新核对。')
  const pending=pendingDeployment(db,c)
  if(!pending)throw Error('当前项目没有待核验的部署。')
  if(!pending.deploymentId)throw Error('旧版未保存部署编号，请在 Pages 控制台核对。')
  const state=await remote('cfVerify',c,{secret,fetch:globalThis.fetch,
    expectedPagesHost:pagesHost(pending.url),expectedDeploymentId:pending.deploymentId})
  resolveDeployment(db,pending,state)
  persist()
  return {...state,db}
 }
 const preview=action==='preview',write=['ghPush','cfDeploy','sshPush'].includes(action);
 const ext=/^(gh(Test|Push|Create|List)|cf(Test|Create|Deploy|Domain|DNS|Check)|ssh(Test|Push))$/.test(action);
 if(action==='withdrawPlan'||write){
  const which=write?action:p.channel
  const k={ghPush:'gh',cfDeploy:'cf',sshPush:'ssh'}[which]
  if(!k)throw Error('请选择发布渠道。')
  const config=db.connections[k]
  if(write&&Object.keys(config).some(f=>(p[f]??'')!==config[f]))throw Error('连接设置已改变，请重新确认目标。')
  if(action==='withdrawPlan')return plan(which,config,p.ifNeeded===true)
  if(which!=='sshPush'&&p.withdrawal==null&&db.posts.some(o=>o.status==='ready')&&await plan(which,config,true))
    throw Error('本次发布会撤下已发表文章，请先核对待撤下的文章。')
 }
 async function plan(which,config,ifNeeded=false){
  const sshTarget=which==='sshPush'?(await import('./remote.mjs')).sftpTarget(config):undefined
  return withdrawalPlan(db,which,config,{siteId:localSiteId(root),sshTarget,ifNeeded})
 }
 let removal=null
 if(write&&p.withdrawal!=null){
  removal=await plan(action,db.connections[{ghPush:'gh',cfDeploy:'cf',sshPush:'ssh'}[action]])
  if(p.withdrawal!==removal.token||p.withdrawConfirmed!==true)throw Error('请重新核对待撤下的文章和目标。')
 }
 if(!ext&&!preview&&action!=='export')throw Error('未知操作。');
 if((write||/^(ghCreate|cfCreate|cfDomain|cfDNS)$/.test(action))&&(!p.confirmed||p.rev!==db.rev))throw Error('请重新确认本次操作的范围。');
 let stage,site,dist;
 try{
  if(preview||write||action==='export'){
    if(write){
      const audit=inspect(db,root,{allowEmpty:!!removal})
      if(audit.blocked)throw Error('发布检查未通过，请先解决缺失的文章或图片。')
    }
    if(preview&&p.style)db.site=siteInfo({...db.site,theme:p.style.theme,accent:p.style.accent||'',font:p.style.font||db.site.font,showDate:p.style.showDate??db.site.showDate,showTags:p.style.showTags??db.site.showTags})
    const data=publicData(db,preview&&!p.production,p.focus);
    if((!preview||p.production)&&!data.posts.length&&!removal)throw Error('请先把至少一篇文章设为「可发布」。');
    
    stage=fs.mkdtempSync(join(root,'build-'));site=join(stage,'source');dist=join(stage,'project','dist');
    fs.cpSync(join(app,'site'),site,{recursive:true,filter:f=>!['node_modules','.astro','dist','.git','data.json'].includes(path.basename(f))});
    atomic(join(site,'src/data.json'),JSON.stringify(data,null,2));
    fs.mkdirSync(join(site,'public/media'),{recursive:true});
    for(const f of mediaList(data)){
     if(!fs.existsSync(join(media,f)))throw Error('文章有图片缺失，请重新选择封面或正文图片。');
     fs.copyFileSync(join(media,f),join(site,'public/media',f));
    }
    const project=join(stage,'project');
    fs.cpSync(site,project,{recursive:true});
    fs.symlinkSync(join(app,'node_modules'),join(stage,'node_modules'),'dir');
    const built=spawnSync(process.execPath,[join(app,'node_modules/astro/bin/astro.mjs'),'build'],{cwd:project,env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',NO_COLOR:'1',NO_UPDATE_NOTIFIER:'1',DO_NOT_TRACK:'1'},timeout:120000,encoding:'utf8',maxBuffer:3000000});
    if(built.status!==0||!fs.existsSync(join(dist,'index.html')))throw Error('Astro 未能生成页面。'+String(built.error||built.stderr||built.stdout).slice(-1100));
    if(preview){
      const dest=join(root,'preview'),tmp=join(stage,'previous');
      if(fs.existsSync(dest))fs.renameSync(dest,tmp);
      try{fs.renameSync(dist,dest)}catch(e){if(fs.existsSync(tmp))fs.renameSync(tmp,dest);throw e}
      const post=data.posts.find(o=>o.id===p.focus);return {path:post?'/posts/'+post.slug+'/':'/',count:data.posts.length};
    }
    if(action==='export'){
      const dest=fs.mkdtempSync(join(p.dir,'星笺网站-'));
      fs.cpSync(site,join(dest,'astro'),{recursive:true});fs.cpSync(dist,join(dest,'dist'),{recursive:true});return dest;
    }
  }
  const {remote}=await import('./remote.mjs');
  // Only the reviewed plan may supply retirement paths, never a raw UI list.
  const request={...p};delete request.retireSlugs;
  if(action==='sshPush'&&removal)request.retireSlugs=removal.removed
  const {recordPublication,resolveDeployment}=await import('./publication.mjs')
  let pending
  function submitted(state){
   pending=publishEntry(db,action,p,state,removal?.removed)
   recordPublication(db,pending)
   persist()
  }
  const res=await remote(action,request,{root,site,dist,secret,fetch:globalThis.fetch,
    submitted:action==='cfDeploy'?submitted:undefined,
    siteId:write?localSiteId(root):undefined,expectedGitHub:removal?.expectedGitHub,
    expectedPagesHost:removal?.expectedPagesHost,previousSFTP:db.sftpState});
  if(res.claimRequired)return res;
  if(write){
   if(action==='sshPush'&&res.sftpState)db.sftpState=res.sftpState;
   if(action==='ghPush'){
    // Pin the resolved target in the same write as the commit receipt.
    db.connections.gh.owner=res.owner
    db.connections.gh.branch=res.branch
   }
   if(pending){
    if(res.pending)return {...res,db}
    resolveDeployment(db,pending,res)
   }else recordPublication(db,publishEntry(db,action,p,res,removal?.removed))
   persist();return {...res,db};
  }
  return res;
 }finally{if(stage)fs.rmSync(stage,{recursive:true,force:true,maxRetries:2})}
}
