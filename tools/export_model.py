#!/usr/bin/env python3
"""Convert the public u2netp.onnx into model/u2netp.graph.json + model/u2netp.f16.bin.

  pip install onnx onnxruntime numpy
  python3 tools/export_model.py            # downloads u2netp.onnx if missing

Steps: constant-fold the graph for a fixed 320x320 input (ONNX Runtime basic
optimizations, standard ops only), then write each layer with its weight offsets,
storing weights as float16. Only the main output (d0) is kept.
"""
import json, os, urllib.request
import numpy as np, onnx, onnxruntime as ort
from onnx import shape_inference, numpy_helper

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'model', 'u2netp.onnx')
URL = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx'

if not os.path.exists(SRC):
    print('downloading', URL); urllib.request.urlretrieve(URL, SRC)
opt = SRC.replace('.onnx', '.opt.onnx')
so = ort.SessionOptions(); so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
so.optimized_model_filepath = opt
ort.InferenceSession(SRC, so, providers=['CPUExecutionProvider'])
m = shape_inference.infer_shapes(onnx.load(opt))
shapes = {v.name: [d.dim_value for d in v.type.tensor_type.shape.dim] for v in list(m.graph.value_info) + list(m.graph.output)}
inits = {i.name: numpy_helper.to_array(i) for i in m.graph.initializer}

ids, blob, off = {}, [], 0
nid = lambda n: ids.setdefault(n, len(ids))
nid(m.graph.input[0].name)
def addw(a):
    global off
    a = a.astype(np.float16).ravel(); blob.append(a); o = off; off += a.size; return o

nodes = []
for n in m.graph.node:
    at = {a.name: onnx.helper.get_attribute_value(a) for a in n.attribute}
    i0, o0 = nid(n.input[0]), nid(n.output[0])
    if n.op_type == 'Conv':
        w, b = inits[n.input[1]], inits[n.input[2]]
        assert at.get('group', 1) == 1 and at.get('strides', [1, 1]) == [1, 1]
        nodes.append({'op': 'C', 'i': [i0], 'o': o0, 'w': addw(w), 'b': addw(b), 'oc': int(w.shape[0]), 'ic': int(w.shape[1]),
                      'k': int(w.shape[2]), 'd': at.get('dilations', [1, 1])[0], 'p': at.get('pads', [0] * 4)[0]})
    elif n.op_type == 'Relu': nodes.append({'op': 'R', 'i': [i0], 'o': o0})
    elif n.op_type == 'MaxPool': nodes.append({'op': 'P', 'i': [i0], 'o': o0})
    elif n.op_type == 'Resize':
        s = shapes[n.output[0]]; nodes.append({'op': 'U', 'i': [i0], 'o': o0, 'h': s[2], 'w': s[3]})
    elif n.op_type == 'Concat':
        assert at['axis'] == 1; nodes.append({'op': 'K', 'i': [nid(x) for x in n.input], 'o': o0})
    elif n.op_type == 'Add': nodes.append({'op': 'A', 'i': [nid(x) for x in n.input], 'o': o0})
    elif n.op_type == 'Sigmoid': nodes.append({'op': 'S', 'i': [i0], 'o': o0})
    else: raise SystemExit('unsupported op ' + n.op_type)

out = nid(m.graph.output[0].name); need = {out}; keep = []
for nd in reversed(nodes):
    if nd['o'] in need: keep.append(nd); need.update(nd['i'])
keep.reverse()
json.dump({'nodes': keep, 'out': out}, open(os.path.join(ROOT, 'model', 'u2netp.graph.json'), 'w'), separators=(',', ':'))
np.concatenate(blob).tofile(os.path.join(ROOT, 'model', 'u2netp.f16.bin'))
os.remove(opt)
print(f'{len(keep)} layers, {off} weights')
