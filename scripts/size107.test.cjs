const test=require('node:test'),assert=require('node:assert/strict')
const cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path')
const {personalPreview,previewSize}=require('../app/movie.cjs')
const data=path.resolve(__dirname,'../testdata')
test('竖屏、默认、非法档位和不放大',()=>{
 for(const [w,h,edge,expected] of [[4320,7680,'3840',[2160,3840]],[7680,4320,undefined,[1920,1080]],[7680,4320,'9999',[1920,1080]],[720,1280,'7680',[720,1280]]])
  assert.deepEqual(previewSize({width:w,height:h},edge),expected)
})
for(const width of [3840,7680])test(width+' 合成压测中间片再混流',async t=>{
 const dir=path.join(data,fs.readdirSync(data).find(n=>/^stress107-/.test(n)&&fs.existsSync(path.join(data,n,'out7680.mp4'))))
 const spawn=cp.spawn
 t.mock.method(cp,'spawn',(bin,args,opts)=>{
  if(bin!=='python.exe')return spawn(bin,args,opts)
  fs.copyFileSync(path.join(dir,'out'+width+'.mp4'),args[args.indexOf('--fps')-1],fs.constants.COPYFILE_EXCL)
  const info={ok:true,previewOnly:true,seconds:1,width,height:width*9/16,grid:256,fps:60,sourceStart:0}
  return spawn(process.execPath,['-e','console.log(JSON.stringify('+JSON.stringify(info)+'))'],opts)
 })
 const file=await personalPreview({profile:{edge:String(width),grid:256,fps:60}},{avatar:{file:path.join(dir,width+'.mp4')},trial:{file:path.join(dir,'test.wav')}},[{startMs:0,endMs:1000,text:'自造测试'}],1,dir,false,()=>{},()=>{})
 const [v,a]=JSON.parse(cp.execFileSync('ffprobe',['-v','error','-show_streams','-of','json',file])).streams
 assert.deepEqual([v.width,v.height,v.r_frame_rate,a.codec_name],[width,width*9/16,'60/1','aac'])
 cp.execFileSync('ffmpeg',['-v','error','-xerror','-i',file,'-f','null','-'])
 console.log(file)
})

