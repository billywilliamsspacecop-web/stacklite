// Workspace presets: what StackLite sets up for each kind of work. Each one is a
// plain settings block, so a new kind (stages, backgrounds) is one more entry here.
//
// Logo design is the print-first setup StackLite started as. Game design is
// for 3D assets: a much bigger plane in real-world sizes, finer detail, starter
// items to change, and game-engine exports. Colour layers stay print-aware in
// both (stack order and swap counts are shown), but only the logo preset holds
// you to a 4-slot AMS lite.

export const PRESETS = {
  logo: {
    id: "logo",
    name: "Logo design",
    blurb: "Logos, icons and signs as stacked colour layers, sized for the 250 mm A1 plate and the 4-slot AMS lite.",
    plate: { preset: "a1", w: 250, d: 250, h: 250 },
    grid: { fine: 10, bold: 50 },
    importWidth: 100,
    traceDetail: 1,        // trace resolution multiplier for images
    curveDetail: 1,        // segments in round shapes and text
    preview: 250000,
    maxColors: 4,          // warn past one AMS lite
    rail: ["model", "outliner", "object", "layer", "colors", "print", "back"],
    exportPrimary: "3mf",
    tutorial: [
      { title: "Bring in a logo", text: "Open an image or SVG, or try the sample. StackLite splits it by colour into layers you can lift and shape.", at: "#topbar [data-menu=file]" },
      { title: "Stack the colours", text: "Layers print in bands: each colour sits on the one below, so the printer only swaps filament between bands. The swap count is always in the status bar.", at: "#status-stats" },
      { title: "Open a section", text: "The bar on the right opens each section beside the model. Use the corner buttons to widen it or go full screen.", at: "#rail" },
      { title: "Add a back plate", text: "The Back section puts line art on the underside, printed in the first layer.", at: "#rail [data-sec=back]" },
      { title: "Send it to the printer", text: "Export makes a Bambu Studio 3MF with every colour already on its AMS slot.", at: "#topbar .export-btn" },
    ],
  },
  game: {
    id: "game",
    name: "Game design",
    blurb: "3D models for web games, Unity, Unreal and Roblox: a 25 m work plane you can grow, starter items to reshape, and OBJ, glTF and FBX exports.",
    plate: { preset: "game", w: 25000, d: 25000, h: 10000 },
    importWidth: 1000,
    traceDetail: 2,
    curveDetail: 2,
    preview: 600000,
    maxColors: 0,          // no slot limit: colours are for the game, swaps are only shown
    rail: ["model", "outliner", "object", "layer", "colors", "print"],
    exportPrimary: "game",
    exportUnits: "m",
    tutorial: [
      { title: "A bigger stage", text: "The plane is 25 m square, in real sizes, with a line every metre. Print › Plane size grows it up to 250 m for stages and levels.", at: "#hud-tl" },
      { title: "Start from an item", text: "Add › Starter items has buildings, a car, trees, street props and ground tiles. Each one stays editable: size, bevel, detail, colours.", at: "#topbar [data-menu=add]" },
      { title: "Shape it", text: "With an item selected, Object has Mirror, Array (rows of copies) and Bevel. Pick faces on any model to paint or split them.", at: "#rail [data-sec=object]" },
      { title: "Group and move", text: "Shift-click (or Object › Add to selection on a touch screen) to pick several items. Group keeps them together, Duplicate copies the lot beside it, and the arrows nudge. Keys: Ctrl G, Ctrl D, arrows.", at: "#rail [data-sec=object]" },
      { title: "Colour it", text: "Colours has a game palette with no slot limit. Swap counts still show, in case you print it.", at: "#rail [data-sec=colors]" },
      { title: "Export to your engine", text: "Export saves OBJ, glTF/GLB or FBX in metres for Unity and web games, centimetres for Unreal or studs for Roblox. 3MF and STL stay for printing.", at: "#topbar .export-btn" },
    ],
  },
};

export const PRESET_IDS = Object.keys(PRESETS);
export const presetOf = (project) => PRESETS[project?.mode] || PRESETS.logo;

/** Game engines and the size of one file unit in millimetres. */
export const UNITS = {
  m: { label: "Metres · Unity, Godot, web games (three.js, Babylon)", mm: 1000 },
  cm: { label: "Centimetres · Unreal", mm: 10 },
  stud: { label: "Studs · Roblox (1 stud = 0.28 m)", mm: 280 },
  mm: { label: "Millimetres · printing, CAD", mm: 1 },
};

/** A colour palette for game art: no filament limits. */
export const GAME_PALETTE = [
  "#1B1B1F", "#3A3A40", "#6B6B73", "#A7A7AE", "#E9E9EC", "#FFFFFF",
  "#5B3A23", "#8A5A35", "#B98552", "#D9B48A", "#6F7F45", "#3E6B35",
  "#2F8F4E", "#7FC25C", "#1F4E79", "#2E86C1", "#5DADE2", "#A3E4F5",
  "#7D3C98", "#B07CC6", "#C0392B", "#E67E22", "#F4D03F", "#F7E7B4",
];
