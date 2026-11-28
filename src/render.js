// render.js — SVG and terminal renderers for QR matrices (rows of 0/1).

/**
 * Render a QR matrix as a standalone SVG document (vector output: one
 * white background rectangle plus a single path of dark modules).
 * Options: scale (SVG units per module, default 10),
 *          border (quiet-zone width in modules, default 4).
 */
export function renderSVG(matrix, options = {}) {
  const scale = options.scale ?? 10;
  const border = options.border ?? 4;
  const size = matrix.length;
  const dim = (size + border * 2) * scale;
  let d = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (matrix[y][x] === 1) {
        d += `M${(x + border) * scale} ${(y + border) * scale}h${scale}v${scale}h${-scale}z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${d}" fill="#000000"/></svg>\n`;
}

/**
 * Render a QR matrix as terminal text using Unicode half blocks
 * (two module rows per character row), surrounded by a quiet zone.
 * Options: border (quiet-zone width in modules, default 4).
 */
export function renderTerminal(matrix, options = {}) {
  const border = options.border ?? 4;
  const size = matrix.length;
  const total = size + border * 2;
  const moduleAt = (x, y) => {
    const mx = x - border;
    const my = y - border;
    return mx >= 0 && my >= 0 && mx < size && my < size && matrix[my][mx] === 1 ? 1 : 0;
  };
  const lines = [];
  for (let y = 0; y < total; y += 2) {
    let line = "";
    for (let x = 0; x < total; x++) {
      const top = moduleAt(x, y);
      const bottom = y + 1 < total ? moduleAt(x, y + 1) : 0;
      line += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " ";
    }
    lines.push(line);
  }
  return lines.join("\n") + "\n";
}
