# Landing, direction B with A's stage folded in

Branch `landing-b`. Demo: `http://localhost:5322/` (hold a beat with `?stage=asks|wakes|join|leaves|sleeps`).

## What the page is now

- Night band: the promise, the hero's world, the evening rail, the stage, and "Ask from anywhere".
- One clock (`core/door-stage.ts`, from A, cut to B's five beats) drives all four. A tick is one second.
- The rail's beats are buttons. A beat shows its part of the session on the stage. One mark walks the rail. One
  control pauses the loop.
- The stage is A's console page of the world (header with Start or Stop, the session's hero, three facts), in a framed
  window in the night. It has no notifications list. It keeps one height in every state.
- "Ask from anywhere" is now A's live three ways in: panel button, `/server_start`, `start_world` / `stop_world`, each
  with the same state. The static version is gone.
- Paper: five games with their own marks and an open sixth place, the build, the rules. Then the demo band.
- Sign-in pages: the existing `DoorExample` band is kept. It is tested, and A's stage is too tall for that band.

## Taken from A

`core/door-stage.ts` (adapted, no inbox), `skins/console/DoorStage.tsx` (compact), `demo/landing.ts`, `PageHeader`
`level` prop, `stageHold()` and the `?stage` probe, the `pause` icon, ten catalogue ids, `test/door-stage.test.ts`
(adapted), three gate routes (`landing-wakes`, `landing-leaves`, `landing-sleeps`).

## Checks

- `tsc --noEmit`: clean.
- Tests run: door-stage, landing, messages, front-door-copy, front-door-tokens, door-example, console-css,
  console-page, console-ui, console-markers, home-route, game-marks, palettes, ui-audit-states.
- UI gate on the five landing routes at its full 40px stride: 410 probes, 0 findings.
- Own sweep: 320 to 1920 in 40px steps, both themes, en and ru, five stage states: 820 pages.
- Not run (left to CI): the whole suite, `npm run build`, the full gate.

## Screenshots

`fable-shots/`: 1600, 1280 and 390 in light and dark (held on `join`), `-wakes`, `-sleeps`, `-ru`, and the signed-in
page with reduced motion.

## Width sweep fixes

- 320-400: a cell's picture stands under its words (ru words ran into the picture); the stage hero's facts take a row each.
- 320-759: the stage hero's step has its own row, so the step and its time are not cut.
- 760-959: the hero keeps its world (smaller); beat names start on one line under the rail.
- 760-1920: a way's control stands over its state; before, the state wrapped in some states and languages.
- 960-1119: the headline stands over its panel; before, ru cells had five lines of text.
- Left as is: at 320 in ru one beat name takes three lines.
- Before and after: `fable-shots/sweep-before-*.png`, `fable-shots/sweep-after-*.png`.

## Open points

- The stage's example address is `play.example.test:25565` and the uptime is example data; the window is labelled
  "Example data" for assistive technology only.
- With reduced motion the loop stands on `join`; the beats and the three ways still work by hand.
