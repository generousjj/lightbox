<img src="src/assets/logo.svg" width="88" alt="Virtual Lightbox logo: a white cube under a spotlight in a black box, reflected on the floor">

# Virtual Lightbox

Turn photos of objects into clean black or white lightbox shots, in your browser.

**[lightbox.judestjohn.com](https://lightbox.judestjohn.com)**

![A green retro telephone photographed on white (left) and the same photo turned into a black lightbox shot with soft studio light and a glossy floor, made by this tool (right)](docs/social-c079198b75.png)

<sub>Photo: [“5296 WDYBT trim phone green”](https://www.flickr.com/photos/wheredidyoubuythatcom/3830520932) by [WhereDidYouBuyThat.com](https://www.flickr.com/photos/wheredidyoubuythatcom/), [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/); right side cut out and relit by Virtual Lightbox.</sub>

A small trained segmentation network finds the object, a color-guided filter snaps the outline to your original pixels, and the object is placed on a lightbox with a floor shadow or glow and optional reflections. Nothing is generated or painted in: every pixel of the object comes from your camera. Photos never leave your device; there is no server.

## Features

- **Any photo.** U²-Net-p runs on your GPU through WebGL (about a second), or on the CPU if no GPU is available.
- **Smart brush.** Paint roughly: Keep and Remove marks learn the colors you painted, spread to the edges of that part, and ignore spill onto the other side. Where there's no color difference to follow, marks snap to nearby edges. Exact mode, undo and keyboard shortcuts included.
- **Glass and clear parts.** Estimates the backdrop behind the object and keeps only what differs from it, so acrylic and glass read correctly on black or white.
- **Smart lighting.** Relight the object with presets (soft studio, top, side, dramatic, rim) or aim a key light on a sphere and set strength, softness, shine, rim light, warmth, depth shading and roundness. A Depth view shows the estimated surface.
- **Lightbox looks.** Black, white or any backdrop color (swatches plus a picker; light colors get a tinted floor shadow, dark ones a glow), soft light falloff, shadows modeled like a shadow editor (Soft, Drop or Cast, with opacity, blur, direction and length; Cast can follow the light), with automatic color: a shadow on light backdrops, a glow on dark ones, and glossy, mirror or water reflections mirrored about each part's own floor line. Water has ripple size, strength, spread, choppiness and color.
- **Frame and crop.** Fit, 1:1, 4:5, 3:2 or 16:9, margin, and a draggable crop per photo.
- **iPhone photos.** HEIC/HEIF files open directly: Safari decodes them natively; other browsers convert them to JPEG locally with a converter that loads only when needed.
- **Batches.** Open several photos, edit their looks independently, return to each photo’s saved settings, and export them all as a ZIP of PNGs. Examples open with their original presets; reopening an edited example restores its edits.
- **Classic methods too.** Dark backdrop, colored backdrop (chroma key), empty-scene difference matte, and a GrabCut-style color model, under Advanced.

Shortcuts: K keep, X remove, E erase, `[` `]` brush size, Ctrl/⌘ Z undo, C crop, 1 2 3 4 views, ← → photos, Esc to stop.

## How it works

| Stage | What happens |
|---|---|
| Segmentation | U²-Net-p (1.1 M parameters) predicts which pixels belong to the main object. A small custom inference engine (`src/js/engine.js`) runs the network as WebGL shaders, with a plain JavaScript fallback. |
| Smart brush | Each mark fits a color model to the painted pixels, drops colors that are typical of the other side nearby (spill over an edge), and grows along an edge-weighted geodesic distance through pixels that match. |
| Edges | A color-guided filter aligns the mask with edges in the photo; edge pixels take their color from nearby object pixels so the old background doesn't fringe the outline. |
| Glass | Inside the object's convex outline, the backdrop is interpolated row by row from either side and each pixel is unmixed from it, with a threshold set from the photo's measured noise. |
| Lighting | A height field is estimated by inflating the silhouette into a rounded slab (curved near the outline, flat inside; Roundness sets the bevel) plus fine relief from the photo's luminance detail. Its normals are shaded with a wrapped Lambert key light, Blinn-Phong shine, a rim term and ambient occlusion; the result only scales the real pixels' brightness and color, normalized to keep overall exposure. |
| Floor | The lower convex envelope estimates the object's contact with the ground. Long receding base edges are refined against the actual silhouette, while rounded sides retain the conservative estimate. Shadows, glow and reflections use the same floor line. |

## Develop

No dependencies are needed to build or run the app.

```sh
python3 tools/build.py                 # writes docs/ (website) and dist/lightbox.html (single file)
python3 -m http.server -d docs 8000    # open http://localhost:8000
```

Example result images are pre-rendered so the page doesn't run the model on load. After changing an example's settings in `examples/examples.json` (or the pipeline), re-render them with `cd tools && npm install && npm run render-examples`, then rebuild. (The dev tooling lives in `tools/` so the repo root stays a plain static site for hosting.)

Edit files in `src/`, then rebuild. `docs/` is generated; don't edit it by hand.

```
src/            index.html, styles.css, js/core.js (image processing), js/engine.js (network), js/app.js (interface)
model/          u2netp.graph.json + u2netp.f16.bin (see model/README.md)
examples/       example photos and examples.json
tools/          build.py, export_model.py, make_reference.py
tests/          engine.test.js, floor.test.js, history.test.js
docs/           built website served by GitHub Pages (includes CNAME)
dist/           built single-file version that works offline
site.json       domain, repository URL and page description used by the build
```

### Reproduce the model files and test the engine

```sh
pip install onnx onnxruntime numpy pillow
python3 tools/export_model.py      # downloads u2netp.onnx and regenerates model/ (byte-identical to what's committed)
python3 tools/make_reference.py    # ONNX Runtime output for an example photo
node tests/engine.test.js          # compares the JavaScript engine with it
node tests/floor.test.js           # standalone floor/reflection geometry checks
node tests/history.test.js         # per-photo settings, switching and export checks
```

Expected: `PASS  mean |diff| 0.002…`. The small residual comes from storing weights as float16.

## Deployment

Hosted on Vercel as its own project, the same way as the other `*.judestjohn.com` tools. `vercel.json` tells Vercel to serve the prebuilt `docs/` folder with no build step, so the setup is: import this repo in Vercel, then add `lightbox.judestjohn.com` under the project's Domains. Every push to `main` redeploys.

After editing `src/`, run `python3 tools/build.py` and commit `docs/` along with your changes. The same `docs/` folder also works on GitHub Pages or any static host.

## Credits

- U²-Net: Xuebin Qin et al., *U²-Net: Going Deeper with Nested U-Structure for Salient Object Detection*, Pattern Recognition 2020. Apache-2.0. ONNX export via [rembg](https://github.com/danielgatis/rembg) (MIT).
- Example photos are licensed separately (see [`examples/LICENSES.md`](examples/LICENSES.md)): [“apple picking 3”](https://www.flickr.com/photos/ndrwfgg/282363160) by In Memoriam: Andy / Andrew Fogg and [“5296 WDYBT trim phone green”](https://www.flickr.com/photos/wheredidyoubuythatcom/3830520932) by WhereDidYouBuyThat.com (both [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)), and [“Rubber duck”](https://www.flickr.com/photos/genius-philippe/10040936155) by Yu-hsiang Lin ([CC BY-NC-SA 2.0](https://creativecommons.org/licenses/by-nc-sa/2.0/), non-commercial); all shown cut out and relit by this tool.

## License

Code: [AGPL-3.0-or-later](LICENSE). You're free to use, study, change and share it, commercially too, but any modified version you distribute or run as a website must be released under the same license with its source available. See `NOTICE` for included third-party work (the U²-Net model is Apache-2.0). Example photos keep their own licenses (`examples/LICENSES.md`).
