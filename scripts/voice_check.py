"""Check sentence correspondence on the workstation without logging private text."""
from voice_ab import gate, SequenceMatcher, Path, json
import argparse,tempfile,wave
import prosody as p
import numpy as np

def inspect(name,mode):
    g=gate()
    private=Path(g['home'])/'本人配音'
    audio=private/name/(mode+'.wav') if mode!='legacy' else Path(g['waves'][0])
    assert audio.resolve().is_relative_to(private.resolve()) and audio.is_file()
    meta=json.loads(Path(str(audio)+'.json').read_text('utf8'))
    old=json.loads(Path(g['waves'][0]+'.json').read_text('utf8'))
    assert [s['text'] for s in meta['segments']]==[s['text'] for s in old['segments']]
    with tempfile.TemporaryDirectory(dir=private) as temp, wave.open(str(audio)) as w:
        hz=w.getframerate()
        last=0
        for i,item in enumerate(meta['segments']):
            assert item['startMs']==last<item['endMs'] and g==gate()
            last=item['endMs']
            x=np.frombuffer(w.readframes(round(last*hz/1000)-w.tell()),dtype='<i2').astype('f')/32768
            file=Path(temp)/(str(i)+'.wav')
            p.save_wav(file,x,hz)
            left,right=p.words(item['text']),p.words(p.recognize(file))
            r=SequenceMatcher(None,left,right)
            print(i+1,len(left),len(right),round(r.ratio(),3),[(tag,a,b,d-c) for tag,a,b,c,d in r.get_opcodes() if tag!='equal'],flush=True)
        assert abs(last-w.getnframes()*1000/hz)<1
if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--personal',required=True,action='store_true')
    ap.add_argument('name')
    ap.add_argument('mode',choices=['natural','steady','legacy'])
    args=ap.parse_args()
    inspect(args.name,args.mode)