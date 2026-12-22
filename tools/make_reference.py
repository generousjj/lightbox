#!/usr/bin/env python3
"""Write tests/fixtures/{input,reference}.bin: a preprocessed example photo and ONNX Runtime's output for it."""
import os, numpy as np, onnxruntime as ort
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(os.path.join(ROOT, 'tests', 'fixtures'), exist_ok=True)
im = Image.open(os.path.join(ROOT, 'examples', 'gearbox.jpg')).convert('RGB').resize((320, 320), Image.BILINEAR)
a = np.asarray(im).astype(np.float32); a = a / a.max()
a = (a - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
x = a.transpose(2, 0, 1)[None].astype(np.float32)
s = ort.InferenceSession(os.path.join(ROOT, 'model', 'u2netp.onnx'), providers=['CPUExecutionProvider'])
x.tofile(os.path.join(ROOT, 'tests', 'fixtures', 'input.bin'))
s.run(None, {s.get_inputs()[0].name: x})[0].astype(np.float32).tofile(os.path.join(ROOT, 'tests', 'fixtures', 'reference.bin'))
print('wrote tests/fixtures/input.bin and reference.bin')
