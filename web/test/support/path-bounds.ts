// The ink bounds of an SVG path, for the icon and game-mark tests.

export type Box = { x0: number; y0: number; x1: number; y1: number };

// The points where an arc from (x, y) to (ex, ey) passes a quarter of its circle: its extremes besides the ends.
function arcQuarters(x: number, y: number, ex: number, ey: number, r: number, large: number, sweep: number): [number, number][] {
  const hx = (x - ex) / 2, hy = (y - ey) / 2;
  const rr = Math.max(r, Math.hypot(hx, hy));
  const k = Math.sqrt(Math.max(0, (rr * rr - hx * hx - hy * hy) / (hx * hx + hy * hy))) * (large === sweep ? -1 : 1);
  const cx = k * hy + (x + ex) / 2, cy = -k * hx + (y + ey) / 2;
  const from = Math.atan2(y - cy, x - cx);
  let span = Math.atan2(ey - cy, ex - cx) - from;
  if (sweep === 1 && span < 0) span += 2 * Math.PI;
  if (sweep === 0 && span > 0) span -= 2 * Math.PI;
  const points: [number, number][] = [];
  for (let q = -8; q <= 8; q++) {
    const angle = (q * Math.PI) / 2;
    const along = (angle - from) / span;
    if (along > 0 && along < 1) points.push([cx + rr * Math.cos(angle), cy + rr * Math.sin(angle)]);
  }
  return points;
}

// The bounds of a path's ink, tracking the current point for relative commands. A circular arc counts the extremes it sweeps,
// a curve its control points, so the box is never smaller than the ink.
export function boundsOf(d: string): Box {
  const tokens = d.match(/[MmLlHhVvCcSsAaZz]|-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (x: number, y: number) => { box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y); };
  let x = 0, y = 0, sx = 0, sy = 0, cmd = "", at = 0;
  const num = () => Number(tokens[at++]);
  while (at < tokens.length) {
    if (/[A-Za-z]/.test(tokens[at]!)) cmd = tokens[at++]!;
    const rel = cmd === cmd.toLowerCase();
    const [ox, oy] = rel ? [x, y] : [0, 0];
    switch (cmd.toLowerCase()) {
      case "z": x = sx; y = sy; continue;
      case "m": x = ox + num(); y = oy + num(); sx = x; sy = y; add(x, y); cmd = rel ? "l" : "L"; break;
      case "l": x = ox + num(); y = oy + num(); add(x, y); break;
      case "h": x = ox + num(); add(x, y); break;
      case "v": y = oy + num(); add(x, y); break;
      case "c": add(ox + num(), oy + num()); add(ox + num(), oy + num()); x = ox + num(); y = oy + num(); add(x, y); break;
      case "s": add(ox + num(), oy + num()); x = ox + num(); y = oy + num(); add(x, y); break;
      case "a": {
        const r = num(); num(); num(); const large = num(), sweep = num();
        const ex = ox + num(), ey = oy + num();
        for (const [px, py] of arcQuarters(x, y, ex, ey, r, large, sweep)) add(px, py);
        x = ex; y = ey;
        add(x, y);
        break;
      }
      default: throw new Error(`unknown command ${cmd} in ${d}`);
    }
  }
  return box;
}
