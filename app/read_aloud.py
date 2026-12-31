"""Offline Windows voice for timing drafts. Always synthesizes plain text."""
import json,re,sys,wave,math
def split(script):
    # Avoid breaking decimal amounts, times and ratios. Group closing quotes with the current cue.
    chunks=[]
    for row in script.splitlines():
        for sentence in re.findall(r'[^。！？!?；;]+[。！？!?；;]*[”’」』）]*|[。！？!?；;]+',row):
            sentence=sentence.strip()
            while len(sentence)>38:
                marks=[m.end() for m in re.finditer(r'，|、|(?<!\d)[,：:]|\s+',sentence[:38]) if m.end()>=10]
                cut=marks[-1] if marks else 32
                while cut<len(sentence) and sentence[cut-1] in '0123456789.,:：' and sentence[cut] in '0123456789.,:：':cut+=1
                chunks.append(sentence[:cut].strip());sentence=sentence[cut:].strip()
            if sentence:chunks.append(sentence)
    return [s for s in chunks if s]
def make(script,path,target=None,rate_step=0):
    lines=split(script)
    if not lines or len(lines)>200 or len(script)>2000:raise ValueError('试读限 200 句、2000 字，请缩短文案。')
    import win32com.client
    voice=win32com.client.Dispatch('SAPI.SpVoice')
    chinese=[t for t in voice.GetVoices() if '804' in t.GetAttribute('Language').lower().split(';')]
    if not chinese:raise ValueError('本机缺少 Windows 简体中文语音。')
    voice.Voice=chinese[0]
    voice.Rate=rate_step
    segments=[];frame=0;rate=22050;parts=[]
    for text in lines:
        stream=win32com.client.Dispatch('SAPI.SpMemoryStream')
        stream.Format.Type=22
        voice.AudioOutputStream=stream
        voice.Speak(text,16)
        raw=bytes(stream.GetData())
        if stream.Format.Type!=22 or not raw:raise ValueError('本机语音返回的格式无法识别。')
        start=round(frame*1000/rate);frame+=len(raw)//2
        if frame>rate*300:raise ValueError('试读超过 5 分钟，请缩短文案。')
        segments.append(dict(startMs=start,endMs=round(frame*1000/rate),text=text))
        parts.append(raw)
    if rate_step==0 and isinstance(target,(int,float)) and 1<=target<=300 and abs(frame/rate-target)>target*.06:
        pace=max(-2,min(3,round(math.log(frame/rate/target)/math.log(1.16))))
        if pace:return make(script,path,target,pace)
    with open(path,'xb') as f:
        with wave.open(f,'wb') as w:
            w.setparams((1,2,rate,0,'NONE','not compressed'));w.writeframes(b''.join(parts))
    return {'ok':True,'segments':segments,'seconds':frame/rate,'speaker':voice.Voice.GetDescription(),'pace':rate_step}
if __name__=='__main__':
    try:
        data=json.load(sys.stdin)
        out=make(data['script'],sys.argv[1],data.get('target'))
    except ValueError as e:out={'ok':False,'message':str(e)}
    except Exception:out={'ok':False,'message':'本机中文试读组件不可用，请检查 Windows 语音。'}
    print(json.dumps(out))
