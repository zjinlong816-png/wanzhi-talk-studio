'use strict'
const path=require('node:path'),fs=require('node:fs'),{Readable}=require('node:stream')
// Caller has already checked project access, revocation, and file identity.
function videoResponse(request,row){
 const type={'.mp4':'video/mp4','.mov':'video/quicktime','.webm':'video/webm','.m4v':'video/mp4'}[path.extname(row.file).toLowerCase()]
 if(!type||!['avatar','movie'].includes(row.kind))return null
 const size=row.bytes,range=request.headers.get('range')
 const headers={'Accept-Ranges':'bytes','Content-Type':type,'Cache-Control':'private, no-store'}
 let start=0,end=size-1
 if(range){
  const m=/^bytes=(\d*)-(\d*)$/.exec(range)
  const reject=()=>new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})
  if(!m||!m[1]&&!m[2])return reject()
  if(!m[1])start=Math.max(0,size-Number(m[2]))
  else {start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}
  if(start>end)return reject()
  headers['Content-Range']='bytes '+start+'-'+end+'/'+size
 }
 headers['Content-Length']=String(end-start+1)
 const body=request.method==='HEAD'?null:Readable.toWeb(fs.createReadStream(row.file,{start,end}))
 return new Response(body,{status:range?206:200,headers})
}
module.exports={videoResponse}
