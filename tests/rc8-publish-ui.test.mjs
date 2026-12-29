import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {pendingDeployment,pendingTransfer,publicationList,projectAddress} from '../engine/pages.mjs'
import {connections} from '../engine/data.mjs'

const source=readFileSync(new URL('../app-src.js',import.meta.url),'utf8')
const section=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)))
const gh={owner:'writer',repo:'blog',branch:'main'}
const ssh={host:'host.invalid',user:'demo',port:'22',path:'/site'}
const cf={accountId:'c'.repeat(32),project:'garden'}
function screen(connTab,targets=[],posts=[]){
 const db={connections:connections({gh,ssh,cf}),posts,publishLog:[],publishTargets:targets,site:{},rev:1}
 const fields=Object.fromEntries(Object.entries(db.connections[connTab]).map(([k,v])=>[k,{value:v}]))
 const account={},controls={},picker={},calls=[]
 let initial=''
 const ctx={db,connTab,page:'publish',ephemeral:{gh:'',cf:''},tokens:{},projects:[],publishedMessage:{},cfURL:'',connDirty:false,
  pendingDeployment,pendingTransfer,publicationList,projectAddress,URL,fmt:x=>x,ready:()=>db.posts,esc:s=>s,hint:s=>s,input:()=>'',label:()=>'',pane:(title,s)=>s,
  btn:(key,text)=>'<button data-do="'+key+'">'+text+'</button>',head:()=>{},previewBtn:()=>'',enhancePicker:()=>{},checklist:()=>'',busy:(_,fn)=>fn(),
  $:s=>s==='#account'?account:s==='#chooseRepo'?picker:fields[s.slice(1)],$$:()=>[],val:id=>fields[id]?.value||'',
  html:(s,value)=>{if(s==='#body'){initial=value;delete controls.value}else if(s==='#publishActions')controls.value=value},
  saveForm:async(_,read)=>Object.assign(db,read(db)),ask:async()=>false,call:async(a,p)=>{calls.push({a,p});return {status:404,message:'找不到页面'}}}
 vm.runInNewContext(section('const tabTitles=','function checklist()')+section('function publish(){','function uploadNote()'),ctx)
 ctx.publish()
 return {ctx,db,picker,calls,read:()=>controls.value??initial,
  edit(id,value){fields[id].value=value;account.oninput({target:{id,value}})}}
}
test('GitHub 本机没有发布记录且无可发布文章时仍可只读核对托管清单',()=>{
 const ui=screen('gh')
 assert.match(ui.read(),/retire:ghPush.*只读核对仓库/)
 assert.doesNotMatch(ui.read(),/remote:ghPush/)
 assert.equal(ui.calls.length,0)
})
test('手动切换仓库、下拉选中与保存时更新待核验按钮，不重建令牌输入',async()=>{
 const ui=screen('gh',[{action:'ghPush',pending:true,jobId:'one',full:'writer/old',branch:'main'}],[{slug:'post'}])
 assert.match(ui.read(),/remote:ghPush/)
 ui.edit('repo','old')
 assert.match(ui.read(),/remote:ghVerify/)
 assert.doesNotMatch(ui.read(),/remote:ghPush|retire:ghPush/)
 ui.edit('branch','new')
 assert.match(ui.read(),/remote:ghPush/)
 vm.runInNewContext("repos=[{owner:'writer',repo:'old',branch:'main'}]",ui.ctx)
 ui.picker.onchange({target:{value:'0'}})
 assert.match(ui.read(),/remote:ghVerify/)
 await ui.ctx.saveConn()
 assert.equal(ui.db.connections.gh.repo,'old')
 assert.match(ui.read(),/remote:ghVerify/)
 assert.equal(ui.calls.length,0)
})
test('SFTP 切换主机、端口和专用目录后立即刷新核验操作',async()=>{
 const ui=screen('ssh',[{action:'sshPush',pending:true,jobId:'two',target:'demo@host.invalid:2222/blog'}])
 assert.match(ui.read(),/remote:sshPush/)
 ui.edit('port','2222')
 ui.edit('path','/blog/')
 assert.match(ui.read(),/remote:sshVerify/)
 assert.doesNotMatch(ui.read(),/remote:sshPush/)
 ui.edit('host','other.invalid')
 assert.match(ui.read(),/remote:sshPush/)
 ui.edit('host','HOST.INVALID')
 await ui.ctx.saveConn()
 assert.match(ui.read(),/remote:sshVerify/)
 assert.equal(ui.calls.length,0)
})
test('Pages 同名异址时保留暂停和归档入口，不能直接再次发布',()=>{
 const ui=screen('cf',[{action:'cfDeploy',accountId:cf.accountId,target:cf.project,pending:true,url:'https://garden.pages.dev',
  deploymentId:'then',reconcile:{reason:'address',host:'new.pages.dev',current:'now'}}])
 assert.match(ui.read(),/cfArchive/)
 assert.match(ui.read(),/remote:cfVerify/)
 assert.doesNotMatch(ui.read(),/remote:cfDeploy|remote:cfReconcile/)
 ui.edit('project','other')
 assert.doesNotMatch(ui.read(),/cfArchive/)
 assert.match(ui.read(),/remote:cfDeploy/)
})
test('复查使用原域名，未知和 HTTP 仅提示。必须单独确认以后才发起一次网址核验',async()=>{
 const ui=screen('cf')
 const row=ui.ctx.publicationRow({action:'sshPush',target:'demo@host.invalid:22/site',siteURL:'https://new.example.org',generated:true,
  withdrawn:['spring','summer','fall'],withdrawnURLs:{spring:'https://old.example.org',summer:'http://plain.example.org',fall:''}})
 assert.match(row,/原域名未知/)
 assert.match(row,/HTTP 地址仅供复制/)
 assert.match(row,/网址复核/)
 assert.match(row,/需自行核对/)
 assert.doesNotMatch(row,/正式部署已核验/)
 const links=[...row.matchAll(/verifyOld:([^"]+)/g)].map(m=>decodeURIComponent(m[1]))
 assert.deepEqual(links,['https://old.example.org/posts/spring/'])
 assert.doesNotMatch(row,/urlCheck:http%3A/)
 assert.equal(ui.calls.length,0)
 ui.ctx.connTab='log'
 const nodes={'.urlStep':{},'.pubCheck':{}}
 const el={closest:()=>({querySelector:k=>nodes[k],isConnected:true})}
 const action=()=>ui.ctx.checkPublishedURL(encodeURIComponent(links[0]),el)
 await action()
 assert.equal(ui.calls.length,0)
 ui.ctx.ask=async()=>true
 await action()
 assert.equal(ui.calls.length,1)
 assert.equal(ui.calls[0].a,'publishURLCheck')
 assert.deepEqual({...ui.calls[0].p},{url:links[0],confirmed:true})
 assert.equal(nodes['.urlStep'].textContent,'HTTP 404')
 assert.match(nodes['.pubCheck'].textContent,/old.example.org/)
})
