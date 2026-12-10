# StackLite

A simple, Blender-shaped editor for multi-colour 3D prints. Import a logo or icon (PNG, JPG, WebP or SVG) and StackLite splits it by colour into layers you can lift, shape and stack on a 250 mm Bambu A1 plate, then exports a Bambu Studio 3MF with every colour already on its filament slot.

Open `index.html` from any static web server (for example `python3 -m http.server`) on a PC or a phone. Everything it needs is in this folder; there is no build step.

## What it does

- **Import:** raster logos are split into colours in Lab space (auto or 2–16 colours, your own palette, or Bambu PLA colours), the plain background is dropped, and every colour is traced to smooth outlines. SVGs are read as vector shapes, grouped by fill and stroke colour.
- **Edit:** viewport with orbit, pan and zoom; select, move, rotate, scale and a measuring tape; an outliner of objects and layers; properties for each object, layer, colour split and print.
- **Layers:** height, lift, grow or shrink, outline-only rings, square, chamfered or rounded top edges, reorder, merge, duplicate and add an outline layer. Upper colours cut through lower ones, so every spot of the print is one colour.
- **Fewer filament swaps:** by default colours stack in bands. Each colour sits on top of the one below in its own thin band (0.24, 0.4 or 0.8 mm), so the printer swaps filament between bands instead of on every layer (a 7-colour badge goes from about 27 swaps to 4). Imports keep to 4 colours, one AMS lite, by merging the closest colours, and a Fit to 4 colours button does the same later. The Print tab shows the swap count, which slot holds which colour in print order, and when to change a spool by hand if a plate uses more than 4. Inlay stacking (every colour from the base up, flat sides) is still one click away.
- **Pieces:** split any colour into its separate pieces, then pick a piece in the view or the outliner to recolour, shift, turn, resize, raise or delete it on its own; Join pieces puts them back together.
- **3D models:** import STL (binary, text or coloured), OBJ (with its .mtl, or vertex colours; turned from Y-up to Z-up) or 3MF (Bambu Studio and PrusaSlicer painted colours, per-part filaments, base materials and colour groups, components and any unit). The original triangles are kept: what you don't touch exports exactly as it came in, and heavy models are drawn as a lighter preview (100k to 1M triangles, or full detail) while export always uses every triangle. Click a model again to pick faces by joined piece, smooth area up to sharp edges, colour, single face or brush; Shift and Alt (or "Each click" on a touchscreen) add and take away, and Tops, Grow, Invert and All help. Picked faces can be painted any colour, made into a part you can shift, lift, turn and resize, split off as their own object, deleted (and restored), or laid flat on the plate. Painted colours export as Bambu paint so the slots still line up, and the swap count follows where each colour really sits.
- **Text:** type words (several lines are fine) as a colour layer from real font outlines: six built-in OFL fonts or your own TTF, OTF or WOFF, with letter height, spacing, line spacing, alignment, arc and offset. Add text as a new name plate (T) or on top of the selected logo (Shift T), where it runs from the base up past the top so it prints as an inlay.
- **Base plate:** follow the outline, rectangle, rounded rectangle, circle or hexagon, with margin, thickness, colour and an optional keychain loop.
- **Back plate:** the Print-Brick back-plate designer, in its own Back tab. Pick one of 187 line-art designs by theme, set line weight, zoom, shift and variation, and it prints inlaid into the bottom of the base in its own filament, in the first layer or two, mirrored so it reads when the print is turned over. A preview shows the underside, a thinnest-line check warns below 0.6 mm, and the swap count shows what the art adds.
- **Plates:** Bambu A1 250 mm work area (default), A1 full 256 mm bed, A1 mini, X1/P1, a 300 mm large plate, or custom. All sizes are millimetres; heights snap to the print layer.
- **Export:** Bambu Studio 3MF (one part per colour, slots and A1 settings set, prime tower placed clear of the print), STL as one piece or one per colour, an SVG of the layers, or everything in a zip.
- **Projects:** every plate saves as you work to a Projects page in the browser (with a picture of the plate), like HueLite's shelf. Open, rename, copy, download or delete a project there or pick up a recent one from the title page; Ctrl S saves, File › Save a copy branches off. A downloaded `.stacklite.json` opens back in as its own project. Projects stay in that browser at that address, so download the ones to move or back up.

## Files

- `index.html`, `app.css` — the page and its look.
- `js/main.js` — app shell, menus, outliner, properties, undo, import and export flows.
- `js/text.js` — text layout and font loading (opentype.js, loaded on first use).
- `js/trace.js` — colour split and outline tracing; SVG reading.
- `js/mesh.js` — 3D model import (STL, OBJ, 3MF), welding, the preview copy, face picking, parts and paint codes.
- `js/backplate.js` — back plate designs: thumbnails, tracing the art into print outlines, mirroring it for the underside.
- `js/projects.js` — saved projects in the browser (IndexedDB): list, save, rename, copy, delete.
- `js/model.js` — the project model and the layer solver (knockout, base plate, height snapping).
- `js/geometry.js`, `js/viewport.js` — meshes and the 3D view.
- `js/exporters.js`, `js/bambu_a1.js` — 3MF, STL and SVG writers and the A1 printer config.
- `vendor/backplate-art.js` — the Print-Brick back-plate art generator by Bryce (from HueLite mobile, unchanged).
- `vendor/` — Three.js r170 (MIT), Clipper 6.4.2 (Boost), fflate 0.8.2 (MIT), opentype.js 1.3.4 (MIT), and fonts under the SIL Open Font License in `vendor/fonts/` (Archivo Black, Fredoka, Big Shoulders Display, Bebas Neue, Roboto Slab, Pacifico).

The app name lives in one place: `APP_NAME` in `js/model.js`.
