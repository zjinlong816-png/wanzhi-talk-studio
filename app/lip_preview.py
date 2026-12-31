"""Offline Wav2Lip 96/256 preview. Authorized footage, personal non-commercial use only.

The host checks consent before launch, rechecks before playback and never adds this
silent render to a publishing package. No profile/gallery access or network calls.
"""
import argparse
import contextlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
ROOT = Path(os.environ.get('TALK_LOCAL_LIPSYNC_ROOT','') or '__unconfigured__')
FFMPEG = os.environ.get('TALK_FFMPEG','ffmpeg.exe')
FFPROBE = os.environ.get('TALK_FFPROBE','ffprobe.exe')
sys.path.insert(0, str(ROOT / 'ort'))
os.environ['OPENBLAS_NUM_THREADS'] = '1'
os.environ['OPENCV_LOG_LEVEL'] = 'ERROR'
FPS, RATE, BATCH = 25, 16000, 6
GRID = 96
HD = Path(__file__).parent / 'models' / 'wav2lip_256.onnx'
if not HD.is_file():
    HD = Path(__file__).parents[1] / 'models' / 'wav2lip_256.onnx'
HD_HASH = 'bfeb0ab1ef3097f456f6fdcd506d3b32ee8a42f762a6722b42d0f1ca5b64e83c'
def check_hd():
    import hashlib
    if not HD.is_file() or hashlib.sha256(HD.read_bytes()).hexdigest()!=HD_HASH:
        raise PreviewError('本机缺少已验证的 256 模型，可选兼容版或云端。')
HIDDEN = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


class PreviewError(Exception):
    pass


def load_runtime():
    global cv2, np, ort
    import cv2
    import numpy as np
    import onnxruntime as ort
    cv2.setNumThreads(2)


def tool(name, *args):
    executable = FFMPEG if name == 'ffmpeg' else FFPROBE if name == 'ffprobe' else name + '.exe'
    return [executable, '-v', 'error', *map(str, args)]


def media_input(filename):
    return ['-protocol_whitelist', 'file,pipe', '-i', str(filename)]


def run(command):
    return subprocess.run(command, check=True, creationflags=HIDDEN, timeout=60,
                          stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout


def picture_info(filename):
    data = json.loads(run(tool('ffprobe', '-select_streams', 'V:0', '-show_entries',
                              'stream=width,height,nb_frames,r_frame_rate:stream_side_data=rotation',
                              '-of', 'json', *media_input(filename))))
    if not data.get('streams'):
        raise PreviewError('没有读到人物画面，请换一段清楚的正脸录像。')
    info = data['streams'][0]
    w, h = info['width'], info['height']
    if any(abs(round(d.get('rotation', 0) / 90)) % 2 for d in info.get('side_data_list', [])):
        w, h = h, w
    return w, h, info


def read_audio(path):
    raw = run(tool('ffmpeg', '-nostdin', *media_input(path), '-vn', '-t', '301',
                   '-ac', '1', '-ar', RATE, '-f', 's16le', 'pipe:1'))
    pcm = np.frombuffer(raw, dtype='<i2').astype('f') / 32768
    if len(pcm) < RATE // 20 or len(pcm) > RATE * 300:
        raise PreviewError('配音应在 0.05 秒至 5 分钟内，请调整后再试。')
    if np.max(np.abs(pcm)) < .001:
        raise PreviewError('配音里没有清楚的声音，请先重新生成配音。')
    return pcm


def mel_features(pcm, count):
    # Wav2Lip uses 80 mel bins, a 12.5 ms hop and a centered 200 ms window.
    # The time index spans the entire WAV, independent of decoder batch sizes.
    x = pcm.copy()
    x[1:] -= .97 * pcm[:-1]
    mel_max = 15 + np.log(7.6) * 27 / np.log(6.4)
    mel = np.linspace(.825, mel_max, 82)
    hz = np.where(mel < 15, mel / .015, 1000 * 6.4 ** ((mel - 15) / 27))
    freq = np.arange(401) * 20
    up = (freq - hz[:-2, None]) / np.diff(hz)[:-1, None]
    down = (hz[2:, None] - freq) / np.diff(hz)[1:, None]
    banks = (np.maximum(0, np.minimum(up, down)) * 2 / (hz[2:] - hz[:-2])[:, None]).astype('f')
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, (2000, 4000)), 800)[::200]
    spectrum = np.empty((len(frames), 80), dtype='f')
    hann = np.hanning(801)[:-1].astype('f')
    for start in range(0, len(frames), 512):
        mag = np.abs(np.fft.rfft(frames[start:start + 512] * hann))
        spectrum[start:start + len(mag)] = mag @ banks.T
    spectrum = np.clip(1.6 * np.log10(np.maximum(spectrum, 1e-5)) + 2.4, -4, 4)
    windows = np.lib.stride_tricks.sliding_window_view(spectrum, 16, axis=0)
    pos = np.arange(count) * 80 / FPS
    idx = pos.astype(int)
    frac = (pos - idx).astype('f')[:, None, None]
    return (windows[idx] * (1 - frac) + windows[idx + 1] * frac)[:, None]


class Model:
    def __init__(self, name, cpu):
        self.file = str(HD if name=='hd' else ROOT / (name + '215.onnx'))
        self.opt = ort.SessionOptions()
        self.opt.intra_op_num_threads = 5
        self.opt.enable_mem_pattern = False
        self.opt.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        self.opt.log_severity_level = 3
        try:
            self.start(not cpu and 'DmlExecutionProvider' in ort.get_available_providers())
        except Exception:
            if cpu:
                raise
            self.start(False)

    def start(self, gpu):
        providers = ['CPUExecutionProvider']
        if gpu:
            providers.insert(0, 'DmlExecutionProvider')
        self.session = ort.InferenceSession(self.file, self.opt, providers=providers)
        self.gpu = 'DmlExecutionProvider' in self.session.get_providers()

    def infer(self, inputs):
        try:
            return self.session.run(None, inputs)[0]
        except Exception:
            if not self.gpu:
                raise
            self.start(False)
            return self.session.run(None, inputs)[0]


def speech_vectors(pcm, count, cpu):
    features = mel_features(pcm, count)
    model = Model('sound', cpu)
    vectors = []
    for start in range(0, count, 32):
        block = features[start:start + 32]
        filled = np.full((32, 1, 80, 16), -4, 'f')
        filled[:len(block)] = block
        vectors.append(model.infer({'source': filled})[:len(block)])
    # Centered smoothing without delay. Silence still gets a neutral mouth,
    # since the original video may contain a different spoken performance.
    v = np.concatenate(vectors)
    padded = np.pad(v, ((2, 2), (0, 0), (0, 0), (0, 0)), mode='edge')
    weights = cv2.getGaussianKernel(5, .76, cv2.CV_32F).ravel()
    return sum(weight * padded[i:i + count] for i, weight in enumerate(weights))


class Tracker:
    def __init__(self, w, h):
        scale = min(1., 768 / max(w, h))
        self.size = round(w * scale), round(h * scale)
        self.scale = scale
        self.detector = cv2.FaceDetectorYN.create(str(ROOT / 'yunet.onnx'), '', self.size, .76)
        self.previous = None
        self.last_gray = None

    def predict(self, gray):
        # Use upper face texture for camera-relative motion. Mouth landmarks
        # move with the source speech, which does not match the new voice.
        if self.previous is None or self.last_gray is None:
            return None
        x,y,w,h = self.previous[:4] * self.scale
        points = np.mgrid[x+.14*w:x+.86*w:8j, y+.20*h:y+.65*h:6j].reshape(2,-1).T.astype('f')
        moved, good, err = cv2.calcOpticalFlowPyrLK(self.last_gray, gray, points, None,
                                                   winSize=(17,17), maxLevel=2)
        ok = (good.ravel()>0) & (err.ravel()<18)
        if ok.sum()<12:
            return None
        sim, inliers = cv2.estimateAffinePartial2D(points[ok], moved[ok], ransacReprojThreshold=1.6)
        if sim is None or inliers.sum()<max(10,.55*ok.sum()):
            return None
        zoom = np.linalg.norm(sim[0,:2])
        if not (.95 < zoom < 1.05 and abs(sim[0,1])<.08):
            return None
        sim[:,2] /= self.scale
        prev = self.previous.copy()
        center = sim @ [prev[0]+prev[2]/2,prev[1]+prev[3]/2,1]
        prev[2:4] *= zoom
        prev[:2] = center-prev[2:4]/2
        prev[4:] = (prev[4:].reshape(-1,2) @ sim[:,:2].T + sim[:,2]).flatten()
        return prev

    def locate(self, frame, index):
        reduced = cv2.resize(frame, self.size, interpolation=cv2.INTER_LINEAR)
        faces = self.detector.detect(reduced)[1]
        where = f'约 {index / FPS:.1f} 秒处'
        if faces is None or len(faces) != 1:
            raise PreviewError(where + '没有检测到清楚的单人正脸。请保持正对镜头，避免遮挡或多人入镜。')
        coords = faces[0, :14] / self.scale
        x, y, w, h, lx, ly, rx, ry, nx, ny, ax, ay, bx, by = coords
        if (w < 84 or rx - lx < .20 * w or abs(ly - ry) > .22 * w or
                abs((lx + rx - ax - bx) / 2) > .20 * w or abs(nx - x - w / 2) > .22 * w or
                bx - ax < .12 * w or max(ay, by) + .12 * h > frame.shape[0]):
            raise PreviewError(where + '脸部太小、侧偏或嘴部不完整。请换清楚的正脸录像。')
        gray = cv2.cvtColor(reduced,cv2.COLOR_BGR2GRAY)
        if self.previous is not None:
            predicted = self.predict(gray)
            if predicted is not None:
                error = np.linalg.norm(coords[8:10]-predicted[8:10])/w
                gain = min(1., .09+max(0.,error-.02)*10)
                coords = predicted + gain*(coords-predicted)
            else:
                movement = np.linalg.norm(coords[8:10] - self.previous[8:10]) / w
                gain = min(1., .40 + 12 * movement)
                coords = self.previous + gain * (coords - self.previous)
        self.last_gray = gray
        self.previous = coords
        return coords


def prepare_face(frame, coords):
    x, y, w, h, lx, ly, rx, ry, _, _, ax, ay, bx, by = coords
    center = (float(x + w / 2), float(y + .53 * h))
    roll = math.degrees(math.atan2(ry - ly, rx - lx))
    matrix = cv2.getRotationMatrix2D(center, roll, 1.)
    matrix[:, 2] -= center
    matrix *= np.array([[96 / (1.04 * w)], [96 / (1.06 * h)]])
    matrix[:, 2] += 48
    matrix *= GRID/96
    # Supersample before shrinking to the model grid to avoid pixel-phase flicker.
    factor = max(1,min(4,round(max(w,h)/GRID)))
    scaled = matrix*factor
    scaled[:,2] += (factor-1)*.5
    face = cv2.warpAffine(frame, scaled, (GRID*factor,GRID*factor), borderMode=cv2.BORDER_REFLECT_101)
    face = cv2.resize(face,(GRID,GRID),interpolation=cv2.INTER_AREA).astype('f') / 255
    masked = face.copy()
    masked[GRID//2:] = 0
    target = np.concatenate((masked, face), axis=2).transpose(2, 0, 1)
    return target, (matrix, (ax + bx) / 2, (ay + by) / 2, w, h)


def smooth_patch(prev, center, following, quiet):
    # Centered (one frame look-ahead), including across decoder batches.
    # Limit correction on fast phoneme transitions so teeth do not double.
    midpoint = (prev + following)*.5
    area = np.s_[:,GRID*58//96:GRID*84//96,GRID//4:GRID*3//4]
    change = float(np.mean(abs(prev[area]-following[area])))
    amount = .62 if quiet else np.clip(.54-3.4*change,.18,.46)
    cap = .092 if quiet else .057
    correction = np.float32(amount)*np.clip(midpoint-center,-cap,cap)
    if GRID == 256 and not quiet:
        # Keep moving teeth and lip contours in the current frame.
        motion = np.max(abs(prev-following),axis=0)
        correction *= np.clip(1.2-5*motion,0,1)
    return center + correction


def quiet_frames(pcm,count):
    # Integer sampling boundaries avoid drift at 30 and 60 Hz.
    cuts = np.minimum(np.arange(count+1,dtype=np.int64)*RATE//FPS,len(pcm))
    power = np.r_[0.,np.cumsum(pcm*pcm,dtype=np.float64)]
    level = np.sqrt(np.diff(power[cuts])/np.maximum(1,np.diff(cuts)))
    silence = level < max(.0008,np.percentile(level,90)*.035)
    if GRID==256 and FPS==60:
        return np.convolve(np.pad(silence,2,mode="edge"),np.ones(5),mode="valid")==5
    edges = np.pad(silence,(1,1),mode='edge')
    return edges[:-2] & edges[1:-1] & edges[2:]


def blend(frame, output, region):
    matrix, mx, my, w, h = region
    mx, my = matrix @ [mx, my, 1]
    scale = GRID/96
    mx, my = .65 * mx + .35 * GRID/2, my + 3*scale
    inverse = cv2.invertAffineTransform(matrix)
    cx, cy = inverse @ [mx, my, 1]
    x, y = max(0, int(cx - .43 * w)), max(0, int(cy - .25 * h))
    x2, y2 = min(frame.shape[1], math.ceil(cx + .43 * w)), min(frame.shape[0], math.ceil(cy + .25 * h))
    roi = frame[y:y2, x:x2]
    inverse[:, 2] -= [x, y]
    yy, xx = np.ogrid[:GRID, :GRID]
    radius = np.sqrt(((xx - mx) / (28.*scale)) ** 2 + ((yy - my) / (13.5*scale)) ** 2)
    weight = np.clip((1 - radius) * 3.3, 0, 1).astype('f')
    weight = weight * weight * (3 - 2 * weight)
    size = roi.shape[1::-1]
    mask = cv2.warpAffine(weight, inverse, size)
    pixels = output.transpose(1, 2, 0).clip(0, 1) * 255
    generated = cv2.warpAffine(pixels, inverse, size, flags=cv2.INTER_LANCZOS4)
    # Enhance edges on the scale of a model pixel. Do not paste any of the
    # old lip line or teeth back into the moving mouth.
    lum = cv2.cvtColor(generated, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(lum, (0,0), max(1.65 if GRID==256 else .85,min(3.6,float(w)/GRID)))
    edge = np.clip((lum-blur)*(1.03 if GRID==256 else 1.12),-18.,18.)
    if GRID == 256:
        # Limit sharpening overshoot and avoid amplifying flat-area shimmer.
        lo, hi = cv2.erode(lum,None), cv2.dilate(lum,None)
        gain = np.clip((hi-lo-3)/14,0,1)
        edge = np.clip(edge*gain,lo-lum-1,hi-lum+1)
    generated += edge[:,:,None]
    diff = roi.astype('f') - generated
    ring = ((mask > .015) & (mask < .22)).astype('uint8')
    tone = np.array(cv2.mean(diff, mask=ring)[:3], dtype='f').clip(-18, 18)
    roi[:] = np.clip(roi + (tone - diff) * mask[:, :, None], 0, 255).round().astype('uint8')


@contextlib.contextmanager
def pipe(command, writing=False):
    proc = subprocess.Popen(command, creationflags=HIDDEN, stderr=subprocess.DEVNULL,
                            stdin=subprocess.PIPE if writing else subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL if writing else subprocess.PIPE)
    stream = proc.stdin if writing else proc.stdout
    try:
        yield stream
        stream.close()
        if proc.wait(timeout=60):
            raise PreviewError('视频读写失败，请检查录像和磁盘空间。')
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        stream.close()


def progress(value):
    print('PROGRESS', value, flush=True)


def choose_start(video, w, h, seconds):
    # Skip setup at the camera without editing or copying the source recording.
    tester = Tracker(w, h)
    scan = tool('ffmpeg', '-nostdin', *media_input(video), '-map', '0:V:0', '-an',
                '-t', min(181, seconds + 40), '-vf', 'setpts=PTS-STARTPTS,fps=4',
                '-pix_fmt', 'bgr24', '-f', 'rawvideo', 'pipe:1')
    child = subprocess.Popen(scan, stdout=subprocess.PIPE, stdin=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, creationflags=HIDDEN)
    start = 0
    index = 0
    try:
        while True:
            raw = child.stdout.read(w*h*3)
            if len(raw) != w*h*3:
                break
            frame = np.frombuffer(raw, np.uint8).reshape(h, w, 3)
            try:
                tester.locate(frame, round(index*FPS/4))
                if (index - start) / 4 >= seconds + .25:
                    return start / 4
            except PreviewError:
                start = index + 3
                tester.previous = None
            index += 1
    finally:
        if child.poll() is None:
            child.kill()
        child.stdout.close()
        child.wait()
    return 0


def render(video, audio, out, cpu=False):
    if os.path.lexists(out):
        raise PreviewError('输出位置已有文件，不会覆盖。请选择新文件名。')
    if out.suffix.lower() != '.mp4' or not out.parent.is_dir():
        raise PreviewError('请选择现有本机文件夹中的新 MP4 文件。')
    if video.suffix.lower() not in {'.mp4', '.m4v', '.webm', '.mov'} or audio.suffix.lower() != '.wav':
        raise PreviewError('请选择本机人物录像和 WAV 配音。')
    if not video.is_file() or not audio.is_file():
        raise PreviewError('录像或配音找不到了，请重新选择。')
    def signature():
        return [(s.st_size, s.st_mtime_ns) for s in (video.stat(), audio.stat())]
    before = signature()
    progress(0)
    w, h, _ = picture_info(video)
    pcm = read_audio(audio)
    count = math.ceil(len(pcm) * FPS / RATE)
    start_at = choose_start(video, w, h, count / FPS)
    quiet = quiet_frames(pcm,count)
    tracker = Tracker(w, h)
    decode = tool('ffmpeg', '-nostdin', '-stream_loop', '-1', *media_input(video),
                  '-map', '0:V:0', '-an', '-vf', f'setpts=PTS-STARTPTS,trim=start={start_at},setpts=PTS-STARTPTS,fps={FPS}',
                  '-frames:v', count, '-pix_fmt', 'bgr24', '-f', 'rawvideo', 'pipe:1')
    with tempfile.TemporaryDirectory(prefix='lip-', dir=out.parent) as temp:
        staged = Path(temp) / 'preview.mp4'
        encode = tool('ffmpeg', '-nostdin', '-n', '-f', 'rawvideo', '-video_size', f'{w}x{h}',
                      '-pixel_format', 'bgr24', '-framerate', FPS, '-i', 'pipe:0', '-an',
                      '-c:v', 'libx264rgb' if GRID==256 else 'libx264', '-threads', 4,
                      '-preset', 'veryfast', '-crf', 0 if GRID==256 else 12,
                      '-pix_fmt', 'bgr24' if GRID==256 else ('yuv420p' if w % 2 == h % 2 == 0 else 'yuv444p'),
                      '-metadata', 'comment=AI lip sync - personal non-commercial preview only',
                      '-movflags', '+faststart', staged)
        last = 0
        with pipe(decode) as reader, pipe(encode, True) as writer:
            pending = None
            previous = None
            written = 0
            resting = None
            def emit(next_patch):
                nonlocal previous, written, resting
                old_frame, current, old_region = pending
                enhanced = smooth_patch(previous, current, next_patch, quiet[written])
                # Stabilize only the canonical mouth during sustained silence.
                # Never carry the rest pose into the next voiced frame.
                if quiet[written]:
                    mouth = enhanced[:,GRID*57//96:GRID*86//96,GRID*21//96:GRID*75//96]
                    if resting is not None and np.mean(abs(mouth-resting))<.075:
                        alpha = (.09 if FPS==60 else .15) if GRID==256 else .30
                        mouth[:] = alpha*mouth+(1-alpha)*resting
                    resting = mouth.copy()
                else:
                    resting = None
                blend(old_frame, enhanced, old_region)
                writer.write(memoryview(old_frame).cast('B'))
                previous = current
                written += 1
            for start in range(0, count, BATCH):
                frames, targets, regions = [], [], []
                for index in range(start, min(start + BATCH, count)):
                    buffer = reader.read(w * h * 3)
                    if len(buffer) != w * h * 3:
                        raise PreviewError('录像没有完整读出，请检查原片是否可播放。')
                    frame = np.frombuffer(buffer, np.uint8).reshape(h, w, 3).copy()
                    target, region = prepare_face(frame, tracker.locate(frame, index))
                    frames.append(frame)
                    targets.append(target)
                    regions.append(region)
                if start == 0:
                    progress(1)
                    if GRID == 256:
                        vectors = mel_features(pcm,count)
                        decoder = Model('hd',cpu)
                    else:
                        vectors = speech_vectors(pcm, count, cpu)
                        decoder = Model('talk', cpu)
                        key = next(i.name for i in decoder.session.get_inputs() if i.name != 'target')
                    last = 4
                    progress(last)
                idx = np.minimum(np.arange(start, start + BATCH), count - 1)
                batch = np.stack(targets + [targets[-1]] * (BATCH - len(targets)))
                if GRID==256:
                    patches=decoder.infer({'video_frames':np.ascontiguousarray(batch),'mel_spectrogram':np.ascontiguousarray(vectors[idx])})
                    if patches.shape!=(1,3,256,256):
                        raise PreviewError('高清模型输出尺寸不匹配。')
                else:
                    patches = decoder.infer({'target': batch, key: vectors[idx]})
                if not np.isfinite(patches).all():
                    raise PreviewError('模型返回的口型无效，请切换为 CPU 重试。')
                for frame, patch, region in zip(frames, patches, regions):
                    if pending is not None:
                        emit(patch)
                    else:
                        previous = patch
                    pending = frame, patch, region
                percent = 4 + int((start + len(frames)) * 95 / count)
                if percent > last:
                    progress(percent)
                    last = percent
            emit(pending[1])
            if written != count:
                raise PreviewError('预览帧数不完整。')
        width, height, meta = picture_info(staged)
        if (width, height) != (w, h) or int(meta.get('nb_frames', 0)) != count or meta.get('r_frame_rate') != f'{FPS}/1':
            raise PreviewError('预览的画幅、帧数或时长异常，未交付。')
        if before != signature():
            raise PreviewError('录像或声音发生变化，请检查授权后重试。')
        # Same-volume creation with exclusive semantics, including a racing writer.
        if os.name == 'nt':
            staged.rename(out)
        else:
            os.link(staged, out)
    progress(100)
    return dict(ok=True, previewOnly=True, sourceStart=start_at, grid=GRID, fps=FPS, frames=count, width=w, height=h,
                seconds=count / FPS, device='DirectML' if decoder.gpu else 'CPU')


def main():
    global GRID,FPS,BATCH
    parser = argparse.ArgumentParser(description='个人非商业动态口型预览，仅限已授权素材。保留原画幅，输出无声 MP4。')
    parser.add_argument('video', type=Path)
    parser.add_argument('audio', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--cpu', action='store_true', help='仅使用 CPU 推理')
    parser.add_argument('--fps',type=int,choices=[25,30,60],default=25)
    parser.add_argument('--grid',type=int,choices=[96,256],default=96)
    args = parser.parse_args()
    FPS,GRID=args.fps,args.grid
    if GRID==256:BATCH=1
    try:
        if GRID==256:check_hd()
        load_runtime()
        result = render(args.video, args.audio, args.output, args.cpu)
    except PreviewError as e:
        result = dict(ok=False, message=str(e))
    except FileExistsError:
        result = dict(ok=False, message='已存在同名文件，请换新文件名。')
    except (subprocess.SubprocessError, BrokenPipeError):
        result = dict(ok=False, message='本机视频读写失败，请检查录像、WAV 配音和磁盘空间。')
    except Exception as e:
        result = dict(ok=False, message='本机口型组件或文件不可用，请检查模型和运行环境。', errorType=type(e).__name__)
    print(json.dumps(result, ensure_ascii=False), flush=True)
    return 0 if result['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
