// Drives the Home grid with real mouse input (Chrome DevTools) and measures, after every gesture: overlaps, holes, the
// marker against the landing, the other cards while held against after the drop, kept against drawn, and a reload.
// usage: [VW=1600] [VH=1000] [SHOT=file.png] [SHOT_HELD=file.png] node fable-drag-check.mjs <port> [seed] [gestures] [v]
import { writeFileSync } from "node:fs";

import { launch, sleep } from "./web/tools/ui-audit/cdp.mjs";

const port = process.argv[2] ?? "5313";
let seed = Number(process.argv[3] ?? 1);
const count = Number(process.argv[4] ?? 30);
const verbose = process.argv[5] === "v";
const W = Number(process.env.VW ?? 1600);
const H = Number(process.env.VH ?? 1000);
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const pick = (list) => list[Math.floor(rnd() * list.length)];
const url = `http://localhost:${port}/?demo&latency=0#/home`;

const chrome = await launch();
const tab = await chrome.open();
await tab.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
const ready = async () => {
  for (let i = 0; i < 100; i += 1) {
    if (await tab.evaluate(`document.querySelectorAll(".c-dash-item").length`).catch(() => 0) >= 5) break;
    await sleep(100);
  }
  await sleep(900);
};
await tab.goto(url);
await ready();

const read = () => tab.evaluate(`(() => {
  const dash = document.querySelector(".c-dash");
  const grid = dash.getBoundingClientRect();
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left - grid.left), y: Math.round(b.top - grid.top), w: Math.round(b.width), h: Math.round(b.height) }; };
  const cards = {};
  for (const el of document.querySelectorAll(".c-dash-item")) cards[el.dataset.card] = { ...r(el), lifted: el.dataset.lifted ?? null };
  const lines = {};
  for (const el of document.querySelectorAll(".c-dash-line")) lines[el.dataset.line + ":" + el.dataset.axis] = r(el);
  const slot = document.querySelector(".c-dash-slot");
  const key = Object.keys(localStorage).find((k) => k.startsWith("spawnpoint.homeLayout.v2."));
  return { grid: { left: grid.left, top: grid.top, w: Math.round(grid.width), h: Math.round(grid.height) }, cards, lines, slot: slot ? r(slot) : null, stored: key ? JSON.parse(localStorage.getItem(key)) : null, said: document.querySelector(".c-dash-box [role=status]").textContent };
})()`);

const mouse = (type, x, y, buttons = 0) => tab.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
// Waits until no card moves between two reads.
const settle = async () => {
  let last = "";
  for (let i = 0; i < 40; i += 1) {
    await sleep(120);
    const state = await read();
    const now = JSON.stringify([state.cards, state.grid.top]);
    if (now === last) return;
    last = now;
  }
};

const GAP = 40;
const ROW = 80;
const cellsOf = (state) => {
  const col = (state.grid.w - 11 * GAP) / 12;
  const out = {};
  for (const [id, b] of Object.entries(state.cards)) {
    out[id] = { x: Math.round(b.x / (col + GAP)), y: Math.round(b.y / (ROW + GAP)), w: Math.round((b.w + GAP) / (col + GAP)), h: Math.round((b.h + GAP) / (ROW + GAP)) };
  }
  return out;
};
// The kept tiling as boxes, as core/home-tiles.ts reads it.
const keptBoxes = (stored) => {
  const out = {};
  let y = 0;
  for (const band of stored.bands) {
    let x = 0;
    for (const column of band.columns) {
      let top = y;
      for (const tile of column.tiles) { out[tile.id] = { x, y: top, w: column.w, h: tile.h }; top += tile.h; }
      x += column.w;
    }
    y += band.columns[0].tiles.reduce((total, tile) => total + tile.h, 0);
  }
  return out;
};
const overlapsOf = (cards) => {
  const ids = Object.keys(cards);
  const found = [];
  for (let a = 0; a < ids.length; a += 1) for (let b = a + 1; b < ids.length; b += 1) {
    const p = cards[ids[a]]; const q = cards[ids[b]];
    const ox = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
    const oy = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
    if (ox > 1 && oy > 1) found.push(`${ids[a]}/${ids[b]} ${ox}x${oy}px`);
  }
  return found;
};
const holesOf = (cells) => {
  const foot = Math.max(...Object.values(cells).map((c) => c.y + c.h));
  let free = 0;
  for (let y = 0; y < foot; y += 1) for (let x = 0; x < 12; x += 1) {
    if (!Object.values(cells).some((c) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h)) free += 1;
  }
  return free;
};
const same = (a, b, tol = 1) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol && Math.abs(a.w - b.w) <= tol && Math.abs(a.h - b.h) <= tol;
const show = (cells) => Object.entries(cells).map(([id, c]) => `${id.slice(0, 4)}@${c.x},${c.y} ${c.w}x${c.h}`).join("  ");

const totals = { gestures: 0, moves: 0, sizes: 0, changed: 0, overlapAfter: 0, overlapHeld: 0, holes: 0, holesHeld: 0, markerMiss: 0, noMarker: 0, othersJump: 0, heldResized: 0, keptNotDrawn: 0, otherSideChanged: 0, scrolled: 0 };
const notes = [];
let shotHeld = Boolean(process.env.SHOT_HELD);

async function gesture(index) {
  const names = Object.keys((await read()).cards);
  const id = pick(names);
  const kind = rnd() < 0.6 ? "move" : pick(["across", "down"]);
  // Bring the card's handle, or its line, into the window before the press.
  const anchor = kind === "move" ? `[data-card="${id}"] .c-dash-grip` : `.c-dash-line[data-line="${id}"][data-axis="${kind}"]`;
  const found = await tab.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(anchor)}); if (!el) return false; el.scrollIntoView({ block: "center" }); return true; })()`);
  if (!found) { if (verbose) notes.push(`#${index} ${kind} ${id} | no such line`); return; }
  await sleep(150);
  const before = await read();
  const card = before.cards[id];
  const gx = before.grid.left; const gy = before.grid.top;
  let from; let to;
  if (kind === "move") {
    from = { x: gx + card.x + 8, y: gy + card.y + 20 };
    to = { x: gx + 20 + rnd() * (before.grid.w - 40), y: 70 + rnd() * (H - 80) };
  } else {
    const line = before.lines[`${id}:${kind}`];
    from = { x: gx + line.x + (kind === "across" ? line.w / 2 : Math.min(line.w / 2, 300)), y: gy + line.y + (kind === "across" ? Math.min(line.h / 2, 200) : line.h / 2) };
    from.y = Math.max(4, Math.min(H - 4, from.y));
    to = { x: from.x + (kind === "down" ? 0 : (rnd() - 0.5) * 900), y: from.y + (kind === "across" ? 0 : (rnd() - 0.5) * 600) };
  }
  to.y = Math.max(4, Math.min(H - 4, to.y)); to.x = Math.max(5, Math.min(W - 5, to.x));
  await mouse("mouseMoved", from.x, from.y);
  await sleep(50);
  await mouse("mousePressed", from.x, from.y, 1);
  const steps = 10;
  let heldResized = false;
  for (let s = 1; s <= steps; s += 1) {
    await mouse("mouseMoved", from.x + ((to.x - from.x) * s) / steps, from.y + ((to.y - from.y) * s) / steps, 1);
    await sleep(25);
    if (kind === "move") {
      const held = (await read()).cards[id];
      if (held.lifted && (Math.abs(held.w - card.w) > 1 || Math.abs(held.h - card.h) > 1)) heldResized = true;
    }
  }
  await settle();
  const held = await read();
  if (shotHeld && kind === "move" && held.slot && !same(held.slot, before.cards[id])) { shotHeld = false; writeFileSync(process.env.SHOT_HELD, await tab.screenshot()); }
  await mouse("mouseReleased", to.x, to.y, 0);
  await settle();
  const after = await read();
  await mouse("mouseMoved", 3, 3);

  totals.gestures += 1;
  totals[kind === "move" ? "moves" : "sizes"] += 1;
  const cellsBefore = cellsOf(before); const cellsAfter = cellsOf(after);
  if (JSON.stringify(cellsBefore) !== JSON.stringify(cellsAfter)) totals.changed += 1;
  if (Math.abs(held.grid.top - before.grid.top) > 1) totals.scrolled += 1;
  const line = [`#${index} ${kind} ${id}`];
  const over = overlapsOf(after.cards);
  if (over.length) { totals.overlapAfter += 1; line.push(`OVERLAP after: ${over.join(", ")}`); }
  const rest = Object.fromEntries(Object.entries(held.cards).filter(([key, box]) => !(key === id && box.lifted === "move")));
  const overHeld = overlapsOf(rest);
  if (overHeld.length) { totals.overlapHeld += 1; line.push(`OVERLAP held: ${overHeld.join(", ")}`); }
  if (kind === "move") {
    if (!held.slot) { totals.noMarker += 1; line.push("NO MARKER"); }
    else {
      if (!same(held.slot, after.cards[id])) { totals.markerMiss += 1; line.push(`MARKER ${JSON.stringify(held.slot)} != LANDED ${JSON.stringify(after.cards[id])}`); }
      // While held: the other cards and the marker cover the grid with no hole.
      const heldCells = cellsOf({ grid: held.grid, cards: { ...rest, [id]: held.slot } });
      if (holesOf(heldCells) || overlapsOf({ ...rest, [id]: held.slot }).length) { totals.holesHeld += 1; line.push("HOLE or overlap in the held picture"); }
    }
  }
  const jumped = Object.keys(rest).filter((key) => !same(rest[key], after.cards[key]));
  if (jumped.length) { totals.othersJump += 1; line.push(`JUMP at drop: ${jumped.join(",")}`); }
  if (heldResized) { totals.heldResized += 1; line.push("HELD CARD CHANGED SIZE"); }
  const holes = holesOf(cellsAfter);
  if (holes) { totals.holes += 1; line.push(`HOLES: ${holes} cells`); }
  if (after.stored) {
    const kept = keptBoxes(after.stored);
    if (JSON.stringify(Object.entries(kept).sort()) !== JSON.stringify(Object.entries(cellsAfter).sort())) { totals.keptNotDrawn += 1; line.push(`KEPT != DRAWN: ${show(kept)}`); }
  }
  if (kind !== "move") {
    const was = cellsBefore[id]; const now = cellsAfter[id];
    if ((kind === "across" && was.h !== now.h) || (kind === "down" && was.w !== now.w)) { totals.otherSideChanged += 1; line.push("OTHER SIDE CHANGED"); }
  }
  if (line.length > 1 || verbose) notes.push(line.join(" | ") + (verbose ? `\n     ${show(cellsBefore)}\n  -> ${show(cellsAfter)}   "${after.said}"` : ""));
}

// A pick with no line to move (the end column) is not a gesture; the run goes on until it has made its count.
for (let i = 1; totals.gestures < count && i <= count * 4; i += 1) await gesture(i);

// Reload: the page draws the same layout again.
const beforeReload = cellsOf(await read());
await tab.evaluate("location.reload()");
await sleep(500);
await ready();
await settle();
const afterReload = cellsOf(await read());
const reloadSame = JSON.stringify(beforeReload) === JSON.stringify(afterReload);
if (notes.length) console.log(notes.join("\n"));
console.log(JSON.stringify({ width: W, seed: Number(process.argv[3] ?? 1), ...totals, reloadSame }));
if (verbose) console.log("final:", show(afterReload));
if (process.env.SHOT) writeFileSync(process.env.SHOT, await tab.screenshot());
chrome.close();
process.exit(0);
