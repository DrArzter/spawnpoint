# UI gate

The UI gate drives the demo build in headless Chrome and probes the live DOM. It replaces a person who looks at every
page, state and width. It uses raw Chrome DevTools Protocol (`cdp.mjs`) and has no dependency of its own.
A call to Chrome fails when Chrome has died or does not answer within 60 seconds, so a run never waits on a lost
browser; the self-test proves both. A gate stopped by a signal stops its Chrome too.

| File | Content |
|---|---|
| `audit.mjs` | The runner: routes, widths, states, the menu walker, keys, `accepted.txt`, the report |
| `probe.js` | The probe that runs in the page and returns the findings |
| `cdp.mjs`, `shard.mjs` | The Chrome DevTools Protocol client; the split of the jobs across CI runners (`AUDIT_SHARD`) |
| `states.mjs` | Every dialog, side panel, drawer, tooltip and toast the gate opens, and the skin files that draw them |
| `fixtures/` | One page per miss of the old gate and per check that has no other proof, a clean page and a clean dialog, for `--self-test` |
| `accepted.txt` | Findings accepted with a reason (optional) |

## What it runs

| Input | Values |
|---|---|
| Skins | every skin switched on in `src/skins/skin.ts` (ADR-0106): the console; the terminal is off. `SKIN` narrows to some of them and may not name one that is off |
| Palettes | Iris has the full matrix. Each season (`APPEARANCE_PALETTES` in `contract/access.ts`) loads with `?palette=` and runs every console route and state at 360 and 1440, light and dark, plus stress data at 1440, in English: a palette changes colour, not text. `PALETTE` narrows to some of them (`PALETTE=autumn`, or `iris` for today's run alone) |
| Languages | English and Russian, whose words run longer (set `LOCALE` for one). A Russian job's page name ends in `@ru`; a state's selector that names words reads them from the catalogue (`states.mjs`) |
| Page widths | 360, 599/600, 759/760, 839/840, 959/960, 1023/1024, 1199/1200, 1440 and 2560: both sides of the steps where the frame, tables and dialogs change (`web/DESIGN.md`, console and terminal). The 40px stride (360–1680) crosses the smaller steps 900, 1280, 1500 and 1600; 2560 shows the grids past 1900 and 2000 |
| Stride | every 40px from 360 to 1680 on each page, light theme, resized without a reload |
| States | every entry in `states.mjs` at 360, 599, 600, 759, 760, 1440 and 2560 |
| Menus | every menu on a page, opened one at a time, at the same seven widths |
| Themes | light everywhere; dark at 360 and 1440 |
| Failures | the backups tab, the worlds list and the root Home's spend card with `?failure=forbidden.<call>` and `?failure=unavailable.<call>` (`src/demo/flag.ts`): the box a role without the permission sees, and the box an API that did not answer shows with Retry |
| Data | the demo, and `?demo&fixture=stress` (80-character names, more rows) at 360, 840 and 1440 |
| Loading | every console route but the front door and the failures, at 360 and 1440, light, in English: loaded once whole, then again with the demo slowed (`latency=2500`) to measure it while its parts load and again with their content |

The runner waits for fonts and finished animations before it probes. It runs up to 4 tabs in parallel: four, or the number of cores when the machine has fewer.

## What fails the gate

| Kind | A finding is |
|---|---|
| `wider` | the page is wider than the width the runner set (a phone that grew) |
| `overflowing` | a box past the left or right edge, with no scroll box above it |
| `sideways` | a scroll box that scrolls sideways and is not marked `data-scroll="expected"` |
| `overlaps`, `textOverText` | two atoms on one layer cross: text by its ink, icons, images, and controls and leaf boxes that paint |
| `wrapped` | a row marked `data-layout="one-line"` broke its line (from `data-from` px) |
| `offCentre` | a `data-layout="centred"` box more than 4px off the middle of its box |
| `misaligned` | a `data-layout="pair"` label beside its value more than 1px off its baseline |
| `offRail` | a `data-rail` start more than 1px off the other starts in its `data-layout="rail"` card |
| `menuCut`, `menuClipped`, `menuRagged` | an open menu past the screen, a label cut, or labels that do not start on one edge |
| `packed` | rule 2: a `data-layout="spread"` row whose end group stops short of the end edge |
| `stateTwice` | rule 3: a `data-status` mark said twice in one card, surface, list item or layer |
| `columns`, `repeatedLabel` | rule 4: in `data-layout="rows"`, a column that drifts, two `data-col="actions"` cells in a row, two button styles in the action column, or a label printed in every row |
| `iconOffLine` | rule 5: an icon beside its text more than 1px off the text's centreline |
| `crumbRepeat` | rule 6: more than one h1 beside a `data-layout="crumbs"` trail, or a heading or tab that repeats the title |
| `gridEdge`, `cardHeights` | rule 8: at every width a grid row, the last one included, starting away from the grid's start edge or short of its end edge (a grid is one ruled panel, ADR-0115); cards of one grid row of different heights |
| `sectionStep` | S7: two sections of a `.c-page` or a `.c-tabpanel` whose edges part by more than 1px off the container's gap (`--c-sec`); a wrapper that paints nothing at its top passes its padding into the gap |
| `emptyCentre` | owner rule: a `.c-empty` whose centre is more than 2px off its cell's centre, across or down; the cell is the free area of its card's body under what stands before it (a filter bar, a table's header), or of the card, panel body, tab panel, split pane or main area it stands in |
| `dimOpen` | owner rule: a state's dialog or side panel, a confirmation included, that a real mouse press, down and up on the dim area outside its box, leaves open; a surface with unsaved input asks first, so its Discard is pressed and it must then be gone; a surface that covers the screen is not pressed |
| `rowLink` | owner rule: a list or table row that holds a link (a `TrackTitle`, a table's lead link) where a press in the row's empty top-left corner, or at the centre of a cell that holds no control, does not reach that link; it runs on every route, panel and dialog the gate opens |
| `fieldAction` | keyed on the DOM, on every route, state and open surface: a button that stands beside a visible text input or select in one row (it overlaps the field box's height, no more than 24px across, within three levels up and short of a table cell or list row) whose top or bottom is more than 0.5px from the field box's; from 760px, a `FieldAction` button under its input |
| `markOffCentre` | a button no more than 64px across and high whose content (text, icon; not a `data-layer="glyph"` badge) stands more than 1px off the middle of its padding box, while the button is at least 4px wider than it; the base reset leaves a button's text at its start, so each mark centres its own content |
| `headLine` | rule 8: in one row of a ruled panel, card heads whose heights, or table header rows whose tops, differ by more than 0.5px |
| `tallCell` | rule 14: from 760px a grid row whose every card stands more than 24px under its content, unless the row is in the page's `Grow` (its last row, or a row whose list overflows), or is the last row of a still `Grow`; in the front door's example band, any one card of a row that stands more than 24px under its content beside a taller one |
| `skeletonShift` | owner rule: a block of the page column, or a cell of its grids or of a world's tab, whose height while its part loads differs by more than 2px from its height with the content, on the second load of the route (a list draws the rows the snapshot counts, else the rows it showed last time); blocks in the `Grow` are left out, as their content scrolls inside it. A window a state opens is held to the same rule (`state:<name> loading`): the state is played once whole, then again with the demo slowed before its last step, and the window's blocks down to its rows are compared |
| `cutRow` | owner rule: a list or table row that its nearest clipping ancestor (overflow hidden or clip, not a scroll container) cuts across its bottom edge |
| `previewMore` | owner rule: a `TrackList` preview whose shown rows and more-row count do not add up to its `data-total`, or that holds more slots than its `data-cap`, or that shows no entry while its `data-total` is above 0 |
| `rowLines` | owner rule: in a `data-layout="dashboard"`, a card head, list header or list row whose bottom line falls inside the run of lines of a card beside it and meets none of them within 1px |
| `listGap` | owner rule: from 1200px, a complete `TrackList` (no more-row) or a table in a `Grow` that holds more than one card, whose card body ends more than 8px under its last row; a still list is a band of its own above the Grow. A dashboard is left out: a person sets each card's height there |
| `worldLine` | owner rule: from 1024px, a `TrackList` row named by a `WorldName` (a world in a list across games) with a visible line under the name (hosting, game, time), or a name that wraps; such a row is one line high |
| `fillInk` | a filled front door button (`.btn-filled`, not refused or busy) whose words are not `--c-accent-ink`, so they would not read on the accent; a reset that wins the cascade shows here |
| `moreTracks` | owner rule (rows share tracks): a preview's more-row that moves the first row's cells by more than 1px, measured with and without it |
| `pageLayout` | rule 14: a main area or split pane that does not hold exactly one `data-layout="page"` with exactly one `data-layout="grow"` (counted through its tab panel), on every route and state; from 760px, a `Grow` that holds only empty states while the page scrolls; a card in a still `Grow` with more than one row (`--c-gl-row`) empty under its content |
| `pageFill` | rule 14: from 760px the page's last block ends more than 2px above the main area's bottom padding, so a blank band shows under short content; a page that ends with a still `Grow` ends under it |
| `tallFacts` | rule 14: from 760px a card of facts (`.c-card-body-kv`) more than 4px taller than its facts, when no card in its row is at its own height (only a fill does that; R11's one height per row does not count) |
| `covered` | a state with `onTop`: a tip or toast that an open modal paints over (the paint order of a DOM snapshot, since a modal makes the rest of the page inert and `elementFromPoint` skips inert boxes) |
| `error` | a page that did not render or wore another skin, a state that opened no surface, a state whose control is absent at every width or at 1440, or a probe that failed |

The rest goes to the advisory report: packed rows anywhere, explanatory copy (rule 1), stretched cards, touch targets,
contrast and text cut with no ellipsis. A reviewer judges these; they do not fail the gate.

**Layers.** An open modal dialog, an open popover, a fixed or sticky bar and a `data-layer` box each paint as one
layer. The probe compares atoms only within one layer, and skips a pair that another layer covers. A modal makes the
page under it inert, so a state measures only its surface. `data-layer="glyph"` marks decoration that is laid over its
control on purpose (a select caret, the tab ink, a count badge); nothing else is exempt, `aria-hidden` marks included.

**Floating layers.** A state with `onTop: ["tip", "toast"]` opens a surface, shows a tip and raises a toast or snackbar
while it is open (or before it, where the host must come forward again), then fails when an open modal paints after
either layer. `layers-drawer` and `layers-dialog` do this in the console. `layers-drawer-terminal` and `layers-dialog-terminal` do it in the terminal; the terminal dialog state checks the toast only.
A state with `skins: ["terminal"]` runs only while the terminal skin is on. Every
layer is a `data-layer` box (`tip`, `menu`, `toast`), a manual popover from `components/ui/layer.ts`.

**Markers.** The console primitives say what they promise with `data-layout`, `data-rail`, `data-col`, `data-status`,
`data-scope` and `data-layer`, and `web/test/console-markers.test.ts` holds them to it. The terminal skin has no markers;
`LAYOUT` at the top of `audit.mjs` lists its selectors. So the terminal gets the overlap, width, menu and layout checks
(one line, pairs, rails, centred), but not the owner-rule checks, which read markers only. All of this applies only
while the terminal skin is on; it is off now. A new primitive that
promises a layout emits the marker.

**States.** A state is a route and steps: `{ action: id }` presses the control for that Action, or opens the menu that
holds it; `{ type: { into, text, enter } }` types into the first shown field the selector names and, with `enter`, presses
Enter there. `web/test/ui-audit-states.test.ts` fails when a skin function draws a `Dialog`, `SidePanel`, `Modal` or
`Drawer` that `SURFACES` in `states.mjs` does not name, or draws more surfaces than it names states. A control that a width does not show is skipped at that width; a state
that opens no surface is a finding.

## Run it

```bash
npm run build && npx vite preview --host 127.0.0.1 --port 4173   # in one terminal
node tools/ui-audit/audit.mjs --self-test                       # the fixtures: every miss caught
npm run audit:ui:gate -- http://127.0.0.1:4173                  # the blocking gate
npm run audit:ui -- http://127.0.0.1:4173                       # the gate and the advisory report
SKIN=console AUDIT_ROUTES=world AUDIT_WIDTHS=360,1440 AUDIT_STRIDE=0 AUDIT_STATES= npm run audit:ui:gate -- http://127.0.0.1:4173
```

`AUDIT_ROUTES`, `AUDIT_WIDTHS` and `AUDIT_STATES` narrow a run while you fix; `AUDIT_STRIDE=0` drops the stride;
`AUDIT_WORKERS` sets the tabs; `AUDIT_SHARD=index/count` runs one part of the jobs, as CI does on four runners
(the jobs of one state stay in one part; a sharded or narrowed run does not report stale `accepted.txt` lines, the full
local run does); `AUDIT_JSON=file` keeps every probe's raw findings. `AUDIT_OUT` names the report folder. `CHROME_BIN` names the browser; `scripts/check.sh ui` sets it from `google-chrome` or `chromium` when it is empty. The report is in `web/out/ui-audit` unless `AUDIT_OUT` says otherwise:
`report.md`, `report.json` and a screenshot per page or state with each finding outlined.

`scripts/check.sh ui` builds, runs the self-test, serves the build and runs the gate with `--gate`. CI sets
`UI_BASE` to the pull request's base, or on a push to the commit the push replaced, so a change that touches nothing
under `web/` (or the gate's own wiring) skips it; a push without a previous commit runs it in full. `UI_ADVISE=1` keeps
the report as the `ui-audit-report` artifact.

## Findings

Fix a finding rather than accept it. `--accept` prints the keys of what this run found. A line in `accepted.txt` is a
key and a reason:

```text
console world-wipes 680 light sideways div  # the wipes table scrolls at this one width; fixed by …
```

A key is `skin page width theme kind marker`. The marker is built from `data-*` markers and roles, never from a class
path, so a class rename keeps the key. `*` matches any skin, page, width or theme. A line without a reason after ` # `
fails the gate, and so does a line with page `*` and a one-part marker, which would hide every match of its kind. A line
that no longer matches is reported so the list only shrinks. The gate also fails when the demo does not answer, or when
the run measured fewer pages than it planned.

What the probe cannot measure, where a control sits and whether the same control looks the same twice, is read by eye
and written down in a dated review under [`web/audits/`](../../audits/). The only review there is of the terminal
skin, which is now off.
