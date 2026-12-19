# Home cards: why move and resize went wrong, and what to do instead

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
