# Landing, direction B: a place for games with friends

Branch `landing-b`. The landing was rebuilt from scratch; the old hero (console example beside copy) and the
seven-row facts table are gone. Sign-in pages are unchanged and keep the console example.

## What I built

1. **Night hero.** A dark band in both themes (the ink band's tokens), stars and an accent horizon drawn in CSS.
   Headline "Game nights on your own servers.", one line of lead, one button. At the right, the world as one large
   lit block with four friends (squares in the game tints). Why: the page now has a mood and one idea, where the old
   one was a console screenshot with a paragraph.
2. **One evening, drawn.** Five beats on one rail: Someone asks (`/server_start`), The world wakes, Friends join,
   The last one leaves, It saves and sleeps. The rail is a dashed hairline while the server is off and a lit bar
   while it runs, labelled "Storage only" / "Server on". This says the cost model with no paragraph and no number.
   A mark walks the rail and each beat is told in turn (12 s loop, CSS only). A row on desktop, a column on a phone.
3. **The shelf: five games.** Minecraft, Factorio, Project Zomboid with their own marks at poster size in their
   tints; Valheim and Palworld with their letter (their modules have no mark yet). A test holds the list to
   `server/games/*/game.json`, so the "Five" in the headline stays true.
4. **Ask from anywhere.** Panel (Start), Telegram (`/server_start`), agent (`start_world`): the real command and
   the real MCP tool name, drawn as chips, not controls.
5. **Everyone plays the same build.** Preset → Release → Client pack as a three-step chain.
6. **Your group, your rules.** Three one-liners: roles, invitations by link or e-mail, a backup at every stop.
7. **Closing night band.** "Drive it yourself." with the demo button at the end of the row; "The demo needs no account."

Sign in stays the one accent button in the bar. The demo (or "Open the console" when signed in) is the night's own
light button. Reduced motion shows the complete still picture; all animation is under `no-preference`.
No new fonts, images or requests; the page is CSS and inline SVG.

## Checks run

- `tsc --noEmit`; tests `landing` (new), `messages`, `front-door-copy`, `front-door-tokens`, `door-example`,
  `home-route`, `console-css`: all pass.
- UI gate narrowed to the landing routes (en and ru, every width and the 40px stride, both themes): 0 findings.
- Not run: the whole test suite, `npm run build`, the full gate (left to CI, as the brief says).

## What I only propose

- Marks and tints for Valheim and Palworld in their game modules (one ADR-free data change each); the shelf picks
  them up with no code change.
- Make each shelf tile a link into the demo with that game selected, once the demo holds all five games.
- A third night palette per season: the bands already follow `--c-band*`, so a season recolours them for free.
- The gate's `landing-signed-in` route (`/?demo#/`) redirects to the console home, so it does not measure the
  signed-in landing; it should use `#/welcome`. Not changed here (existing behaviour, outside the brief).

## To know

- Locally "Sign in" shows as refused (dashed) because the dev server has no sign-in way configured; in production
  it is the filled accent button.
- Copy is new in en and ru (22 ids added, 17 removed). The Russian is mine and should be read by a native speaker.

## Screenshots (`fable-shots/`)

- `landing-1600-light.png`, `landing-1600-dark.png`, `landing-390-light.png`, `landing-390-dark.png`: whole page.
- `landing-1600-light-ru.png`, `landing-390-light-ru.png`: Russian.
- `landing-1600-light-signed-in-still.png`: signed in (demo, `#/welcome`), reduced motion.
