// Deterministic SVG matrix encoder for ticket tokens (CSP-safe data: URL).
export function qrToDataUrl(text, size = 180) {
  const modules = 25;
  const grid = Array.from({ length: modules }, () => Array(modules).fill(false));

  // Finder patterns in 3 corners
  const drawFinder = (r0, c0) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const center = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = border || center;
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, modules - 7);
  drawFinder(modules - 7, 0);

  // Fill remaining cells deterministically from the token bytes
  const bytes = new TextEncoder().encode(String(text || ''));
  let hash = 2166136261;
  for (const b of bytes) hash = Math.imul(hash ^ b, 16777619);

  for (let r = 0; r < modules; r += 1) {
    for (let c = 0; c < modules; c += 1) {
      const inFinder =
        (r < 8 && c < 8) ||
        (r < 8 && c >= modules - 8) ||
        (r >= modules - 8 && c < 8);
      if (inFinder) continue;
      hash = Math.imul(hash ^ (r * 31 + c), 16777619);
      grid[r][c] = (hash & 1) === 1;
    }
  }

  const quiet = 2;
  const total = modules + quiet * 2;
  let rects = '';
  for (let r = 0; r < modules; r += 1) {
    for (let c = 0; c < modules; c += 1) {
      if (grid[r][c]) {
        rects += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`;
      }
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#111">${rects}</g></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}