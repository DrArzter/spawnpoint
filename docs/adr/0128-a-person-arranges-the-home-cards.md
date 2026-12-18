# ADR-0128 — A person arranges the Home cards

- Status: Proposed
- Date: 2026-12-18
- Milestone: M6
- Amends: [ADR-0115](0115-the-console-speaks-direction-b-instrument.md) — the root Home's fixed bands become a
  default layout

## Context

The root Home shows up to six cards: Running now, Needs attention, Notifications, Worlds by game, Hosts and This month.
Their order and widths are fixed in code, as bands (ADR-0115). Each card shows only with its own permission.

The owner wants to arrange them as in the AWS console: move a card, put two side by side, make one larger and another
smaller. A layout kept in the browser is enough at first. A person may want to carry it to another browser.

## Decision

### What a person can change

- **Move** a card to another place on the grid.
- **Resize** a card: its width in columns and its height in rows.
- **Hide** a card, and show it again from a list of hidden cards.
- **Reset** to the default layout.

Nothing else changes: a card's content, its permission and its data stay as they are.

### Edit mode

- The page header of Home gets one action, **Arrange**. It opens edit mode. Without it, the cards do not move, so a
  click or a scroll never moves a card by accident.
- In edit mode each card shows a drag handle in its title bar, a resize handle at its bottom-right corner, and Hide in
  its menu. The header shows **Add card** (the hidden cards), **Reset** and **Done**.
- The layout saves at each change. Done only closes edit mode.
- Keyboard: a focused card moves with the arrow keys and resizes with Shift and the arrow keys. Each move is announced
  to a screen reader.

### The grid

- From 1200px: 12 columns. A card is 3 to 12 columns wide. Its height is a number of rows of 80px, at least 2.
- Cards snap to the grid and never overlap. A moved card pushes the cards below it down; the space it leaves closes
  upwards, so the layout has no gaps (owner rule: no empty space).
- The last card in each column stretches to the foot of the page, as the Notifications card grows today (R14).
- A card's list shows the whole rows its height holds, and a last row that opens the full list. This is the
  `TrackList` preview that exists today; no list scrolls inside a card.
- Under 1200px the cards stack in one column in the order of the layout, at their content height. Edit mode is not
  offered there, so a phone never moves a card.

### Where the layout is kept

- In the browser's local storage, under one key for each identity:
  `spawnpoint.homeLayout.v1.<identityId>`. The value is JSON, version 1, camelCase:
  `{ "version": 1, "cards": [{ "id": "running", "x": 0, "y": 0, "w": 8, "h": 4, "hidden": false }] }`.
- A stored card that this person may not see is not shown; its place is kept for when the permission returns. A card
  that is new to the panel goes to the end, at its default size.
- A stored value that does not parse, or has another version, is ignored, and the default layout shows.
- **Export** writes the layout to a JSON file, and **Import** reads one, from the menu of Arrange. Import checks the
  file against the same rules and refuses one that does not pass.

### How it is built

- A new console primitive, `Dashboard`, owns the grid, the edit mode, drag, resize and keyboard moves. It emits
  `data-layout="dashboard"`. RootHome passes it its cards; the cards stay as they are.
- Drag and resize use Pointer Events and CSS grid placement. No layout library is added.
- A moved card animates to its new place with a transform. The page does not flash (owner rule).
- The layout logic (pack, move, resize, merge with the permitted cards) is a pure module in `web/src/core/`, with unit
  tests.
- The UI gate gets the states: edit mode, a card being resized, and a stored layout with every card at its smallest
  and largest size.

## Consequences

- Each person can shape Home for their own work, in each browser.
- The layout does not follow a person to another browser except by Export and Import.
- A new card needs a default place and size in the default layout.
- The bands of ADR-0115 stay on the game Home; it can use `Dashboard` later.

## Alternatives

- **A layout library** (for example react-grid-layout). It is mature and handles drag, resize and packing. It brings
  its own markup, styles and motion, which the console's primitives, the UI gate and the motion inventory would have to
  work around. The grid here is small and fixed, so an own primitive costs less to keep consistent.
- **Keep the layout on the account** (as the appearance is, `PUT /me/appearance`). It follows a person everywhere.
  It needs an API change and a stored attribute. It can be added later with the same JSON; this ADR does not need it.
- **Move cards without an edit mode.** Fewer clicks, but a drag on a touch pad or a scroll can move a card by
  accident.
