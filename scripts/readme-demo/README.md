# readme-demo: the README demo GIFs

These scripts produce `docs/assets/readme-demo.en.gif` and `docs/assets/readme-demo.ja.gif`,
the looping, captioned demos at the top of `README.md` and `README.ja.md` (Issue #3175).
Re-record them when the app UI changes enough that the GIFs no longer match it.

| File                                       | Role                                                                                          |
| ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `record.mts`                               | Drives the karasu app with Playwright and records it through the CDP screencast               |
| `make-gif.mts`                             | Turns the recorded frames into a looping GIF with ImageMagick                                 |
| `intro.html`                               | The opening scene: a sped-up replay of the `reverse-architecture` run that produced the model |
| `captions.en.json`, `captions.ja.json`     | The caption of each scene, per language                                                       |
| `model/en/index.krs`, `model/ja/index.krs` | The model the GIFs show, per language                                                         |

## The model

The model is karasu itself: the output of running the `reverse-architecture` skill on this
repository (2026-11-14). The Japanese file is a translation of the labels, descriptions and edge
labels, with the same ids and structure. It is a snapshot for the demo, not a maintained
description of karasu. Changes made since the run:

- The browser storage got ids that the use cases refer to (2026-11-18)
- The in-app chat, which the app no longer has (#3978), is left out
- The edge for the embedded VS Code viewer points at `Preview`, the domain that holds the viewer
- The working notes of the run are removed, and a few descriptions that misstated the code are
  corrected

`record.mts` walks the scenes by node id (the `SCENE` constant), and `intro.html` and the
captions state counts. Changing the model means checking all of these, in both languages. These
commands print the counts of domains, use cases, entities and lines:

```bash
grep -cE '^ *domain ' scripts/readme-demo/model/en/index.krs
grep -cE '^ *usecase ' scripts/readme-demo/model/en/index.krs
grep -cE '^ *entity ' scripts/readme-demo/model/en/index.krs
wc -l scripts/readme-demo/model/en/index.krs
```

## Re-recording

Prerequisites:

- The CLI with the app bundled: `pnpm build`, then `pnpm --filter karasu run build:app`
- Chromium from the E2E suite's Playwright install: `pnpm --filter @karasu-tools/e2e install-browsers`
- ImageMagick (`convert`) on `PATH`
- A Japanese font for the Japanese captions and UI, for example Noto Sans JP in
  `~/.local/share/fonts` followed by `fc-cache -f`. Without one, Japanese text renders as boxes

```bash
# each in a terminal of its own
node packages/cli/dist/index.js serve scripts/readme-demo/model/en --port 3000
node packages/cli/dist/index.js serve scripts/readme-demo/model/ja --port 3001

pnpm readme-demo:record --url http://localhost:3000/ --out /tmp/demo-en --lang en
pnpm readme-demo:gif /tmp/demo-en docs/assets/readme-demo.en.gif

pnpm readme-demo:record --url http://localhost:3001/ --out /tmp/demo-ja --lang ja
pnpm readme-demo:gif /tmp/demo-ja docs/assets/readme-demo.ja.gif
```

`--no-captions` records the same scenes without captions. `make-gif.mts` takes `--width`
(default 960, about the width of a README on GitHub), `--fps` (12) and `--hold` (seconds the
last frame stays before the loop restarts, 2).

## How the recording works

- **Frames only on change.** The CDP screencast emits a frame only when the page repaints, so a
  still scene is one frame. `make-gif.mts` gives each kept frame the delay until the next one.
- **Fitting each view.** The app opens a diagram with all of it inside the pane, up to its edges
  and never larger than its natural size. The recording wants a margin, the caption kept clear,
  and small diagrams enlarged, so after each drill-down `record.mts` hides the canvas, zooms and
  pans with the wheel and drags until the nodes sit inside that area, then shows it again.
  `make-gif.mts` shortens those hidden stretches, and the page navigation after the intro, to a
  quarter second.
- **Panning.** A pan only registers while the pointer stays inside the canvas for the whole drag,
  so drags run symmetrically around the centre. A pan that starts on a card selects the
  text it passes (#4060), so the script turns text selection off in the diagram.
- **The pointer rests off the diagram.** A pointer left on a card dims every edge that is not its own,
  so after each fit it moves to the right edge of the canvas.
- **A visible cursor and the captions** are overlays the script adds to every page; the
  screencast does not draw the OS pointer.
