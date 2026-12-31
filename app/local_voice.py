"""Offline personal voice, no uploads. Input is authorized by the desktop host."""
import sys,os,contextlib,json,subprocess,wave,tempfile,traceback
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from read_aloud import split
base=Path(os.environ.get('TALK_LOCAL_VOICE_ROOT','') or '__unconfigured__')
ff=os.environ.get('TALK_FFMPEG','ffmpeg.exe')
def open_model(out):
    if not os.environ.get('TALK_LOCAL_VOICE_ROOT'):
        raise ValueError('请先在“接口与组件”中配置本机语音模型目录。')
    model=base/'pretrained_models/CosyVoice2-0.5B'
    out.parent.mkdir(parents=True,exist_ok=True)
    os.environ.update(HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',HF_DATASETS_OFFLINE='1',HF_HUB_DISABLE_TELEMETRY='1',MODELSCOPE_OFFLINE='1',TOKENIZERS_PARALLELISM='false',OMP_NUM_THREADS='5',MKL_NUM_THREADS='5',TMP=str(out.parent),TEMP=str(out.parent),MPLCONFIGDIR=str(out.parent/'mpl'),NUMBA_CACHE_DIR=str(out.parent/'numba'),TORCH_HOME=str(out.parent/'torch'))
    # Avoid optional WeText's online model lookup. This guard lives only in the child process.
    sys.modules['wetext']=None
    def offline(event,args):
        if event in ('socket.connect','socket.getaddrinfo','socket.sendto','socket.gethostbyname'):
            raise PermissionError('本机配音不允许联网。')
    sys.addaudithook(offline)
    sys.path[:0]=[str(base),str(base/'third_party/Matcha-TTS')]
    import torch,numpy as np
    from cosyvoice.cli.cosyvoice import AutoModel
    torch.set_num_threads(5);torch.manual_seed(32)
    return AutoModel(model_dir=str(model))

def speak(engine, line, ref, prompt='', seed=32):
    import numpy as np, random, torch
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    stream=(engine.inference_zero_shot(line,prompt,str(ref),stream=False) if prompt else
            engine.inference_cross_lingual(line,str(ref),stream=False))
    rows=[item['tts_speech'].detach().cpu().numpy().reshape(-1) for item in stream]
    if not rows:raise ValueError('配音有空句，请将文案分成短句重试。')
    x=np.concatenate(rows)
    if x.size<engine.sample_rate*.15 or not np.isfinite(x).all() or np.max(abs(x))<.002:raise ValueError('未听清配音，请换一段干净的原声。')
    return x

def clone(data,out):
    if data.get('authorized') is not True:raise ValueError('请先确认声音授权。')
    if not os.environ.get('TALK_LOCAL_VOICE_ROOT'):
        raise ValueError('请先在“接口与组件”中配置本机语音模型目录。')
    script=data['script'];lines=split(script)
    if not lines or len(lines)>200 or len(script)>2000:raise ValueError('请将配音缩短到 200 句、2000 字以内。')
    audio=Path(data['sample']);model=base/'pretrained_models/CosyVoice2-0.5B'
    if not audio.is_file() or not model.is_dir():raise ValueError('未找到已授权录音或本机声音模型。')
    engine=open_model(out);hz=engine.sample_rate
    import numpy as np
    import prosody as pr
    mode=data.get('mode','natural')
    if mode not in ('natural','steady','legacy'):
        raise ValueError('请选择有效的配音方式。')
    chunks=[];segments=[];frame=0;guided=0
    with tempfile.TemporaryDirectory(dir=out.parent) as d:
        ref=Path(d)/'sample.wav'
        prompt=''
        if mode=='legacy':
            subprocess.run([ff,'-v','error','-nostdin','-n','-protocol_whitelist','file,pipe','-i',str(audio),'-ss','0.4','-t','10','-ac','1','-ar','16000','-vn',str(ref)],check=True,timeout=20,creationflags=0x08000000)
        else:
            source=pr.wav_read(audio,ff)
            candidates=pr.references(source)
            index=1 if mode=='steady' and len(candidates)>1 else 0
            a,b=candidates[index]
            pr.save_wav(ref,source[a:b])
            prompt=pr.reference_text(source,a,b,ref,Path(d))
        for i,line in enumerate(lines):
            if mode=='legacy':
                rows=[item['tts_speech'].detach().cpu().numpy().reshape(-1) for item in engine.inference_cross_lingual(line,str(ref),stream=False)]
                if not rows:raise ValueError('配音有空句，请将文案分成短句重试。')
                x=np.concatenate(rows)
            else:
                guide=prompt if pr.use_prompt(prompt,line) else ''
                try:
                    x=speak(engine,line,ref,guide,32+i)
                    if guide and not pr.plausible(x,hz,line):
                        raise ValueError('配音时长异常。')
                    guided+=int(bool(guide))
                except (ValueError,RuntimeError):
                    if not guide:raise
                    x=speak(engine,line,ref,'',32+i)
            if x.size<hz*.15 or not np.isfinite(x).all() or np.max(abs(x))<.002:raise ValueError('未听清配音，请换一段干净的原声。')
            chunks.append(x)
            start=round(frame*1000/hz);frame+=x.size
            if frame>hz*300:raise ValueError('配音超过 5 分钟，请缩短文案。')
            segments.append(dict(startMs=start,endMs=round(frame*1000/hz),text=line))
            print('PROGRESS',i+1,len(lines),file=sys.stderr,flush=True)
        if mode=='legacy':
            pcm=np.concatenate(chunks)
            with out.open('xb') as f, wave.open(f,'wb') as w:
                w.setparams((1,2,hz,0,'NONE','not compressed'))
                w.writeframes(np.clip(pcm*32767,-32768,32767).astype('<i2').tobytes())
        else:
            pcm,segments=pr.compose(chunks,lines,hz)
            peak=float(np.max(abs(pcm)))
            pr.save_wav(out,pcm/max(1.,peak/.985),hz)
    return dict(ok=True,segments=segments,seconds=len(pcm)/hz,speaker='本人授权声音 · 本机合成',
                cloned=True,voiceMode=mode,guidedLines=guided)
if __name__=='__main__':
    try:
        with contextlib.redirect_stdout(sys.stderr):r=clone(json.load(sys.stdin),Path(sys.argv[1]))
    except ValueError as e:r={'ok':False,'message':str(e) if str(e).startswith(('请','配音','未')) else '声音模型无法处理当前素材，请换一段清楚的录音。'}
    except Exception as e:
        if '--diagnose' in sys.argv:traceback.print_exc()
        r={'ok':False,'message':'本机声音模型未能启动或生成失败，请检查组件。可保留原稿继续使用系统试读。'}
    print(json.dumps(r))
