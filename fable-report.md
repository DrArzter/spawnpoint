# Life in the console (branch `fable-life`)

## What makes it dry

I walked through Home, a game's Home, Worlds, a World and its tabs, Releases, Access, Profile, Settings, the
notifications panel, the palette, the assistant, the empty, loading and failed states, the phone layout and the front
door, in the demo, in both themes.

- **Flat ground.** One plain colour behind every card, on every page. Nothing says "instrument".
- **No people.** Every avatar is the same dark square. A group of friends looks like a list of accounts.
- **Lists only.** Home is four lists under each other. Notifications has 20 dated entries and shows them only as rows.
- **Profile is almost empty.** One card of three rows on a full screen. The role is a chip with no meaning behind it.
- **Empty states are a grey box and a word.** The assistant with no conversation is a fully blank pane.
- Motion and "moments" are already good (A1 to A30: heartbeat, session moments, row arrival). I did not add more there.

## Built (5 additions, all with contract tests)

| # | Addition | Why it is better | Where |
|---|---|---|---|
| 1 | **Drawn ground.** A dot grid, one dot each 16px, a shade off the ground in every palette and theme, fixed to the screen. Cards stay plain, so it shows only between them. | Depth without a shadow. It keeps ADR-0115 (hairlines, no shadowed cards). | Tokens `--c-ground`, `--c-ground-dot`, `--c-ground-step`; worn by the page area, split pane, moving tab panel, boot and front door |
| 2 | **People have colour.** A person's initials stand on one of six colours picked from their name: the same on every page, in both themes. A request and a mod picture stay grey; a photo is unchanged. | People are recognised at a glance in the top bar, Profile and Access. "Colour means one of us": someone who only asks for access is still grey. | `Avatar` (`hueOf`, `data-hue`), tokens `--c-person-1..6`, `--c-person-ink` |
| 3 | **Last 7 days** on the root Home. A strip of seven days, today last. Each inbox entry is one bar in its game's tint; a warning or error is its state's mark and a line in its tone. Each bar has the entry as its tooltip. | A small data story from data the page already has: which days the group played, and which game. No new copy. | New primitive `DayStrip`, `core/week.ts`, `LastDays` in `RootHome.tsx` |
| 4 | **Profile says what you may do.** A Permissions card: one row an area (Worlds, Sessions, Releases...), the permissions held in the catalogue's words, each meaning in its tooltip. Sign-in methods stay first. | The role chip gets a meaning, and the page fills. Real data: the session's grants and the permission catalogue. | `ProfileModel.may`, `heldByArea` in `core/roles.ts`, `Profile.tsx` |
| 5 | **Empty states have a frame.** Four corner marks around the icon, as an empty viewfinder; they breathe slowly (A31). Still on a failure, on a skeleton and with ambient motion off. The assistant with no conversation now shows an empty state in the thread's place. | "Nothing here" reads as a deliberate state, with no extra word. Markup is unchanged; it is CSS only. | `empty.css`, token `--c-loop-breath`, `AssistantPanel.tsx` |

Checks run: `tsc`, the tests of every changed file (console-ui, console-profile, root-home, palettes, console-css,
messages and 11 more: all pass), `git diff --check`, and the UI gate narrowed to the touched routes and states
(root-home, root-home-idle, home, profile, landing, landing-signin, access-users, world, worlds; states assistant,
inbox, password, linked-accounts; English and Russian; iris and autumn): 0 findings. The full gate and the full test
suite did not run (common brief); CI must run them.

## Proposed only (not built)

| # | Idea | Sketch | Needs new backend data? |
|---|---|---|---|
| 6 | **Who played this week** on Home | Avatars in person colours with hours as a bar, top 5 | Yes: play sessions per identity. The API gives only a player count per world |
| 7 | **Who is online now** | Avatars in the Running now row in place of the bare count | Yes: player names per session, mapped to identities |
| 8 | **A world's streak and quiet hours** on a World page | "Played 5 days in a row"; a 24-hour by 7-day heat strip | Yes: session history per world (start, stop). The inbox holds it only for 30 days and only for subscribed topics |
| 9 | **Notifications by day** in the panel | Groups "Today", "Yesterday", then dates, in place of one "Earlier (17)" | No |
| 10 | **Game identity on a game's Home** | A 3px rule in the game's tint under the header, as the World hero has; the Last 7 days strip filtered to the game | No |
| 11 | **Palette opens on what runs** | With no query, the first group is the running worlds with state and players, before Go to | No |
| 12 | **Assistant starters from real state** | Under the empty state, up to three buttons made from Needs attention rows ("Why did Survival not stop cleanly?") | No, but the wording needs the owner's agreement |
| 13 | **Member since, last seen** on Profile and Access | One fact under the name | Yes: `createdAt` and `lastSeenAt` on an approved identity (a candidate has them, a member does not) |

Ideas for the other agents' areas: use person colours in the whitelist and the console history (who ran a command);
show the game's tint as the start edge of a world row; give Releases a small "builds this month" strip with `DayStrip`.

## Assumptions and risks

- The week strip reads the person's own inbox, so it shows the topics that person receives, not the whole group's
  activity. Idea 8 needs a real session history.
- A colour comes from the display name, so a renamed person changes colour. Hashing the identity id is better, but
  `Avatar` receives only the name today.
- `DESIGN.md` said the avatar is neutral. I changed that line and added the token groups, `DayStrip` and A31. The
  owner must agree to this change of rule.
- The ground uses `background-attachment: fixed`. Some phone browsers draw it as a normal background; the grid then
  moves with the page, which is harmless.
- Two agents touch `tokens.css` and `Avatar` is used on Access: expect small merge conflicts, no logic conflicts.

## Screenshots (`fable-shots/`)

Each `after-<name>-<width>-<theme>.png` exists at 1600 and 390, light and dark.

- Before: `before-home-1600-light.png`, `before-home-idle-1600-light.png`, `before-profile-1600-light.png`,
  `before-access-1600-dark.png`, `before-assistant-1600-dark.png`, `before-landing-1600-light.png`,
  `before-home-390-light.png`, `before-profile-390-light.png`
- After: `after-home-*`, `after-home-week-*` (the strip in view), `after-home-idle-*` (empty frame),
  `after-profile-*`, `after-access-*` (person colours), `after-assistant-*`, `after-landing-*`, `after-signin-*`
