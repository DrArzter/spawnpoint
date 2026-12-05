# ADR-0115 — The console speaks direction B (Instrument)

- Status: Accepted
- Date: 2026-12-03
- Milestone: M6
- Amends: [ADR-0072](0072-draw-the-console-in-the-c-a-grammar.md) (the C+A grammar), for the surface only
- Builds on: [ADR-0059](0059-separate-the-console-into-bones-and-skins.md) (bones and skins),
  [ADR-0098](0098-the-console-speaks-from-one-message-catalogue.md) (one message catalogue),
  [ADR-0106](0106-a-skin-can-be-switched-off.md) (a skin can be switched off)

## Context

The console's structure is sound: the C+A grammar, the owner rules R1–R14 and the motion inventory A1–A21. Its
surface looks generated. A visual-identity review on 2026-12-03 measured these causes on the demo:

- a default type face (Manrope) and ten sizes in 1–3px steps, so weight carries all hierarchy (96 of 106 text runs on
  the world page are 600 or heavier);
- pills and soft shadowed cards everywhere (35 pill shapes and 8 radii on the world page);
- the violet accent on 72 places in 19 sheets, a gradient logo tile and a violet avatar;
- an idle world drawn with the same green check as a running one;
- an icon before every word, from the stock filled Material set;
- one spacing step, so nothing groups;
- a spring overshoot on the status change.

The owner compared three directions in a prototype and chose **B, Instrument**: a ruled instrument panel.

## Decision

The console skin is changed in place to direction B. It is not a third skin and not a switch. The terminal skin stays
off and must still typecheck and build.

The surface changes; the grammar (ADR-0072), the owner rules and the motion inventory do not.

1. **Type.** IBM Plex Sans (400, 500, 600) for text and IBM Plex Mono (400, 500) for numbers and identifiers,
   self-hosted with the Cyrillic subsets. Three weights only: 400 text, 500 emphasis and labels, 600 titles. Card
   titles, table headers and fact labels are 11px uppercase labels.
2. **Shape.** Square corners: 2px for cards and panels, 3px for controls, 4px for dialogs. No pill radius anywhere.
3. **Ruling.** A grid of cards is one ruled panel: a 1px frame, its cells parted by 1px lines, no shadow. A card on its
   own is a framed panel with no shadow.
4. **Colour.** The accent goes only to the primary action, the logo tile, focus, the current tab, the selection edge,
   a focused input, links and ghost buttons, the chosen segment, and data marks. Everything else is neutral. The five
   palettes stay (Iris the default, Autumn, Winter, Spring, Summer); Iris takes B's values. A colour picked in Profile
   still overrides the accent. No dark ground is near-black.
5. **Status.** Each status kind has its own mark, drawn in CSS: a filled square for ok, a hollow square for ready, a
   bar for off, and so on. Colour is never the only signal.
6. **Icons.** One drawn stroke set on a 24px grid replaces the Material glyphs. A worded button and a chip draw no icon.
7. **Rhythm.** A section step (24px, 16px on a phone) is bigger than the group step (12px).
8. **Motion.** The durations stay. The curve is `cubic-bezier(.2, .8, .2, 1)`. Nothing overshoots. A page travels 24px.
9. **Facts as bands.** On desktop, short key-value facts take the full row as a band as tall as its content; only a
   block that can grow takes the free height. A phone stays stacked.
10. **The root Home.** Every way in opens `#/home` with no game: Running now, Needs attention, Worlds by game,
    Notifications and Hosts, each by permission.
11. **The front door** (landing, sign-in, join, registration, the email action) reads the console's tokens, fonts,
    status marks and icons. Sign-in and registration are full pages.

The build follows seven steps: this record; the shared changes S2–S8; B's tokens; the ruled grid and fact bands; the
drawn icon set; the root Home; the front door.

## Consequences

- Uppercase labels in Russian are about a third longer; the UI gate's Russian run checks them at 1024px.
- The front door changes its look and loads no Google font.
- `web/DESIGN.md` describes B: its tokens, the radius family, the accent list, the status marks and the motion curve.
  The `console-css` test refuses a raw font weight and a pill radius, as it refuses a raw colour.
- Backups and This month on the root Home need backend work and are not part of this decision's first build.
