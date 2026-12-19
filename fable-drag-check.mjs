// Drives the Home grid with real mouse input (CDP) and measures overlaps, holes, preview against landing and ratchets.
// usage: node check.mjs <port> [seed] [gestures] [verbose]
import { launch, sleep } from "/private/tmp/claude-502/s/770130919275/scratchpad/fable-drag/web/tools/ui-audit/cdp.mjs";

const port = process.argv[2] ?? "5313";
let seed = Number(process.argv[3] ?? 1);
const count = Number(process.argv[4] ?? 30);
const verbose = process.argv[5] === "v";
const W = Number(process.env.VW ?? 1600);
const H = Number(process.env.VH ?? 2400);
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const pick = (list) => list[Math.floor(rnd() * list.length)];

const chrome = await launch();
const tab = await chrome.open();
await tab.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await tab.goto(`http://localhost:${port}/?demo&latency=0#/home`);
for (let i = 0; i < 100; i += 1) {
  if (await tab.evaluate(`document.querySelectorAll(".c-dash-item").length`) >= 5) break;
  await sleep(100);
}
await sleep(800);

const read = () => tab.evaluate(`(() => {
  const grid = document.querySelector(".c-dash").getBoundingClientRect();
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left - grid.left), y: Math.round(b.top - grid.top), w: Math.round(b.width), h: Math.round(b.height) }; };
  const cards = {};
  for (const el of document.querySelectorAll(".c-dash-item")) cards[el.dataset.card] = { ...r(el), lifted: el.dataset.lifted ?? null };
  const slot = document.querySelector(".c-dash-slot");
  const key = Object.keys(localStorage).find((k) => k.startsWith("spawnpoint.homeLayout"));
  return { grid: { left: grid.left, top: grid.top, w: Math.round(grid.width), h: Math.round(grid.height) }, cards, slot: slot ? r(slot) : null, stored: key ? JSON.parse(localStorage.getItem(key)).cards : null, scroll: (() => { let n = document.querySelector(".c-dash"), t = 0; while (n) { t += n.scrollTop || 0; n = n.parentElement; } return t; })() };
})()`);

const mouse = (type, x, y, buttons = 0) => tab.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
const settle = async () => {
  // Wait until no card moves for two reads.
  let last = "";
  for (let i = 0; i < 30; i += 1) {
    await sleep(120);
    const now = JSON.stringify((await read()).cards);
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
const same = (a, b, tol = 2) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol && Math.abs(a.w - b.w) <= tol && Math.abs(a.h - b.h) <= tol;
const show = (cells) => Object.entries(cells).map(([id, c]) => `${id.slice(0, 4)}@${c.x},${c.y} ${c.w}x${c.h}`).join("  ");

const totals = { gestures: 0, overlapAfter: 0, overlapDuring: 0, slotMiss: 0, othersMoveAtDrop: 0, holes: 0, ratchet: 0, storedNotDrawn: 0, handResized: 0, noSlot: 0 };
const notes = [];

async function gesture(index) {
  const before = await read();
  const ids = Object.keys(before.cards);
  const id = pick(ids);
  const kind = rnd() < 0.6 ? "move" : pick(["se", "e", "s"]);
  const card = before.cards[id];
  const gx = before.grid.left; const gy = before.grid.top;
  let from; let to;
  if (kind === "move") {
    from = { x: gx + card.x + 8, y: gy + card.y + 20 };
    to = { x: gx + 20 + rnd() * (before.grid.w - 40), y: gy + 20 + rnd() * Math.min(before.grid.h + 100, H - gy - 60) };
  } else {
    from = kind === "se" ? { x: gx + card.x + card.w - 6, y: gy + card.y + card.h - 6 }
      : kind === "e" ? { x: gx + card.x + card.w - 3, y: gy + card.y + card.h / 2 }
      : { x: gx + card.x + card.w / 2, y: gy + card.y + card.h - 3 };
    to = { x: from.x + (kind === "s" ? 0 : (rnd() - 0.5) * 700), y: from.y + (kind === "e" ? 0 : (rnd() - 0.5) * 500) };
  }
  to.y = Math.min(to.y, H - 10); to.x = Math.max(5, Math.min(W - 5, to.x));
  await mouse("mouseMoved", from.x, from.y);
  await sleep(60);
  await mouse("mousePressed", from.x, from.y, 1);
  const steps = Number(process.env.STEPS ?? 12);
  let handResized = false;
  for (let s = 1; s <= steps; s += 1) {
    await mouse("mouseMoved", from.x + ((to.x - from.x) * s) / steps, from.y + ((to.y - from.y) * s) / steps, 1);
    await sleep(25);
    if (kind === "move") {
      const mid = await read();
      const held = mid.cards[id];
      if (held && (Math.abs(held.w - card.w) > 2 || Math.abs(held.h - card.h) > 2)) handResized = true;
    }
  }
  if (!process.env.QUICK) await settle();
  const during = await read();
  const logHeld = "";
  await mouse("mouseReleased", to.x, to.y, 0);
  await settle();
  const after = await read();
  await mouse("mouseMoved", 5, 5);

  totals.gestures += 1;
  const cellsBefore = cellsOf(before); const cellsAfter = cellsOf(after);
  const line = [`#${index} ${kind} ${id}`];
  const lifted = Object.values(during.cards).some((c) => c.lifted);
  if (!lifted) line.push("(no lift)");
  // Overlaps after the drop.
  const over = overlapsOf(after.cards);
  if (over.length && process.env.SHOT_OVERLAP && !globalThis.shotDone) { globalThis.shotDone = true; (await import("node:fs")).writeFileSync(process.env.SHOT_OVERLAP, await tab.screenshot()); }
  if (over.length) { totals.overlapAfter += 1; line.push(`OVERLAP after: ${over.join(", ")}`); }
  // Overlaps while held, among the cards that are not in the hand.
  const rest = Object.fromEntries(Object.entries(during.cards).filter(([key]) => key !== id));
  const overDuring = overlapsOf(rest);
  if (overDuring.length) { totals.overlapDuring += 1; line.push(`overlap during: ${overDuring.join(", ")}`); }
  // Preview against landing.
  if (lifted) {
    if (process.env.QUICK) { /* the grid was still moving: no preview reading */ }
    else if (!during.slot) { totals.noSlot += 1; line.push("no slot drawn"); }
    else if (!same(during.slot, after.cards[id])) { totals.slotMiss += 1; line.push(`SLOT ${JSON.stringify(during.slot)} != LANDED ${JSON.stringify(after.cards[id])} scroll before ${before.scroll} held ${during.scroll} after ${after.scroll} pointerY ${Math.round(to.y)}`); }
    const moved = process.env.QUICK ? [] : Object.keys(rest).filter((key) => !same(rest[key], after.cards[key]));
    if (moved.length) { totals.othersMoveAtDrop += 1; line.push(`others jump at drop: ${moved.join(",")}`); }
  }
  if (handResized) { totals.handResized += 1; line.push("card in hand changed size"); }
  const holes = holesOf(cellsAfter);
  if (holes) { totals.holes += 1; line.push(`holes: ${holes} cells`); }
  // Ratchet: a card that was not touched has another stored size; or a move changed the moved card's stored size.
  if (before.stored && after.stored) {
    const was = Object.fromEntries(before.stored.map((c) => [c.id, c]));
    const grew = after.stored.filter((c) => was[c.id] && (c.id !== id || kind === "move") && (c.w !== was[c.id].w || c.h !== was[c.id].h));
    if (grew.length) { totals.ratchet += 1; line.push(`stored size changed without a resize: ${grew.map((c) => `${c.id} ${was[c.id].w}x${was[c.id].h}->${c.w}x${c.h}`).join(", ")}`); }
    if (kind === "e" || kind === "s") {
      const c = after.stored.find((item) => item.id === id); const w = was[id];
      if (c && w && ((kind === "e" && c.h !== w.h) || (kind === "s" && c.w !== w.w))) { totals.ratchet += 1; line.push(`one-way resize ${kind} changed the other side in store: ${w.w}x${w.h}->${c.w}x${c.h}`); }
    }
  }
  if (after.stored) {
    const differ = after.stored.filter((c) => !c.hidden && cellsAfter[c.id] && (cellsAfter[c.id].w !== c.w || cellsAfter[c.id].h !== c.h || cellsAfter[c.id].x !== c.x || cellsAfter[c.id].y !== c.y));
    if (differ.length) { totals.storedNotDrawn += 1; if (verbose) line.push(`stored != drawn: ${differ.map((c) => c.id).join(",")}`); }
  }
  if (line.length > 1 || verbose) notes.push(line.join(" | ") + (verbose ? `\n     ${show(cellsBefore)}\n  -> ${show(cellsAfter)}` : ""));
}

for (let i = 1; i <= count; i += 1) await gesture(i);

// Reload: does the page draw the same layout again?
const beforeReload = await read();
await tab.goto(`http://localhost:${port}/?demo&latency=0#/home`);
await tab.evaluate("location.reload()");
for (let i = 0; i < 100; i += 1) {
  if (await tab.evaluate(`document.querySelectorAll(".c-dash-item").length`).catch(() => 0) >= 5) break;
  await sleep(100);
}
await sleep(1200);
await settle();
const afterReload = await read();
const changed = Object.keys(beforeReload.cards).filter((key) => afterReload.cards[key] && !same(beforeReload.cards[key], afterReload.cards[key]));
console.log(notes.join("\n"));
console.log(JSON.stringify(totals));
console.log(`reload: ${changed.length ? `drawn differently after reload: ${changed.join(",")}` : "same"}`);
console.log("final:", show(cellsOf(afterReload)));
if (process.env.SHOT) { const { writeFileSync } = await import("node:fs"); writeFileSync(process.env.SHOT, await tab.screenshot()); }
chrome.close();
process.exit(0);
