"""Local reference selection and clause boundaries. No persistent voice profiles."""
import json
import re
import subprocess
import wave
from pathlib import Path

import numpy as np

RATE = 16000
HIDDEN = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


def wav_read(path, ffmpeg):
    raw = subprocess.run([ffmpeg, '-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe',
                          '-i', str(path), '-vn', '-t', '120', '-ac', '1', '-ar', str(RATE),
                          '-f', 's16le', 'pipe:1'], capture_output=True, check=True,
                         timeout=25, creationflags=HIDDEN).stdout
    return np.frombuffer(raw, '<i2').astype('f') / 32768


def save_wav(file, samples, hz=RATE):
    with Path(file).open('xb') as out, wave.open(out, 'wb') as w:
        w.setparams((1, 2, hz, 0, 'NONE', 'not compressed'))
        w.writeframes(np.clip(samples*32768, -32768, 32767).round().astype('<i2').tobytes())


def levels(x, size):
    return np.sqrt((x[:len(x)//size*size].reshape(-1, size)**2).mean(axis=1))


def runs(mask):
    edges = np.diff(np.r_[0, mask.astype('i'), 0])
    return zip(np.flatnonzero(edges == 1), np.flatnonzero(edges == -1))


def references(x):
    # Seek a complete phrase between pauses, not the loudest fragment of a word.
    rms = levels(x, 320)
    if not len(rms) or np.max(rms) < .003:
        raise ValueError('请使用有清晰人声的录音。')
    typical = np.percentile(rms, 90)
    floor = min(typical*.12, max(typical*.024, np.percentile(rms, 10)*2.5))
    breaks = [(a,b) for a,b in runs(rms < floor) if b-a >= 10]
    options = []
    for i,(left,a) in enumerate(breaks):
        for b,right in breaks[i+1:]:
            length = (b-a)*.02
            if length > 9.8:
                break
            if length < 4.0:
                continue
            block = rms[a:b]
            if (block > typical*.12).mean() < .46:
                continue
            low = max([end-start for start,end in runs(block < floor)] or [0])
            if low > 32:
                continue
            score = (.008*min(a-left,25)+.008*min(right-b,25) +
                     (block > typical*.12).mean() - abs(length-6.2)*.055 -
                     low*.006 - (abs(x[a*320:b*320]) > .997).mean()*30)
            options.append((float(score), int(a-5)*320, int(b+6)*320))
    result = []
    for _,a,b in sorted(options, reverse=True):
        if all(max(a,c) >= min(b,d)-3200 for c,d in result):
            result.append((a,b))
        if len(result) == 3:
            break
    if not result:
        result.append((min(6400, len(x)//10), min(166400, len(x))))
    return result


def words(s):
    return re.sub(r'[\W_]+', '', s).lower()


def use_prompt(prompt, text):
    # Do not condition short fragments or a non-Chinese line on a long prompt.
    chars = words(text)
    zh = lambda s: len(re.findall('[一-鿿]', s))
    return (bool(prompt) and zh(prompt) >= len(words(prompt))*.65 and
            zh(chars) >= max(5, len(chars)*.6) and len(chars) >= len(words(prompt))*.42)


def plausible(samples, hz, text):
    rate = len(words(text))*hz/len(samples)
    return 1.3 <= rate <= 8.5


def recognize(file):
    env=dict(os.environ,ELECTRON_RUN_AS_NODE='1')
    r = subprocess.run([os.environ.get('TALK_NODE','node.exe'), str(Path(__file__).with_name('asr.cjs')), str(file)],
                       capture_output=True, timeout=40, creationflags=HIDDEN, check=True,env=env)
    return json.loads(r.stdout).get('text', '').strip()


def reference_text(x, a, b, ref, folder):
    # Compare a standalone ASR pass to one with surrounding speech. Fail closed on ambiguity.
    try:
        text = recognize(ref)
        core = words(text)
        if not (8 <= len(core) <= 42 and 1.8 <= len(core)*RATE/(b-a) <= 6.8):
            return ''
        extended = folder/(ref.stem+'-context.wav')
        save_wav(extended, x[max(0,a-3*RATE):b+3*RATE])
        wider = words(recognize(extended))
        if core not in wider or wider.count(core)!=1:
            return ''
        return text.rstrip('，、；,;') + ('' if text[-1] in '。！？!?' else '。')
    except (OSError, ValueError, subprocess.SubprocessError):
        return ''


def gap_ms(text):
    end = text.rstrip(' ”’」』）"')
    if end.endswith(('，','、',',','：',':')):
        return 135
    if end.endswith(('？','?','！','!')):
        return 340
    if end.endswith(('；',';')):
        return 225
    return 275 if end.endswith(('。','.','…')) else 105


def compose(parts, lines, hz):
    """Adjust only exterior silence. Keep internal timing, pitch, and syllables intact."""
    if len(parts) != len(lines) or not parts:
        raise ValueError('配音与原稿句数不一致。')
    cues, chunks, frame = [], [], 0
    for i,(x,text) in enumerate(zip(parts,lines)):
        win = hz//100
        rms = levels(x, win)
        voiced = np.flatnonzero(rms >= max(.0008, np.percentile(rms,90)*.012))
        if not len(voiced):
            raise ValueError('配音有空句，请重试。')
        head,tail = voiced[0]*win, (voiced[-1]+1)*win
        # A short guard protects consonants. Inter-sentence gaps include both guards.
        before = 80 if not i else min(55, gap_ms(lines[i-1])//2)
        after = 130 if i == len(parts)-1 else gap_ms(text)-min(55,gap_ms(text)//2)
        left,right = int(head-before*win//10),int(tail+after*win//10)
        chunk = np.pad(x[max(0,left):right], (max(0,-left),max(0,right-len(x))))
        fade = np.linspace(0,1,min(len(chunk)//2,hz//200),dtype='f')
        chunk[:len(fade)] *= fade
        chunk[-len(fade):] *= fade[::-1]
        start = round(frame*1000/hz)
        chunks.append(chunk)
        frame += len(chunk)
        cues.append(dict(startMs=start, endMs=round(frame*1000/hz), text=text))
    if frame > hz*300:
        raise ValueError('配音超过 5 分钟，请缩短文案。')
    return np.concatenate(chunks), cues
