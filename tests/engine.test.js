// Checks the JavaScript CPU engine against ONNX Runtime's output for the same input.
// Setup: python3 tools/export_model.py && python3 tools/make_reference.py ; then: node tests/engine.test.js
const fs = require('fs'), path = require('path'), R = p => path.join(__dirname, '..', p);
eval(fs.readFileSync(R('src/js/engine.js'), 'utf8').replace(/let NET=null;[\s\S]*$/, ''));
const g = JSON.parse(fs.readFileSync(R('model/u2netp.graph.json')));
const wb = fs.readFileSync(R('model/u2netp.f16.bin')), W = f16toF32(new Uint16Array(wb.buffer, wb.byteOffset, wb.length / 2));
const f32 = p => { const b = fs.readFileSync(R(p)); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const input = f32('tests/fixtures/input.bin'), ref = f32('tests/fixtures/reference.bin');
(async () => {
  const t = Date.now(), y = await runNet(g, W, { c: 3, h: 320, w: 320, d: input });
  let sum = 0, max = 0, off = 0;
  for (let i = 0; i < ref.length; i++) { const e = Math.abs(ref[i] - y.d[i]); sum += e; max = Math.max(max, e); if (e > 0.05) off++; }
  const mean = sum / ref.length, ok = mean < 0.003 && off / ref.length < 0.005;
  console.log(`${ok ? 'PASS' : 'FAIL'}  mean |diff| ${mean.toFixed(5)}, max ${max.toFixed(3)}, ${(100 * off / ref.length).toFixed(2)}% of pixels off by >0.05, ${Date.now() - t} ms`);
  process.exit(ok ? 0 : 1);
})();
