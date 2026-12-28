# Grid Ctrl

**Make custom Gridfinity bins shaped to your tools, with no CAD, in your browser.**

Open a tool traced from a photo, or an SVG, choose how it sits, and download an STL or a Bambu Studio file.

**[Open Grid Ctrl](https://woodwerd.github.io/grid-ctrl/)** · [User guide](https://woodwerd.github.io/grid-ctrl/guide.html) · [From photo to Gridfinity bin](https://woodwerd.github.io/photo-to-gridfinity-bin.html)

> An early test version. The shapes are checked by the tests, but only one test print has been made and its fit has not been recorded yet. Print a small one first.

## What it does

- **Finds the box size.** Suggests the smallest bin that holds the tool with room for your fingers. You can change it.
- **Holds one tool or a set.** Put up to 24 side by side, each in its own pocket. Drag them where you want them, or line them all up.
- **Sets the depth.** Half in, two thirds in, level with the top, or anything between.
- **Sets the offset.** The gap around the tool: snug, normal, loose or your own. The trace itself stays at true size.
- **Gives your fingers a way in.** One grip, two grips, or a deeper end you press to tip the tool up.
- **Shows it in 3D,** with the tool in place.
- **Knows your printer.** Choose it once from 15 Bambu Lab printers. If a bin is too big, it says which printers it fits and what would make it fit yours.
- **Says what won't work** before you print it: too small, too deep, or tools too close together.
- **Makes a file ready to print.** A Bambu Studio project set up for your printer with the bin on the plate, or an STL for any other slicer. No supports needed, and a stacking lip and magnet holes if you want them.
- **Keeps your bins.** Set one up on your phone, save it to your own private GitHub repo, and print it from your computer.
- Light and dark themes. Installs as a web app and works offline.

## How to use it

1. In Setup, choose your printer and, if you have one, connect your repo. You only do this once.
2. Trace a tool from a photo in [Trace Ctrl](https://woodwerd.github.io/trace-ctrl/), or have an SVG of its outline.
3. Open it in Grid Ctrl and check its length against a ruler.
4. Choose the size, depth, offset and finger access.
5. Download it for Bambu Studio, or as an STL, and slice it.

No tool yet? Grid Ctrl starts with a practice outline of a pair of pliers.

## Your data

Everything runs on your device. There are no accounts and no analytics, and nothing is sent to WOODWERD.

If you connect a GitHub repo, Grid Ctrl talks only to GitHub, and only about that repo. It has to be private:

| Path in your repo          | What Grid Ctrl does                        |
| -------------------------- | ------------------------------------------ |
| `traces/<tool>/trace.json` | Reads the tools you saved with Trace Ctrl. |
| `bins/<name>.json`         | Saves and reads your bins.                 |

Trace Ctrl uses the same connection, so connecting or disconnecting in one does it in both. The token stays in this browser's storage. Give it access to that one repo, with Contents read and write and nothing else. [Making the repo and token](https://woodwerd.github.io/github.html) shows how.

## Run it yourself

There is no build step. Serve the `site/` folder with any static web server:

```bash
python3 -m http.server 8151 --directory site
```

Then open <http://localhost:8151>.

## Repository layout

| Path               | What                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------- |
| `site/`            | The whole app. This folder is what GitHub Pages publishes.                            |
| `site/core.js`     | The rules: box size, where the tool sits, what fits. No page code.                    |
| `site/solid.js`    | Turns a plan into a solid and an STL.                                                 |
| `site/bambu.js`    | Writes the bin as a Bambu Studio project, using `zip.js`.                             |
| `site/printers.js` | Each printer's plate, and how a bin goes on it. Its settings are in `site/printers/`. |
| `site/records.js`  | The files it reads and writes, checked on the way in.                                 |
| `site/notes.js`    | What the page tells you, and the fixes it offers.                                     |
| `site/app.js`      | The page: controls, saving and start-up.                                              |
| `site/view.js`     | The 3D preview.                                                                       |
| `site/library.js`  | The list of saved tools and bins.                                                     |
| `site/github.js`   | The only file that talks to GitHub.                                                   |
| `site/store.js`    | What is kept on this device.                                                          |
| `site/svg.js`      | Reads an outline from an SVG.                                                         |
| `site/vendor/`     | Manifold and three.js, included so the page needs no other server.                    |
| `test/`            | Tests for the rules, shapes and files.                                                |
| `test/browser/`    | Tests of the page in a real browser, with a stand-in for GitHub.                      |

## Tests

```bash
npm test
```

That needs Node 20 or later and nothing installed. The browser tests need two installs, once:

```bash
npm install
npx playwright install chromium
npm run test:browser
```

## Known limits

- Only one test print has been made, and its fit has not been recorded yet.
- The size warnings and the Bambu Studio file cover Bambu Lab printers. For any other, use the STL and check the size yourself.
- The Bambu Studio file is always for a 0.4 mm nozzle, PLA Basic and 0.20 mm layers. You can change that in Bambu Studio.
- Files for the X1 Carbon, X1E, P1S, P1P, A1, A1 mini and H2S slice in Bambu Studio 2.5 from the command line. The P2S, P3C, X2D, A2L, H2D, H2D Pro, H2C and H3C start code needs a newer version than we could run, so those were only sliced with that code taken out.
- Only an X1 Carbon file has been opened in Bambu Studio's own window. It opened with the right printer, filament and layer height. The settings are from version 2.9.
- The pocket has straight walls and a flat floor. It follows the tool's outline, not its shape from the side.

## Contributing

Ideas and problems are welcome in [Issues](https://github.com/WOODWERD/grid-ctrl/issues). If you change the code, run `npm run format` and both sets of tests. When you change the version, change it in `CHANGELOG.md`, `site/sw.js` and both pages. A test checks that they agree.

## Credits and license

© 2026 WOODWERD LLC.

- **Code:** [GNU AGPL 3.0](LICENSE) only. Use it for anything, including business. If you share a changed version, or run one as a website, you must offer its source code under the same license.
- **Practice outline** (`site/practice.json`): [CC BY-SA 4.0](LICENSES/CC-BY-SA-4.0.txt), credit WOODWERD LLC.
- **Other people's parts** keep their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The bins you make are yours. These licenses don't cover them, except that a bin made from someone else's outline also depends on that outline's license. They don't cover the WOODWERD mark either.

[Gridfinity](https://gridfinity.xyz/) is an open system by Zack Freedman. Grid Ctrl is an independent project, not affiliated with or endorsed by its maker, any toolmaker or any printer maker. Bambu Lab and its printer names are trademarks of their owner.
