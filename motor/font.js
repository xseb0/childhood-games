// Pixelfont 5×7 för draw_text (Ultimate). Originalspelen ritade aldrig text, så motorn har ingen
// GM-font att efterlikna. En egen pixelfont ger skarp text i samma upplösning som grafiken.
// Varje tecken: 7 rader, bit 4 = vänstra pixeln. Små bokstäver ritas som stora.
const G = {
  '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31],
  '3': [31, 2, 4, 2, 1, 17, 14], '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8], '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
  D: [28, 18, 17, 17, 17, 18, 28], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 17, 10, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  'Å': [4, 0, 14, 17, 31, 17, 17], 'Ä': [17, 14, 17, 17, 31, 17, 17], 'Ö': [17, 14, 17, 17, 17, 17, 14],
  ' ': [0, 0, 0, 0, 0, 0, 0], '.': [0, 0, 0, 0, 0, 12, 12], ',': [0, 0, 0, 0, 12, 4, 8],
  '!': [4, 4, 4, 4, 4, 0, 4], '?': [14, 17, 1, 2, 4, 0, 4], ':': [0, 12, 12, 0, 12, 12, 0],
  '-': [0, 0, 0, 31, 0, 0, 0], '+': [0, 4, 4, 31, 4, 4, 0], "'": [4, 4, 8, 0, 0, 0, 0],
  '"': [10, 10, 0, 0, 0, 0, 0], '/': [1, 1, 2, 4, 8, 16, 16], '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8], '%': [24, 25, 2, 4, 8, 19, 3], '=': [0, 0, 31, 0, 31, 0, 0],
  '*': [0, 4, 21, 14, 21, 4, 0], '<': [2, 4, 8, 16, 8, 4, 2], '>': [8, 4, 2, 1, 2, 4, 8],
  '♥': [0, 10, 31, 31, 14, 4, 0], '_': [0, 0, 0, 0, 0, 0, 31], '…': [0, 0, 0, 0, 0, 0, 21],
};
export const FONT_W = 6;   // bredd inkl. mellanrum
export const FONT_H = 9;   // radhöjd inkl. mellanrum

const glyph = (ch) => G[ch] || G[ch.toUpperCase()] || G['?'];

// "#" är radbrytning som i GM (och \n). Returnerar rader.
export function lines(text) { return String(text).split(/#|\n/); }
export function textWidth(text, scale = 1) {
  return Math.max(...lines(text).map((l) => [...l].length)) * FONT_W * scale - scale;
}
export function textHeight(text, scale = 1) { return lines(text).length * FONT_H * scale - 2 * scale; }

// Ritar text med vänsterkant x och överkant y (heltalspixlar).
export function drawText(ctx, text, x, y, scale = 1, halign = 0) {
  let yy = Math.round(y);
  for (const line of lines(text)) {
    const chars = [...line];
    const w = chars.length * FONT_W * scale - scale;
    let xx = Math.round(x - (halign === 1 ? w / 2 : halign === 2 ? w : 0));
    for (const ch of chars) {
      const rows = glyph(ch);
      for (let r = 0; r < 7; r++) {
        const bits = rows[r];
        if (!bits) continue;
        for (let c = 0; c < 5; c++) if (bits & (16 >> c)) ctx.fillRect(xx + c * scale, yy + r * scale, scale, scale);
      }
      xx += FONT_W * scale;
    }
    yy += FONT_H * scale;
  }
}
