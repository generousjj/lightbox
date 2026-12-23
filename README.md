<img src="src/assets/logo.svg" width="88" alt="Virtual Lightbox logo: a white cube under a spotlight in a black box, reflected on the floor">

# Virtual Lightbox

Turn photos of objects into clean black or white lightbox shots, entirely in your browser.

**Try it:** [lightbox.judestjohn.com](https://lightbox.judestjohn.com) · **Offline:** open `dist/lightbox.html` directly

![A yellow rubber duck sitting on a laptop keyboard (left) and cut out onto a clean studio backdrop with a rippled water reflection (right)](docs/social-daa2ff01d6.png)

[![Screen recording: a duck photo is dropped in, cut out, relit, given a white backdrop and a water reflection, cropped and saved](media/lightbox_demo.gif)](https://lightbox.judestjohn.com)

<sub>Photo: [“Rubber duck”](https://www.flickr.com/photos/genius-philippe/10040936155) by [Yu-hsiang Lin](https://www.flickr.com/photos/genius-philippe/), [CC BY-NC-SA 2.0](https://creativecommons.org/licenses/by-nc-sa/2.0/).</sub>

Nothing is generated or painted in: every pixel of the object comes from your camera. Photos never leave your device, and there is no server or account.

## What it does

- **Local cutout:** Runs U²-Net-p on your GPU via WebGL (~1s), with a CPU fallback.
- **Smart brush:** Roughly paint Keep/Remove marks—they learn colors, snap to nearby edges, and avoid spilling across borders. Includes exact mode and undo.
- **Glass mode:** Estimates the backdrop behind transparent parts so acrylic and glass read cleanly on black or white.
- **Relighting:** Presets (`soft studio`, `top`, `side`, `dramatic`, `rim`) or aim a key light on a sphere with strength, softness, shine, rim light, warmth, depth shading, and roundness.
- **Backdrops, shadows & reflections:** Black, white, or any custom color. Soft, Drop, or Cast shadows (auto-switching to glow on dark backdrops) plus glossy, mirror, or rippled water reflections.
- **Batch & HEIC support:** Drop multiple photos (including iPhone HEIC/HEIF), edit looks independently, crop per photo, and export PNGs or a ZIP.
- **Classic mattes:** Dark backdrop, chroma key, empty-scene difference matte, and GrabCut-style color model under Advanced.

**Shortcuts:** `K` keep · `X` remove · `E` erase · `[` `]` brush size · `Ctrl/⌘ Z` undo · `C` crop · `1`–`4` views · `←` `→` photos · `Esc` stop

## How it works

| Stage | What happens |
|---|---|
| Segmentation | U²-Net-p (1.1M parameters) predicts the main object mask. A small custom inference engine (`src/js/engine.js`) runs it as WebGL shaders, with a plain JS fallback. |
| Smart brush | Fits a color model to painted pixels, drops colors typical of the opposite side nearby, and grows along edge-weighted geodesic distance. |
| Edges | A color-guided filter aligns the mask to photo edges and borrows foreground color to avoid background fringing. |
| Glass | Interpolates the backdrop row-by-row inside the convex outline and unmixes each pixel using a threshold from measured photo noise. |
| Lighting | Inflates the silhouette into a rounded height field plus fine luminance relief, shaded with wrapped Lambert, Blinn-Phong shine, rim light, and ambient occlusion. Only scales real pixels. |
| Floor | Computes the lower convex envelope for ground contact (refining long receding edges against the silhouette). Shadows, glow, and reflections share this line. |

## Develop

No dependencies are needed to build or run the app:

```sh
python3 tools/build.py                 # writes docs/ (website) and dist/lightbox.html (single file)
python3 -m http.server -d docs 8000    # open http://localhost:8000
```

Edit files in `src/`, then rebuild. `docs/` is generated—don’t edit it by hand.

If you change example settings in `examples/examples.json` or the image pipeline, re-render the pre-built example results first:

```sh
cd tools && npm install && npm run render-examples
```

```
src/            index.html, styles.css, js/core.js (imaging), js/engine.js (network), js/app.js (UI)
model/          u2netp.graph.json + u2netp.f16.bin (see model/README.md)
examples/       example photos, pre-rendered results, examples.json, LICENSES.md
tools/          build.py, export_model.py, make_reference.py, render_examples.js
tests/          engine.test.js, floor.test.js, history.test.js
docs/           built static site served by Vercel (or any static host)
dist/           built single-file offline app
site.json       domain, repo URL, and metadata used by the build
```

### Model reproduction & tests

```sh
pip install onnx onnxruntime numpy pillow
python3 tools/export_model.py      # downloads u2netp.onnx and regenerates model/ (byte-identical)
python3 tools/make_reference.py    # generates ONNX Runtime reference output
node tests/engine.test.js          # compares JS engine against ONNX Runtime
node tests/floor.test.js           # floor/reflection geometry checks
node tests/history.test.js         # per-photo settings, switching, and export checks
```

Expected: `PASS  mean |diff| 0.002…` (small residual from float16 weights).

## Deployment

`vercel.json` serves the prebuilt `docs/` directory with no build step—every push to `main` redeploys `lightbox.judestjohn.com`. After editing `src/`, run `python3 tools/build.py` and commit `docs/` alongside your changes. `docs/` also works on GitHub Pages or any static host.

## Credits

- **U²-Net:** Xuebin Qin et al., *U²-Net: Going Deeper with Nested U-Structure for Salient Object Detection*, Pattern Recognition 2020 (Apache-2.0). ONNX export via [rembg](https://github.com/danielgatis/rembg) (MIT).
- **Example photos:** Licensed separately in [`examples/LICENSES.md`](examples/LICENSES.md)—[“apple picking 3”](https://www.flickr.com/photos/ndrwfgg/282363160) by Andrew Fogg and [“5296 WDYBT trim phone green”](https://www.flickr.com/photos/wheredidyoubuythatcom/3830520932) by WhereDidYouBuyThat.com ([CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)), and [“Rubber duck”](https://www.flickr.com/photos/genius-philippe/10040936155) by Yu-hsiang Lin ([CC BY-NC-SA 2.0](https://creativecommons.org/licenses/by-nc-sa/2.0/), non-commercial).

## License

Code: [AGPL-3.0-or-later](LICENSE). You can use, study, modify, and share it—including commercially—as long as modified versions you distribute or run as a website are released under the same license with source available. See [`NOTICE`](NOTICE) for third-party code and model notices (U²-Net is Apache-2.0). Example photos keep their own licenses ([`examples/LICENSES.md`](examples/LICENSES.md)).
