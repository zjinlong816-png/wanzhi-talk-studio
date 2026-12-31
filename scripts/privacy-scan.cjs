'use strict'
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto')
const release=path.resolve(process.argv[2]||'release/V1.19')
const reportIndex=process.argv.indexOf('--report')
const report=reportIndex>=0?path.resolve(process.argv[reportIndex+1]):''
if(!fs.existsSync(release))throw Error('发布目录不存在：'+release)

const projectRoot=path.resolve(__dirname,'..'),hubRoot=path.resolve(projectRoot,'..','..')
const dynamicTerms=[
 os.homedir(),os.homedir().replace(/\\/g,'/'),
 projectRoot,projectRoot.replace(/\\/g,'/'),
 hubRoot,hubRoot.replace(/\\/g,'/')
]
let extraTerms=[]
const termsFile=process.env.TALK_PRIVACY_FORBIDDEN_FILE
if(termsFile){
 const rows=JSON.parse(fs.readFileSync(path.resolve(termsFile),'utf8'))
 if(!Array.isArray(rows)||rows.some(row=>typeof row!=='string'||!row.trim()))throw Error('隐私词表格式无效。')
 extraTerms=rows.map(row=>row.trim())
}
const forbiddenText=[...new Set([...dynamicTerms,...extraTerms])]
const textExt=/\.(?:c?js|mjs|jsx|ts|tsx|json|md|txt|html?|css|py|ps1|cmd|bat|ya?ml|ini|cfg)$/i
const secretPatterns=[
 /sk-[A-Za-z0-9_-]{20,}/g,
 /Bearer\s+[A-Za-z0-9._-]{20,}/g,
 /(?:Authorization|X-API-Key)\s*[:=]\s*["'][A-Za-z0-9._-]{16,}["']/gi,
 /(?:api[_-]?key|client[_-]?secret)\s*[:=]\s*["'][A-Za-z0-9._-]{20,}["']/gi
]
const badNames=[/\.dpapi$/i,/^studio\.sqlite$/i,/\.sqlite(?:-wal|-shm)?$/i,/(^|[\\/])(?:recordings|testdata|evidence|回档|个人预览)([\\/]|$)/i]
const forbiddenOptional=[/[\\/]CosyVoice([\\/]|$)/i,/qwen\.gguf$/i]
const findings=[],files=[]
let totalBytes=0

function textOwned(relative){
 if(!textExt.test(relative))return false
 const normalized=relative.replace(/\\/g,'/')
 if(normalized.startsWith('resources/app/models/ocr108/'))return false
 if(normalized.startsWith('resources/python/'))return false
 return true
}
function visit(dir){
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const full=path.join(dir,entry.name),relative=path.relative(release,full)
  for(const pattern of [...badNames,...forbiddenOptional]){
   if(pattern.test(relative))findings.push({kind:'file',relative,pattern:String(pattern)})
  }
  if(entry.isDirectory()){visit(full);continue}
  const stat=fs.statSync(full)
  totalBytes+=stat.size
  const hash=crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')
  files.push({relative:relative.replace(/\\/g,'/'),bytes:stat.size,sha256:hash})
  if(!textOwned(relative)||stat.size>5*1024*1024)continue
  const text=fs.readFileSync(full,'utf8')
  for(const word of forbiddenText)if(text.includes(word))findings.push({kind:'personal-path',relative,value:word})
  for(const pattern of secretPatterns){
   pattern.lastIndex=0
   if(pattern.test(text))findings.push({kind:'secret-pattern',relative,value:String(pattern)})
  }
 }
}
visit(release)

const packageFile=path.join(release,'resources','app','package.json')
const pkg=fs.existsSync(packageFile)?JSON.parse(fs.readFileSync(packageFile,'utf8')):{}
if(pkg.version!=='1.0.19')findings.push({kind:'version',value:pkg.version||''})
for(const required of ['resources/bin/ffmpeg.exe','resources/bin/ffprobe.exe','resources/bin/cloudflared.exe','resources/app/runtime.cjs','resources/app/cloud-auth.cjs','Uninstall.exe']){
 if(!fs.existsSync(path.join(release,...required.split('/'))))findings.push({kind:'missing',value:required})
}
const cache=[]
function leftovers(dir){
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const full=path.join(dir,entry.name)
  if(entry.name==='__pycache__'||/\.pyc$/i.test(entry.name))cache.push(path.relative(release,full).replace(/\\/g,'/'))
  else if(entry.isDirectory())leftovers(full)
 }
}
leftovers(path.join(release,'resources','app'))
if(cache.length)findings.push({kind:'cache',value:cache.slice(0,20)})

const summary={
 ok:findings.length===0,
 release,
 scannedAt:new Date().toISOString(),
 files:files.length,
 totalBytes,
 packageVersion:pkg.version||'',
 bundled:{ffmpeg:true,ffprobe:true,cloudflared:true,python:fs.existsSync(path.join(release,'resources','python','python.exe'))},
 findings
}
if(report){
 fs.mkdirSync(path.dirname(report),{recursive:true})
 fs.writeFileSync(report,JSON.stringify(summary,null,2),'utf8')
}
console.log(JSON.stringify(summary,null,2))
if(findings.length)process.exitCode=1
