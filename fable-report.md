# Home cards on a tiling: built

The owner accepted the recommendation below. Home now runs on the tiling model. react-grid-layout is removed.

## What is built

- `web/src/core/home-tiles.ts`: the model (bands, columns, stacked cards). `place()` answers the preview and the drop.
- `web/src/core/home-layout.ts`: the kept layout (version 2: tiling and hidden cards), hide and show, keyboard
  steps, storage. Version 1 is read once through `fromPlaces`; a broken value gives the default. One key builder.
- `web/src/skins/console/ui/Dashboard.tsx`: cards drawn from `boxes()` with transforms; our own pointer handler with
  pointer capture on the handle and on the shared lines; the held card floats at its own size; the marker is its box
  from `place()`; Escape puts it back; edge scroll and wheel scroll read the same function.
- Resize is a shared line (`c-dash-line`): the gap after a column, the gap under a card, or the band's foot. Its
  stroke shows on hover. The corner handle is gone.
- Removed: `move`, `resize`, `stretch`, `gapAt`, `pack`, `Fit`, `Kept`, the compactor, the library and its CSS rules,
  one dead `page.css` rule, the `--c-dash-corner` token.
- Messages: `dashboard.back` (en, ru); the resize hint names the edge.
- `web/DESIGN.md`: the Dashboard primitive and motion line A31 (renumbered from A23 after the merge of main).
- `web/tools/ui-audit/states.mjs`: no change. The Dashboard adds no dialog, panel, menu or toast state.

## Proof in a browser

`node fable-drag-check.mjs 5313 <seed> 30` with real mouse input at 1600x1000 and `VW=1280`. The page scrolls in
these runs. Three runs of 30 gestures at each width (180 gestures). 79 of them changed the layout; the others
were drops on the card's own place or lines already at a least size, which must change nothing:

| Measure | 1600px (90) | 1280px (90) |
|---|---|---|
| Overlap after a drop, or while held | 0 | 0 |
| Holes after a drop, or in the held picture | 0 | 0 |
| Marker is not where the card lands | 0 | 0 |
| Other cards move at the drop | 0 | 0 |
| Held card changes size | 0 | 0 |
| Kept layout differs from drawn | 0 | 0 |
| One-way resize changes the other side | 0 | 0 |
| Same after reload | 3 of 3 | 3 of 3 |

Also checked by script: Escape puts a held card back and says so; a line moves two neighbours; arrow keys and
Shift with arrow keys move and size and keep focus on the handle; the side rail keeps its place while the page
scrolls 900px.

Tests: `home-tiles` (10), `home-layout` (10), `dashboard` (9), `messages`, `console-css`: 56 pass. `tsc` clean.
`vite build` passes. The full UI gate was not run (the brief limits test runs).

Screenshots (`fable-shots/`): `home-1600-light.png`, `home-1600-dark.png`, `home-390-light.png`,
`home-390-dark.png`, `held-1600-light.png`, `held-1600-dark.png` (card in the hand with its marker),
`dropped-1600-dark.png`, `line-1600-light.png` (a shared line being moved).

## What is relaxed, and what to know

- A card dropped beside another takes up to half of that card's column; over or under, up to half of its rows.
  There is no free gap to drop into, because there is never a hole.
- The end column has no line across. To make it narrower, move the line before it.
- The band's foot is one line for all its columns.
- Drop targets are read against the cards as they stood before the drag, not against the preview. This keeps the
  answer independent of the drag's path. The marker always shows the true landing.
- During a gesture the cards take no hover (no row highlight, no tooltip).
- Not tested: touch input; the full UI gate (`rowLines` and overlap checks at every width).
- No ADR-0128 file is on this branch; it still has to be written for this model.

---

# Earlier analysis: why move and resize went wrong

Branch `fable-drag`. Nothing in the existing Dashboard code is changed. I added a proposed layout model with tests
(`web/src/core/home-tiles.ts`, `web/test/home-tiles.test.ts`), the measuring script (`fable-drag-check.mjs`) and
two screenshots.

## What I measured

`fable-drag-check.mjs` drives the demo with real mouse input through Chrome DevTools (Chrome then sends pointer and
mouse events). Each run is 30 random drags and resizes at 1600px wide. After each gesture it reads every card's box,
the drop marker and the stored layout.

| Measure | HEAD `a751f642` (6 runs, 180 gestures) | `10d66734` (2 runs, 60 gestures) |
|---|---|---|
| Cards overlap after a drop | 0 | 9 gestures (2 and 7 per run) |
| Marker is not where the card lands | 5 | 6 |
| Card in the hand changes size during a move | 30 | 19 |
| Gestures that end with a hole | 57 | 29 |
| A one-way resize also changes the other side in store | 4 | 2 |
| Stored layout differs from the drawn layout | 179 | 60 |
| Page draws differently after a reload | 3 of 6 runs | 1 of 2 runs |

- The owner's overlap is reproduced at `10d66734`: `fable-shots/before-10d66734-overlap-after-drop.png`
  (Running now lies over the foot of Hosts; its head is hidden).
- The last commit `a751f642` does remove that overlap in these runs. It does so by giving the card in the hand its
  landing size, so the card changes size under the pointer. The other failures stay.
- `fable-shots/head-a751f642-after-30-gestures.png`: HEAD after 30 gestures. Cards are stretched far past their
  content. After a few moves most cards are drawn 12 columns wide, whatever width is stored.
- Not measured: touch input, and drags that scroll the page (see root cause 2).

## Root causes

1. **Three sources of truth for one position.** The stored layout (`home-layout.ts`), the drawn layout
   (`stretch()` of the stored one) and the library's own layout state. react-grid-layout copies the `layout` prop
   into its state only when the prop changes. When a drop gives the same drawn layout as before, the prop does not
   change and the library keeps what its last step held. At `10d66734` that was the card at the pointer's place: the
   overlap. `a751f642` hides this case; it does not remove the second state.

2. **Two readers of the pointer, and the library decides when we may recompute.** Our compactor reads the pointer's
   grid cell. The library reads the dragged node's top-left, clamped by the drawn width, and caches a step by
   `(id, x, y)`. When its reading does not change it does not call the compactor. I logged this: the last preview
   step saw the pointer at row 16.75 (card row 16); the pointer moved to row 16.89 (card row 17) with no call; the
   drop recomputed with row 17 and the card landed 3 rows from the marker. The library's edge scroll also moves the
   grid under a still pointer with no recompute (read in the source, not measured).

3. **Stored sizes are not the drawn sizes.** `stretch()` is a display-only step. The library measures the drawn
   node, so a resize of one side writes the stretched other side back to the store (8x4 became 9x6 on a height-only
   resize). The stored widths are invisible to the person, so the result of a move depends on numbers they cannot
   see.

4. **`sized` (the card that keeps its size) is a ref for one card, not layout data.** It is read during render, it
   is not stored, and it is lost on reload. So the same stored layout draws in two ways.

5. **`stretch()` and `pack()` depend on order.** `stretch()` grows left for all cards, then right, then down, in
   reading order; `pack()` sorts by centre and a lead key. A one-row change of the lead key can reorder cards and move
   the landing by several rows.

6. **Requirements that conflict in a free grid.**
   - "No holes" against "a card drops into a narrower gap": if holes are always filled, there is no visible gap to
     drop into. The current code keeps gaps only in the hidden stored widths.
   - "No holes" against "a card keeps the size I gave it": a card made narrower at the end of a row leaves a hole
     that no neighbour may fill (measured: 8 free cells after one resize).
   - "The card in the hand keeps its size" against "the library state never holds an overlap": the library draws the
     held card from the same item it uses for the layout.

A free 12-column grid allows any box anywhere, then four repair passes (`pack`, `stretch`, `gapAt`, `Kept`) try to
make a tiling out of it. Each owner report was a case where two passes disagreed.

## Recommendation

**Preferred: our own small engine on a tiling model. Remove react-grid-layout.**

Model: bands down the page, columns across a band, cards stacked in a column. Column widths in a band always add up
to 12. Column heights in a band are equal. A hole or an overlap cannot be written in this model. The stored layout is
the drawn layout. One pure function, `place(layout, rules, shown, id, pointer)`, gives the layout for a pointer
position. The preview draws its result and the drop keeps the same value.

The default Home is already such a tiling: `[Running | Attention]`, `[Notifications | Games over Hosts]`,
`[This month]`.

Built and tested (`web/src/core/home-tiles.ts`, 10 tests pass, `tsc` clean):
- `boxes`, `without`, `project` (a card not shown gives its room away and keeps its place), `drop`, `size`,
  `targetsAt`, `place`, `fromPlaces` (reads the default and a version 1 layout), `unsound`.
- Property test: 60 runs of 60 random drags and sizes, with random sets of cards not shown. Every cell is covered
  exactly once, no card is under its least size, a width change never changes a height, a size and its way back
  give the same layout.
- "Preview equals landing" is true by construction here (one pure function). It is not yet proven in a browser,
  because no skin draws this model yet.

Only proposed (not built):
1. `Dashboard.tsx` on the model: cards placed with CSS transforms from `boxes()`; our own pointer handler on the
   handle and the edges (pointer capture, about 100 lines); the card in the hand floats at its own size; the marker
   is its box in `place()`. Scroll calls the same function.
2. Keyboard: arrow keys call `drop` with the neighbour as target; Shift and arrows call `size`.
3. Store version 2 (the tiling); read version 1 through `fromPlaces`. Hide removes a card; show adds a band at the end.
4. Delete `pack`, `stretch`, `gapAt`, `move`, `resize`, `step`, `Kept` and the library. Rewrite ADR-0128 (no ADR file
   is on this branch).
5. Add `fable-drag-check.mjs` checks to the UI gate: zero overlaps, zero holes, marker equals landing.

What it relaxes:
- **"Takes the gap's width" becomes "shares the neighbour's room".** A card dropped on the side of another card takes
  up to half of that card's column. Dropped over or under, it takes up to half of its rows.
- **Resize moves a shared line.** A width moves the line to the next column. A height moves the line to the next
  card or the foot of the band. The end column has no east line. A card cannot be sized to leave a hole.
- **No free placement.** Deeper nesting than band, column, stack is not possible.

Benefits: the three hardest rules (no overlap, no holes, preview equals landing) hold by construction; one source of
truth; one dependency less. Risks: we own pointer handling and touch behaviour; the owner may miss free placement.
Effort: medium (my estimate: 2 to 3 focused sessions for the UI, keyboard, store and gate).

Alternatives:
| Option | Result |
|---|---|
| Keep react-grid-layout and patch | Not recommended. Root causes 1 and 2 are inside the library; 3 to 6 are in the model. |
| react-grid-layout as designed (its own compaction and marker, no stretch) | Small and stable, but holes stay. It drops the owner's "no holes" rule. |
| gridstack.js 14.1.1 (MIT) | Same free-grid model, owns the DOM, no stretch into holes. Same conflict. |
| muuri 0.9.5 (MIT) | Last release 2022, no resize. Not suitable. |
| dnd-kit (`@dnd-kit/core` 6.3.1, `@dnd-kit/react` 0.5.4, MIT, React 19 in peer range) | Gives drag sensors only, no grid model. Usable under the tiling model, but not needed for six cards. |
| Fixed slots, reorder only | Simplest. It drops resize. |

Assumptions: desktop from 1200px only, as today; library facts come from the npm registry and the installed source.
