# ADR-0128 — A person arranges the Home cards on a tiling

- Status: Accepted
- Date: 2026-12-19
- Milestone: M6
- Amends: [ADR-0115](0115-the-console-speaks-direction-b-instrument.md) — the root Home's fixed bands become a
  default layout

## Context

The root Home shows up to six cards: Running now, Needs attention, Notifications, Worlds by game, Hosts and This month.
Each card shows only with its own permission. Their order and widths were fixed in code (ADR-0115).

The owner wants to arrange them: move a card, put two side by side, make one larger and another smaller. The owner's
rules: the cards are always movable (no edit mode); what is drawn during a drag is exactly where the card lands; no
card ever overlaps another; the page has no holes.

A first prototype used a free 12-column grid, first with our own code and then with react-grid-layout and our own
packing on top. Measured with real mouse input, it kept failing: a card could stay on top of another after a drop,
the drop marker differed from the landing, sizes grew step by step, and holes stayed. The causes were structural:

- Positions had three sources of truth (the stored layout, the stretched layout that is drawn, the library's state).
- Two readers of the pointer (the library and our code) could disagree about the cell.
- A free grid cannot hold both "no holes" and "a card keeps the size I set", nor "drop into a narrower gap", since
  with no holes there is no gap.

## Decision

### The model: a tiling

- The layout is a list of **bands** down the page. A band is a row of **columns**; a column is a stack of **cards**.
- The widths of a band's columns always add up to 12; the columns of a band have one height. A hole or an overlap
  cannot be written in this model.
- A card is at least 3 columns wide and 2 rows high (80px rows); a card may ask for more.
- What is stored is what is drawn. One pure function, `place()` in `web/src/core/home-tiles.ts`, gives the layout for
  a pointer position. The preview draws its result and the drop keeps the same value.

### What a person can change

- **Move** a card by its grip: beside another card (it takes up to half of that card's column) or over or under it
  (it takes up to half of that card's rows), or into a band of its own.
- **Resize** by dragging the line between two neighbours: a column's edge or a card's foot. The neighbour gives or
  takes the room. The end column has no line across; the band's foot is one line for all its columns.
- **Hide** a card, **show** it again, **reset** the layout, **export** it to a JSON file and **import** one, from one
  menu in the page header.

### How it behaves

- Handles show on hover or focus; there is no Arrange mode.
- The card in the hand floats under the pointer at its own size. Every other card glides to where the drop puts it;
  a dashed marker is the held card's landing (motion A33). Escape puts the card back.
- Drop targets are read against the layout as it stood when the drag began, so the result does not depend on the
  path of the drag. The marker always shows the true landing.
- The grid keeps its height during a gesture, so a smaller preview does not scroll the page under the pointer. No
  tip or hover state opens during a gesture.
- Keyboard: on a focused grip, arrows move the card to the neighbouring place and Shift with arrows resizes it. A live
  region says the result.
- Under 1200px the cards stack in one column in the layout's order, at their content height, and do not move.

### Where the layout is kept

- In the browser's local storage, one key for each identity, built by one function (`layoutKey`):
  `spawnpoint.homeLayout.v2.<identityId>`. The value is JSON, camelCase:
  `{ "version": 2, "bands": [{ "columns": [{ "w": 7, "tiles": [{ "id": "running", "h": 4 }] }] }], "hidden": [] }`.
- A version 1 value (the prototype's boxes) is read as a tiling and removed at the first save.
- A value that does not parse, has another version, has a hole or a card under its least size, or names a card twice
  is ignored; the default layout shows. A card this person may not see is left out; a card new to the panel is added
  at the end.

### How it is built

- `Dashboard` (`web/src/skins/console/ui/Dashboard.tsx`) draws the cards from `boxes()` with transforms and owns its
  own pointer handling with pointer capture on the grip and the lines. No layout library is used.
- The model is pure and tested: a property test of random drags and resizes checks that every cell is covered once,
  no card is under its least size, a width change never changes a height, and a size and its way back give the same
  layout.

## Consequences

- Each person can shape Home in each browser; Export and Import carry it to another.
- There is no free placement: a card always shares a band, a column or a row with its neighbours.
- A new card needs a default place and least size in the default layout.
- The game Home keeps the bands of ADR-0115; it can use `Dashboard` later.

## Alternatives

- **A free grid with a layout library** (react-grid-layout, gridstack.js). Built and measured; rejected for the
  reasons in Context. gridstack has the same free-grid conflict.
- **muuri**: no longer maintained and has no resize.
- **dnd-kit**: gives pointer sensors only; six cards do not need it.
- **An Arrange mode** that unlocks the cards: rejected by the owner; the cards are always movable.
