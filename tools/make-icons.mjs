// Draws the app icons (a timecard with a clock) from the pixel grids below into src/appmeta/*.png.
// Run with `node tools/make-icons.mjs` after changing a grid.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

// Front icon, 8x8 colour: a timecard (red header band, a row of lines) with a clock in front of its
// bottom-right corner. The clock is flat (one rim colour, plain white dial) so it reads at this size.
const FRONT = {
  palette: {
    H: "#FFF6DC", // card highlight edge
    W: "#EEDDB0", // card
    S: "#8C7444", // card shadow edge
    L: "#A8905C", // printed line
    R: "#FF3C28", // header band, hour hand
    O: "#7C8A98", // clock rim
    D: "#FFFFFF", // dial
    K: "#202020", // minute hand
  },
  grid: [
    "HHHHHHH.",
    "SRRRRRH.",
    "SWWWWWH.",
    "SWLLOOO.",
    "SWWODRDO",
    "SSSODRKO",
    "...ODDDO",
    "....OOO.",
  ],
};

// Back icon, 11x11, one colour: the card outline with its header, and the clock cut out at the bottom right.
const BACK = {
  palette: { X: "#888888" },
  grid: [
    "XXXXXXXXX..",
    "XXXXXXXXX..",
    "X.......X..",
    "X.XX.......",
    "X.....XXX..",
    "X.XX.X.X.X.",
    "X...X..X..X",
    "XXX.X..XX.X",
    "....X.....X",
    ".....X...X.",
    "......XXX..",
  ],
};

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function png({ palette, grid }) {
  const h = grid.length;
  const w = grid[0].length;
  const raw = Buffer.alloc(h * (1 + w * 4));
  grid.forEach((row, y) => {
    if (row.length !== w) throw new Error(`row ${y} is ${row.length} wide, expected ${w}`);
    const base = y * (1 + w * 4);
    for (let x = 0; x < w; x++) {
      const hex = palette[row[x]];
      if (!hex) continue; // transparent
      const o = base + 1 + x * 4;
      raw[o] = parseInt(hex.slice(1, 3), 16);
      raw[o + 1] = parseInt(hex.slice(3, 5), 16);
      raw[o + 2] = parseInt(hex.slice(5, 7), 16);
      raw[o + 3] = 255;
    }
  });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA, as the bundled example apps use
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const dir = new URL("../src/appmeta/", import.meta.url);
writeFileSync(new URL("icon_front_8x8.png", dir), png(FRONT));
writeFileSync(new URL("icon_back_11x11.png", dir), png(BACK));
console.log("Icons written to src/appmeta/");
