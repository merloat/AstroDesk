import {validContact} from '../site/src/contact.mjs';
import fs from 'node:fs';
import {localSiteId,withdrawalPlan,publishEntry} from './publication.mjs';
import {recoverRestore,loadLibrary,backupSize,verifyMedia,previewRestore} from './data.mjs';
import {withLibraryLock,initialize} from './library.mjs';
import {saveFolder,replacePreview} from './storage.mjs';
import {rememberBackup,recoveryInfo,readDraft,restoreDraftImages,writeDraftFile,mediaAudit,isolateMedia,exactRepair,storeImage,historyMedia,validSnapshot} from './health.mjs';
import {spaces,favorite,palette,inspect} from './studio.mjs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {id,now,siteInfo,postInfo,connections,seed,checkPosts,mediaList,mediaRE,publicData,atomic,json,backup,restore,previewBackup} from './data.mjs';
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
 if(action==='publishURLCheck')return (await import('./url-check.mjs')).publishURLCheck(p);
 if(action==='diagnosticExport'){
  if(p.confirmed!==true)throw Error('请先确认导出本地诊断。');
  const {diagnosticText}=await import('./diagnostics.mjs');
  const text=diagnosticText(p.info);
  if(p.preview!==text)throw Error('诊断信息已变化，请重新预览。');
  const folder=saveFolder(root,p.dir);
  const dest=fs.mkdtempSync(join(folder,'星笺诊断-'));
  fs.writeFileSync(join(dest,'诊断.txt'),text,{flag:'wx',mode:0o600});
  return dest
 }
 if(action==='releaseCheck')return (await import('./updates.mjs')).releaseCheck(p);
 if(action==='workspaceCreate'&&p.rescue===true&&p.confirmed===true)
  return spaces(action,{title:p.title,sample:false},{root,app,legacy});
 if(action==='workspaceList')return spaces(action,p,{root,app,legacy});
 if(action==='previewBackup')return previewBackup(p.path);
 if(action==='previewRestore')return previewRestore(p.path,p.stamp);
 if(action==='restore'&&p.newSpace===true)return restore(root,p.path,null,{newSpace:true,stamp:p.stamp});
 if(action==='rescueDraft'){
  if(typeof p.html!=='string'||!path.isAbsolute(p.dir))throw Error('请先选择一个本机文件夹。');
  const dest=fs.mkdtempSync(join(saveFolder(root,p.dir),'星笺未保存稿-'));
  // Preserve the exact editor contents and metadata, not a truncated or executed document.
  const target=join(dest,'未保存稿.json')
  writeDraftFile(target,JSON.stringify({format:'AstroDesk-draft',title:p.title||'',html:p.html,text:p.text||'',fields:p.fields||{}},null,2))
  writeDraftFile(join(dest,'全文.txt'),(p.title||'')+'\n\n'+(p.text||''))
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
 if(!existing)initialize(root,app,seed,p.rev);
 for(const dir of [root,history,media,join(root,'backups')]){
  fs.mkdirSync(dir,{recursive:true});
  if(!fs.lstatSync(dir).isDirectory())throw Error('资料库目录异常，请保留原文件并检查文件夹。');
 }
 const db=loadLibrary(file);
 if(p.rev!==undefined&&db.rev!==p.rev)throw Error('资料已由另一个窗口更新。请保留未保存内容，写作时点「处理冲突」继续。');
 function persist(){
  checkPosts(db.posts);db.rev++;atomic(file,JSON.stringify(db));return db;
 }
 function oldPost(){const a=db.posts.find(q=>q.id===p.id);if(!a)throw Error('找不到这篇文章。');return a}
 const samePost=(a,b)=>JSON.stringify({...a,updated:0})===JSON.stringify({...b,updated:0});
 function readSnapshot(file,o){
  try{
   if(!fs.lstatSync(file).isFile())return null;
   const row=json(file);
   if(validSnapshot(row,o.id))return row;
  }catch{}
  // A torn snapshot must not prevent saving the current draft or accessing
  // older versions. Leave the damaged file in place for manual recovery.
  return null;
 }
 function snap(o,explicit=false){
  if(!o||o.status==='sample'||(!o.title&&!o.html))return;
  const dir=join(history,o.id);fs.mkdirSync(dir,{recursive:true});
  if(!fs.lstatSync(dir).isDirectory())throw Error('文章历史目录异常。请检查资料库后再保存。');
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
 if(action==='recoveryInfo')return recoveryInfo(root,p.deep===true,p.offset);
 if(action==='historyMedia'){
  const post=postInfo(p.post);
  if(p.rev!==db.rev||post.id!==oldPost().id)throw Error('文章已变化，请重新检查历史版本。');
  return historyMedia(root,post);
 }
 function flagRecovery(id,origin){
  const records=Array.isArray(db.recoveryDrafts)?db.recoveryDrafts:[];
  db.recoveryDrafts=[{id,origin,time:now()},...records.filter(x=>x?.id!==id)].slice(0,80);
 }
 if(action==='importDraft'){
  if(p.rev!==db.rev)throw Error('请重新核对当前站点。');
  const {post,missing,stamp,roles}=await readDraft(root,p.path);
  if(p.stamp!==undefined&&p.stamp!==stamp)throw Error('应急稿或图片已变化，请重新选择并核对。');
  if(p.preview||missing.length&&!p.confirmed)return {title:post.title,missing,roles,stamp};
  if(missing.length){
   if(p.confirmed!==true||p.stamp!==stamp)throw Error('请先核对应急稿中缺少的图片。');
   await restoreDraftImages(root,db,p,post,missing,decodeImage);
  }
  await verifyMedia(root,{site:{},posts:[post]});
  db.posts.unshift(post);
  flagRecovery(post.id,'import');
  return {db:persist(),id:post.id,missing};
 }
 if(action==='appearance'){if(['auto','light','dark','wheat','bamboo'].includes(p.mode))atomic(join(root,'appearance.txt'),p.mode);return true}
 if(action==='savePost'){
   const v=postInfo({...p.post,updated:now()});const at=db.posts.findIndex(o=>o.id===v.id);
   const before=db.posts[at];
   if(p.historyRestore){
    if(!before||p.rev!==db.rev||!p.manual||v.slug!==before.slug||v.status!=='draft')throw Error('请重新核对要恢复的历史版本。');
    if(p.textOnly){
     v.cover=v.coverAlt='';
     v.html=v.html.replace(/<img\b[^>]*>/gi,'');
    }
    // Recheck under lock, including after the user has reviewed the dialog.
    await verifyMedia(root,{site:{},posts:[v]});
   }
   if(at<0)db.posts.unshift(v);else db.posts[at]=v;
   if(at<0&&v.status==='draft'&&p.conflictCopy===true)flagRecovery(v.id,'conflict');
   if(v.status!=='draft'&&Array.isArray(db.recoveryDrafts))db.recoveryDrafts=db.recoveryDrafts.filter(x=>x?.id!==v.id);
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
 if(action==='archiveHistory')return (await import('./archive.mjs')).archiveHistory(history,oldPost(),p.dir);
 if(action==='history'){
  const o=oldPost(),dir=join(history,o.id);
  if(!fs.existsSync(dir))return p.stats?{versions:[],files:0,bytes:0,damagedHistory:0,checkedAt:now()}:[];
  if(!fs.lstatSync(dir).isDirectory())throw Error('文章历史目录异常，请检查原文件。');
  const files=fs.readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort().reverse();
  const versions=[],offset=Number.isSafeInteger(p.offset)&&p.offset>=0?p.offset:0;
  const limit=Number.isSafeInteger(p.limit)&&p.limit>0?Math.min(100,p.limit):100;
  let found=false,index=0,damagedHistory=0,bytes=0;
  for(const name of files){
   const file=join(dir,name);
   if(p.stats)try{bytes+=fs.lstatSync(file).size}catch{damagedHistory++;continue}
   const row=readSnapshot(file,o);
   if(!row){damagedHistory++;continue}
   if(versions.length===limit)continue;
   let valid;
   try{valid=postInfo(row)}catch{damagedHistory++;continue}
   const skip=!found&&samePost(valid,o);found=true;
   if(skip||index++<offset)continue;
   versions.push(valid);
   if(versions.length===limit&&!p.stats)break;
  }
  if(files.length&&!found&&!p.stats)throw Error('历史版本无法读取。当前文章仍可保存，请保留原文件并检查整站备份。');
  if(p.stats)return {versions,unreadable:files.length>0&&!found,damagedHistory,checkedAt:now(),files:files.length,bytes};
  return versions;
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
 if(action==='preflight'){
  const report=inspect(db,root);
  await verifyMedia(root,publicData(db,false),report);
  return report;
 }
 if(action==='saveConnections'){db.connections=connections(p.connections);return persist()}
 if(action==='mediaAudit')return mediaAudit(root,db);
 if(action==='mediaIsolate')return isolateMedia(root,db,p);
 if(action==='listMedia')return fs.readdirSync(media,{withFileTypes:true}).filter(f=>f.isFile()&&mediaRE.test('/media/'+f.name)).map(f=>{const s=fs.lstatSync(join(media,f.name));return {src:'/media/'+f.name,bytes:s.size,mtime:s.mtimeMs}}).sort((a,b)=>b.mtime-a.mtime);
 if(action==='importImage')return storeImage(root,db,p,exactRepair(p,app)||await decodeImage(p));
 async function decodeImage(p){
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
   return out;
 }
 if(['autoEnable','autoDisable','autoInfo','autoTick','autoNow','autoVerify'].includes(action)){
  const {automatic}=await import('./automatic.mjs')
  return automatic(root,db,action,p)
 }
 if(action==='backupSize'){
  const info=backupSize(root,db);
  if(p.dir){
   const disk=fs.statfsSync(saveFolder(root,p.dir));
   info.freeBytes=disk.bavail*disk.bsize;
  }
  return info;
 }
 if(action==='backup'){
  const dest=await backup(root,db,p.dir);
  rememberBackup(root,dest);
  return dest;
 }
 if(action==='restore')return restore(root,p.path,db,{stamp:p.stamp});
 if(action==='markdown'){
  const o=oldPost();
  await verifyMedia(root,{site:{},posts:[o]});
  const dir=fs.mkdtempSync(join(saveFolder(root,p.dir),'星笺文章-'));
  const Turndown=(await import('turndown')).default;
  const md=new Turndown({headingStyle:'atx',codeBlockStyle:'fenced',emDelimiter:'*'});
  md.addRule('underline',{filter:'u',replacement:c=>'<u>'+c+'</u>'});
  // Turndown calls escape only for ordinary text nodes, not code or URLs.
  // Literal HTML and entity examples must stay visible after Astro renders.
  const escapeText=md.escape.bind(md);
  md.escape=value=>escapeText(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/~/g,'&#126;')
   // Astro's smart punctuation otherwise turns <!-- --> into <!– –>.
   .replace(/-{2,}|\.{3,}|["']/g,part=>[...part].map(c=>'&#'+c.charCodeAt(0)+';').join(''));
  // Chinese words can touch emphasis on both sides. Underscores then
  // become literal, and even asterisks may fail at punctuation boundaries.
  for(const [tag,filter,mark] of [['strong',['b','strong'],'**'],['em',['em','i'],'*'],['del',['s','del'],'~~']]){
   md.addRule(tag+'Boundary',{filter,replacement(content){
     if(!content.trim())return '';
     return /^[\p{P}\p{S}]|[\p{P}\p{S}]$/u.test(content)
      ? '<'+tag+'>'+content+'</'+tag+'>' : mark+content+mark;
   }});
  }
  // Markdown headings alone cannot carry an author's existing fragment ID.
  md.addRule('anchoredHeading',{filter:node=>/^H[1-4]$/.test(node.nodeName)&&node.hasAttribute('id'),
    replacement:(_,node)=>'\n\n'+node.outerHTML+'\n\n'});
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
 if(action==='ghVerify'||action==='sshVerify'){
  const {pendingTransfer}=await import('./pages.mjs')
  const {previousSFTP,previousEntry,resolveTransfer}=await import('./publication.mjs')
  const {remote,sftpTarget}=await import('./remote.mjs')
  const git=action==='ghVerify',config=db.connections[git?'gh':'ssh']
  if(p.rev!==db.rev||Object.keys(config).some(f=>(p[f]??'')!==config[f]))
    throw Error('连接或站点已改变，请重新核对。')
  const siteId=localSiteId(root),target=git?null:sftpTarget(config)
  const job=pendingTransfer(db,git?'ghPush':'sshPush',config)
  if(!job||(!git&&job.siteId!==siteId))throw Error('当前目标没有待核验的记录。请核对上次使用的账号、分支或目录。')
  const state=await remote(action,config,{secret,root,siteId,fetch:globalThis.fetch,
    githubRecord:actual=>previousEntry(db,'ghPush',actual),
    pendingSFTP:job,previousSFTP:git?null:previousSFTP(db,siteId,target,true)})
  const receipt=resolveTransfer(db,job,state,{checked:true})
  persist()
  if(git)return {db,url:receipt.url,pending:false,message:receipt.reconciled?
    '分支已指向其他提交。已根据托管源码重建文章清单，请查看差异后再同步。':
    '已确认 GitHub 当前分支与提交编号一致。源码同步成功，网站部署状态请另行核对。'}
  return {db,pending:state.pending,partial:state.partial,message:state.message,progress:state.progress}
 }
 if(action==='cfVerify'||action==='cfReconcile'||action==='cfArchive'){
  const {pagesHost,pendingDeployment}=await import('./pages.mjs')
  const {resolveDeployment,reconcileDeployment,archiveDeployment}=await import('./publication.mjs')
  const {remote}=await import('./remote.mjs')
  const c=db.connections.cf
  if(p.rev!==db.rev||c.project!==p.project||c.accountId!==p.accountId)
    throw Error('项目或账户已改变，请重新核对。')
  const pending=pendingDeployment(db,c)
  if(!pending)throw Error('当前项目没有待核验的部署。')
  if(!pending.deploymentId)throw Error('旧版未保存部署编号，请在 Pages 控制台核对。')
  if(action==='cfArchive'){
    archiveDeployment(db,pending,p)
    persist()
    return {db,message:'旧任务已归档为结果未知，未操作远端。下次发布会重新读取并确认当前项目。'}
  }
  if(action==='cfReconcile'&&(!pending.reconcile?.current||p.current!==pending.reconcile.current||
      p.prior!==pending.deploymentId||p.confirmed!==true))
    throw Error('请核对待确认的部署和当前正式部署编号。')
  const state=await remote(action,c,{secret,fetch:globalThis.fetch,
    reviewChangedHost:p.checkHost===true,
    expectedPagesHost:pagesHost(pending.url),expectedDeploymentId:pending.deploymentId,
    expectedCurrent:pending.reconcile?.current})
  if(action==='cfReconcile'){
    const actual=reconcileDeployment(db,pending,state)
    persist()
    return {db,url:state.url,message:'已核对当前正式部署，未上传文件。'+
      (actual.estimated?'当前部署缺少完整清单，下一次发布前请在控制台核对将被替换的内容。':'已恢复此部署对应的发布清单。')}
  }
  resolveDeployment(db,pending,state)
  persist()
  return {...state,db}
 }
 const preview=action==='preview',write=['ghPush','cfDeploy','sshPush'].includes(action);
 const ext=/^(gh(Test|Push|Create|List)|cf(Test|Create|Deploy|Domain|DNS|Check)|ssh(Test|Push))$/.test(action);
 const reviewing={ghReview:'ghPush',cfReview:'cfDeploy',publicationReview:'sshPush'}[action]
 let removal=null,review,sshState,expectedGitHub,expectedPagesHost,reviewedPages
 if(action==='withdrawPlan'||write||reviewing){
  const which=reviewing||(write?action:p.channel)
  const k={ghPush:'gh',cfDeploy:'cf',sshPush:'ssh'}[which]
  if(!k)throw Error('请选择发布渠道。')
  const config=db.connections[k]
  if((write||reviewing)&&Object.keys(config).some(f=>(p[f]??'')!==config[f]))throw Error('连接设置已改变，请重新确认目标。')
  if(((write||reviewing)&&p.rev!==db.rev)||(write&&p.confirmed!==true))
    throw Error('请重新确认本次操作的范围。')
  const {publicationReview,previousSFTP,previousEntry}=await import('./publication.mjs')
  const {pagesHost}=await import('./pages.mjs')
  const {remote,sftpTarget}=await import('./remote.mjs')
  const siteId=localSiteId(root),sshTarget=k==='ssh'?sftpTarget(config):undefined
  const git=k==='gh',cf=k==='cf',needsReview=!!reviewing||p.review!=null
  // A blank GitHub owner/branch is a request to resolve defaults, never a
  // wildcard. The reviewed target must match again at commit time.
  let resolved,actual=config
  if(git){
    resolved=await remote('ghReview',config,{siteId,secret,fetch:globalThis.fetch,
      githubRecord:target=>previousEntry(db,'ghPush',target)})
    actual={...config,owner:resolved.owner,branch:resolved.branch}
  }
  const plan=ifNeeded=>withdrawalPlan(db,which,actual,{siteId,sshTarget,resolved,ifNeeded})
  if(action==='withdrawPlan')return plan(p.ifNeeded===true)
  if(needsReview){
    if(cf)resolved=await remote('cfReview',config,{secret,fetch:globalThis.fetch})
    if(k==='ssh'&&(!config.host||!config.user||!config.path))throw Error('请先填好主机名、用户名和网站目录。')
    review=publicationReview(db,which,actual,{siteId,sshTarget,resolved,retire:p.retire===true})
    if(reviewing)return review
    if(p.review!==review.review)throw Error('上次核对后目标或发布清单已有变化，请重新查看差异。')
    if((review.changedHost||review.estimated||review.changedDeployment)&&p.confirmTarget!==true)
      throw Error('当前正式地址或部署已发生变化，请核对后再发布。')
  }
  if(p.withdrawal!=null){
    removal=plan(false)
    if(p.withdrawal!==removal.token||p.withdrawConfirmed!==true)throw Error('请重新核对待撤下的文章和目标。')
  }else if(which!=='sshPush'&&db.posts.some(o=>o.status==='ready')&&plan(true)){
    throw Error('本次发布会撤下已发表文章，请先核对待撤下的文章。')
  }
  if(review&&(review.withdrawal?.token||null)!==(p.withdrawal??null))
    throw Error('待撤下清单有变化，请重新核对。')
  if(git){
    expectedGitHub={...resolved,allowInit:!removal}
  }else if(cf){
    const prior=previousEntry(db,which,config)
    if(!review&&prior?.estimated)throw Error('当前部署缺少完整清单，请核对差异后确认发布。')
    expectedPagesHost=review?.resolved.host||removal?.expectedPagesHost||pagesHost(prior?.url)||undefined
    reviewedPages=review?.resolved
  }else {
    sshState=previousSFTP(db,siteId,sshTarget)
    if(sshState?.pending)throw Error('上次上传可能未完成，请先点「重新核验」。')
  }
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
    const data=preview&&p.practice?(await import('./exercise.mjs')).exercise(p.practice):publicData(db,preview&&!p.production,p.focus);
    await verifyMedia(root,data);
    if((!preview||p.production)&&!data.posts.length&&!removal)throw Error('请先把至少一篇文章设为「可发布」。');
    
    stage=fs.mkdtempSync(join(root,'build-'));site=join(stage,'source');dist=join(stage,'project','dist');
    fs.cpSync(join(app,'site'),site,{recursive:true,filter:f=>!['node_modules','.astro','dist','.git','data.json'].includes(path.basename(f))});
    await (await import('./size.mjs')).writeSiteData(site,data);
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
      const retained=replacePreview(root,dist);
      const post=data.posts.find(o=>o.id===p.focus);return {path:post?'/posts/'+post.slug+'/':'/',count:data.posts.length,retained};
    }
    if(action==='export'){
      const dest=fs.mkdtempSync(join(saveFolder(root,p.dir),'星笺网站-'));
      fs.cpSync(site,join(dest,'astro'),{recursive:true});fs.cpSync(dist,join(dest,'dist'),{recursive:true});return dest;
    }
  }
  const {remote}=await import('./remote.mjs');
  // Only the reviewed plan may supply retirement paths, never a raw UI list.
  const request={...p};delete request.retireSlugs;
  if(action==='sshPush'&&removal)request.retireSlugs=removal.removed
  const {recordPublication,resolveDeployment,resolveTransfer}=await import('./publication.mjs')
  let pending
  function submitted(state){
   const job=publishEntry(db,action,p,state,removal?.removed,review?.changes)
   if(action==='ghPush'){
     db.connections.gh.owner=state.owner
     db.connections.gh.branch=state.branch
   }
   recordPublication(db,job)
   persist()
   pending=job
  }
  let res
  try{
   res=await remote(action,request,{root,site,dist,secret,fetch:globalThis.fetch,
     expectedArticles:write?db.posts.filter(o=>o.status==='ready').map(({slug,title})=>({slug,title})):undefined,
     submitted:write?submitted:undefined,
     siteId:write?localSiteId(root):undefined,expectedGitHub,expectedPagesHost,reviewedPages,previousSFTP:sshState})
  }catch(error){
   if(!pending)throw error
   return {db,pending:true,message:'未取得完整回执，部分内容可能已传送。已保留清单，请先点「重新核验」，不要重复发布。'}
  }
  if(res.claimRequired)return res;
  if(write){
   if(action==='ghPush'){
    // Pin the resolved target in the same write as the commit receipt.
    db.connections.gh.owner=res.owner
    db.connections.gh.branch=res.branch
   }
   if(pending){
    if(action==='cfDeploy'){
      if(!res.pending||res.reconcile)resolveDeployment(db,pending,res)
      else return {...res,db}
    }else resolveTransfer(db,pending,res)
   }else recordPublication(db,publishEntry(db,action,p,res,removal?.removed,review?.changes))
   if(action==='sshPush'&&!pending&&res.sftpState)db.sftpState=res.sftpState;
   persist();return {...res,db};
  }
  return res;
 }finally{if(stage)fs.rmSync(stage,{recursive:true,force:true,maxRetries:2})}
}
