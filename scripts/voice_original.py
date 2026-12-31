"""Same-sentence control: a held-out recording and two modes, all offline."""
import sys, argparse, contextlib, json, tempfile
from pathlib import Path
from voice_ab import gate, open_model, ff, stats, speak, SequenceMatcher

def run():
    g=gate()
    d=Path(tempfile.mkdtemp(prefix='V104-original-', dir=Path(g['home'])/'本人配音'))
    print(d.name,flush=True)
    with contextlib.redirect_stdout(sys.stderr):
        engine=open_model(d/'compare.wav')
    import prosody as p
    x=p.wav_read(g['media']['voice'],ff)
    choices=p.references(x)
    assert len(choices)>=3
    a,b=choices[2]
    assert a>=166400
    actual=d/'actual.wav'
    p.save_wav(actual,x[a:b])
    line=p.reference_text(x,a,b,actual,d)
    assert line and g==gate()
    result={'actual':stats(x[a:b],p.RATE)}
    for name,span in [('cross',(6400,166400)),('clean',choices[0]),('guided',choices[0])]:
        assert g==gate()
        c,e=span
        ref=d/(name+'-ref.wav')
        p.save_wav(ref,x[c:e])
        guide=p.reference_text(x,c,e,ref,d) if name=='guided' else ''
        if name=='guided':assert p.use_prompt(guide,line)
        with contextlib.redirect_stdout(sys.stderr):
            y=speak(engine,line,ref,guide)
        assert g==gate()
        out=d/(name+'.wav')
        p.save_wav(out,y,engine.sample_rate)
        record=stats(y,engine.sample_rate)
        record['asr_similarity']=round(SequenceMatcher(None,p.words(line),p.words(p.recognize(out))).ratio(),3)
        print(name,record,flush=True)
        result[name]=record
    print('actual',result['actual'],flush=True)
    with (d/'metrics.json').open('x',encoding='utf8') as out:json.dump(result,out,indent=2)

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--personal',required=True,action='store_true')
    ap.parse_args()
    run()