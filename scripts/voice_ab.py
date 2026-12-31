"""On-device diagnostic with explicit opt-in. No transcript sent to console."""
import argparse, sys, subprocess, json, os, tempfile, contextlib, wave, time
from pathlib import Path
from difflib import SequenceMatcher

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'app'))
from local_voice import ff, open_model, speak

def gate():
    return json.loads(subprocess.check_output(['node','--no-warnings',str(ROOT/'scripts/personal_gate.cjs'),'--private-json'],creationflags=0x08000000))

def stats(samples,hz):
    import numpy as np
    from prosody import levels,runs
    x=samples
    rms=levels(x,hz//100)
    quiet=rms<max(.002,np.percentile(rms,90)*.04)
    pauses=[int(b-a)*10 for a,b in runs(quiet) if b-a>=10 and a>0 and b<len(rms)]
    pitch=[]
    for j in range(0,len(x)-hz//20,hz//100):
        y=x[j:j+hz//20].astype('d')
        if np.std(y)<.018:continue
        y-=y.mean()
        ac=np.fft.irfft(abs(np.fft.rfft(y,n=4096))**2,n=4096)
        peaks=np.flatnonzero((ac[1:-1]>=ac[2:]) & (ac[1:-1]>ac[:-2]))+1
        peaks=peaks[(peaks>=hz//320)&(peaks<hz//68)&(ac[peaks]>.37*ac[0])]
        if len(peaks):pitch.append(hz/peaks[np.argmax(ac[peaks])])
    loud=rms[~quiet]
    return dict(seconds=round(len(x)/hz,3),pitch_Hz=np.round(np.percentile(pitch or [0],[10,50,90]),1).tolist(),
                inner_pauses_ms=pauses,stress_db=round(float(20*np.log10(np.percentile(loud,90)/np.median(loud))),2))

def experiment():
    start=time.monotonic()
    data=gate()
    private=Path(data['home'])/'本人配音'
    dst=Path(tempfile.mkdtemp(prefix='V104-',dir=private))
    def check():
        if data!=gate():raise ValueError('授权发生变化')
    print(dst.name,flush=True)
    with contextlib.redirect_stdout(sys.stderr):
        engine=open_model(dst/'sample.wav')
    import numpy as np
    import prosody as p
    hz=engine.sample_rate
    original=p.wav_read(data['media']['voice'],ff)
    old=Path(data['waves'][0])
    cue=json.loads(Path(str(old)+'.json').read_text('utf8'))['segments'][0]
    text=cue['text']
    metrics={}
    def report(tag,x,rate,script=text):
        metrics[tag]=stats(x,rate)
        file=dst/(tag+'.wav')
        p.save_wav(file,x,rate)
        if script:
            match=SequenceMatcher(None,p.words(script),p.words(p.recognize(file))).ratio()
            metrics[tag]['asr_similarity']=round(match,3)
        print(tag,metrics[tag],round(time.monotonic()-start,1),flush=True)
    with wave.open(str(old)) as w:
        rate=w.getframerate()
        report('original103',np.frombuffer(w.readframes(round(cue['endMs']*rate/1000)),dtype='<i2').astype('f')/32768,rate)
    for i,(a,b) in enumerate([(6400,166400)]+p.references(original)):
        check()
        ref=dst/('ref'+str(i)+'.wav')
        report(ref.stem,original[a:b],p.RATE,None)
        prompt=p.reference_text(original,a,b,ref,dst) if i else ''
        for name,guide in [('cross',''),('zh',prompt)]:
            if name=='zh' and not guide:continue
            check()
            with contextlib.redirect_stdout(sys.stderr):
                x=speak(engine,text,ref,guide)
            check()
            report(name+str(i),x,hz)
        if i==2:break
    check()
    (dst/'metrics.json').write_text(json.dumps(metrics,indent=2),'utf8')
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--personal',action='store_true',required=True)
    parser.parse_args()
    experiment()