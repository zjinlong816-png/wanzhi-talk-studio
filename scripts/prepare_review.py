"""Make a private, loudness-matched comparison. Never write to the application database."""
import argparse, sys, subprocess, json, hashlib, secrets, re, math
from pathlib import Path
from voice_ab import gate, ff

def run(*args):
    return subprocess.run([ff,'-nostdin','-n','-hide_banner','-nostats',*map(str,args)],
                          creationflags=0x08000000,timeout=30,capture_output=True,check=True)

def level(file):
    info=run('-protocol_whitelist','file,pipe','-i',file,'-af',
             'loudnorm=I=-23:TP=-2:LRA=11:print_format=json','-f','null','-')
    report,_=json.JSONDecoder().raw_decode(info.stderr[info.stderr.rindex(b'{'):].decode('utf8','replace'))
    return float(report['input_i']),float(report['input_tp'])

def asset(file,label,video=False):
    return dict(name=file.parent.name if video else file.name, label=label,
                digest=hashlib.sha256(file.read_bytes()).hexdigest())

def create(args):
    data=gate()
    home=Path(data['home'])
    audio=home/'本人配音'
    for name in [args.samples,args.original,args.first,args.second]:
        if not re.fullmatch(r'V104-[\w-]+',name) or not (audio/name).is_dir():
            raise ValueError('私人试听目录无效')
    sample=audio/args.samples
    original=audio/args.original
    groups=[
        ('同稿首句', True, [('V1.03 原试片',sample/'original103.wav'),('语气参考一',sample/'zh1.wav'),('语气参考二',sample/'zh2.wav')]),
        ('真人原声对照',True,[('原声',original/'actual.wav'),('旧参数',original/'cross.wav'),('只换参考段',original/'clean.wav'),('换段并用转写',original/'guided.wav')]),
        ('六句整稿',False,[('V1.03',Path(data['waves'][0])),('语气参考一',audio/args.first/'natural.wav'),('语气参考二',audio/args.second/'steady.wav')])
    ]
    videos=[]
    for i,new in zip([1,2,0],args.clips):
        if not re.fullmatch('预览-[a-zA-Z0-9_-]{6}',new):raise ValueError('目录无效')
        file=home/'个人预览'/new/'仅个人预览.mp4'
        metrics=json.loads((file.parent/'对照指标.json').read_text('utf8'))
        if metrics['frames']!=[724,144,181][i]:raise ValueError('试片顺序错误')
        videos.append([asset(file,'V1.04',True),asset(Path(data['clips'][i]),'V1.03',True)])
    if args.combined:
        if not re.fullmatch('预览-[a-zA-Z0-9_-]{6}',args.combined):raise ValueError('目录无效')
        videos.append([asset(home/'个人预览'/args.combined/'仅个人预览.mp4','语气参考一 · 新口型',True)])
    assert data==gate()
    dst=audio/'V104-盲听与看片'
    if not dst.exists():dst.mkdir()
    if any(dst.iterdir()):raise FileExistsError('已存在试听文件，拒绝覆盖')
    sets=[]
    for num,(title,blind,pairs) in enumerate(groups):
        if data!=gate():raise RuntimeError('grant')
        if blind:secrets.SystemRandom().shuffle(pairs)
        levels=[level(file) for _,file in pairs]
        target=min(-22.,min(loud-peak-2.5 for loud,peak in levels))
        assert math.isfinite(target)
        items=[]
        for j,((label,file),(loud,_)) in enumerate(zip(pairs,levels)):
            out=dst/f'set{num}-{j}.wav'
            run('-protocol_whitelist','file,pipe','-i',file,'-vn','-ac','1','-ar','24000','-map_metadata','-1',
                '-af',f'volume={target-loud:.3f}dB','-c:a','pcm_s16le',out)
            items.append(asset(out,label))
        measured=[level(dst/x['name'])[0] for x in items]
        print(title,'LUFS',min(measured),max(measured),flush=True)
        if max(measured)-min(measured)>.35:raise RuntimeError('试听响度偏差')
        sets.append(dict(title=title,blind=blind,items=items))
    assert data==gate()
    with (dst/'清单.json').open('x',encoding='utf8') as f:
        json.dump(dict(stamp=data['stamp'],sets=sets,videos=videos),f,ensure_ascii=False,indent=2)

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--personal',required=True,action='store_true')
    ap.add_argument('--combined')
    for key in ['samples','original','first','second']:ap.add_argument(key)
    ap.add_argument('clips',nargs=3,help='短片一、短片二、整稿对照目录')
    create(ap.parse_args())
