# Third-party parts

Grid Ctrl's own code is under the GNU AGPL 3.0. These parts keep their own licenses.

- **Manifold 4.0.0** (`site/vendor/manifold.js`, `manifold.wasm`), which makes the solid shapes: https://github.com/elalish/manifold. Apache License 2.0, in `site/vendor/LICENSE-manifold.txt`. Unchanged.
- **three.js 0.188.0** (`site/vendor/three.*.js`, `OrbitControls.js`), the 3D preview. MIT, in `site/vendor/LICENSE-three.txt`. One import path changed in OrbitControls.js.
- **Bambu Studio** print settings (`site/bambu-settings.json` and `site/printers/`), from its 0.4 mm nozzle, 0.20 mm Standard and Bambu PLA Basic profiles for each printer: https://github.com/bambulab/BambuStudio. GNU AGPL 3.0. The brim is off and each file is put in the form of a saved project; the values are unchanged.
- **Inter** and **JetBrains Mono** (`site/fonts/`). SIL Open Font License, beside the fonts.

Bin sizes follow the numbers in [gridfinity-rebuilt-openscad](https://github.com/kennetek/gridfinity-rebuilt-openscad) (MIT); no code from it is included. Gridfinity is by Zack Freedman (MIT).
