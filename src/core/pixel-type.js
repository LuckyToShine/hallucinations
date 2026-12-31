// Hallucinations core: lettering.
// An original 5 x 7 pixel face, doubled to 10 x 14 with its diagonals filled in, so no font file has to be shipped.
// Everything is counted in font pixels: a cell is 12 wide and 17 high, capitals fill x 1..11 and y 1..15, y up.
(function (root) {
  const H = (root.Hallucinations = root.Hallucinations || {});
  const ADV = 12, ROWS = 17, CAP = 14, LEAD = 18, EM = 20;

  // Seven rows per glyph, top first, five bits per row, for the printable ASCII characters 32 to 126.
  const FACE = `
    00000000000000 04040404040004 0a0a0a00000000 0a0a1f0a1f0a0a 040f140e051e04 18190204081303 0c12140815120d 04040800000000
    02040808080402 08040202020408 0004150e150400 0004041f040400 000000000c0408 0000001f000000 00000000000c0c 01010204081010
    0e11131519110e 040c040404040e 0e11010608101f 0e11010601110e 02060a121f0202 1f101e0101110e 0608101e11110e 1f010204080808
    0e11110e11110e 0e11110f01020c 000c0c000c0c00 000c0c000c0408 02040810080402 00001f001f0000 08040201020408 0e110102040004
    0e11171517100e 0e11111f111111 1e11111e11111e 0e11101010110e 1e11111111111e 1f10101e10101f 1f10101e101010 0e11101711110e
    1111111f111111 1f04040404041f 0101010111110e 11121418141211 1010101010101f 111b1515111111 11191915131311 0e11111111110e
    1e11111e101010 0e11111115120d 1e11111e141211 0f10100e01011e 1f040404040404 1111111111110e 11111111110a04 11111115151b11
    11110a040a1111 11110a04040404 1f01020408101f 0e08080808080e 10100804020101 0e02020202020e 040a1100000000 0000000000001f
    08040200000000 00000e010f110f 10101e1111111e 00000e1010110e 01010f1111110f 00000e111f100e 06081c08080808 000f11110f010e
    10101e11111111 04000c0404040e 0200060202120c 10101214181412 0c04040404040e 00001a15151111 00001e11111111 00000e1111110e
    001e11111e1010 000f11110f0101 00001619101010 00000f100e011e 08081c08080906 0000111111110f 00001111110a04 0000111115150a
    0000110a040a11 001111110f010e 00001f0204081f 02040408040402 04040404040404 08040402040408 00000815020000`.trim().split(/\s+/);

  let glyphs = {};

  // rows: seven numbers of five bits, or any own grid as strings of "#" and "." (up to 12 x 17, bottom row last, lowest row = y 0).
  function build(rows) {
    const bits = new Uint8Array(ADV * ROWS);
    if (typeof rows[0] === "string") {
      rows.slice().reverse().forEach((row, y) => [...row].forEach((c, x) => { if (c === "#" && x < ADV && y < ROWS) bits[y * ADV + x] = 1; }));
    } else {
      const on = (x, y) => (x >= 0 && x < 5 && y >= 0 && y < 7 ? (rows[y] >> (4 - x)) & 1 : 0);
      for (let y = 0; y < 7; y++) for (let x = 0; x < 5; x++) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const dx = i ? 1 : -1, dy = j ? 1 : -1;
        // A quarter of an empty pixel is filled when it bridges two strokes that touch only at a corner.
        if (on(x, y) || (on(x + dx, y) && on(x, y + dy) && !on(x + dx, y + dy))) bits[(14 - (y * 2 + j)) * ADV + 1 + x * 2 + i] = 1;
      }
    }
    let x0 = ADV, x1 = 0;
    for (let i = 0; i < bits.length; i++) if (bits[i]) { x0 = Math.min(x0, i % ADV); x1 = Math.max(x1, (i % ADV) + 1); }
    return { bits, x0, x1, on: (x, y) => x >= 0 && x < ADV && y >= 0 && y < ROWS && bits[y * ADV + x] === 1 };
  }

  function reset() {
    glyphs = {};
    FACE.forEach((hex, i) => { glyphs[String.fromCharCode(32 + i)] = build(hex.match(/../g).map((h) => parseInt(h, 16))); });
  }
  reset();

  const glyph = (ch) => glyphs[ch] || glyphs["?"];

  // Swap in other letters: { A: ["..####..", ...], ... }. Glyphs that are not given keep the built-in shape.
  function setGlyphs(map) { Object.keys(map).forEach((ch) => { glyphs[ch] = build(map[ch]); }); }

  // Letters of a text on one grid: { put: [[glyph, x, y]], rows: [[x0, x1, y0, y1]] per line, w, h }. "|" starts a new line.
  //   optical  font pixels between the ink edges of neighbours; without it every glyph keeps its cell
  //   gaps     the same, one number per pair of neighbours
  //   bold     font pixels added to the right of every stroke
  //   align    0 left, 0.5 centre, 1 right
  function layout(text, { optical, gaps, bold = 0, align = 0 } = {}) {
    const lines = text.split("|"), put = [], rows = [];
    lines.forEach((line, n) => {
      const y = (lines.length - 1 - n) * LEAD, row = [];
      let pen = 0, a = 1e9, b = -1e9;
      [...line].forEach((ch, i) => {
        const g = glyph(ch);
        if (optical !== undefined) {
          if (ch === " ") { pen += 4; return; }
          row.push([g, pen - g.x0, y]); a = 0; b = pen + g.x1 - g.x0 + bold; pen = b + (gaps ? gaps[i] || 0 : optical);
          return;
        }
        if (ch !== " ") { row.push([g, pen, y]); a = Math.min(a, pen + g.x0); b = Math.max(b, pen + g.x1 + bold); }
        pen += ADV + bold;
      });
      if (!row.length) { a = 0; b = 0; }
      rows.push([a, b, y + 1, y + 1 + CAP]); put.push(row);
    });
    const w = Math.max(...rows.map((r) => r[1] - r[0]));
    rows.forEach((r, n) => {
      const dx = Math.round((w - r[1] + r[0]) * align) - r[0];
      r[0] += dx; r[1] += dx; put[n].forEach((p) => { p[1] += dx; });
    });
    return { put: put.flat(), rows, w, h: (lines.length - 1) * LEAD + CAP + 2, bold };
  }

  // Font pixels of a word, cropped to its capitals: { w, h, cell }, row 0 at the bottom.
  function bits(text, options) {
    const T = layout(text, { optical: 2, ...options }), h = T.h - 2, cell = new Uint8Array(T.w * h);
    T.put.forEach(([g, x, y]) => {
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < ADV; i++) if (g.on(i, j)) for (let b = 0; b <= T.bold; b++) {
        const X = x + i + b, Y = y + j - 1;
        if (X >= 0 && X < T.w && Y >= 0 && Y < h) cell[Y * T.w + X] = 1;
      }
    });
    return { w: T.w, h, cell };
  }

  // Width of a line in the units of px. One em is 20 font pixels, so px = 20 draws one font pixel per unit.
  const measure = (text, px, track = 1) => [...text].length * ADV * track * (px / EM);

  // Like ctx.fillText: y is the baseline, the fill style is the ink. track: letter spacing as a multiple of the cell.
  function drawText(ctx, text, x, y, px, { align = "left", track = 1 } = {}) {
    const k = px / EM, W = measure(text, px, track);
    let at = x - (align === "center" ? W / 2 : align === "right" ? W : 0);
    ctx.beginPath();
    [...text].forEach((ch) => {
      const g = glyph(ch);
      for (let j = 0; j < ROWS; j++) for (let i = 0, e; i < ADV; i = e + 1) {
        for (e = i; g.on(e, j); ) e++;
        if (e > i) ctx.rect(at + i * k, y - j * k, (e - i) * k, k);
      }
      at += ADV * track * k;
    });
    ctx.fill();
    return W;
  }

  H.Type = { ADV, ROWS, CAP, LEAD, EM, glyph, setGlyphs, reset, layout, bits, measure, drawText };
})(typeof window !== "undefined" ? window : globalThis);
