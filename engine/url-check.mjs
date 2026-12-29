// Check only the address explicitly reviewed by the user. Never follow redirects
// or send credentials. Pin the connection to the validated DNS answer.
import https from 'node:https'
import {lookup} from 'node:dns/promises'
import {BlockList,isIP} from 'node:net'
const denied=new BlockList()
for(const prefix of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']){
 const [ip,bits]=prefix.split('/')
 denied.addSubnet(ip,+bits)
}
const publicV6=new BlockList()
publicV6.addSubnet('2000::',3,'ipv6')
for(const [ip,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]])denied.addSubnet(ip,bits,'ipv6')
export function isPublicIP(ip){
 switch(isIP(ip)){
  case 4:return !denied.check(ip)
  case 6:return publicV6.check(ip,'ipv6')&&!denied.check(ip,'ipv6')&&!ip.includes('%')
  default:return false
 }
}
function request(url,address,signal){
 return new Promise((resolve,reject)=>{
  const req=https.request(url,{method:'HEAD',agent:false,family:isIP(address),signal,
   lookup:(host,opt,done)=>done(null,address,isIP(address)),
   headers:{'User-Agent':'AstroDesk/2 (manual link check)','Cache-Control':'no-cache'}
  },res=>{res.resume();resolve(res.statusCode)})
  req.on('error',reject)
  req.end()
 })
}
export async function publishURLCheck({url,confirmed},{resolve=lookup,head=request,timeout=10000}={}){
 if(confirmed!==true)throw Error('请先确认要检查的网址。')
 let u
 try{u=new URL(url)}catch{}
 if(typeof url!=='string'||url.length>2048||!u||!/^\/(posts\/[a-z0-9-]+\/)?$/.test(u.pathname)||u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash||
   !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(u.hostname)||
   /\.(local|localhost|internal|home|lan|onion|invalid|test|alt|arpa)$/i.test(u.hostname))
  throw Error('只检查公开的 HTTPS 网址，请去掉端口、账号和参数。')
 const controller=new AbortController()
 let timer
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('网址检查超时，请稍后再试。'));controller.abort()},timeout)})
 try{
  const list=await Promise.race([resolve(u.hostname,{all:true}),deadline]).catch(()=>null)
  if(!list?.length)throw Error('暂时无法解析网址，请核对域名和网络连接。')
  if(list.some(x=>!isPublicIP(x.address)))throw Error('仅支持公开网址，已停止检查。')
  const ip=(list.find(x=>x.family===4)||list[0]).address
  const status=await Promise.race([head(u,ip,controller.signal),deadline]).catch(()=>0)
  if(!status)throw Error('未收到有效响应，请核对网络和 HTTPS 证书后重试。')
  const ok=status>=200&&status<300
  const detail=ok?'服务器已响应，请打开网页确认实际内容。':status<400?'网址已跳转，未跟随跳转。':
   [404,410].includes(status)?'该地址暂时找不到页面，请同时检查旧域名和缓存。':
   status===405?'此站不支持 HEAD 检查，请用浏览器核对。':'请用浏览器核对地址和访问限制。'
  return {ok,status,message:'HTTP '+status+' · '+detail}
 }finally{clearTimeout(timer)}
}
