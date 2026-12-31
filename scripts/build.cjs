'use strict'
const fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'..')
process.chdir(root)
const pkg=require('../app/package.json')
const parts=pkg.version.split('.').map(Number)
const label='V'+parts[0]+'.'+(parts[1]||0)
const dest=path.resolve(process.argv[2]||path.join('release',label))
const name=pkg.productName
if(fs.existsSync(dest))throw Error('目标目录存在，请指定新目录')

function resolveInput(envKey,cliName){
 const index=process.argv.indexOf(cliName)
 const cli=index>=0?process.argv[index+1]:''
 const value=cli||process.env[envKey]||''
 return value&&fs.existsSync(value)?path.resolve(value):''
}
function runtimeTemplate(){
 const explicit=resolveInput('TALK_ELECTRON_RUNTIME','--runtime-template')
 if(explicit)return explicit
 const release=path.join(root,'release')
 const candidates=[]
 for(const entry of fs.readdirSync(release,{withFileTypes:true})){
  if(!entry.isDirectory())continue
  const dir=path.join(release,entry.name)
  try{
   if(fs.statSync(path.join(dir,'resources.pak')).isFile() &&
    fs.readdirSync(dir).some(file=>file.toLowerCase().endsWith('.exe')))candidates.push(dir)
  }catch{}
 }
 candidates.sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)
 if(!candidates.length)throw Error('未找到 Electron 运行模板；请设置 TALK_ELECTRON_RUNTIME 或 --runtime-template')
 return candidates[0]
}
function resedit(){
 const explicit=resolveInput('TALK_RESEDIT_MODULE','--resedit')
 if(explicit)return require(explicit)
 try{return require('./vendor/resedit')}catch{return require('resedit')}
}
function copy(src,target){
 if(!fs.statSync(src).isDirectory())return fs.copyFileSync(src,target)
 fs.mkdirSync(target,{recursive:true})
 for(const file of fs.readdirSync(src)){
  if(file==='__pycache__'||/\.pyc$/i.test(file))continue
  copy(path.join(src,file),path.join(target,file))
 }
}
function copyOptional(src,target){
 if(!src||!fs.existsSync(src))return false
 copy(src,target)
 return true
}

const template=runtimeTemplate()
const templateExe=fs.readdirSync(template).find(file=>file.toLowerCase().endsWith('.exe'))
if(!templateExe)throw Error('Electron 运行模板中缺少 EXE')
fs.mkdirSync(dest,{recursive:true})
for(const entry of fs.readdirSync(template)){
 if(entry==='resources'||entry===templateExe||entry==='debug.log')continue
 copy(path.join(template,entry),path.join(dest,entry))
}

copy(path.join(root,'app'),path.join(dest,'resources','app'))
copy(path.join(root,'assets'),path.join(dest,'resources','app','assets'))
copy(path.join(root,'models','ocr108'),path.join(dest,'resources','app','models','ocr108'))
copy(path.join(root,'models','wav2lip_256.onnx'),path.join(dest,'resources','app','models','wav2lip_256.onnx'))
if(fs.existsSync(path.join(root,'installer','files'))){
 for(const file of fs.readdirSync(path.join(root,'installer','files'))){
  copy(path.join(root,'installer','files',file),path.join(dest,file))
 }
}

const bundled={}
fs.mkdirSync(path.join(dest,'resources','bin'),{recursive:true})
for(const [key,envKey,fileName] of [
 ['ffmpeg','TALK_FFMPEG_SOURCE','ffmpeg.exe'],
 ['ffprobe','TALK_FFPROBE_SOURCE','ffprobe.exe'],
 ['cloudflared','TALK_CLOUDFLARED_SOURCE','cloudflared.exe']
]){
 const source=resolveInput(envKey,'--'+key)
 bundled[key]=copyOptional(source,path.join(dest,'resources','bin',fileName))
}

const portablePython=resolveInput('TALK_PORTABLE_PYTHON','--portable-python')
bundled.python=!!portablePython&&
 fs.existsSync(path.join(portablePython,'python.exe'))&&
 fs.existsSync(path.join(portablePython,'Lib','site-packages','PIL'))&&
 fs.existsSync(path.join(portablePython,'Lib','site-packages','numpy'))&&
 copyOptional(portablePython,path.join(dest,'resources','python'))
if(bundled.python){
 const notice=path.join(dest,'resources','python','THIRD-PARTY-NOTICES.txt')
 if(!fs.existsSync(notice))fs.writeFileSync(notice,'Portable Python and installed third-party packages remain subject to their respective licenses.\r\n')
}

const re=resedit()
const exe=re.NtExecutable.from(fs.readFileSync(path.join(template,templateExe)),{ignoreCert:true})
const res=re.NtExecutableResource.from(exe)
const ico=re.Data.IconFile.from(fs.readFileSync('assets/mark.ico'))
const grp=res.entries.find(entry=>entry.type===14)
re.Resource.IconGroupEntry.replaceIconsForResource(res.entries,grp?.id||101,grp?.lang||1033,ico.icons.map(item=>item.data))
const version=re.Resource.VersionInfo.fromEntries(res.entries)[0]
version.setFileVersion(parts[0],parts[1]||0,parts[2]||0,0,1033)
version.setProductVersion(parts[0],parts[1]||0,parts[2]||0,0,1033)
for(const language of version.getAllLanguagesForStringValues()){
 version.setStringValues(language,{
  FileDescription:name,ProductName:name,OriginalFilename:name+'.exe',InternalName:name,
  CompanyName:'',ProductVersion:pkg.version
 })
}
version.outputToResourceEntries(res.entries)
res.outputResource(exe)
fs.writeFileSync(path.join(dest,name+'.exe'),Buffer.from(exe.generate()))

const info={
 version:pkg.version,
 product:name,
 builtAt:new Date().toISOString(),
 bundled,
 optionalExternalModelsIncluded:false,
 excluded:['user data','API keys','accounts','logs','local voice weights','local text model','local ASR model']
}
fs.writeFileSync(path.join(dest,'build-info.json'),JSON.stringify(info,null,2))
console.log(dest,name,JSON.stringify(bundled))
