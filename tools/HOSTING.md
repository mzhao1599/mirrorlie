# Hosting Mirrorlie

Mirrorlie is a static site with no server code and no uploads: drawings, the solid, the files and the clip are all
made in the browser. `node tools/release.mjs` builds `dist/`. Upload `dist/` as is. `bash tools/deploy.sh` publishes
to GitHub Pages (repo `mzhao1599/mirrorlie`, branch `gh-pages`), served at https://maxzhao.us/mirrorlie/.

## Releases

- Bump `VERSION` in `index.html` for every deploy. A VERSION that was already released with other bytes is refused
  (ledger: `tools/releases.json`, commit it with the release).
- `dist/index.html` is the only file that changes between releases. Every module of a release lives in
  `dist/r/<VERSION>/`, so a page opened on an older release keeps loading its own files.
- Build on top of the last deployed `dist/` so older `r/<V>/` folders stay.

## Headers

| Path | Header wanted | Why |
|---|---|---|
| `/`, `/index.html` | `Cache-Control: no-cache` | the switch to a new release |
| `/r/*` | `Cache-Control: public, max-age=31536000, immutable` | released files never change |

`release.mjs` writes these as `dist/_headers` and adds `.nojekyll`. Only some hosts read `_headers` (Netlify,
Cloudflare Pages). **GitHub Pages ignores it** and sends `Cache-Control: max-age=600` for every file, so there:

- a new release reaches a visitor within about 10 minutes (their cached `index.html` expires), not at once;
- `r/<VERSION>/` files are re-checked every 10 minutes instead of cached for a year. They are still never mixed
  across releases, because each release has its own path; only the caching is weaker.

`tools/serve.py --prod` sends the wanted headers, so a local release check shows the Netlify/Cloudflare behaviour,
not GitHub Pages'.

## Outside requests

- three.js from `cdn.jsdelivr.net`, pinned to 0.170.0 (see the import map in `index.html`). If it can't load, the
  3D view says so; drawing and the STL / 3MF downloads still work.
- mp4-muxer 5.2.2 from `cdn.jsdelivr.net`, loaded only when making the share clip in a browser with WebCodecs H.264.
  Without it the clip falls back to MediaRecorder (WebM), then to a zip of PNG frames.

## Local

- dev: `python3 tools/serve.py 8840` (no-cache on code, the `?v=` import map)
- release check: `node tools/release.mjs --out /tmp/ml-dist --ledger /tmp/ml-ledger.json && python3 tools/serve.py 8841 /tmp/ml-dist --prod`
  (a scratch `--ledger` keeps a test build from recording the VERSION in `tools/releases.json`)
- tests: `node test/fuzz.mjs`, `node test/accuracy.mjs`, `node test/release.mjs`
- `?og` turns the page into the 1200 x 630 social card, for `og.png` from a headless screenshot.
