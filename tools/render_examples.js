#!/usr/bin/env node
/* Pre-render each example's result image with the same pipeline the page uses (CPU engine at the browser's
   320 px model resolution), so the page can show results without running the model on load.
   Usage (from tools/): npm install && npm run render-examples   (then python3 build.py) */
const fs = require('fs'), path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const R = p => path.join(__dirname, '..', p);
global.document = { createElement: () => createCanvas(1, 1) };
const api = new Function(fs.readFileSync(R('src/js/core.js'), 'utf8') + '\n' + fs.readFileSync(R('src/js/engine.js'), 'utf8') +
  '\nreturn {readSource,computeAlpha,buildObject,composite,runModel,runNet,f16toF32,DEF,STAGE_DEF};')();
const g = JSON.parse(fs.readFileSync(R('model/u2netp.graph.json')));
const wb = fs.readFileSync(R('model/u2netp.f16.bin')), W = api.f16toF32(new Uint16Array(wb.buffer, wb.byteOffset, wb.length / 2));
const net = { kind: 'cpu', S: 320, run: (x, S, tick) => api.runNet(g, W, { c: 3, h: S, w: S, d: x }, tick) };
const SIZE = 760, only = process.argv[2];
(async () => {
  const list = JSON.parse(fs.readFileSync(R('examples/examples.json')));
  for (const ex of list) {
    if (only && ex.file !== only) continue;
    const t = Date.now(), img = await loadImage(R('examples/' + ex.file)), c = createCanvas(img.width, img.height);
    c.getContext('2d').drawImage(img, 0, 0);
    const set = Object.assign({}, api.DEF, ex.set), src = api.readSource(c, ex.title, 1000, true);
    await api.runModel(src, net);
    const obj = api.buildObject(src, api.computeAlpha(src, new Uint8Array(src.N), set), true, set);
    const look = Object.assign({}, api.STAGE_DEF, { frame: '1:1' }, ex.preview || {});
    const out = api.composite(obj, look, SIZE), name = ex.file.replace(/\.[^.]+$/, '') + '.result.jpg';
    fs.writeFileSync(R('examples/' + name), out.toBuffer('image/jpeg', 88));
    ex.result = name;
    console.log(`${name}  ${out.width}x${out.height}  ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
  fs.writeFileSync(R('examples/examples.json'), JSON.stringify(list, null, 2) + '\n');
})().catch(e => { console.error(e); process.exit(1); });
