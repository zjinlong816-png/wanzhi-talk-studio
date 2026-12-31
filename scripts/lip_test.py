"""No human images: test detection refusal and exercise the real models with simulated coordinates."""
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch
import io
import json
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / 'app'))
import lip_preview as lip
lip.load_runtime()
np = lip.np


def marker(tracker, frame, i):
    # Simulated landmark coordinates only. Real YuNet is exercised in the refusal case.
    coords = np.array([30, 16, 96, 128, 58, 57, 99, 56, 78, 84, 60, 109, 97, 108], 'f')
    coords[::2] += i % 5
    coords[2] = 96
    return coords


class LipTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = Path(tempfile.mkdtemp(prefix='lip-test-', dir=ROOT / 'testdata'))
        cls.video = cls.folder / '色块.mp4'
        cls.audio = cls.folder / '短音.wav'
        lip.run(lip.tool('ffmpeg', '-n', '-f', 'lavfi', '-i',
                         r'color=teal:s=160x180:r=25:d=21,drawbox=x=0:y=0:w=15:h=15:color=red:t=fill:enable=gte(t\,19)',
                         '-an', '-c:v', 'libx264', cls.video))
        cls.tone(cls.audio, .55)

    @staticmethod
    def tone(out, duration):
        lip.run(lip.tool('ffmpeg', '-n', '-f', 'lavfi', '-i',
                         f'sine=frequency=320:sample_rate=24000:duration={duration}', out))

    def cli(self, path):
        p = subprocess.run([sys.executable, '-B', '-X', 'utf8', str(ROOT / 'app/lip_preview.py'),
                            str(self.video), str(self.audio), str(path), '--cpu'], timeout=30,
                           capture_output=True, creationflags=lip.HIDDEN)
        self.assertNotEqual(p.returncode, 0)
        data = json.loads(p.stdout.splitlines()[-1])
        self.assertFalse(data['ok'])
        return data['message']

    def test_no_face(self):
        out = self.folder / '无脸.mp4'
        self.assertIn('单人正脸', self.cli(out))
        self.assertFalse(out.exists())

    def test_existing(self):
        out = self.folder / '已有.mp4'
        with out.open('xb') as f:
            f.write(b'unchanged')
        self.assertIn('不会覆盖', self.cli(out))
        self.assertEqual(out.read_bytes(), b'unchanged')

    def test_mask(self):
        frame = np.full((180, 160, 3), 80, np.uint8)
        _, region = lip.prepare_face(frame, marker(None, frame, 0))
        lip.blend(frame, np.ones((3, 96, 96), dtype='f'), region)
        self.assertTrue(np.all(frame[:85] == 80))
        self.assertTrue(np.all(frame[140:] == 80))
        self.assertTrue(np.all(frame[:, :40] == 80))
        self.assertTrue(np.any(frame[100:122, 70:85] != 80))

    def test_tracking_motion_and_reject_multiple(self):
        frame = np.full((180, 160, 3), 80, np.uint8)
        tracker = lip.Tracker(160, 180)
        class Detection:
            def detect(self, reduced):
                return None, self.faces
        tracker.detector = Detection()
        tracker.detector.faces = marker(None, frame, 0)[None]
        original = tracker.locate(frame, 0)
        tracker.detector.faces = marker(None, frame, 3)[None]
        shifted = tracker.locate(frame, 1)
        self.assertGreater(shifted[10], original[10])
        self.assertLess(shifted[10] - original[10], 3)
        tracker.detector.faces = np.stack([original, shifted])
        with self.assertRaises(lip.PreviewError):
            tracker.locate(frame, 2)

    def exercise(self, duration, force_cpu):
        out = self.folder / f'坐标模拟-{duration}.mp4'
        audio = self.folder / f'测试音-{duration}.wav'
        self.tone(audio, duration)
        log = io.StringIO()
        with patch.object(lip.Tracker, 'locate', marker), redirect_stdout(log):
            info = lip.render(self.video, audio, out, force_cpu)
        print(info, out)
        self.assertEqual((info['width'], info['height'], info['fps']), (160, 180, 25))
        self.assertLess(abs(info['seconds'] - duration), .04)
        self.assertTrue(info['ok'] and info['previewOnly'])
        percents = [int(line.split()[1]) for line in log.getvalue().splitlines() if line.startswith('PROGRESS ')]
        self.assertEqual(percents, sorted(set(percents)))
        self.assertEqual(percents[-1], 100)
        data = json.loads(lip.run(lip.tool('ffprobe', '-show_entries', 'stream=codec_type', '-of', 'json', out)))
        self.assertEqual(data['streams'], [{'codec_type': 'video'}])
        return out

    def test_cpu(self):
        self.exercise(.55, True)

    def test_beyond_twenty_seconds(self):
        out = self.exercise(20.24, False)
        for time, expected in [(0, False), (19.92, True), (20.12, True)]:
            raw = lip.run(lip.tool('ffmpeg', '-ss', time, '-i', out, '-frames:v', 1, '-vf',
                                   'crop=8:8:2:2', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'))
            self.assertEqual(bool(np.frombuffer(raw, 'uint8')[::3].mean() > 170), expected)


if __name__ == '__main__':
    unittest.main(verbosity=2)
