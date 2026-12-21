// Runtime UI audit: every route, state and width, probed in the page.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { launch } from "./cdp.mjs";
import { parseShard, shardJobs } from "./shard.mjs";
import { STATES, WORLD } from "./states.mjs";
import { en } from "../../src/i18n/en.ts";
import { ru } from "../../src/i18n/ru.ts";
import { enabledSkins } from "../../src/skins/skin.ts";
import { APPEARANCE_PALETTES } from "../../../contract/access.ts";

// usage: audit.mjs [--gate] [--advise] [--accept] [--self-test] [base-url]
//
// --gate      the blocking check CI runs: fails on a finding accepted.txt does not list.
// --advise    adds the advisory checks and writes the report with a screenshot per finding.
// --accept    prints accepted.txt lines for what this run found; a reason is added by hand.
// --self-test runs the probe on the fixtures in fixtures/ and fails on a miss it should catch.
//
// While fixing, narrow a run: SKIN=console AUDIT_ROUTES=world,worlds AUDIT_WIDTHS=360,600
// AUDIT_STATES=stop AUDIT_STRIDE=0. AUDIT_OUT names the report folder (default out/ui-audit).
// AUDIT_SHARD=index/count runs one CI shard of the jobs (shard.mjs).
const shard = parseShard(process.env.AUDIT_SHARD);
const flags = new Set(process.argv.slice(2).filter((arg) => arg.startsWith("--")));
const gate = flags.has("--gate");
const advise = flags.has("--advise");
const accept = flags.has("--accept");
const selfTest = flags.has("--self-test");
const base = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? "http://127.0.0.1:4173";
const here = dirname(fileURLToPath(import.meta.url));
const accepted = join(here, "accepted.txt");
const reportDir = resolve(process.env.AUDIT_OUT ?? join(here, "../../out/ui-audit"));
const PROBE_SOURCE = readFileSync(join(here, "probe.js"), "utf8");

// The faces CI gates: the ones switched on in src/skins/skin.ts (ADR-0106), or those of them SKIN names.
// VITE_ENABLED_SKINS replaces the list here as it does in the build.
const ENABLED = enabledSkins(process.env.VITE_ENABLED_SKINS);
const SKINS = process.env.SKIN ? process.env.SKIN.split(",") : [...ENABLED];
for (const skin of SKINS) {
  if (!ENABLED.includes(skin)) throw new Error(`SKIN names ${skin}, which is switched off (src/skins/skin.ts)`);
}
// The languages CI gates: English, and Russian, whose words run longer (ADR-0098). A Russian job's name ends in `@ru`.
const LOCALES = process.env.LOCALE ? process.env.LOCALE.split(",") : ["en", "ru"];
// Iris has the full matrix; a season (PALETTE narrows the list) repaints the same layout, so it runs every route
// and state at SEASON_WIDTHS, light and dark, plus stress data at 1440, in English: a palette changes no text.
const PALETTES = process.env.PALETTE ? process.env.PALETTE.split(",") : [...APPEARANCE_PALETTES];
const SEASON_WIDTHS = [360, 1440];
const named = (name, locale) => (locale === "en" ? name : `${name}@${locale}`);
const localeOf = (name) => /@([a-z]{2})\b/.exec(name)?.[1] ?? "en";
const paletteOf = (name) => /~([a-z]+)/.exec(name)?.[1] ?? "iris";
const bare = (name) => name.replace(/@[a-z]{2}\b/, "").replace(/~[a-z]+/, "");
const CATALOGUES = { en, ru };
/** The catalogue a state's selectors read, for one locale. */
function wordsOf(locale) {
  const catalogue = CATALOGUES[locale] ?? en;
  const text = (id) => { const message = catalogue[id] ?? en[id]; return typeof message === "string" ? message : message.other; };
  const m = (id, params = {}) => text(id).replace(/\{(\w+)\}/g, (hole, name) => String(params[name] ?? hole));
  m.prefix = (id) => text(id).split("{")[0];
  return m;
}
/** A step with its worded selectors filled for the locale. */
const wordedStep = (step, locale) => Object.fromEntries(Object.entries(step).map(([key, value]) => [key, typeof value === "function" ? value(wordsOf(locale)) : value]));

const FAILURE_BOX = { console: ".c-empty", terminal: ".t-notice" };

const ROUTES = [
  // The front door's stage stands still for the gate (`?probe`, src/demo/flag.ts): friends online here, then the
  // other states of the session by `?stage=`.
  ["landing", "/#/"],
  ["landing-wakes", "/?stage=wakes#/"],
  ["landing-leaves", "/?stage=leaves#/"],
  ["landing-sleeps", "/?stage=sleeps#/"],
  ["landing-signed-in", "/?demo&latency=0#/"],
  ["landing-signin", "/#/signin"],
  ["landing-register", "/#/register"],
  // The email links use the sign-in page's layout: the form, and a link with no token.
  ["landing-verify-email", "/#/verify-email?token=audit-token"],
  ["landing-reset-password", "/#/reset-password?token=audit-token"],
  ["landing-verify-email-incomplete", "/#/verify-email"],
  // Join, signed out in the demo: who sent the link and the role it gives, then the ways to sign in.
  ["landing-join", "/?demo&latency=0&session=out#/join?token=demo-token"],
  ["root-home", "/?demo&latency=0#/home"],
  // Nothing runs and nobody asks for access: every list card shows its empty state, and the page still fills.
  ["root-home-idle", "/?demo&latency=0&fixture=idle#/home"],
  // The spend card refused or unanswered: its one card with the failure's own state (src/demo/flag.ts).
  ["root-home-spend-forbidden", "/?demo&latency=0&failure=forbidden.spend#/home", FAILURE_BOX],
  ["root-home-spend-unavailable", "/?demo&latency=0&failure=unavailable.spend#/home", FAILURE_BOX],
  ["home", "/?demo&latency=0#/home/minecraft"],
  // A game with no release builds: the home grid's second row has one card fewer.
  ["home-no-builds", "/?demo&latency=0#/home/zomboid"],
  ["worlds", "/?demo&latency=0#/worlds/minecraft"],
  ["worlds-factorio", "/?demo&latency=0#/worlds/factorio"],
  ["world", WORLD],
  ["world-wipes", `${WORLD}/wipes`],
  ["world-backups", `${WORLD}/backups`],
  ["world-releases", `${WORLD}/releases`],
  ["world-whitelist", `${WORLD}/whitelist`],
  ["world-config", `${WORLD}/config`],
  ["world-console", `${WORLD}/console`],
  ["world-log", `${WORLD}/log`],
  ["world-metrics", `${WORLD}/metrics`],
  ["world-factorio", "/?demo&latency=0#/worlds/factorio/factorio"],
  ["world-vanilla", "/?demo&latency=0#/worlds/minecraft/vanilla"],
  // A promotion held at one step, and one that failed with a long cause; a failure shows once the operation has left the snapshot, so the gate waits for its mark.
  ["world-progress", "/?demo&latency=0&operation=running#/worlds/minecraft/minecraft-creative-5e1c9a07"],
  ["world-failed", "/?demo&latency=0&operation=failed#/worlds/minecraft/minecraft-creative-5e1c9a07", { console: "[data-status=error]", terminal: ".t-state-error" }],
  // A call the URL fails as the API would (src/demo/flag.ts): a role without the permission, and an API that did not answer. The gate waits for the failure's own box.
  ["world-backups-forbidden", `/?demo&latency=0&failure=forbidden.backups#${WORLD.split("#")[1]}/backups`, FAILURE_BOX],
  ["world-backups-unavailable", `/?demo&latency=0&failure=unavailable.backups#${WORLD.split("#")[1]}/backups`, FAILURE_BOX],
  ["worlds-forbidden", "/?demo&latency=0&failure=forbidden.worlds#/worlds/minecraft", FAILURE_BOX],
  ["worlds-unavailable", "/?demo&latency=0&failure=unavailable.worlds#/worlds/minecraft", FAILURE_BOX],
  ["releases", "/?demo&latency=0#/releases/minecraft"],
  ["access-users", "/?demo&latency=0#/access/users"],
  ["access-roles", "/?demo&latency=0#/access/roles"],
  ["access-notifications", "/?demo&latency=0#/access/notifications"],
  ["profile", "/?demo&latency=0#/profile"],
  ["settings-appearance", "/?demo&latency=0#/settings/appearance"],
  ["settings-features", "/?demo&latency=0#/settings/features"],
];

// Both sides of the steps where the frame, tables and dialogs change: the
// console's (759/760, 1023/1024, 1199/1200) and the terminal's (599/600,
// 839/840, 959/960); the smallest phone, a desktop and a 4K screen at 150%.
// The stride crosses the smaller steps up to 1680; 2560 shows the rest.
const PAGE_WIDTHS = [360, 599, 600, 759, 760, 839, 840, 959, 960, 1023, 1024, 1199, 1200, 1440, 2560];
// Dialogs dock to the bottom under 760px (console) and 600px (terminal).
const OVERLAY_WIDTHS = [360, 599, 600, 759, 760, 1440, 2560];
const DARK_WIDTHS = new Set([360, 1440]);
// A skeleton is held to its content at a phone and a desktop width.
const SKELETON_WIDTHS = [360, 1440];
// The demo's delay for a skeleton job: long enough to measure the placeholders before the content arrives.
const SKELETON_LATENCY = 2500;
const STRESS_WIDTHS = new Set([360, 840, 1440]);
// A table changes layout at its container's width, not the viewport's: a 40px
// stride finds what falls between the steps. Light only, resized in place.
const STRIDE = process.env.AUDIT_STRIDE === "0" ? [] : Array.from({ length: 34 }, (_, i) => 360 + i * 40);
function heightOf(width) {
  if (width >= 2560) return 1440;
  if (width >= 1920) return 1080;
  if (width >= 960) return 900;
  return width >= 600 ? 1024 : 844;
}
const mobileAt = (width) => width < 960;

const onlyRoutes = process.env.AUDIT_ROUTES ? new Set(process.env.AUDIT_ROUTES.split(",")) : null;
const onlyWidths = process.env.AUDIT_WIDTHS ? new Set(process.env.AUDIT_WIDTHS.split(",").map(Number)) : null;
const onlyStates = process.env.AUDIT_STATES !== undefined ? new Set(process.env.AUDIT_STATES.split(",").filter(Boolean)) : null;
const widthOk = (width) => !onlyWidths || onlyWidths.has(width);

// Selectors for faces that do not emit layout markers. The console skin's
// primitives emit data-layout, data-col, data-status and data-layer, and the
// probe reads those; these lists hold the terminal skin to the same promises.
const LAYOUT = {
  oneLine: [[".t-page-head", 600]],
  pairs: [".t-detail"],
  rails: {
    containers: ".t-panel",
    starts: [".t-filter-row .t-field", ".t-table th:first-child", ".t-table tr:not(.t-table-state) > td:first-child", ".t-detail > dt"],
  },
  centred: [".t-empty"],
};

// What fails the gate. The rest is the advisory report.
const KINDS = {
  wider: "page wider than the screen",
  overflowing: "past the screen edge",
  sideways: "scrolls sideways",
  overlaps: "box over box",
  textOverText: "text over text",
  wrapped: "row broke its line",
  offCentre: "empty state off centre",
  misaligned: "label off its value",
  offRail: "start off the card edge",
  menuClipped: "menu label cut",
  menuRagged: "menu labels ragged",
  menuCut: "menu past the screen",
  packed: "row packed at one side",
  columns: "columns not shared",
  repeatedLabel: "label in every row",
  iconOffLine: "icon off the text centreline",
  crumbRepeat: "title said twice",
  gridEdge: "grid short of its edge",
  cardHeights: "cards of one row differ in height",
  tallFacts: "card of facts taller than its facts",
  pageFill: "page short of its height",
  pageLayout: "page not one column with one Grow",
  cutRow: "row cut by its cell",
  previewMore: "preview hides rows silently",
  rowLines: "row lines of cards side by side off one level",
  listGap: "complete list in a Grow taller than its rows",
  worldLine: "line under a world's name in a list across games",
  fillInk: "filled button's words not the accent ink",
  moreTracks: "more-row moves the list's tracks",
  tallCell: "card taller than its content",
  headLine: "heads or header rows off one line",
  fieldAction: "button off its input",
  markOffCentre: "small button content off its centre",
  sectionStep: "sections not one step apart",
  emptyCentre: "empty state off its cell's centre",
  rowLink: "row link not across the row",
  dimOpen: "dim press left the surface open",
  stateTwice: "state said twice",
  covered: "floating layer under a dialog",
  skeletonShift: "skeleton not the content's height",
  error: "probe or state failed",
};
const ADVISORY = {
  loosePacked: "content packed at one side",
  copy: "explanatory copy",
  stretched: "stretched card",
  smallTargets: "target below the floor",
  contrast: "contrast below 4.5",
  clipped: "cut with no ellipsis",
};

// ---- Jobs ------------------------------------------------------------------

// The page at each width of the set: light, dark where listed, stress data where listed.
function pageJobs(skin, name, route) {
  const jobs = [];
  for (const width of PAGE_WIDTHS.filter(widthOk)) {
    jobs.push({ type: "page", skin, name, route, width, theme: "light", menus: OVERLAY_WIDTHS.includes(width) });
    if (DARK_WIDTHS.has(width)) jobs.push({ type: "page", skin, name, route, width, theme: "dark", menus: false });
    if (STRESS_WIDTHS.has(width) && name !== "landing") jobs.push({ type: "page", skin, name: `${name}+stress`, route: route.replace("?demo", "?demo&fixture=stress"), width, theme: "light", menus: false });
  }
  return jobs;
}

// The widths between the steps, resized in place: one job for phones, one for the rest.
function strideJobs(skin, name, route) {
  if (name === "landing") return [];
  const stride = STRIDE.filter((width) => widthOk(width) && !PAGE_WIDTHS.includes(width));
  return [true, false]
    .map((mobile) => ({ type: "stride", skin, name, route, widths: stride.filter((width) => mobileAt(width) === mobile), theme: "light" }))
    .filter((job) => job.widths.length > 0);
}

function stateJobs(skin) {
  const jobs = [];
  for (const state of STATES) {
    if (state.skins && !state.skins.includes(skin)) continue;
    if (onlyStates && !onlyStates.has(state.name)) continue;
    if (onlyRoutes && !onlyStates) continue;
    for (const width of OVERLAY_WIDTHS.filter(widthOk)) {
      jobs.push({ type: "state", skin, name: `state:${state.name}`, state, route: state.route, width, theme: "light" });
      if (DARK_WIDTHS.has(width)) jobs.push({ type: "state", skin, name: `state:${state.name}`, state, route: state.route, width, theme: "dark" });
    }
  }
  return jobs;
}

// A season's jobs: every console route but the front door, and every state, at SEASON_WIDTHS in both themes.
function seasonJobs(skin, palette, routes) {
  const jobs = [];
  const widths = SEASON_WIDTHS.filter(widthOk);
  for (const [name, route] of routes) {
    if (name.startsWith("landing")) continue;
    for (const width of widths) {
      for (const theme of ["light", "dark"]) jobs.push({ type: "page", skin, name, route, width, theme, menus: false });
      if (width === 1440) jobs.push({ type: "page", skin, name: `${name}+stress`, route: route.replace("?demo", "?demo&fixture=stress"), width, theme: "light", menus: false });
    }
  }
  for (const job of stateJobs(skin)) if (widths.includes(job.width)) jobs.push(job);
  return jobs.map((job) => ({ ...job, palette, locale: "en", name: `${job.name}~${palette}` }));
}

// A console route that loads its parts after the page shows, at a phone and a desktop width: the skeleton must
// stand at the content's height. The front door and the failures have no skeleton of their own.
function skeletonJobs(skin, name, route) {
  if (skin !== "console" || name.startsWith("landing") || route.includes("failure=") || !route.includes("latency=0")) return [];
  return SKELETON_WIDTHS.filter(widthOk).map((width) => ({ type: "skeleton", skin, name: `${name} loading`, route, width, theme: "light" }));
}

// Every window a state opens, at a phone and a desktop width: what it loads must stand at its content's height too.
function windowSkeletonJobs(skin) {
  if (skin !== "console") return [];
  const jobs = [];
  for (const state of STATES) {
    if (state.skins && !state.skins.includes(skin)) continue;
    if (onlyStates && !onlyStates.has(state.name)) continue;
    if (onlyRoutes && !onlyStates) continue;
    if (!state.route?.includes("latency=0") || state.route.includes("failure=")) continue;
    for (const width of SKELETON_WIDTHS.filter(widthOk)) jobs.push({ type: "window-skeleton", skin, name: `state:${state.name} loading`, state, route: state.route, width, theme: "light" });
  }
  return jobs;
}

function skinJobs(skin, locale, routes) {
  const own = [];
  for (const [name, route] of routes) own.push(...pageJobs(skin, name, route), ...strideJobs(skin, name, route));
  if (locale === "en") for (const [name, route] of routes) own.push(...skeletonJobs(skin, name, route));
  own.push(...stateJobs(skin));
  if (locale === "en") own.push(...windowSkeletonJobs(skin));
  return own.map((job) => ({ ...job, locale, name: named(job.name, locale) }));
}

function plan() {
  const jobs = [];
  const routes = ROUTES.filter(([name]) => !onlyRoutes || onlyRoutes.has(name));
  for (const locale of LOCALES) {
    for (const skin of SKINS) {
      if (!PALETTES.includes("iris")) continue;
      jobs.push(...skinJobs(skin, locale, routes));
    }
  }
  // The palettes belong to the console face.
  for (const palette of PALETTES.filter((name) => name !== "iris")) {
    for (const skin of SKINS.filter((id) => id === "console")) jobs.push(...seasonJobs(skin, palette, routes));
  }
  // Long jobs first, so the workers finish together.
  return jobs.sort((a, b) => (b.type === "stride") - (a.type === "stride"));
}

// ---- In-page helpers ---------------------------------------------------------

// Fonts loaded, then a page that has stopped changing: no finite animation
// running and no DOM change for `quiet` ms (120 after a load, when rows may
// still arrive; 40 after a resize or a menu), so rows are measured at rest.
// Bounded at 3s, so a page that never settles is still measured.
const SETTLE = `(async (quiet) => {
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
  const until = performance.now() + 3000;
  let changed = performance.now();
  const observer = new MutationObserver(() => { changed = performance.now(); });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  // A toast's dwell line (c-run-out) runs as long as the toast stays and moves nothing else: waiting for it would wait the toast away.
  const running = () => document.getAnimations().filter((a) => a.playState === "running" && a.effect && a.effect.getTiming().iterations !== Infinity && a.animationName !== "c-run-out");
  while (performance.now() < until) {
    const busy = running();
    if (busy.length > 0) {
      await Promise.race([Promise.all(busy.map((a) => a.finished.catch(() => undefined))), new Promise((r) => setTimeout(r, 100))]);
      continue;
    }
    if (performance.now() - changed >= quiet) break;
    await new Promise((r) => setTimeout(r, 40));
  }
  observer.disconnect();
  await frame(); await frame();
  return true;
})`;

// The surfaces open now: their elements, tagged so the probe can find them.
const SURFACES = `(() => {
  const open = [];
  const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !el.closest("[hidden]"); };
  for (const el of document.querySelectorAll("dialog[open], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [role=tooltip], #tip, .c-toast, .snackbar")) if (shown(el)) open.push(el);
  return open;
})()`;

const STEP = `(async (step) => {
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
  const first = (selector) => Array.from(document.querySelectorAll(selector)).find(shown) ?? null;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (step.click) { const el = first(step.click); if (!el) return "absent"; el.scrollIntoView({ block: "center" }); el.click(); return "ok"; }
  // A pointer's tip waits for the pointer to rest (TIP_REST_MS in TipLayer.tsx), so the step waits past it.
  if (step.focus) { const el = first(step.focus); if (!el) return "absent"; el.scrollIntoView({ block: "center" }); el.focus(); el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })); await wait(450); return "ok"; }
  // Types into a controlled field as a person would (the value setter React watches, then input), and presses Enter there.
  if (step.type) {
    const el = first(step.type.into);
    if (!el) return "absent";
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, step.type.text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    if (step.type.enter) el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    return "ok";
  }
  if (step.key) { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: step.key, bubbles: true })); window.dispatchEvent(new KeyboardEvent("keydown", { key: step.key, bubbles: true })); return "ok"; }
  if (step.action) {
    const all = Array.from(document.querySelectorAll("[data-action='" + step.action + "']"))
      .filter((el) => !step.disabled || el.getAttribute("aria-disabled") === "true");
    const direct = all.find((el) => shown(el) && !el.closest("[role=menu]"));
    if (direct) { direct.scrollIntoView({ block: "center" }); direct.click(); return "ok"; }
    for (const item of all) {
      const menu = item.closest("[role=menu]");
      const trigger = menu && menu.id ? Array.from(document.querySelectorAll("[aria-controls]")).find((el) => el.getAttribute("aria-controls") === menu.id && shown(el)) : null;
      if (!trigger) continue;
      trigger.scrollIntoView({ block: "center" });
      trigger.click();
      await wait(250);
      item.click();
      return "ok";
    }
    return "absent";
  }
  return "unknown step";
})`;

// A state with `onTop: ["tip", "toast"]` names layers that must show above the
// dialog it opened. document.elementFromPoint cannot tell: a modal makes the
// page outside it inert, and a hit test skips inert boxes, so a layer that
// really is above still answers with the dialog. The paint order of a DOM
// snapshot is the order the browser draws in, top layer included.
const MARK_LAYERS = `((kinds) => {
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== "none"; };
  document.querySelectorAll("[data-layer=tip], [data-layer=menu], [data-layer=toast]").forEach((el) => el.setAttribute("data-audit-layer", el.dataset.layer));
  document.querySelectorAll("dialog:modal").forEach((el) => el.setAttribute("data-audit-modal", ""));
  const missing = [];
  for (const kind of kinds) {
    const layer = Array.from(document.querySelectorAll('[data-layer="' + kind + '"]')).find((el) => shown(el) && el.textContent.trim() !== "");
    const box = layer && ((kind === "toast" ? layer.firstElementChild : null) ?? layer);
    if (box) box.setAttribute("data-audit-box", kind); else missing.push(kind);
  }
  return missing;
})`;
const UNMARK_LAYERS = `document.querySelectorAll("[data-audit-layer], [data-audit-box], [data-audit-modal]").forEach((el) => { el.removeAttribute("data-audit-layer"); el.removeAttribute("data-audit-box"); el.removeAttribute("data-audit-modal"); })`;

// A layer is covered when an open modal paints after it, wherever it sits (the
// backdrop dims the whole page), or when any box that is no layer paints after
// it over its centre.
function coveredBy(snapshot) {
  const { documents, strings } = snapshot;
  const doc = documents[0];
  const attribute = (node, name) => {
    const list = doc.nodes.attributes[node];
    for (let i = 0; i < list.length; i += 2) {
      if (strings[list[i]] === name) return strings[list[i + 1]];
    }
    return null;
  };
  const parent = doc.nodes.parentIndex;
  const painted = new Map(doc.layout.nodeIndex.map((node, k) => [node, { order: doc.layout.paintOrders[k], box: doc.layout.bounds[k] }]));
  const inLayer = (node) => {
    for (let n = node; n >= 0; n = parent[n]) {
      if (attribute(n, "data-audit-layer") !== null) return true;
    }
    return false;
  };
  const found = [];
  for (const [node, { order, box }] of painted) {
    const kind = attribute(node, "data-audit-box");
    if (kind === null) continue;
    const x = box[0] + box[2] / 2;
    const y = box[1] + box[3] / 2;
    for (const [other, over] of painted) {
      if (over.order <= order || inLayer(other)) continue;
      const [left, top, width, height] = over.box;
      const modal = attribute(other, "data-audit-modal") !== null;
      if (!modal && (x < left || x > left + width || y < top || y > top + height)) continue;
      const name = strings[doc.nodes.nodeName[other]].toLowerCase();
      const css = (attribute(other, "class") ?? "").split(" ")[0];
      found.push({ key: "layer=" + kind, sel: kind + " layer", by: "under " + name + (css ? "." + css : "") });
      break;
    }
  }
  return found;
}

// ---- Running a job ---------------------------------------------------------

async function settle(tab, quiet = 120) {
  await tab.evaluate(`${SETTLE}(${quiet})`, true).catch(() => undefined);
}

async function setWidth(tab, width) {
  await tab.send("Emulation.setDeviceMetricsOverride", { width, height: heightOf(width), deviceScaleFactor: 1, mobile: mobileAt(width) });
  await tab.send("Emulation.setTouchEmulationEnabled", { enabled: mobileAt(width), maxTouchPoints: mobileAt(width) ? 5 : 0 });
}

let pass = 0;
async function open(tab, job, width) {
  await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: job.theme }] });
  await setWidth(tab, width);
  // A hash-only change reuses the document and fires no load event: a unique
  // query parameter makes every visit a fresh load.
  pass += 1;
  const [path, hash = ""] = job.route.split("#");
  const joiner = path.includes("?") ? "&" : "?";
  const palette = job.palette && job.palette !== "iris" ? `&palette=${encodeURIComponent(job.palette)}` : "";
  await tab.goto(`${base}${path}${joiner}probe=${pass}&skin=${encodeURIComponent(job.skin)}&lang=${job.locale ?? "en"}${palette}${hash ? "#" + hash : ""}`);
  // The front door mounts after its own boot: wait for the app before the page settles.
  await tab.evaluate(`(async () => { const until = performance.now() + 5000; while (performance.now() < until && !document.getElementById("root")?.children.length) await new Promise((r) => setTimeout(r, 50)); })()`, true).catch(() => undefined);
  const ready = ROUTES.find(([, route]) => route === job.route.replace("?demo&fixture=stress", "?demo"))?.[2]?.[job.skin];
  if (ready) await tab.evaluate(`(async () => { const until = performance.now() + 8000; while (performance.now() < until && !document.querySelector(${JSON.stringify(ready)})) await new Promise((r) => setTimeout(r, 50)); })()`, true).catch(() => undefined);
  await settle(tab);
  // A blank page or another skin has nothing wrong to find: say so, or the gate passes on nothing.
  const worn = await tab.evaluate(`JSON.stringify({ mounted: (document.getElementById("root")?.children.length ?? 0) > 0, skin: document.documentElement.dataset.skin ?? null })`).then(JSON.parse);
  if (!worn.mounted) throw new Error(`the app did not render ${job.route}`);
  if (path.includes("demo") && worn.skin !== job.skin) throw new Error(`asked for skin ${job.skin}, the page wears ${worn.skin}`);
}

async function probe(tab, width, root = null) {
  const options = { width, coarse: mobileAt(width), layout: LAYOUT, advise, root };
  // probe.js declares helpers beside `probe`: it runs as one script, then `probe` is called.
  return tab.evaluate(`(() => {\n${PROBE_SOURCE}\nreturn probe(${JSON.stringify(options)});\n})()`);
}

// Opens the menu of one trigger; returns the trigger's label, or null when it is gone.
async function openMenu(tab, i) {
  return tab.evaluate(`(() => {
    const trigger = document.querySelector("[data-audit-trigger='${i}']");
    if (!trigger) return null;
    document.querySelectorAll("[data-audit-root]").forEach((el) => el.removeAttribute("data-audit-root"));
    trigger.scrollIntoView({ block: "center" });
    trigger.click();
    const menu = document.getElementById(trigger.getAttribute("aria-controls"));
    if (menu) menu.setAttribute("data-audit-root", "");
    return trigger.getAttribute("aria-label") || trigger.textContent.trim();
  })()`);
}

async function closeMenu(tab, i) {
  await tab.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await tab.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await tab.evaluate(`(() => {
    const trigger = document.querySelector("[data-audit-trigger='${i}']");
    const menu = trigger && document.getElementById(trigger.getAttribute("aria-controls"));
    if (menu && !menu.hidden && menu.getBoundingClientRect().width > 0) trigger.click();
    window.scrollTo(0, 0);
  })()`);
  await settle(tab, 40);
}

// Opens every menu on the page in turn and measures it on its own.
async function walkMenus(tab, width) {
  const results = [];
  const count = await tab.evaluate(`(() => {
    const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden" && !el.closest("[hidden], dialog:not([open])"); };
    const triggers = Array.from(document.querySelectorAll("[aria-haspopup=menu][aria-controls]")).filter((el) => shown(el) && el.getAttribute("aria-disabled") !== "true" && !el.disabled);
    triggers.forEach((el, i) => el.setAttribute("data-audit-trigger", String(i)));
    return triggers.length;
  })()`);
  // NOSONAR below: one menu is open at a time on one tab; the steps stay in order.
  for (let i = 0; i < count; i += 1) {
    const label = await openMenu(tab, i); // NOSONAR one tab, menus one at a time
    if (label === null) continue;
    await settle(tab, 40); // NOSONAR one tab, menus one at a time
    const found = await probe(tab, width, "[data-audit-root]"); // NOSONAR one tab, menus one at a time
    results.push({ label, found });
    await closeMenu(tab, i); // NOSONAR one tab, menus one at a time
  }
  return results;
}

// Opens the job's route and plays its state's steps; the surface they opened is marked data-audit-root. slowLast
// slows the demo before the last step and does not wait for that step to settle.
async function playState(tab, job, slowLast = false) {
  // A fixture is open already; a route is opened here.
  if (job.route) await open(tab, job, job.width);
  const before = await tab.evaluate(`${SURFACES}.length`);
  const last = job.state.steps.length - 1;
  for (const [index, step] of job.state.steps.entries()) {
    if (slowLast && index === last) await tab.evaluate(SLOW); // NOSONAR steps run in order on one tab
    const outcome = await tab.evaluate(`${STEP}(${JSON.stringify(wordedStep(step, job.locale))})`, true); // NOSONAR steps run in order on one tab
    // A control a width does not show cannot be pressed there. The run
    // counts these and fails a state that is absent everywhere or at 1440.
    if (outcome === "absent") return { absent: true };
    if (outcome !== "ok") return { error: `step ${JSON.stringify(step)}: ${outcome}` };
    if (!(slowLast && index === last)) await settle(tab); // NOSONAR steps run in order on one tab
  }
  if (slowLast) await tab.evaluate(`new Promise((r) => setTimeout(r, 300))`, true).catch(() => undefined);
  const opened = await tab.evaluate(`(() => {
    const open = ${SURFACES};
    document.querySelectorAll("[data-audit-root]").forEach((el) => el.removeAttribute("data-audit-root"));
    const top = ${job.state.onTop ? 'open.filter((el) => el.matches("dialog[open]")).at(-1)' : "open.at(-1)"};
    if (!top || open.length <= ${before}) return false;
    top.setAttribute("data-audit-root", "");
    return true;
  })()`);
  return opened ? {} : { error: "the state opened no surface" };
}

async function runState(tab, job) {
  const played = await playState(tab, job);
  if (played.absent || played.error) return played;
  const found = await probe(tab, job.width, "[data-audit-root]");
  if (job.state.onTop) {
    const missing = await tab.evaluate(`${MARK_LAYERS}(${JSON.stringify(job.state.onTop)})`);
    const snapshot = await tab.send("DOMSnapshot.captureSnapshot", { computedStyles: [], includePaintOrder: true });
    await tab.evaluate(UNMARK_LAYERS);
    if (missing.length > 0) return { error: `no ${missing.join(" or ")} is showing` };
    if (!snapshot.result) return { error: "the paint order could not be read" };
    found.covered = coveredBy(snapshot.result);
  }
  // Last, as it closes the surface the checks above read.
  Object.assign(found, await pressDim(tab));
  return { found };
}

// Every dialog a state opens is pressed on its dim area with a real mouse,
// down and up outside its box, and must be gone: every dialog and side panel,
// a confirmation included. A surface with unsaved input asks first: its Discard
// is pressed, and then it must be gone. A surface that covers the screen has no dim area.
async function pressDim(tab) {
  const at = await tab.evaluate(`(() => {
    const root = document.querySelector("dialog[data-audit-root][open]");
    if (!root) return null;
    const r = root.getBoundingClientRect();
    const midX = (r.left + r.right) / 2, midY = (r.top + r.bottom) / 2;
    const room = [[r.left > 40, r.left - 20, midY], [innerWidth - r.right > 40, r.right + 20, midY], [r.top > 40, midX, r.top - 20], [innerHeight - r.bottom > 40, midX, r.bottom + 20]].find((side) => side[0]);
    return room ? { x: room[1], y: room[2], sel: root.className } : null;
  })()`);
  if (at === null) return { dimOpen: [] };
  for (const type of ["mousePressed", "mouseReleased"]) await tab.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 }); // NOSONAR one press, in order
  await settle(tab);
  const asked = await tab.evaluate(`(() => {
    const discard = document.querySelector("dialog[data-audit-root][open] .c-dialog-ask [data-action='ui.discard']");
    discard?.click();
    return Boolean(discard);
  })()`);
  if (asked) await settle(tab);
  const open = await tab.evaluate(`Boolean(document.querySelector("dialog[data-audit-root]")?.open)`);
  const box = { x: Math.round(at.x), y: Math.round(at.y), w: 0, h: 0 };
  return {
    dimOpen: open ? [{ key: "dialog", sel: `dialog.${at.sel}`, box, by: "still open after a press on the dim" }] : [],
  };
}

// The page's blocks while its parts load, then with their content: every block of the page column and the cells
// of its grids, by position. A block in the Grow is left out, as the Grow's height does not follow its content.
// A window is walked from its own box, deeper than a page's column: its lists stand inside a card inside its body.
const blocksOf = (root, depth) => `(() => {
  const page = document.querySelector(${JSON.stringify(root)});
  if (!page) return null;
  const out = [];
  const add = (el, path) => {
    const r = el.getBoundingClientRect();
    out.push({ path, h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top + scrollY), w: Math.round(r.width) });
  };
  const name = (el, i) => (el.className && typeof el.className === "string" ? el.className.split(" ")[0] : el.tagName.toLowerCase()) + "#" + i;
  const walk = (el, path, depth) => {
    add(el, path);
    // A row is one block: its cells are not, as a blank cell stands in a row of the same height.
    if (depth === 0 || el.matches("[data-layout=grow], [role=row], tr")) return;
    Array.from(el.children).forEach((child, i) => walk(child, path + ">" + name(child, i), depth - 1));
  };
  Array.from(page.children).forEach((child, i) => walk(child, name(child, i), ${depth} ?? (child.matches("[data-layout=grid], .c-settle") ? 3 : 2)));
  // Every element under the page, to name the innermost one that changed when a block fails.
  const deep = [];
  const dig = (el, path) => Array.from(el.children).forEach((child, i) => {
    const at = path + ">" + name(child, i);
    deep.push([at, Math.round(child.getBoundingClientRect().height)]);
    dig(child, at);
  });
  dig(page, "");
  return { busy: Boolean(page.querySelector("[aria-busy=true]")), blocks: out, deep };
})()`;
const BLOCKS = blocksOf("main [data-layout=page]", null);
const WINDOW_BLOCKS = blocksOf("[data-audit-root]", 5);

// The demo's next answers come slowly, without a reload: it reads ?latency= at each call.
const SLOW = `(() => { const url = new URL(location.href); url.searchParams.set("latency", "${SKELETON_LATENCY}"); history.replaceState(history.state, "", url); })()`;

// Fonts first: a placeholder measured in a fallback face is not the height it has once the fonts load. Then the
// finite animations, so an entrance is not measured halfway.
async function steady(tab) {
  await tab.evaluate(`Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))])`, true).catch(() => undefined);
  await tab.evaluate(`(async () => { const until = performance.now() + 1200; while (performance.now() < until && document.getAnimations().some((a) => a.playState === "running" && a.effect && a.effect.getTiming().iterations !== Infinity)) await new Promise((r) => setTimeout(r, 20)); })()`, true).catch(() => undefined);
}

// Measures the blocks under `blocks` while their parts load, waits for the content and measures them again; a block
// whose height moved by more than 2px is a finding, the outermost one that moved.
async function heldToContent(tab, blocks, busy) {
  const before = await tab.evaluate(blocks);
  if (!before?.busy) return {};
  await tab.evaluate(`(async () => { const until = performance.now() + ${SKELETON_LATENCY * 4}; while (performance.now() < until && document.querySelector(${JSON.stringify(busy)})) await new Promise((r) => setTimeout(r, 50)); })()`, true).catch(() => undefined);
  await settle(tab);
  const after = await tab.evaluate(blocks);
  if (!after) return { error: [{ key: "skeleton", sel: "", by: "the loaded part went away" }] };
  const now = new Map(after.blocks.map((block) => [block.path, block]));
  const deepNow = new Map(after.deep);
  // The innermost elements that changed height: a skeleton's own parts are replaced, so only paths in both loads count.
  const inner = before.deep.filter(([at, h]) => deepNow.has(at) && Math.abs(deepNow.get(at) - h) > 2);
  const leaves = inner.filter(([at]) => !inner.some(([other]) => other.startsWith(at + ">")));
  const shifted = [];
  for (const block of before.blocks) {
    const end = now.get(block.path);
    if (!end || Math.abs(end.h - block.h) <= 2) continue;
    // Report the outermost block that changed: its own children changed with it.
    if (shifted.some((item) => block.path.startsWith(item.path + ">"))) continue;
    shifted.push({ path: block.path, key: block.path, sel: block.path, box: { x: end.x, y: end.y, w: end.w, h: end.h }, by: `${block.h}px loading, ${end.h}px loaded${innermost(leaves, block.path, deepNow)}` });
  }
  return { skeletonShift: shifted.map(({ path, ...item }) => item) };
}

// The first few innermost changed elements under a block, for the finding's text.
function innermost(leaves, path, deepNow) {
  const under = leaves.filter(([at]) => at.startsWith(`>${path}>`));
  const shown = under.slice(0, 3).map(([at, h]) => at.split(">").slice(-3).join(">") + ` ${h}->${deepNow.get(at)}px`);
  return under.length === 0 ? "" : `; inside: ${shown.join(", ")}`;
}

// Opens the route twice: once to read it whole (the lists remember their row counts, as on a revisit), then with
// the demo slowed, to measure the skeleton and then the content in one load.
async function runSkeleton(tab, job) {
  await open(tab, job, job.width);
  const slow = { ...job, route: job.route.replace("latency=0", `latency=${SKELETON_LATENCY}`) };
  pass += 1;
  const [path, hash = ""] = slow.route.split("#");
  await tab.goto(`${base}${path}&probe=${pass}&skin=${job.skin}&lang=en${hash ? "#" + hash : ""}`);
  await tab.evaluate(`(async () => { const until = performance.now() + 8000; while (performance.now() < until && !document.querySelector("main [data-layout=page]")) await new Promise((r) => setTimeout(r, 20)); })()`, true).catch(() => undefined);
  await steady(tab);
  return heldToContent(tab, BLOCKS, "main [aria-busy=true]");
}

// Opens the state twice: once whole (its lists remember their row counts, as on a second visit), then on a fresh load
// with the demo slowed from its last step, so the window shows its placeholders and then its content.
async function runWindowSkeleton(tab, job) {
  const whole = await playState(tab, job);
  if (whole.error || whole.absent) return whole.absent ? {} : { error: [{ key: "state", sel: job.state.name, by: whole.error }] };
  const loading = await playState(tab, job, true);
  if (loading.error || loading.absent) return {};
  await steady(tab);
  return heldToContent(tab, WINDOW_BLOCKS, "[data-audit-root] [aria-busy=true]");
}

// One record per probe: what it measured and where.
function record(job, width, found, extra = {}) {
  return { skin: job.skin, name: job.name, width, theme: job.theme, ...extra, found };
}

async function probeAt(tab, width) {
  await setWidth(tab, width);
  await settle(tab, 40);
  return probe(tab, width);
}

async function runPageJob(tab, job, records) {
  await open(tab, job, job.width);
  records.push(record(job, job.width, await probe(tab, job.width)));
  if (job.menus) {
    for (const menu of await walkMenus(tab, job.width)) records.push(record({ ...job, name: `${job.name} menu` }, job.width, menu.found, { menu: menu.label }));
  }
}

async function runStrideJob(tab, job, records) {
  await open(tab, job, job.widths[0]);
  for (const width of job.widths) {
    const found = await probeAt(tab, width); // NOSONAR one tab, resized in place, width by width
    records.push(record(job, width, found, { stride: true }));
  }
}

async function runStateJob(tab, job, records) {
  const result = await runState(tab, job);
  if (result.error) records.push(record(job, job.width, { error: [{ key: "state", sel: job.state.name, by: result.error }] }));
  else if (result.absent) records.push(record(job, job.width, {}, { absent: true }));
  else records.push(record(job, job.width, result.found));
}

async function runJob(tab, job, records) {
  try {
    // A job starts clean: the demo flag an earlier job left in this tab would open the next route as the console.
    await tab.forget();
    if (job.type === "page") await runPageJob(tab, job, records);
    else if (job.type === "skeleton") records.push(record(job, job.width, await runSkeleton(tab, job)));
    else if (job.type === "window-skeleton") records.push(record(job, job.width, await runWindowSkeleton(tab, job)));
    else if (job.type === "stride") await runStrideJob(tab, job, records);
    else await runStateJob(tab, job, records);
  } catch (error) {
    records.push(record(job, job.width ?? job.widths?.[0], { error: [{ key: "probe", sel: job.route, by: String(error.message ?? error).slice(0, 160) }] }));
  }
}

// ---- Keys, acceptance and the report ---------------------------------------

// One line per finding, stable across runs and class renames: skin, page or
// state, width, theme, kind and the element's markers.
const keyOf = (r, kind, item) => `${r.skin} ${r.name.replaceAll(" ", "_")} ${r.width} ${r.theme} ${kind} ${item.key}`;

function findings(records, kinds) {
  const list = [];
  for (const r of records) for (const kind of Object.keys(kinds)) for (const item of r.found?.[kind] ?? []) list.push({ key: keyOf(r, kind, item), kind, record: r, item });
  const seenKeys = new Set();
  return list.filter((f) => !seenKeys.has(f.key) && seenKeys.add(f.key));
}

// `pattern # reason`: the reason follows the first "#" that has a space on both sides.
function splitReason(line) {
  const at = line.search(/\s#\s/);
  return at < 0 ? [line, ""] : [line.slice(0, at), line.slice(at + 3)];
}

// accepted.txt: `skin page width theme kind marker  # reason`. `*` matches any
// skin, page, width or theme. A line without a reason is refused.
function readAccepted() {
  if (!existsSync(accepted)) return { rules: [], problems: [] };
  const rules = [];
  const problems = [];
  for (const [index, raw] of readFileSync(accepted, "utf8").split("\n").entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [pattern, reason] = splitReason(line);
    if (!reason.trim()) { problems.push(`accepted.txt:${index + 1}: no reason after " # "`); continue; }
    const [skin, page, width, theme, kind, ...marker] = pattern.trim().split(/\s+/);
    // A line that names neither a page nor a precise element would hide every match of its kind.
    if (page === "*" && marker.join(" ").split(" ").length < 2) { problems.push(`accepted.txt:${index + 1}: a page "*" needs a marker of two parts or more`); continue; }
    rules.push({ line: pattern.trim(), skin, page, width, theme, kind, marker: marker.join(" "), used: false });
  }
  return { rules, problems };
}

const wild = (rule, value) => rule === "*" || rule === String(value);
function acceptedBy(rules, f) {
  const [skin, page, width, theme, kind, ...marker] = f.key.split(" ");
  return rules.find((rule) => wild(rule.skin, skin) && wild(rule.page, page) && wild(rule.width, width) && wild(rule.theme, theme) && rule.kind === kind && rule.marker === marker.join(" "));
}

function line(f, kinds) {
  const r = f.record;
  const what = r.menu ? `menu “${r.menu}”: ${f.item.sel}` : f.item.sel;
  return `  ${r.skin.padEnd(8)} ${r.name.padEnd(28)} ${String(r.width).padStart(4)} ${r.theme.padEnd(5)} ${kinds[f.kind].padEnd(30)} ${String(f.item.by ?? f.item.text ?? "").slice(0, 36).padEnd(36)} ${String(what).slice(-70)}`;
}

// Draws each finding's box on the page it came from and keeps the picture.
// The pages are shared out over every tab; at most 120 pictures.
async function shoot(tabs, list, prefix) {
  const shots = new Map();
  const byPage = new Map();
  for (const f of list) {
    const r = f.record;
    const id = `${r.skin}|${r.name}|${r.width}|${r.theme}`;
    if (!byPage.has(id)) byPage.set(id, []);
    byPage.get(id).push(f);
  }
  const pages = [...byPage].slice(0, 120);
  await Promise.all(tabs.map(async (tab, index) => {
    for (const page of pages.filter((_, at) => at % tabs.length === index)) await shootPage(tab, page, prefix, shots); // NOSONAR a tab shoots one page at a time
  }));
  return shots;
}

async function replaySteps(tab, steps, locale) {
  for (const step of steps) {
    await tab.evaluate(`${STEP}(${JSON.stringify(wordedStep(step, locale))})`, true); // NOSONAR steps run in order on one tab
    await settle(tab); // NOSONAR steps run in order on one tab
  }
}

async function shootPage(tab, [id, group], prefix, shots) {
  const r = group[0].record;
  const routeName = bare(r.name).replace(/ menu$/, "").replace(/\+stress$/, "");
  const route = ROUTES.find(([name]) => name === routeName)?.[1] ?? STATES.find((s) => `state:${s.name}` === routeName)?.route;
  if (!route) return;
  const job = { skin: r.skin, theme: r.theme, locale: localeOf(r.name), palette: paletteOf(r.name), route: r.name.includes("+stress") ? route.replace("?demo", "?demo&fixture=stress") : route };
  try {
    await open(tab, job, r.width);
    const state = STATES.find((s) => `state:${s.name}` === routeName);
    if (state) await replaySteps(tab, state.steps, job.locale);
    const boxes = group.map((f) => f.item.box).filter(Boolean);
    await tab.evaluate(`(() => {
      const layer = document.createElement("div");
      layer.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;z-index:2147483647";
      for (const b of ${JSON.stringify(boxes)}) {
        const mark = document.createElement("div");
        mark.style.cssText = "position:absolute;outline:2px solid #e00;outline-offset:1px;background:rgba(255,0,0,.08)";
        Object.assign(mark.style, { left: (b.x + scrollX) + "px", top: (b.y + scrollY) + "px", width: b.w + "px", height: b.h + "px" });
        layer.appendChild(mark);
      }
      (document.querySelector("dialog[open]") ?? document.body).appendChild(layer);
    })()`);
    const png = await tab.screenshot();
    if (!png) return;
    const file = `${prefix}-${id.replace(/[^a-z0-9+]+/gi, "-")}.png`;
    writeFileSync(join(reportDir, file), png);
    for (const f of group) shots.set(f.key, file);
  } catch { /* a picture is a convenience; the finding stands without it */ }
}

// One row per element and kind, with the pages and widths that show it.
function grouped(list) {
  const groups = new Map();
  for (const f of list) {
    const r = f.record;
    const id = `${r.skin} ${f.kind} ${f.item.key} ${String(f.item.text ?? "").slice(0, 30)}`;
    if (!groups.has(id)) groups.set(id, { first: f, pages: new Set(), widths: new Set(), keys: [] });
    const g = groups.get(id);
    g.pages.add(r.name + (r.menu ? ` (${r.menu})` : ""));
    g.widths.add(`${r.width}${r.theme === "dark" ? " dark" : ""}`);
    g.keys.push(f.key);
  }
  return [...groups.values()];
}

function writeReport(blocking, advisory, shots, summary) {
  const cell = (value) => String(value).replaceAll("|", "/").replaceAll("\n", " ");
  const link = (shot) => (shot ? `[shot](${shot})` : "");
  const rows = (list, kinds) => grouped(list).map((g) => {
    const f = g.first;
    const shot = g.keys.map((key) => shots.get(key)).find(Boolean);
    return `| ${f.record.skin} | ${kinds[f.kind]} | ${cell(f.item.by ?? f.item.text ?? "")} | \`${f.item.key}\` | ${cell([...g.pages].join(", "))} | ${[...g.widths].join(", ")} | ${link(shot)} |`;
  }).join("\n");
  const head = "| Skin | Finding | Measure | Marker | Pages and states | Widths | Screenshot |\n|---|---|---|---|---|---|---|";
  writeFileSync(join(reportDir, "report.md"), [
    "# UI audit report", "", summary, "",
    `## Blocking (${blocking.length} findings, ${grouped(blocking).length} groups)`, "", blocking.length ? `${head}\n${rows(blocking, KINDS)}` : "None.", "",
    `## Advisory (${advisory.length} findings, ${grouped(advisory).length} groups)`, "", "A reviewer judges these; they do not fail the gate.", "", advisory.length ? `${head}\n${rows(advisory, ADVISORY)}` : "None.", "",
  ].join("\n"));
  const flat = (list) => list.map(({ record, ...f }) => ({ ...f, skin: record.skin, name: record.name, width: record.width, theme: record.theme, menu: record.menu }));
  writeFileSync(join(reportDir, "report.json"), JSON.stringify({ blocking: flat(blocking), advisory: flat(advisory) }, null, 1));
}

// ---- Self-test ---------------------------------------------------------------

// The probe records of one fixture at one width; a menu fixture adds one record per menu.
async function fixtureRecords(tab, fixture, width) {
  await setWidth(tab, width);
  await tab.goto(pathToFileURL(join(here, "fixtures", fixture.file)).href);
  await settle(tab);
  if (fixture.state) {
    const state = { skin: "fixture", route: null, width, theme: "light", state: fixture.state, name: fixture.file };
    const result = await runState(tab, state).catch((error) => ({ error: String(error) }));
    return [{ width, found: result?.found ?? { error: [{ key: "state", by: result?.error ?? "absent" }] } }];
  }
  const records = [{ width, found: await probe(tab, width) }];
  if (fixture.menus) for (const menu of await walkMenus(tab, width)) records.push({ width, found: menu.found });
  return records;
}

// One fixture: the finding kinds it shows, and the verdict against what it must show.
async function runFixture(tab, fixture) {
  await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  const records = [];
  for (const width of fixture.widths) records.push(...(await fixtureRecords(tab, fixture, width))); // NOSONAR one tab, width by width
  const kinds = new Set(records.flatMap((r) => Object.entries(r.found).filter(([, items]) => items.length > 0).map(([kind]) => kind)));
  const missing = fixture.expect.filter((kind) => !kinds.has(kind));
  const unwanted = (fixture.clean ?? []).filter((kind) => kinds.has(kind));
  const ok = missing.length === 0 && unwanted.length === 0;
  const notes = [];
  if (missing.length > 0) notes.push(`missed ${missing.join(", ")}`);
  if (unwanted.length > 0) notes.push(`false ${unwanted.join(", ")}`);
  const verdict = notes.map((note) => `; ${note}`).join("");
  console.log(`${ok ? "ok  " : "FAIL"} ${fixture.miss.padEnd(4)} ${fixture.file.padEnd(28)} expects ${fixture.expect.join(", ")}${verdict}`);
  return ok;
}

// Each fixture reproduces one miss of the old gate; the probe must name it.
async function runSelfTest(browser) {
  const { FIXTURES } = await import("./fixtures/fixtures.mjs");
  const tab = await browser.open();
  let failed = 0;
  for (const fixture of FIXTURES) {
    if (!(await runFixture(tab, fixture))) failed += 1; // NOSONAR one tab, fixture by fixture
  }
  console.log(failed === 0 ? `self-test: ${FIXTURES.length} fixtures, every miss caught` : `self-test: ${failed} of ${FIXTURES.length} fixtures failed`);
  const faults = await browserFaultsFail();
  return failed === 0 && faults ? 0 : 1;
}

// A Chrome that stays silent or dies must fail the gate, never hold it: a run
// once waited two days on a call nothing would answer.
async function browserFaultsFail() {
  const rejects = async (promise, pattern) => {
    try {
      await promise;
      return false;
    } catch (error) {
      return pattern.test(String(error.message ?? error));
    }
  };
  const browser = await launch({ callTimeoutMs: 2000 });
  try {
    const tab = await browser.open();
    const silent = await rejects(tab.evaluate("new Promise(() => {})", true), /did not answer Runtime\.evaluate/);
    browser.kill();
    const dead = await rejects(tab.evaluate("1"), /chrome (exited|closed)/);
    const later = await rejects(browser.open(), /chrome (exited|closed)/);
    const ok = silent && dead && later && browser.gone() !== null;
    console.log(ok ? "self-test: a silent or dead Chrome fails the call" : `self-test: browser faults not caught (silent ${silent}, dead ${dead}, later ${later})`);
    return ok;
  } finally {
    browser.close();
  }
}

// ---- Main --------------------------------------------------------------------

const started = Date.now();

// A state whose control is gone at every width, or at the desktop width,
// has left the gate: that is a finding, not a skip.
function addLostStates(records) {
  const tried = new Map();
  for (const r of records.filter((r) => r.name.startsWith("state:"))) {
    const id = `${r.skin}|${r.name}`;
    if (!tried.has(id)) tried.set(id, []);
    tried.get(id).push(r);
  }
  for (const list of tried.values()) {
    const desktop = list.filter((r) => r.width === 1440);
    const phoneOnly = STATES.find((state) => `state:${state.name}` === bare(list[0].name))?.phoneOnly?.includes(list[0].skin);
    const everywhere = list.every((r) => r.absent);
    const lost = everywhere || (!phoneOnly && desktop.length > 0 && desktop.every((r) => r.absent));
    if (lost) records.push({ ...list[0], width: everywhere ? "*" : 1440, theme: "*", absent: false, found: { error: [{ key: "state", sel: list[0].name, by: "no control opens this state" }] } });
  }
}

// Each worker tab takes the next job until none is left, or Chrome has gone.
async function runJobs(browser, tabs, jobs) {
  const records = [];
  let next = 0;
  await Promise.all(tabs.map(async (tab) => {
    while (next < jobs.length && browser.gone() === null) {
      const job = jobs[next];
      next += 1;
      await runJob(tab, job, records); // NOSONAR one tab runs its jobs in turn
    }
  }));
  return records;
}

function summaryOf(probes, jobs, workers, blocking, fresh, advisory) {
  const advisoryNote = advise ? `, ${advisory.length} advisory` : "";
  const seconds = Math.round((Date.now() - started) / 1000);
  const part = shard === null ? "" : `, shard ${shard.index}/${shard.count}`;
  return `${probes} probes (${jobs.length} jobs${part}, ${workers} tabs) in ${seconds}s: ${SKINS.join(" and ")}; ${blocking.length} blocking findings, ${blocking.length - fresh.length} accepted${advisoryNote}.`;
}

function printVerdict(fresh) {
  if (accept) {
    const lines = fresh.map((f) => `${f.key}  # `).join("\n");
    console.log(`\nlines for accepted.txt (add a reason after " # " to each):\n${lines}`);
  } else if (fresh.length > 0) {
    console.log(`\nbreakpoint gate: ${fresh.length} new findings`);
    for (const f of fresh) console.log(line(f, KINDS));
    const keys = fresh.map((f) => `  ${f.key}`).join("\n");
    console.log(`\nkeys:\n${keys}`);
  } else {
    console.log("\nbreakpoint gate: no new findings");
  }
}

async function runAudit(browser) {
  // A fresh report each run: no picture from an older one stays behind.
  if (advise) rmSync(reportDir, { recursive: true, force: true });
  mkdirSync(reportDir, { recursive: true });
  const jobs = shardJobs(plan(), shard);
  const workers = Math.max(1, Number(process.env.AUDIT_WORKERS ?? Math.min(4, availableParallelism())));
  const tabs = await Promise.all(Array.from({ length: workers }, () => browser.open()));
  const records = await runJobs(browser, tabs, jobs);
  if (browser.gone() !== null) throw new Error(`the gate lost Chrome: ${browser.gone()}`);
  addLostStates(records);
  const probes = records.filter((r) => !r.absent && !r.found?.error).length;
  if (process.env.AUDIT_JSON) writeFileSync(process.env.AUDIT_JSON, JSON.stringify(records, null, 1));
  const blocking = findings(records, KINDS);
  const advisory = advise ? findings(records, ADVISORY) : [];
  const { rules, problems } = readAccepted();
  const fresh = blocking.filter((f) => {
    const rule = acceptedBy(rules, f);
    if (!rule) return true;
    rule.used = true;
    return false;
  });
  const summary = summaryOf(probes, jobs, workers, blocking, fresh, advisory);
  console.log(summary);
  if (advise) {
    // A picture per page for what blocks, and one per advisory group.
    const firsts = grouped(advisory).map((g) => g.first).filter((f) => f.item.box);
    const shots = await shoot(tabs, [...fresh, ...firsts], "shot");
    writeReport(fresh, advisory, shots, summary);
    console.log(`report: ${join(reportDir, "report.md")} (${grouped(advisory).length} advisory groups)`);
  }
  // A run that measured almost nothing has not checked the console. Menu,
  // state and window records are extra, so they cannot hide a page that was not reached.
  const expected = jobs.filter((job) => job.type !== "state" && job.type !== "window-skeleton").reduce((sum, job) => sum + (job.widths?.length ?? 1), 0);
  const pageProbes = records.filter((r) => !r.menu && !r.name.startsWith("state:") && !r.absent && !r.found?.error).length;
  if (pageProbes < expected) problems.push(`only ${pageProbes} page probes for ${expected} expected: the run did not reach the pages`);
  for (const problem of problems) console.log(problem);
  const unused = rules.filter((rule) => !rule.used);
  // A narrowed run does not see every finding, so it cannot call a line stale.
  const narrowed = onlyRoutes || onlyWidths || onlyStates || process.env.SKIN || process.env.PALETTE || process.env.AUDIT_STRIDE === "0" || shard !== null;
  if (unused.length > 0 && !narrowed) {
    const stale = unused.map((rule) => `  ${rule.line}`).join("\n");
    console.log(`\n${unused.length} accepted lines no longer match; remove them from accepted.txt:\n${stale}`);
  }
  printVerdict(fresh);
  if (gate) process.exitCode = fresh.length > 0 || problems.length > 0 ? 1 : 0;
}

const browser = await launch();
try {
  if (selfTest) process.exitCode = await runSelfTest(browser);
  else await runAudit(browser);
} catch (error) {
  console.log(String(error.message ?? error));
  process.exitCode = 1;
} finally {
  browser.close();
}
