"""Local OCR regression tests. All caption boxes and words are synthetic."""
import sys
from pathlib import Path
import unittest
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
from screen_text import line

class CaptionRows(unittest.TestCase):
    def read(self, *rows):
        def fake_ocr(frame, use_cls):
            return [([[x-100, y-h/2],[x+100, y-h/2],[x+100, y+h/2],[x-100, y+h/2]], text, .99)
                    for x,y,h,text in rows], None
        return line(np.zeros((907,1000,3),dtype=np.uint8),fake_ocr)[0]

    def test_top_anchor(self):
        for height in [53,59,65]:
            with self.subTest(h=height):
                self.assertEqual(self.read((500,496,height,'甲'),(501,557,49,'乙'),(485,618,47,'丙')), '甲乙丙')

    def test_bottom_anchor_reversed(self):
        self.assertEqual(self.read((500,620,61,'三'),(490,496,49,'一'),(502,557,48,'二')), '一二三')

    def test_middle_anchor(self):
        self.assertEqual(self.read((500,620,54,'！'),(490,496,53,'知识'),(502,557,56,'分享')), '知识分享')

    def test_disconnected_rows(self):
        self.assertEqual(self.read((500,180,51,'远处标题'),(500,580,58,'正文'),(500,645,49,'内容'),(500,830,50,'标签')), '正文内容')

    def test_unrelated_text(self):
        self.assertEqual(self.read((500,510,60,'台词'),(500,570,31,'角标'),(740,630,50,'右侧说明'),(500,695,54,'AI生成')), '台词')

    def test_single_and_empty(self):
        self.assertEqual(self.read((500,510,60,'单行对白')), '单行对白')
        self.assertEqual(self.read(), '')

if __name__ == '__main__':
    unittest.main()
