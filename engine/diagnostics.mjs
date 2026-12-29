// Only stable categories cross the export boundary. No arbitrary exception
// messages, identifiers, environment variables or user-entered strings.
const stages={
 library:'资料库',writing:'写作',settings:'设置',backup:'备份与恢复',preview:'预览与导出',
 publish:'发布与核对',media:'素材',api:'在线服务',other:'本机操作',none:'未记录失败'
}
const issues={
 NONE:'无',SPACE:'请检查剩余磁盘空间',ACCESS:'请检查文件访问权限',REVISION:'请核对另一窗口的更改',
 FILE:'请检查原文件和外部磁盘',CONNECTION:'请检查网络或服务状态',INPUT:'请核对填写内容',
 UNAVAILABLE:'请查看应用内的具体提示'
}
export function problem(action,message){
 const stage=/^(?:workspace|switchSpace|load)/.test(action)?'library':
 /^(?:saveSite|saveConnections|appearance)/.test(action)?'settings':
 /^(?:savePost|history|deletePost|trash|duplicate)/.test(action)?'writing':
 /^(?:backup|recovery|auto|restore|rescue|importDraft|previewBackup|previewRestore)/.test(action)?'backup':
 /^(?:preview|export)/.test(action)?'preview':/^(?:gh|cf|ssh|publish|preflight)/.test(action)?'publish':
 /^(?:importImage|media|listMedia)/.test(action)?'media':/^(?:catalog|ai|release)/.test(action)?'api':'other'
 const code=/磁盘空间|ENOSPC/.test(message)?'SPACE':/权限|EACCES|EPERM/.test(message)?'ACCESS':
 /另一个窗口|版本冲突/.test(message)?'REVISION':/损坏|缺少|找不到|不可用|ENOENT/.test(message)?'FILE':
 /超时|网络|连接失败/.test(message)?'CONNECTION':/请输入|填写|格式/.test(message)?'INPUT':'UNAVAILABLE'
 return {stage,code}
}
function exact(table,k,fallback){return typeof k==='string'&&Object.hasOwn(table,k)?k:fallback}
function version(v){return typeof v==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-rc\.\d{1,3})?$/.test(v)?v:'未知'}
export function diagnosticText(info={}){
 const stage=exact(stages,info.stage,'other'),code=exact(issues,info.code,'UNAVAILABLE')
 const states={ok:'通过',off:'未开启',attention:'需要处理',unknown:'未检查',empty:'暂无内容',pending:'待核验',clear:'暂无待核验',failed:'无法读取',loaded:'已打开'}
 const state=k=>states[exact(states,k,'unknown')]
 return ['星笺 · 本地诊断','应用版本　'+version(info.app),'Astro　'+version(info.astro),
  '资料库　'+state(info.library),'自动备份　'+state(info.backup),'发布检查　'+state(info.check),
  '待核验任务　'+state(info.pending),'本次会话最近失败　'+stages[stage],
  '错误码　'+code,'建议　'+issues[code]].join('\n')+'\n'
}
