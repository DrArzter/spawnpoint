---
name: Spawnpoint Console
description: A resource console in the C+A grammar, drawn as direction B (Instrument), a ruled instrument panel on a content grid that uses the full width. ADR-0072, ADR-0115.
colors:
  bg: "#EFEDE8"
  surface: "#FBFAF7"
  surface-2: "#F4F2ED"
  surface-3: "#E7E4DD"
  line: "#DCD8CF"
  line-2: "#BAB5AA"
  ink: "#18171A"
  ink-2: "#4C4A50"
  ink-3: "#66636A"
  accent: "#5747E0"
  accent-soft: "#ECE9FB"
  accent-text: "#4636C4"
  band: "#23212B"
  ok: "#1D7A35"
  warn: "#8A5A00"
  err: "#B9321A"
  busy: "#176DB6"
  off: "#5E5D58"
colors-dark:
  bg: "#1C1D24"
  surface: "#24252E"
  surface-2: "#2A2B35"
  ink: "#ECEBF2"
  ink-2: "#B3B2C0"
  accent: "#8F84FF"
  band: "#15161C"
  ok: "#5ACB85"
  warn: "#F2C55E"
typography:
  body:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "14px"
    lineHeight: "1.45"
  mono:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: "0.93em"
  title:
    fontSize: "26px"
    fontWeight: 600
    letterSpacing: "-0.01em"
  crumb:
    fontSize: "18px"
    fontWeight: 400
  card-title:
    fontSize: "11px"
    fontWeight: 500
    textTransform: uppercase
    letterSpacing: "0.08em"
  weights: [400, 500, 600]
rounded:
  card: "2px"
  control: "3px"
  small: "2px"
  dialog: "4px"
  mark: "1px"
spacing:
  gutter: "clamp(16px, 2vw, 32px)"
  section: "40px"
  section-phone: "24px"
  gap: "12px"
  card-x: "16px"
  card-y: "14px"
motion:
  d1: "140ms"
  d2: "240ms"
  d3: "420ms"
  d4: "900ms"
  ease: "cubic-bezier(.2, .8, .2, 1)"
  travel: "24px"
---

# Design System: Spawnpoint Console

## Overview

The console is a resource console in the **C+A** grammar ([ADR-0072](../docs/adr/0072-draw-the-console-in-the-c-a-grammar.md)),
drawn as direction B, **Instrument** ([ADR-0115](../docs/adr/0115-the-console-speaks-direction-b-instrument.md)): a
ruled instrument panel. IBM Plex Sans for words and Plex Mono for numbers, square corners, hairline rules instead of
shadowed cards, uppercase labels over ruled sections, status as a drawn mark and a word, a flashbar for operations and
one primary button per page. The accent marks only the primary action, focus, the current tab and the selection edge.
It has no AWS logo, orange, font or names. Spawnpoint stays recognisable through its mark, its names and its game
content.

The views live in `web/src/skins/console`. The models are core's
([ADR-0059](../docs/adr/0059-separate-the-console-into-bones-and-skins.md)): a skin changes how a page is drawn, never
what it offers.

The front door (landing, sign-in, join, email action and connect screens) is outside every skin. It keeps the base
sheets in `web/src/styles` (`tokens.css`, `base.css`, `shell.css`, `components.css`, `landing.css`) and the parts in
`web/src/components/ui`. Some of those parts are behaviour that the skins share too: the snackbar queue
(`Snackbar`), which both skins read, and `Timestamp`, `Tooltip` and `useFilter`, which the terminal skin uses. So is `layer.ts`: every floating layer
(tip, menu, toast) is a manual popover in the browser's top layer, shown through it and marked `data-layer`, so a modal
dialog or drawer never covers one. A layer carries no z-index of its own; `components.css` holds the one base rule that
strips the user agent's popover box. Never place a tip, menu or toast as an ordinary page element.

The landing (`screens/LandingScreen.tsx`, its parts in `screens/LandingParts.tsx`, `styles/landing.css`) is a place
for games with friends. The sign-in pages keep the console's example in their band (`DoorPage`, `DoorExample`).

- **One clock.** `useDoorStage` (`core/door-stage.ts`) plays one session of one world, a tick a second, in five beats:
  asks, wakes, join, leaves, sleeps. The rail, the hero's world, the stage and the three ways in read its one frame,
  so they always agree. `?stage=<beat>` holds it on a beat, and so does the gate's `?probe` (on `join`); a person who
  asked for less motion finds it standing on `join`, and one control stops and starts the loop.
- **Two night bands.** The hero and the closing demo band use the ink band's tokens (`--c-band*`), so they are dark in
  both themes; `--c-band-focus` is the light of a running world. Between them the page is ruled paper on the theme's
  tokens. The sheet holds no raw colour and no image file: stars, the horizon and every picture are CSS and inline SVG.
- **The rail.** `Evening` is an ordered list of five beats on one rail: a dashed hairline while the server is off, a
  lit bar while it runs, with `Storage only` and `Server on` under it. Each beat is a button that shows its part of
  the session on the stage; the beat that plays carries `aria-current="step"`, and one mark, the hour, walks the rail.
  It is a row from 760px and a column on a phone. The world is one block (`WorldBlock`: asleep, waking, awake; on
  paper `built`, a release or a backup); friends are squares in the game tints. `HeroWorld` is the same block, large,
  in the stage's state, with a square for each player online.
- **The stage.** `DoorStage` (`skins/console/DoorStage.tsx`) is the world's own page drawn with console parts:
  `PageHeader` at `level={2}` with the state and a working Start or Stop, the session's `Hero`, and the facts (host,
  release, latest backup). It has no list. It stands in a framed window in the night and keeps one height in every
  state: while the world is stopped, `StageRest` (the block asleep and `Storage only`) stands in the hero's place.
  Inside the window the hero's step takes a wider column, and on a phone its own row, so a step is never cut.
- **Three ways in.** `Ways` is one panel of three cells under the stage: the panel's button, the bot's
  `/server_start`, the agent's `start_world` and `stop_world`, each a control of the stage beside the same `Status`.
  The bot has no stop command, so its control is refused while the world is up. The way that asked is marked.
  From 760px a way's control stands over its state, so a cell keeps one height in every state and language.
- **The shelf.** `Shelf` shows every game module the repository ships (`shelfGames()` in `demo/data.ts`, held to
  `server/games/*/game.json` by `test/landing.test.ts`), each under its tint with its own mark at poster size and its
  name, then one open place in outline for the next module. The headline's count is the number of games. A pointed
  tile lights its own rail. A game's tint is one of `TINTS` in `ui/GameGlyph.tsx` (teal, amber, rose, sky, leaf).
- **Drawn cells.** The build and the rules are each a headline beside one panel of three cells (`Trio`): what it is,
  and under it its thing drawn with the same blocks and squares. The headline and the panel share one centre line,
  and every panel starts on the same column. Under 1120px the headline stands over its panel; under 440px a cell's
  picture stands under its words.
- **Controls.** Sign in in the bar is the one accent button of the front door. The night's own button `landing-go`
  (the band's ink as its fill) leads to the demo or the console. A drawing is never a control and is hidden from
  assistive technology; the stage's and the ways' controls are console `ActionButton`s.
- **Motion plays over a still picture.** Each part's base rule is the whole picture. The clock drives the rail, the
  hero's world and the stage through state, with transitions; the CSS loops (the stars, the drawn cells told from
  start to end) sit under `prefers-reduced-motion: no-preference`. Times come from `--c-loop-beat`, `--c-clock` and
  the `--c-d*` tokens.
- **Copy.** Headlines only, one line of lead; every claim is a thing the code does today, and no figure is invented.

## Owner rules

Every page keeps these rules. The UI gate (`scripts/check.sh ui`) and the contract tests check the ones that a
machine can check.

| # | Rule | What it means |
|---|---|---|
| R1 | No explanatory copy | A page title, card title or tab label stands alone. Text appears only where a person must decide or recover, and it is one line. A refusal reason is first the tooltip of the refused control. |
| R2 | Nothing packed at one side | In a row, header or card head, identity is at the start edge and status, count or actions are at the end edge. |
| R3 | A state shown once | One status mark per subject per view. The observed time shows only in the top bar. A desired release shows only while it differs from the active one. |
| R4 | Aligned row columns | Rows of one list share column tracks (one `table`, or a grid with `subgrid`). Labels once, in a header row. One end-edge action column, one button style. |
| R5 | Icons on the text centreline | An icon beside text sits in one `inline-flex` group with it, within 1px of the text's centre. |
| R6 | The breadcrumb is the title | One page header. Earlier segments are quiet links; the last segment is the `h1`. No other heading repeats a segment. |
| R7 | No theme control in the top bar | Theme is only in Settings › Appearance. |
| R8 | Full width used | Card grids add columns with width. No content column is capped, except text inputs and dialogs. |
| R9 | Motion with meaning | Only what the motion inventory lists moves. |
| R10 | No flash on a page switch | A page switch never shows an empty frame or a skeleton. A page, tab or list seen before in the session shows what it showed and reads again behind it. Notifications do not move during it. |
| R11 | Cards in one grid row have one height | Every card grid stretches its rows. Card content stays at the top. |
| R12 | AWS flavour without its brand | See the overview. |
| R13 | Light and dark | Every colour is a token in `styles/tokens.css`. |
| R14 | No empty space | Every page fills its height. Short key-value facts take width as full-width bands, each as tall as its content; only a block that can grow takes the free height. A phone stays stacked. |

Decisions on top of the rules: one Refresh per page, in the top bar; the iris palette is the default, a season may be
chosen in Settings (see Palettes), and a colour picked in Settings overrides the palette's accent.

## Colours

All tokens live in `skins/console/styles/tokens.css` with the `--c-` prefix, scoped to `html[data-skin="console"]`.
The dark block is `html[data-skin="console"][data-theme="dark"]`. Component sheets read only tokens; the
`console-css` test refuses a raw colour, time or easing outside `tokens.css`.

| Group | Tokens | Role |
|---|---|---|
| Ground | `--c-bg`, `--c-surface`, `--c-surface-2`, `--c-surface-3`, `--c-surface-pop` | Page, card, table header and hover, track and skeleton, dialog and menu |
| Lines | `--c-line`, `--c-line-2` | Hairlines, control borders |
| Ink | `--c-ink`, `--c-ink-2`, `--c-ink-3` | Text, labels, faint text (at least 4.5:1 on a surface) |
| Accent | `--c-accent`, `--c-accent-ink`, `--c-accent-soft`, `--c-accent-text`, `--c-accent-line` | Only these (ADR-0115): the primary button's fill, the brand tile, the focus ring, the current tab's ink, the selected row's start edge (`--c-sel-edge`, 3px), a focused text input, links and ghost buttons (`--c-accent-text`), the chosen segment, and data marks (chart line, `Meter` fill and sparkline). Badges, the rail's current item, pressed tiles, the pager, filters, the count tick and the row-arrival wash are neutral |
| Band | `--c-band`, `--c-band-2`, `--c-band-3`, `--c-band-ink`, `--c-band-ink-2`, `--c-band-focus` | The ink top bar and its controls |
| Status | `--c-ok`, `--c-warn`, `--c-err`, `--c-busy`, `--c-off`, each with `-bg` | Status text and tints |
| Flashbar | `--c-flash-busy`, `--c-flash-ok`, `--c-flash-err`, `--c-flash-ink` | Operation fills, the same in both themes |
| Game tints | `--c-tint-teal`, `--c-tint-amber`, `--c-tint-rose`, `--c-tint-neutral`, `--c-tint-ink` | Game identity tint, never a status; a game's manifest names its tint (ADR-0090). `tintClass` (`ui/GameGlyph.tsx`) hands it to what stands inside a box as `--c-tint` (`c-tinted`): a banner, a panel about a game, an empty list's mark, the page ground |
| Person colours | `--c-person-1` to `--c-person-6`, `--c-person-ink` | A person's own colour behind their initials (`Avatar`, picked from the name by `hueOf`): the same on every page and in both themes, each 4.5:1 under its ink, never a status and never a game. A request and a thing stay grey; a photo wears none. A player's name on a world's whitelist wears it too |
| Ground | `--c-ground`, `--c-ground-dot`, `--c-ground-step` | The page ground as one background: a dot each 16px, a shade off `--c-bg` in every palette, fixed to the screen so every box that wears it (the page area, a split pane, a moving tab panel, the boot screen, the front door) lines up. Cards stay plain, so the grid shows only between them, but for two windows on it: a `LifeLine`'s band, and the world hero, which carries the grid on in its game's tint. A game's page (its Home, Worlds, a world, Releases; `pageGame` in `Shell.tsx`) stands on that game's ground: down to `--c-ground-reach` the dots take the game's tint, strongest at the end corner and gone by the middle, each on a ground dot. The root Home, Access, Profile and Settings belong to no game and stay plain |

- **Accent.** The default accent is iris (`#5747E0`, dark `#8F84FF`). When a person picks a colour in Settings,
  `styles/accent.ts` derives each role with its contrast checked and marks the root `data-accent="chosen"`; the
  accent roles then follow the derived tokens. Reset returns to iris.
- **Status is never the accent.** The accent never means "ok". Status is always a drawn mark and a label, never
  colour alone. Each kind has its own shape (`ui/Status.tsx`, `styles/status.css`), in a 9px box (`--c-mark`, line
  `--c-mark-line` 1.5px, radius `--c-r-mark` 1px): ok a filled square, ready a hollow square, off a 9×2px bar
  (`--c-mark-bar`), progress a hollow square whose open side turns, pending a lower half filled, archived a hollow
  square with a diagonal, absent a dashed square, unknown a hollow diamond, warning a filled triangle, error a filled
  diamond, info a hollow square with a centre dot. A mark never moves its box, so marks in a column start on one edge.

### Palettes

A palette is a whole set of colour tokens, not one accent: one accent with character, and everything else neutral,
taken from that palette's own neutrals. Iris is the default and carries no attribute; a season is
`data-palette="<name>"` on the root, a block of tokens in `tokens.css` after the base, with its dark block written
`[data-palette="<name>"]:where([data-theme="dark"])` so it weighs no more than the chosen-accent rule, which comes
last: a colour picked in Settings overrides any palette's accent in both themes. The list lives once, in
`contract/access.ts` (`APPEARANCE_PALETTES`). A person chooses it in Settings › Appearance from tiles that draw the console in each palette (`Choice tiles`);
it is saved with the account (`AppearancePreference.palette`, a record without one reads as Iris), kept in the browser
and stamped by `index.html` before the first paint, and `?palette=` paints one visit in the demo. The browser and
Telegram chrome take the palette's `--c-band` and `--c-bg`.

| Palette | Accent light / dark | Neutrals | Note |
|---|---|---|---|
| Iris | `#5747E0` / `#8F84FF` | warm paper, graphite (B's values, ADR-0115) | the default |
| Autumn | `#A7191A` / `#E0484C` signal crimson | gunmetal, graphite, stone | from the Autumn vessel; the error turns burnt orange (`#B04A12` / `#F08A4B`) |
| Winter | `#0A6F86` / `#5EC4E0` glacier azure | frost grey, slate | |
| Spring | `#9A2F9E` / `#E08AE6` blossom orchid | blush, soft grey | not green, which reads as ok |
| Summer | `#6B7000` / `#C2D94A` sunlit chartreuse | sand, warm grey | not amber, which reads as warn |

Every palette keeps these rules, measured from the tokens by `test/palettes.test.ts`, in light and dark:

- text pairs (ink on ground, faint ink on surface, accent text, text on the accent, band ink, every status on a
  surface) at least 4.5:1; the accent as a line or mark on surface and ground at least 3:1;
- the accent at least 25° of OKLCH hue from ok, warn, err, busy and the teal, amber and rose game tints. A palette
  whose accent would sit nearer a status moves that status tone, as Autumn moves the error;
- a dark ground that is not near-black: `--c-bg` OKLCH lightness at least 0.21, `--c-surface` at least 0.25. Every
  palette keeps it, Iris included.

Autumn's crimson is the owner's colour and sits under 25° from the error (light) and the rose tint (both themes); the
test lists it as an allowance pending the owner's confirmation. Its status still has its icon and word.

## Typography

Three weights only, read from tokens: `--c-fw-body` 400 for text, `--c-fw-strong` 500 for emphasis and labels
(`strong` and `b` included), `--c-fw-title` 600 for titles. The `console-css` test refuses a raw weight, in
`font-weight` or in the `font` shorthand. A worded button, a tab and a chip draw no icon (ADR-0115). An option of a
`Choice` may carry an icon that shows the option. A tile of a `Choice tiles` carries none: its drawing is the picture.

IBM Plex Sans (400, 500, 600) for everything read and IBM Plex Mono (400, 500) for numbers, IDs, addresses,
releases and commands, at `.93em` of its context. Both are self-hosted from `@fontsource` with the Latin and Cyrillic
subsets (`src/styles/fonts.css`, loaded by the entry), so the console and the front door ask Google for no font.
Body is 14px/1.45 with tabular numbers. Numbers are read in Plex Mono: counts (`Tick`), the stat and tile values, the
tab count, a `Table` `num` cell; a relative time in words stays in Plex Sans.

| Token | Size | Use |
|---|---|---|
| `--c-fs-xs` | 11px | Uppercase labels (500, tracking `--c-track-label` .08em): card title, table and track header, fact label, group label |
| `--c-fs-s` | 12.5px | Secondary line, chip |
| `--c-fs-m` | 13.5px | Table cell, small button, menu item, status word |
| `--c-fs-body` | 14px | Body, field |
| `--c-fs-h2` | 11px / 500 uppercase | Card title, in `--c-ink-2`; its count in mono |
| `--c-fs-empty` | 16px | Empty state title |
| `--c-fs-dialog` | 18px / 600 | Dialog title |
| `--c-fs-crumb` | 18px / 400 | Earlier breadcrumb segments, the title's count |
| `--c-fs-h1` | 26px / 600 | Page title; 22px under 760px |
| `--c-fs-stat` | 30px / 400 mono | Hero and stat card value; 24px under 760px |

One drawn icon family (`src/icons.tsx`, ADR-0115): strokes on a 24px grid, 1.5 wide, square caps and mitre joins,
set once in `Icon`; a small filled part (the overflow's dots) is named `solid` in the data. The front door and the
terminal draw the same set; game glyphs come from the manifests. Icon sizes: 18 by default; 16 in dense rows and the address; 20 on the rail and the bottom bar; 28 in an empty state.

## Layout

| Token | Value | Use |
|---|---|---|
| `--c-pad` | `clamp(16px, 2vw, 32px)` | Page gutter |
| `--c-page-y` | 18px | The page's top and bottom inset; a phone adds the bottom bar's clearance |
| `--c-sec` | 40px, 24px under 760px | Section step: it separates panels (the page header, the hero, the tab row, the tab panel, one ruled panel from the next). The cells of one ruled panel part by a 1px rule (`--c-rule`) |
| `--c-gap` | 12px | Group step: the gap inside a group |
| `--c-grow-min` | 320px | The least height a page's `Grow` keeps when the blocks above it take the screen: enough for a stacked band's empty card and a preview's two slots |
| `--c-card-x` / `--c-card-y` | 16px / 14px (14px x under 760px) | Card body inset |
| `--c-card-head` | 36px | A card head over a 1px `--c-line` rule |
| `--c-bar` / `--c-rail` / `--c-bottom` | 52px / 76px / 60px | Top bar, rail, phone bottom bar |
| `--c-lcol` | `clamp(320px, 21vw, 400px)` | List column of a split page |
| `--c-row` / `--c-row-h` / `--c-gl-row` | 44px / 34px / 52px (compact 38 / 32 / 44) | Table row, table header, shared-track row |
| `--c-ctl` / `--c-ctl-sm` / `--c-field` | 34px / 30px / 38px | Button, small button, field |
| `--c-target` | 44px | Smallest touch target under 760px and on a coarse pointer |

Density (Comfortable or Compact) is set on `html[data-density]` from the table preferences menu. It changes only the
row tokens and the tile height.

### Grid

One `Grid` primitive: `repeat(auto-fit, minmax(min(100%, var(--c-min)), 1fr))`, `align-items: stretch` (R11).
Every kind is one ruled panel (ADR-0115): a 1px `--c-line` frame with the `--c-r` radius, its cells parted by 1px
lines and no shadow. A `Card` in a `Grid` is a cell (`c-card-cell`: no frame, no radius); a `Card` on its own is a
framed panel (`c-card-panel`). Focus inside a cell is drawn inset. Since a hole would show as a block of line colour,
every row reaches both edges, the last one included; the gate's `gridEdge` checks it from 760px. Kinds:
`detail` 360px, `stat` 200px, `name` 200px. Fixed grids keep the column counts the owner
accepted: `band` 1 column, `2fr 1fr` from 1200px, `3fr 1fr` from 2000px, a lone card taking the row (the game home
and the root Home are columns of bands); `metrics` 1, 2 from 900px, 4 from 1900px; `profile` 1, then `3fr 2fr` from
1600px. A grid is as tall as its rows. The tile row is one ruled strip of the same kind. The world hero has a 3px top
rule in its game's tint (`--c-tint-rule`), and the current game in the top-bar switcher a 2px line
(`--c-tint-line`); the tint is never a status.

The world hero is the world's banner (`tabs/Hero.tsx`) and always stands, for a world that is off too: a wash of the
game's tint that rises towards the end edge with the page's dot grid carried through it in that tint, the game's own mark large and faint there (decoration, `data-layer="glyph"`; it drifts while the world lives, A36),
the world's day counted from the start of its current wipe ("Wipe #2, day" over the figure), and the address or the
words that stand for it. A live session adds the uptime and the players between the two. The rule is a faint track
while the world is off and full while it runs. The banner steps by its own width (container query): four cells from
880px, the address on a row of its own under that, the day on a row of its own under 480px. A world that is off has
no Session card: the banner and the header pill say it. The world list says the same day in its Wipe column
(`WipeDay`: "#2 · day 96").

### Page

One layout gives every console page its height (R14), `Page` and `Grow` (`ui/Page.tsx`), and one sheet holds every
fill rule (`styles/page.css`; `test/console-css.test.ts` refuses one anywhere else). The frame under the top bar is
at least the screen high; the main area, a split page and its pane hand that height to the page. A `Page` is its
`PageHeader` as the first child, then a column of blocks parted by `--c-sec`; layers (dialogs, side panels) go outside
it. Exactly one block is wrapped in `Grow`: it takes the height that is left, keeps at least `--c-grow-min`, and its
card bodies scroll inside it. A `Grow` holds only blocks that can grow: a still list (Needs attention, Release
builds, People, a game's presets) is a full-width band at its content above it.
A preview list tells its `Grow` how tall it may be: `TrackList` writes `--c-grow-cap` (its card with every row, or
the cap's slots), and from 1200px a `Grow` of one band of previews stops there, so a capped preview never stretches
its rows. A world's tab panel carries the
column on, and each tab holds its own `Grow`. A `Grow` that holds only empty states is as tall as its marks at least,
so an empty list never cuts its mark and never makes the page scroll. A page where nothing can grow says so with `Grow still` on its last block:
that block is as tall as its content and the page ends under it; no card stretches past its facts (the gate fails a
still card with more than one empty row). Every other block is as tall as its content; short facts
are full-width bands. A phone stays stacked: the `Grow` still reaches the bottom, but grows with its content and the
page scrolls. The gate's `pageLayout` checks one page with one `Grow` on every route and state, `pageFill` that the
page reaches its bottom from 760px, `tallCell` that no other card stands taller than its content, and `listGap`
that no complete list or table in a `Grow` stands taller than its rows beside another cell.

### Breakpoints

| Step | What changes |
|---|---|
| 760px | Phone below: bottom bar instead of the rail, back button instead of the trail, dialogs dock to the bottom, 44px targets; the top bar leaves out the Demo chip |
| 1024px | Split pages show their list column; the scope switcher becomes a segmented group |
| 1200px | The worlds quick look sits beside the table instead of as a sheet |
| 1280px | The breadcrumb shows the game segment |
| 1400px | The search field shows in place of its icon |
| 1600px | The top bar shows the "Refreshed" text beside its Refresh button |
| 2000px | The game home grid takes 4 columns |

Three primitives step by their own width, not the window's, because a split page gives them much less than the window
(container queries):

- **Table**: `optional` columns drop under 1040px of table width, `wide` columns under 960px, and under 760px each row
  becomes a record whose cells carry their header as a label. The roles `matrix` stays a table and stands its role
  names on end under 600px. A column blank in every row (`blank`) is not drawn.
- **TrackList**: `optional` tracks drop under 1024px of window and under 400px of the list's own width (a card in a
  row of three). An end cell's controls wrap before the row's title is cut; a title with an `icon` keeps it whole and
  cuts only its words.
- **PageHeader**: under 760px of header width the trail becomes the back button. The title truncates at any width, down
  to its ellipsis, so it never runs under the status beside it; the header keeps one line with its actions at the end
  edge. On a phone the actions take a row of their own.
- **Words**: every label, hint and message comes from the catalogue (`src/i18n/`, ADR-0098). Russian words run about
  a third longer than English: a track or a one-line row gives way with an ellipsis, never by overlapping.

## Elevation and shape

Level 0 is the page (`--c-bg`). Level 1 is a ruled panel, a card on its own, the rail and the list column (`--c-surface`, a 1px `--c-line` frame and no shadow: `--c-shadow` is `none`). Level 3
is a menu, dialog, palette, flashbar, toast and tooltip (`--c-surface-pop` or `--c-tip`, `--c-shadow-pop`); in dark it
is one surface step lighter with a `--c-line-2` border. Menus, dialogs, tooltips and toasts open in the top layer
(`components/ui/layer.ts`), so a moving page cannot carry them and no dialog can cover them.

Radii are one square family (ADR-0115): `--c-r` 2px for cards, panels, flashbar and toast; `--c-r-ctl` 3px for
buttons, fields, tiles, segmented controls and the avatar; `--c-r-sm` 2px for chips, badges, menu items and
tooltips; `--c-r-dlg` 4px for dialogs and the bottom sheet; `--c-r-mark` 1px for status marks. There is no pill
radius; the `console-css` test refuses `999px`, `50%` and a raw length in a radius.

## Motion

Tokens: `--c-d1` 140ms (hover, press, colour), `--c-d2` 240ms (small surfaces), `--c-d3` 420ms (panels, page moves),
`--c-d4` 900ms (drawing), `--c-ease` (`cubic-bezier(.2, .8, .2, 1)`; nothing overshoots), `--c-travel` 24px (how far a page sheet travels), and the named loops and dwells (`--c-d-tick`,
`--c-loop-bar`, `--c-loop-spin`, `--c-loop-shimmer`, `--c-loop-beat`, `--c-shake`, `--c-dwell-copy`, `--c-dwell-toast`). Timers in
TypeScript read `ui/motion.ts`, which the `console-css` test holds equal to the tokens.

An element moves only when the movement tells a person something: a state changed, a thing arrived, or where a thing
came from. Under `prefers-reduced-motion: reduce` every transition is instant and only colour and text change.

| # | Element | Trigger | Motion |
|---|---|---|---|
| A1 | Page switch | Navigation to another page | One mechanism for every view change (A1–A3): `runTransition(kind, direction)` in `ui/transition.ts`, one fade-through in `base.css`. The old view leaves in `--c-out` (100ms) with a quarter-travel shift; the new one starts after `--c-handover` (20ms) and comes in by `--c-travel` (24px) from the side the move points to. They barely overlap, so text never shows twice, and the content never drops below about 78% of its strength mid-switch (measured per frame). Browsers without view transitions fade the panel in from 0.75. Direction follows the hierarchy (`data-direction`): deeper (a list to an item, Home to a world) forward from the end edge; up or earlier on the rail back from the start edge; the same place in another game only fades. Order between two pages of one depth follows the rail: Home, Worlds, Releases, Access, Profile. The area is clipped to itself. Back and Forward in the browser do not animate |
| A1n | Navigation through a page change | Page change | The top bar, the rail and the bottom bar hold still: each is its own transition layer above the page area (`c-topbar`, `c-bottom`), so the page sheet never covers them; the nav glyphs do not move or fade; only the current item's pill slides from the old item to the new one, under the glyphs (layer order set by z-index on the groups) |
| A1h | Page header | A page or pane switch (not a tab switch) | The header is its own transition group: it does not travel with the sheet, holds still and cross-fades in `--c-d2`; words both pages share stay steady, only the words that change dissolve. It is 44px on every page from 760px; under it the title row is 44px and the actions, when a page has any, are one 44px row |
| A2 | Pane switch | Navigation inside a split page | As A1 on the pane only, by `--c-travel-pane` (12px); another world only fades; the list column does not move |
| A3 | Tab switch | Tab activation | As A1 on the tab panel only, by `--c-travel-pane`, in the tab bar's order; the header, the world strip and the tab bar keep still; the group eases the height; the tab ink slides on `--c-ease`, with no overshoot; a switch never shortens the page under the reader (the panel keeps the height the scroll needs), and the tab strip glides only as far as a tab out of view needs, plus the end fade's width so the next tab shows |
| A3h | Panel height | A tab's content changes size: data arrives, another tab or world replaces it | The panel box eases from the old height to the new one in `--c-d3` (`Settle`); it clips only while it moves |
| A4 | Card entrance | First view of a page in the session, without a view change | All cards rise 12px together; no stagger. It runs once: never inside a page slide, and not again on a tab switch or another world of the same page |
| A5 | Chart draw-in | First view of Metrics; a range change | Reveal from the left |
| A6 | Strip and worlds-by-state bar | First view; a count change | Reveal; segments move |
| A7 | Status change | A world's status value changed | The mark scales in from 0 to 1 in `--c-d2` on `--c-ease`, then one ring in `--c-d4`; no overshoot, no fade |
| A8 | Number tick | A count changed; a value in words changed (`Changed`: a preset's latest release, a world's release) | Counts to the new value with a small lift; words take only the lift |
| A9 | Row arrival | A new row key while the page is open | Fades in on a neutral `--c-surface-2` wash that clears |
| A10–A12 | Flashbar, busy bar, spinner | An operation starts, changes or ends | Item springs in and collapses out in `--c-d2` from the height it held (`useLeaving`, also for toasts), so the stack closes up rather than jumping; indeterminate bar; spinner |
| A13–A17 | Quick look, dialog, menu and palette, toast, tooltip | Open | Slide or fade at their anchor. Each surface enters from where it stands: a centred dialog rises a little, a phone sheet from the bottom edge, a side panel from the end edge; the palette comes down from the top bar, where its field stands. A toast draws its dwell as a line that runs out under its words; a pointer over the toast holds both, and the dwell starts again when it leaves. An outcome's mark in the flashbar scales in after its item, as a status mark does (A7) |
| A18–A21 | Hover and press, toggle, refused-action shake, copy check | Pointer, change, refusal, copy, a refresh the person asked for that landed | Colour, a small press, a two-pass shake, a check icon (on Refresh too, for `--c-dwell-copy`; a read nobody asked for shows none) |
| A22 | Heartbeat | A world's session card while the world runs (`Card live="beat"`) | The rule under the card's head beats in the ok tone, lub then dub then rest, every `--c-loop-beat`; it stops when the world stops |
| A23 | Frame count | The rail's request count or the bell's unread count changed while the frame is open | The `Badge` scales in again in `--c-d2`; a count that reached zero shrinks away. When the bell's count rises the bell swings once in `--c-d4` from the point it hangs on |
| A24 | Rail keys | G pressed outside a field | Each rail item shows the letter that goes to it as a key cap on its glyph, until the next key or the end of `--c-leader` |
| A25 | Boot hand-over | The first step of the way in; the first frame after it | On the first step the boot card fades in and the mark's top face settles on its base, once. The steps are one line of segments: a done step filled, the one in work the travelling bar (A11). The frame fades in once in `--c-d2` |
| A26 | Segment thumb | Another segment of a `Segmented` chosen | The chosen segment's fill is one thumb that glides to the new segment in `--c-d2`; the first placement and a resize do not glide |
| A27 | Repaint | A theme or palette chosen in Settings › Appearance that changes the paint | The whole screen cross-fades as one picture in `--c-d2`; nothing moves. A choice that leaves the paint as it is only saves |
| A28 | Row progress | A running operation names the row's world (`RowProgress`, drawn by `Table`, `TrackList` and `ListItemWorld` from `progress`) | A 2px rule in the busy tone along the row's bottom edge fills towards the expected time, as the hero's rule does, and a stop drains it; it goes when the operation ends |
| A29 | Row rest | A row's state changed and the row no longer moves: a start ended in Online, a stop in Ready (`useRested`) | The row holds a neutral `--c-surface-3` wash that clears in `--c-d4`; it does not travel, as the row was there |
| A30 | Session moments | A start was asked while the world's page is open; the start ended and the world runs | Each once: the session's cells rise into the banner as a card does (A4); when the start lands, one light runs along the full rule in `--c-d4`, the uptime rises into the step's place and the address holds the A25 wash |
| A31 | Tile lift | A pointer over a tile of a `Choice tiles` | The card in the tile's drawing rises 2px in `--c-d2`; the chosen tile's check scales in (A7) |
| A32 | Empty frame | An empty region is shown (`Empty`, plain tone) | The four corner marks around its icon breathe out and back in `--c-loop-breath` each way, by a few percent; nothing else moves. Still with ambient motion off, on a failure and on a skeleton |
| A33 | Dashboard card | A person moves, resizes, hides or shows a card | The card in the hand floats under the pointer above the grid, shrunk in `--c-d2` around the point it is held by to at most 30% of the grid's width and 30% of the window's height, with a dashed slot at full size where it will land; every other card glides in `--c-d2` to the place the drop would give it, and on the drop the card glides into the slot and grows back. A line moved down at the page's foot has two rows of room under it, so the page scrolls on. A line that sizes two neighbours shows its stroke in `--c-d1` under the pointer and both cards follow it. Nothing fades or flashes |
| A34 | Game ground | A game's page follows a page of no game, or the first page is a game's | The tint in the ground's dots fades in once in `--c-d4`; from game to game it only changes colour with the page switch. Nothing moves |
| A35 | Banner rule | The first world of a game starts, or its last one stops, while the game's Home is open | The banner's rule goes from a faint track to full, or back, in `--c-d3`; nothing else on the banner moves |
| A36 | Hero mark | A world's banner while the world lives (`c-hero-live`) | The game's mark drifts up 5px and back in `--c-loop-breath` each way; it is the banner's one ambient sign. A world that is off holds it still, and so does Ambient motion off |
| A37 | Life line | First view of a world's `LifeLine` in the session | The line reveals from its first day in `--c-d4` and its stems grow up from their bars in `--c-d3`, once for a world; a tab switch or a later visit draws it standing. A chosen wipe (the Backups filter) quiets the others in `--c-d2` |

Never animated: the top bar, rail and bottom bar as surfaces (only A21, A23 and A24 act on a control of theirs); the flashbar and toasts during a page switch (they float above the
transition); content re-rendered by polling or refresh (only A7–A9 react to a real change); unchanged numbers; table
rows on sort or filter; focus rings; skeletons on a page switch; any attention pulse on an idle element; more than one ambient sign in one card; the hero's game-tinted rule, which holds still from the first step of a start to the end of a stop (the status shows the work), but for the one light of A30 when a start lands. Under reduced motion, or with Ambient
motion off in Settings (`data-ambient="off"`, kept with the account's appearance), a live card's rule holds still in its
tone. Skeleton bars
pulse together, in phase, never as a sweep per bar. A hover state applies only where a pointer can hover
(`@media (hover: hover)`), so a tap leaves nothing grey behind; keyboard focus keeps its look everywhere.

## Frame

- **Top bar** (ink band): brand, the game as a segmented switcher with its own status, search (`/` or Ctrl K), the
  Refreshed time with the one Refresh button, the Owner's Assistant (a wide side panel over any page,
  [ADR-0096](../docs/adr/0096-the-assistant-reads-as-the-owner-and-proposes-writes.md)), the notification bell with its
  unread count (a side panel over any page, [ADR-0113](../docs/adr/0113-notifications-are-modules-topics-sources-and-channels.md)),
  the Demo chip and the account avatar. No theme control.
- **Rail** (760px and up): Home, Worlds, Releases, a divider, Access with its request badge, Profile, and the
  Settings gear at the rail's foot (ADR-0127). On a phone the same items are a bottom bar.
- **Page header**: the breadcrumb is the title; status after it; actions at the end edge of the same row. The game's
  segment is the game's mark and its name (`GameName`), as in the top bar.
- **Flashbar**: operations and outcomes, fixed at the end edge; it never pushes the page.
- **Toast**: refusal reasons and short outcomes, bottom centre.

## Primitives

One file per primitive in `skins/console/ui/`, styles in `skins/console/styles/<primitive>.css`, classes
`c-<primitive>[-part]`. Every control that runs an `Action` renders `data-action`, `aria-disabled` while refused (it
stays focusable and shows the hint) and `aria-busy` while busy. Contract tests: `test/console-ui.test.ts`,
`test/console-markers.test.ts`, `test/console-contract.test.ts`.

| Primitive | Use |
|---|---|
| `ActionButton`, `IconButton` | One Action. Variants `primary` (one per page), `default`, `danger` (confirmation footer only), `ghost` (card-head links); sizes `md` 40px and `sm` 34px, 44px under 760px |
| `Overflow`, `Menu`, `MenuButton` | The row and page "more" menu. Always a menu, so a column has one control; danger items in a last group under a rule. A group with `checked` is one choice of radio items (`TablePreferences`). A pointer or touch open focuses the menu itself; a keyboard open focuses the chosen or first enabled item |
| `Page`, `Grow` | The page column and its one block that takes the free height (see Page) |
| `Card`, `Grid`, `SplitPage`, `ListColumn` | Surfaces and layout |
| `Banner` | A game's banner, the first band of the game's Home: a 3px top rule in the game's tint (a faint track while no world of the game runs, full while one does), a wash of the tint that rises towards the end edge, and the game's own mark there, large and faint (decoration, `data-layer="glyph"`). Its figures stand in one row of equal cells, each a label over one large value, as the world's banner reads: the game's worlds, then one cell for each state with its key, and a cell that leads somewhere opens from anywhere in it. A foot runs under the cells: the worlds-by-state bar. It steps by its own width: under 880px the content runs over the mark, under 560px the cells stand two to a row. The tint is identity; each state keeps its mark and word |
| `Dashboard` (`useDashboard`) | A page of cards a person arranges (ADR-0128, a prototype): from 1200px a 12-column grid of 80px rows, one line step apart. The cards are a tiling (`core/home-tiles.ts`): bands, columns across a band, cards stacked in a column, so there is no hole and no overlap, and what is kept is what is drawn. A card moves by a drag from its handle: dropped on the side of a card it shares that card's column width, over or under it that card's rows, at a band's top or foot it is a band of its own; `place()` answers the preview and the drop alike. A card is sized by the line it shares with its neighbour (`c-dash-line`): the line after its column, the line under it, or its band's foot; a line stops at a card's least size. The handle shows on hover and on focus in the card, a line under the pointer; the handle moves its card with the arrow keys (Shift sizes it) and Escape puts a card in the hand back. One line step (`--c-dash-line`, 40px) sets every card head, list header and list row, so row lines meet across cards (the gate's `rowLines`). The page header gets one menu: show and hide cards, Reset, Export, Import. The layout is kept in the browser for each identity (version 2; version 1 is read once). Under 1200px the cards stack and nothing moves |
| `PageHeader`, `Tabs` | Page structure. A tab strip that fits only without its icons drops them (`data-compact`); one that overflows anyway keeps them and scrolls |
| `Table`, `TrackList`, `DetailList` | Rows on shared tracks; key-value sections in equal columns. `TrackList preview` is a list in a cell that shows part of a longer list (Notifications, Running now, Online now, Hosts): always limited, to 6 slots and, in a `Grow`, to the whole rows its cell holds (the tallest row sets the slot); when rows are left out, the last slot is an "N more" row on the row's tracks that opens the full list (the inbox panel, Access, Worlds) from across the row. No row is cut and none scrolls; the gate's `cutRow` and `previewMore` check it. `TrackList preview={{ whole: true }}` is only for an illustration's list (the front door's example): the whole rows its box holds, with no cap and no more-row, as its left-out rows are no data a person needs. With `fold` it is also a list whose rows add up (spend by service): the left-out rows become one row of the list's own tracks in the last slot, so the total holds; in a `Grid fit` band (from 1200px) its cell takes the height its sibling cell sets and shows the whole rows that fit, stacked it stops at the cap. `DetailList columns="figures"` is four facts in one row (the last wider), two by two on a phone. A full list on its own page scrolls inside its `Grow` |
| `Status`, `Indicator`, `Chip`, `Tile`, `Tick`, `Changed`, `Badge` | State: icon and label; icon with the label in the tooltip (`inControl` inside a button: no tab stop of its own); facts; status count tiles; ticking counts; a value in words that lifts when it changes; the count on a frame glyph (the rail's requests, the bell's unread), shown only above zero |
| `RowProgress` | A row's running operation as a rule along the row's bottom edge (A28). A list never builds its own: `Table`, `TrackList` and `ListItemWorld` take `progress` and draw it. The row's status says the work in words, so the rule is hidden from assistive technology |
| `ReleaseLine` | Releases by name on one line, oldest first and the latest last, joined by a rule, with one accent tick after a release for each world that stands on it (`core/release-line.ts`). A release that holds a world reads strong, the latest in ink, the rest faint; releases left out are a count (`+2`). At most four names and 24 letters. Its words are the tooltip and the accessible name ("3 releases · 1.2: Survival, Creative", "1 release behind 1.3"). Releases draws a preset's line (which worlds are behind its latest release) and each world's line from the release it runs to the latest; no second column says the latest release |
| `Meter` | A share of a whole and its value, a host's CPU or memory: a bar, or with `trend` a 6-hour sparkline on a baseline drawn at once (empty when the host reported nothing, so a column keeps one variant). One mono value at a fixed width, the warn tone and mark from 85%, the 6-hour peak in the tooltip |
| `LifeLine` | A world's life on one line that ends today (`core/life-line.ts`): each wipe a bar as long as its days in the game's tint, the current wipe full and a closed one faint, a notch where a month turns, and on the bar a stem for each backup taken in that wipe, as tall as the backup is large. A wipe's number and days stand over its bar ("#2 day 123", as the banner counts it); the first day and Today under the line, where an ink rule ends it. At most `LIFE_SPANS` wipes (older ones are a count, `+2`) and `LIFE_MARKS` stems a wipe. It is a picture on a band of the page's ground, never a control: its words are its accessible name, a bar and a stem say theirs in a tooltip. `chosen` keeps one wipe strong (the Backups filter). A world's Wipes and Backups cards draw it over their table and Details over the latest backup's facts; a world with no wipe draws none |
| `DayStrip` | Days on one baseline, today last (`aria-current="date"`): a bar for each thing that happened in its owner's tint, a warning or error as its state's mark and a line in its tone, at most `DAY_CAP` bars and one count above them. One height loading, empty and full; the day's name once under it, the full date and count as spoken text. The root Home's Last 7 days draws the inbox with it (`core/week.ts`) |
| `GameName`, `WorldName` | A game's mark and name on one line (a game's row, the top bar). In a list across games a world, or another record of one game, is `WorldName`: the game's mark before its name, the game's name only in the mark's tooltip and spoken text, and no Game column (owner rule). The row is one line high: nothing under the name (no hosting, game or time line; the hosting kind lives on the world's page and in the world list), and a long name is cut with an ellipsis, its full text the tooltip; the gate's `worldLine` checks it. It is the row's one leading mark; a row about no game takes its own icon in the same box (the shared host, the access requests, a notification's topic), and the row's state is said in words, by tone (`wordTone`), never by a second mark |
| `Settings`, `Setting` | Settings, one row a setting on shared tracks: its name at the start, its control (a `Choice`, a `Toggle` for an on-or-off, a field) at the end edge, ruled edge to edge; a phone stacks each row. A `wide` setting stands its name over a control that takes the row (a `Choice tiles`); `Settings fill` in a `Grow whole` shares the page's free height among its rows, and a short screen scrolls the page, never the card. Appearance is two bands: Theme and Palette as tiles that take the free height, then Accent, Ambient motion and Language as rows. `Choice tiles` is for a choice of how the console looks: every option stands open as a small drawing of the console in that option's paint (`--c-preview-*`, tokens.css), System as light and dark side by side; it is a radio group with one tab stop. Features is one list that takes the page's height: a feature, who switched it last, its switch; the header counts the features and says how many are off, and the log of changes opens from the header as a `SidePanel`. A refused `Choice` option is focusable, faint and dashed, and says why in its tooltip. A form that makes or changes a preset or a world (Create preset, Create world, Hosting & connection, Game settings) is a `SidePanel` of `Field`s, each label above its control (owner decision, 2026-12-15); a `Choice` in a `Field` takes `group`, so its caption is not a `<label>`. A form (`form`) shows Cancel only while it has something to discard, and its Save is refused, saying why, while nothing has changed |
| `Decision` | A request row's Approve and Dismiss: two named icon buttons of one style in the row's action column. A page header keeps its worded buttons |
| `Notice`, `Empty`, `Skeleton`, `ProgressBar` | One-line notices; empty and error states; loading at the final geometry (`Skeleton fill` takes a side panel column's free height; `SkeletonGroup flow` lays its placeholders in the parent's own layout); indeterminate work. A loading list draws the rows the snapshot counts (`expected`, or `least` as a floor), else the rows it showed last time in the tab, so a block stands at its content's height; the gate's `skeletonShift` checks it . `Empty` draws a frame of four corner marks around its icon in CSS alone (A32); with `game` (a game that has no worlds) the frame holds the game's own mark in its tint, and a failure keeps its own icon |
| `Settle` | Wraps the tab panel so its height glides when the content changes size (A3h) |
| Tooltip (`TipLayer`, `noteTip`, `valueTip`) | One rule set, kept by `components/ui/Tooltip.tsx` and `test/floating-layers.test.ts`. **What gets a tip:** an icon-only control (its name), a control with more to say (what it does), a refused control (why; first, before anything else), a mark that stands for a word (`Indicator`, a game's mark), a term or value with a definition (`noteTip`), a value shown short (`valueTip`: a time, a hash) and a value its box cuts (`data-cut`, shown only while cut). Nothing else: a tip never repeats words the page already shows whole. **What it says:** a name is a label without a full stop; a definition or a reason is one sentence with one. **Who can reach it:** a control is its own tab stop; a `noteTip` anchor is a tab stop unless a control holds it; a `valueTip` or `data-cut` anchor is not, so a table of times adds no stops. On a touch screen a tap toggles the tip of anything that is no control (the layer reads this from the element, no anchor declares it); a tap on a control does what the control does, and a refused control says its reason in a toast. **Where:** above the anchor, centred; below in the top bar and the page header; beside an item of a menu or a list. It flips when its side has no room and takes the place that covers least. **How fast:** a pointer waits 350ms (`TIP_REST_MS`) for the first tip; while one shows and for 400ms after, the next opens at once; keyboard focus and a tap never wait; it hides at once on leave, press, scroll and Escape. A control whose press changes its tip (Copy to Copied) shows the new words in place. A tip that is only its anchor's name is not also its description, so a screen reader says it once. A screen writes `data-tip` only on a control; everything else takes its anchor from `noteTip` or `valueTip` |
| `Dialog`, `SidePanel`, `Palette`, `Flashbar`, `Toast`, `Tooltip` | Layers. A press on the dim area closes every dialog, side panel and the palette, a confirmation included, as Cancel does; a surface with unsaved input asks first. A `SidePanel` about one game's world or preset takes `game` (Create world, Create preset, Hosting and connection, Game settings, Invite players): a 3px top rule in the game's tint, the game's mark before the title with the game's name as its tooltip and spoken text, and the mark again, large and faint, at the foot of the body in the room a short form leaves (decoration; a long form scrolls over it) |
| `Field`, `TextInput`, `NumberInput`, `ColourInput`, `Select`, `Toggle`, `Checkbox`, `Segmented`, `FilterBar`, `SearchField`, `Pager`, `Preferences` | Input. `SearchField` is the search glyph and a text input in the filter field's box (the list column's filter) |
| `FieldAction`, `FieldActionEnd` | A field and the buttons beside it in one row (owner rule): every button takes the field's height and sits on the field box's line, never under it from 760px. Every input, select or colour well with a button beside it is a `FieldAction` row (invite, invitation link, console line, whitelist, every `FilterBar`, the list column's filter, the Access role select with its verbs, the Profile accent); the gate's `fieldAction` checks any button beside a field on the DOM, on every route, state and open surface |
| `Address`, `Copy`, `Person`, `Avatar`, `GameGlyph`, `Ago`, `SourceRef` | Facts with a fixed form. `Copy` is one text line tall; its touch target is drawn around it. `SourceRef` is a preset's repository and commit |
| `StatCard`, `TimeSeriesChart`, `Terminal` | Metrics and the world console. A chart may carry a second line (`compare`, last month's running total) and a level (`limit`, the budget): quiet strokes beside the one accent line, each named by a key in the chart's foot. The root Home's This month band (`Spend.tsx`) is one still band of two cells (`Grid fit`), the figures with that chart and the services by spend, whose list folds what does not fit into Other services |

A primitive that promises a layout emits its marker (`data-layout`, `data-rail`, `data-col`, `data-status`,
`data-scope`, `data-layer`); the UI gate reads them (`web/tools/ui-audit/README.md`).

## States

- **Boot**: a centred card with the mark, one title and the way in as steps on one line (the session, then the first
  read): a done step is filled, the one in work is the indeterminate bar.
- **Loading**: the region's skeleton at its final geometry; the header, tabs and card heads draw at once. A skeleton is
  built from the shell of the thing it stands for, never from a fixed height: `Table` and `TrackList` take `loading`
  and draw placeholder rows with the loaded row's cells, classes, labels and tracks; `Card loading`, `StatSkeleton`,
  `ChartSkeleton` and `ListItemWorldSkeleton` keep a card, a stat, a chart and a world row at their size; a `Skeleton
  text` is exactly one line of its container. A `TrackList` cell's placeholder is what the cell holds: a stack's
  second line in the secondary line's type, a small control only where the track says it holds one (`control`), one
  line of words in any other end cell, an avatar's square where a picture stands (`AvatarSkeleton`). A list draws as
  many placeholder rows as it knows, else as many as it showed last time in the session, else three, so another
  world's backups are as tall loading as loaded; a list that shows nothing when empty (`empty={null}`) loads as
  nothing once it was empty. A table also takes back the column widths it had at the same width last time, so its
  columns do not move. A window holds the same rule as a page: the UI gate opens every state's window with its
  answers slowed and fails a block that moves when they arrive.
- **Empty**: one icon, one title, at most one Action.
- **Error**: the empty state's error variant with the reason as one line and Retry. A refused role (403) shows a lock
  and no Retry. An API that did not answer (network, 501, 503) reads "Unavailable" and keeps Retry. Both skins word
  a failed load through `core/failure.ts`: the console's `LoadError`, the terminal's `LoadError` (a `Notice`).

## Skins

A skin is a set of views over the same models; it may not change what a page offers, only how it is drawn
([ADR-0059](../docs/adr/0059-separate-the-console-into-bones-and-skins.md)). Two skins exist: `console`, the default,
described above, and `terminal`. `ENABLED_SKIN_IDS` in `skins/skin.ts` says which are switched on
([ADR-0106](../docs/adr/0106-a-skin-can-be-switched-off.md)); only the console is on now. A person picks a skin that is
on in Settings › Appearance › Look, or tries one with `?skin=`; with one skin on there is no Look to pick. A stored or
asked-for skin that is off falls back to the console. At run time the feature flags may narrow this list further
([ADR-0107](../docs/adr/0107-feature-flags-in-parameter-store.md)): the session's `skins`, which must include the console.

`index.html` stamps `html[data-skin]` from `spawnpoint.skin` (or `?skin=`, else `console`), if that skin is on, before the first paint and
asks for the skin's fonts. `main.tsx` paints the remembered accent and theme before the first render, and `App`
confirms or removes the stamp for the surface it shows (`wearOnDocument`): the front door never wears a skin.

### Terminal

The terminal skin is switched off (ADR-0106). These rules apply only while it is on; its code must still typecheck
and build, but no test or gate checks it.

`skins/terminal` draws the console as one monospace screen: a top row, a menu row, then the grid, every row the full
width on a phone as on a 4K monitor. Every view is the face's own, built from its own vocabulary in `ui.tsx` (panel,
verb, mark and state, table, pager, tabs, field, toggle, details, overflow, modal, drawer) and styled only by `terminal.css`
in its own `t-*` classes; the console face's primitives and sheets play no part in it. The rules apply while the
document carries `html[data-skin="terminal"]`, which `index.html` stamps before the first paint and `App` keeps true.

- **One face.** B612 Mono for everything. `index.html` asks for it before the first paint, and the shell makes sure it has loaded. Two weights, 400 and 700, and
  inversion carry emphasis; whatever the console sets to medium is bold here. Lines sit on the 4px grid: 16px under
  12px type (labels, column headings, small print), 20px under 13px and 14px (everything read), 24px under the 18px
  page title, 28px under the 22px host headline. A panel's name sits in its top rule as a tracked uppercase label.
- **No radius, no shadow.** Every corner is square and every surface is flat. Boxes are drawn with `--rule`, one step
  darker than the hairline, so they read as box-drawing lines rather than card borders. Menus are boxed the same way.
  A question and a form open in the same box in the middle of the screen. Over the scrim a name on the rule would
  show its ground above the box, so a box in the top layer keeps its title on its first line, with the close key at
  that line's end for a form; its foot holds the primary verb, then Cancel (Close, for a reading). Nothing docks to
  an edge of the screen.
- **A mark and a word.** Status is a bracketed mark in front of its label, never colour alone: `[*]` ok, `[>]` ready,
  `[-]` off, `[.]` pending, `[?]` unknown, `[!]` error and warning, `[i]` info, `[x]` archived, `[+]` absent. Progress
  is the one mark that moves: `[~]` spinning through `|`, `/`, `-` and `\`, held on the tilde under reduced motion.
  Notices carry the same marks in front of their titles. Dense rows use `Indicator`: the same visible mark with the
  word in its tooltip and accessible label. A plain fact that is no state, such as a mod's source, is an `Indicator` with its own `glyph` (`[C]`, `[M]`, `[G]`) and no tone. `State` is reserved for places with room for both mark and word.
- **Bracketed controls.** A button is its label between `[` and `]`, and nothing is filled: the primary verb keeps
  the accent in its word and its brackets where a secondary verb's brackets are dim, the danger verb says so in red,
  and hover is an underline. A verb carries no icon, whatever the model suggests; the only keys that hold a glyph are
  the ones whose word is their label (copy, the overflow, close, the theme), and the spinning mark stands in front of
  the word while a key is busy. Two heights and no other: 36px, and 32px for a key inside a table or beside a state;
  44 and 40 under a finger. A key beside a field is centred on it, never stretched to it. The primary tone marks the
  one verb a screen exists for; the same verb reached from elsewhere is plain. One of several is a radio drawn in
  glyphs, `(o)` for the chosen and `( )` for the rest, in the theme and look pickers, the metrics window and the
  backup filter alike; a radio with small print under it (the invitation audience) is the same mark and word with
  the print beneath, rows parted by a hairline, never a card; a switch is `[x]` or `[ ]`. Tabs are cells on a rule;
  the selected one is inverted, as the menu row's current page is.
- **From the left.** Nothing floats to the far edge of a line. A page head is two lines, what the page is and then
  what can be done to it, the verb that matters first. The verb that matters comes first wherever verbs stand in a
  row: a page head, a panel's rule, a table row, a dialog's foot (`[Stop session] [Cancel]`), the end of a form;
  Cancel is last, and in a question focus rests on it. A named panel's verbs sit in its top rule at the right, as its
  name sits at the left, and step down to a line under the name where the two would meet (under 700px); the rule
  holds keys and nothing else, and a state, a note or a row of choices that belongs to the whole box is the first
  line inside it. A verb row starts at the left wherever it is, in a box's foot, under a form, in a record. The
  right edge is kept by these and only these: a table's verb column, a list row's state and verbs, the retry in a
  notice, the frame's own bar and the menu row's note, the number in a chart's caption, and a dialog's close key at
  the end of its title line. The overflow list hangs from its key's left edge when the key stands in the left half
  of the screen, from its right edge otherwise. A details list gives its labels a column as wide as the longest of
  them and no wider, so a value starts right after its name, and puts the label above the value where the box is
  narrower than 480px. A value and its copy key are one unit that never breaks across lines, in a details list or a
  table cell. Every row of a table is as tall as a small key with its padding, whether or not it holds one. On a
  phone a table is a stack of records, each cell one line with its label as a dim word before the value and the
  verbs on the last line.
- **One primitive, one intent.** `Person` owns avatar/name/detail rows across access requests, identities and people
  pickers. `Address` owns the network glyph, mono address and copy key on one centreline. `Table decision` owns the
  person/control/action composition for both access tables, including its compact grid. `Key`, `IconKey`, `Verb`,
  `Overflow`, `State` and `Indicator` are the only bracketed controls and status treatments; screens do not rebuild
  their glyphs or spacing locally.
- **The host scene.** The first screen draws the scoped game's icon in a glyph ramp (`" .:-=+*#%@"`) on a dark cell,
  40×18 cells, 24×11 on a phone. `HostScene` is the adapter: it takes a painter's grid of brightness per cell, sets the
  exposure from the session state and keeps time. `GameIcon` picks the painter by the scene its game's manifest names
  (ADR-0090): the Spawnpoint mark, for no scene or one this skin does not know, is a sampled grid (`marks.json`), the
  `creeper` face is a procedural pixel grid, and both keep still and breathe; the `gear` and the `zombie` are drawn
  by `raster.ts` from shapes and move through their phase while the host is online, the gear turning, the zombie
  walking across and coming back in. Starting and stopping show the picture at rest under one brighter scanline;
  stopped is sparse and still. Reduced motion stops the tick.
- **Metrics as the status page draws them.** One series is one 120px well with its line in the accent and the area
  under it filled at a tenth of it, no axes and no grid; a caption under the well names the series and its peak, and
  the window is stated once under all of them. A gap in the readings is a gap in the line, never a line to zero.
  A world's metrics span every host its sessions ran on, so an earlier session shows beside the current one and a
  stopped world shows its history. The console skin draws the same data in `TimeSeriesChart` and the Host running
  strip: a missing reading is a hatched "No host" gap, never joined, for CPU and network. Two marks are not gaps. The
  newest slots of a running session that the readings have not reached (EC2 reports minutes late) are a neutral "Not
  reported yet" band, from the server's `pendingFrom`; they stay out of the strip's share. Memory, which a probe
  reads every 15 minutes, is the one series the server joins: readings no more than a probe (plus a margin) apart,
  from one host, with CPU in every slot between, get flagged `interpolated` points. They draw as line, read "(joined)"
  in the tooltip and table, and never count as the latest, the peak or the average.
- **Placeholders.** A loading region is announced once, while shared skeleton primitives preserve the final
  geometry and any labels already known. Terminal plots use quiet, discrete traces rather than fake readings or a
  web shimmer; text uses a small fixed vocabulary of widths. The metrics wells stay at their final 120px height so
  nothing moves when the numbers land. Reduced motion freezes every trace. Simple waits and boot sequences may still
  use one `[~]` line when there is no useful final geometry to show.
- **Spacing.** The page gutter and the gap between panels come from the base tokens (`--gutter`: 24px, 16px on a phone); a named panel
  keeps 10px more above it for the name on its rule, 20px when its verbs sit there too, an unnamed one does not. Cells are 16px in from the rule, 12px at
  the medium step so the worlds table fits a tablet in the wider face. Under a coarse pointer the frame's controls
  (scope, avatar, menu words) are 36px tall inside their 40px rows and a chip is 32px.
- **What it does not do.** It never restyles the front door or sign-in, never introduces a new colour, and never hides
  an action the model offers; the contract test holds it to the same list as the console face.

## Do's and Don'ts

### Do:
- **Do** pair every status with its icon and a label; never colour alone.
- **Do** put identity at the start edge and status, counts and actions at the end edge of every row.
- **Do** draw a list as one table or one shared-track grid, with labels once and one action column.
- **Do** let card grids add columns with width, and stretch the cards of one row to one height.
- **Do** keep the one Refresh in the top bar; a page shows its own refresh only as Retry in an error state.
- **Do** put a refusal reason in the refused control's tooltip first.
- **Do** read every colour, time and easing from `skins/console/styles/tokens.css`.

### Don't:
- **Don't** add a subtitle, helper line or section intro (R1).
- **Don't** say a state twice in one view (R3).
- **Don't** repeat the page title in a heading, card title or tab (R6).
- **Don't** put a theme control in the top bar (R7).
- **Don't** cap the content width; the 4K case is a design target.
- **Don't** animate anything the motion inventory does not list, or move notifications during a page switch.
- **Don't** use AWS names, its logo, its orange or its font.
