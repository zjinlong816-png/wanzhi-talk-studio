const runtime=require('./runtime.cjs'),src=runtime.localAsrModule
async function main(){
 if(!src)throw Error('model')
 const a=require(src)
 if(!a.resolveModelDir()||!a.resolveModule())throw Error('model')
 const result=await a.transcribeFile(process.argv[2])
 process.stdout.write(JSON.stringify({text:result.text,segments:result.segments}))
}
main().catch(e=>{process.stdout.write(JSON.stringify({error:/ffmpeg/.test(e.message)?'读不到音轨，请检查文件是否损坏。':'本机识别组件不可用，请检查模型和运行环境。'}))})
