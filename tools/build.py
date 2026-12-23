#!/usr/bin/env python3
"""Build Virtual Lightbox.

Outputs
  docs/               Static website (index.html, model/, examples/, assets, robots.txt, sitemap.xml)
  dist/lightbox.html  Single self-contained file (model and examples embedded), works offline

Usage: python3 tools/build.py
Settings live in site.json (domain, repo URL, page description).
"""
import base64, json, os, re, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)
read = lambda p: open(P(p), encoding='utf-8').read()

cfg = json.load(open(P('site.json')))
html = read('src/index.html')
css = read('src/styles.css')
js = [read('src/js/core.js'), read('src/js/engine.js'), read('src/js/app.js')]
for code in js:
    assert '</script' not in code.lower(), 'inline script would terminate early'

def inline(page, head, data, runtime_cfg):
    page = page.replace('<link rel="stylesheet" href="styles.css">', '<style>\n' + css + '\n</style>')
    page = page.replace('<!--HEAD-->', head)
    scripts = ('<script>window.LIGHTBOX_CONFIG=' + json.dumps(runtime_cfg) + ';'
               # assets live next to index.html: under basePath when served there (e.g. judestjohn.com/lightbox), else at the root
               '(function(){var b=window.LIGHTBOX_CONFIG.basePath||"";window.LIGHTBOX_BASE=(b&&location.pathname.indexOf(b)===0)?b+"/":"/";})();'
               '</script>\n' + data)
    page = page.replace('<!--DATA-->', scripts)
    page = re.sub(r'<script src="js/core.js"></script>\s*<script src="js/engine.js"></script>\s*<script src="js/app.js"></script>',
                  lambda m: '\n'.join('<script>\n' + c + '\n</script>' for c in js), page)
    return page

desc = cfg.get('description', '')
from urllib.parse import quote
fav_svg = read('src/assets/favicon.svg')
favicon_site = '<link rel="icon" href="favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="apple-touch-icon.png">\n<meta name="theme-color" content="#000000">'
favicon_inline = '<link rel="icon" href="data:image/svg+xml,' + quote(' '.join(fav_svg.split())) + '">'
import hashlib
_h = hashlib.sha1()
for _root in ('model', 'examples'):
    for _f in sorted(os.listdir(P(_root))):
        _h.update(_f.encode()); _h.update(open(P(_root, _f), 'rb').read())
runtime = {'repo': cfg.get('repo', ''), 'domain': cfg.get('domain', ''), 'basePath': cfg.get('basePath', ''), 'v': _h.hexdigest()[:10]}

# ---------- website ----------
url = 'https://' + cfg['domain'] + '/' if cfg.get('domain') else ''
social_path = P('social.png')
social_version = hashlib.sha1(open(social_path, 'rb').read()).hexdigest()[:10] if os.path.exists(social_path) else None
social_filename = f'social-{social_version}.png' if social_version else None
social_meta = []
if url and social_version:
    social_url = cfg.get('ogImage') or url + 'social.png'
    if social_url == url + 'social.png':
        social_url = url + social_filename
    else:
        social_url += ('&' if '?' in social_url else '?') + 'v=' + social_version
    social_alt = 'Yellow rubber duck on a laptop keyboard (left) and cut out onto a clean studio backdrop with a water reflection (right)'
    social_meta = [
        f'<meta property="og:image" content="{social_url}">',
        '<meta property="og:image:width" content="1200">',
        '<meta property="og:image:height" content="630">',
        f'<meta property="og:image:alt" content="{social_alt}">',
        f'<meta name="twitter:image" content="{social_url}">',
        f'<meta name="twitter:image:alt" content="{social_alt}">',
    ]
site_head = '\n'.join([
    f'<meta name="description" content="{desc}">',
    '<meta property="og:title" content="Virtual Lightbox">',
    f'<meta property="og:description" content="{desc}">',
    f'<meta property="og:url" content="{url}">' if url else '',
    *social_meta,
    '<meta name="twitter:card" content="summary_large_image">',
    favicon_site,
])
out = P('docs')
for sub in ('model', 'examples'):
    shutil.rmtree(os.path.join(out, sub), ignore_errors=True)
os.makedirs(out, exist_ok=True)
open(os.path.join(out, 'index.html'), 'w', encoding='utf-8').write(inline(html, site_head, '', runtime))
shutil.copytree(P('model'), os.path.join(out, 'model'), ignore=shutil.ignore_patterns('*.md', '*.onnx'))
shutil.copytree(P('examples'), os.path.join(out, 'examples'))
if social_version:
    shutil.copy(social_path, os.path.join(out, 'social.png'))
    # GitHub strips query strings from relative README image URLs, so use
    # a content-addressed filename for the README and social metadata.
    for name in os.listdir(out):
        if re.fullmatch(r'social-[a-f0-9]{10}\.png', name) and name != social_filename:
            os.remove(os.path.join(out, name))
    shutil.copy(social_path, os.path.join(out, social_filename))
    readme_path = P('README.md')
    if os.path.exists(readme_path):
        old = read('README.md')
        updated = re.sub(r'\]\((?:docs/)?social(?:-[a-f0-9]{10})?\.png(?:\?v=[a-f0-9]+)?\)', f'](docs/{social_filename})', old, count=1)
        if updated != old:
            open(readme_path, 'w', encoding='utf-8').write(updated)
cname = os.path.join(out, 'CNAME')
if cfg.get('domain') and cfg.get('githubPagesCname', True):
    open(cname, 'w').write(cfg['domain'] + '\n')
elif os.path.exists(cname):
    os.remove(cname)
open(os.path.join(out, '.nojekyll'), 'w').write('')
for f in ('favicon.svg', 'logo.svg', 'apple-touch-icon.png', 'icon-512.png'):
    shutil.copy(P('src', 'assets', f), os.path.join(out, f))
if url:
    open(os.path.join(out, 'robots.txt'), 'w', encoding='utf-8').write(
        f'User-agent: *\nAllow: /\n\nSitemap: {url}sitemap.xml\n'
    )
    open(os.path.join(out, 'sitemap.xml'), 'w', encoding='utf-8').write(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f'  <url><loc>{url}</loc></url>\n'
        '</urlset>\n'
    )

# ---------- single file ----------
graph = read('model/u2netp.graph.json')
weights = base64.b64encode(open(P('model/u2netp.f16.bin'), 'rb').read()).decode()
examples = json.load(open(P('examples/examples.json')))
for e in examples:
    e['uri'] = 'data:image/jpeg;base64,' + base64.b64encode(open(P('examples', e['file']), 'rb').read()).decode()
    if e.get('result'):
        e['resultUri'] = 'data:image/jpeg;base64,' + base64.b64encode(open(P('examples', e['result']), 'rb').read()).decode()
data = ('<script type="application/json" id="net-graph">' + graph + '</script>\n'
        '<script type="text/plain" id="net-w">' + weights + '</script>\n'
        '<script type="application/json" id="examples-data">' + json.dumps(examples).replace('</', '<\\/') + '</script>\n')
single_head = '\n'.join([f'<meta name="description" content="{desc}">', favicon_inline])
os.makedirs(P('dist'), exist_ok=True)
open(P('dist', 'lightbox.html'), 'w', encoding='utf-8').write(inline(html, single_head, data, runtime))

for f in ('docs/index.html', 'dist/lightbox.html'):
    print(f'{f}: {os.path.getsize(P(f)) / 1e6:.2f} MB')
