# ADR-0118 — A preset picks its mods from a source its game names

- Status: Proposed
- Date: 2026-12-10; section 7 (collections) added 2026-12-15
- Milestone: M6
- Builds on: [ADR-0116](0116-a-preset-is-a-shared-envelope-and-a-game-spec.md) (a console preset, and a game's own
  `spec`), [ADR-0088](0088-a-game-declares-its-facts-once.md) (a game declares its facts once),
  [ADR-0009](0009-s3-as-mod-source-of-truth.md) (the release store holds the files)
- Takes over: the update flow of [ADR-0028](0028-update-proposals.md) for console presets. The approval is in the
  console, not in a pull request, and no update applies itself.

## Context

The console can make a preset with a game version only ([ADR-0116](0116-a-preset-is-a-shared-envelope-and-a-game-spec.md),
section 5). The API does not write a console preset yet. Mods come only from preset repositories on GitHub.

The owner wants to choose mods in the console as in a mod site: search, see a card, add. Pasting a link must still
work, but it is not the main way.

Each game gets its mods from a different source:

| Game | Source | Versions | Facts |
| --- | --- | --- | --- |
| Factorio | The mod portal | Every version is kept | `/full` gives the engine version and the dependencies of each release; `resolve-mods.sh` already reads them. A download needs a factorio.com token. |
| Project Zomboid | The Steam Workshop | Only the latest file | One Workshop item can hold more than one Mod ID; the server needs both lists. The server can download Workshop items itself. |
| Valheim | Thunderstore | Every version is kept | No preset schema yet. |
| Minecraft | Modrinth, CurseForge | Every version is kept | Read today by the GitHub preset path. |

A source that keeps only the latest file cannot pin a version. A release that only names such a mod changes when the
author changes the mod.

## Decision

### 1. The game module names its mod source and its modes

A game module declares, on the `mods` field of its `preset.schema.json`, an `x-mod-source`:

- `kind`: the source adapter, for example `factorio-portal` or `steam-workshop`;
- `modes`: the modes the module supports, from `stored` and `live`.

The platform reads only these two values. It does not know portals, tokens or the Workshop. A game without
`x-mod-source` has no mod picker.

### 2. Two modes, one for the whole preset

The preset's `spec` has one `mods.mode`, from the modes its module declares. Without it, the mode is `stored`.

- **Stored:** the release builder downloads every mod file and puts it in the release (`server.files`, and
  `client.files` where players need them). The release identity covers the files, so a release always starts with the
  same mods.
- **Live:** the release records the list of mods and not their files. The game module's own host script downloads the
  newest files at each start. The console shows that the world's mods are live.

The first modules declare:

| Module | Modes |
| --- | --- |
| Factorio | `stored`. A `live` mode needs the factorio.com token on the host; the module adds it when someone needs it. |
| Project Zomboid | `stored` and `live`. |

### 3. A mod source is a port with three operations

Each `kind` has one adapter in the Lambdas behind one port:

| Operation | Result |
| --- | --- |
| `search(query, gameVersion)` | Cards: id, name, picture, author, downloads, and whether the mod fits the game version |
| `details(id)` | Versions, required dependencies, incompatibilities, and the changelog where the source has one |
| `resolve(text)` | The mod a pasted link or id names, or an error |

The search box takes text or a link: when `resolve` knows the text, the console shows that one mod. The API gives the
port through `GET /games/{gameId}/mods?query=` and `GET /games/{gameId}/mods/{modId}`, on the shared dispatcher, with
permission `release.read`. A key a source needs (a Steam Web API key, a factorio.com token) stays in SSM and is read
by the adapter only.

### 4. The console has one mod picker

`ModPicker` is a console primitive that every game uses. To add a mod adds its pin and its required dependencies;
the dependencies show which mod pulled them in. A mod that is not compatible with the preset is refused, with the
reason. A mod that does not fit the game version shows a mark.

### 5. Updates of a stored preset are a draft that a person approves

"Check for updates" is on the preset and on each mod. It starts a job:

1. The job asks the source for the newest version of each pinned mod that fits the game version.
2. It writes an **update draft**: for each mod, the old and the new version, the changelog where the source has one,
   and new required dependencies.
3. A person with the permission to edit presets removes lines or approves the draft.
4. The approved draft writes a new preset revision. The existing builder builds a release from it.
5. The release is approved and promoted as today.

Nothing in this flow applies itself. The auto-apply rules of [ADR-0028](0028-update-proposals.md) are not adopted.
A live preset has no update draft, because it always takes the newest files.

### 6. Players suggest mods

A person with the new permission `preset.suggest` suggests a mod for a preset, with a note. A person with the
permission to edit presets accepts or rejects it. An accepted suggestion goes into the next update draft, so one
revision can hold updates and new mods with one changelog. A new suggestion is a notification topic
([ADR-0113](0113-notifications-are-modules-topics-sources-and-channels.md)).

### 7. A Zomboid preset can follow a Steam Workshop collection

A Workshop collection is a list that its author edits in place. It has no history and no commit: an item is added,
removed or moved, and the old list is gone. An item has no versions either; only its newest upload exists. So the
platform does not ask Steam what changed. It keeps its own record of what it took, and compares Steam's answer with
that record.

**The source.** A Zomboid preset's `spec.mods` holds either single Workshop items, or one `collection` id. With a
collection, the collection is the whole mod list; the preset adds no item beside it. The `steam-workshop` adapter
reads the collection with `ISteamRemoteStorage/GetCollectionDetails` and each item with `GetPublishedFileDetails`.
Both are public calls with no key (checked on 2026-12-15 with a public collection of 20 items). A child of type
collection is read in turn, once, in the place it has in its parent.

**The snapshot.** A build writes, in the preset revision, the collection as it found it:

| Field | From | Use |
| --- | --- | --- |
| `items[]` in collection order | `children[].publishedfileid`, `sortorder` | Membership and load order |
| `items[].upload` | `hcontent_file` | Changes with each upload of the item: the item's version for this project |
| `items[].updated` | `time_updated` | What a person reads in the draft |
| `items[].title` | `title` | What a person reads in the draft |
| `items[].modIds[]`, `items[].maps[]` | The item's `mod.info` files, read from the captured files | `Mods=` and `Map=` of the server |
| `items[].sha256` | The captured files ([prior-art](../prior-art.md), "capture, not resolve") | The release identity |

Mod IDs and map folders come from the files, not from the item's description, because the description is free text.
Where one item holds more than one Mod ID, all of them load unless the preset names the ones to load (the open
question below).

**A check compares, and writes the comparison as the update draft of section 5.** "Check for updates" reads the
collection and its items again, and compares them with the snapshot of the preset's current revision:

| Change | How it is found | Draft line |
| --- | --- | --- |
| Item added | Its id is not in the snapshot | Added, with its title; its Mod IDs show once the build captures it |
| Item removed | A snapshot id is not in the collection | Removed. Marked as a risk: a removed map or item mod can break a save |
| Item moved | The order of the ids differs | Load order changed |
| Item updated | `hcontent_file` differs | Updated, with the old and new `time_updated` |
| Item gone | `GetPublishedFileDetails` gives no result, or the item is banned or hidden | No longer on the Workshop. The release keeps the files it captured; the line asks to keep or remove it |

A check that finds no line writes no draft. The collection's own `time_updated` is not used to skip the
comparison, because it is not known to change when only an item in it changes.

**Who approves.** As in section 5: a person removes lines or approves the draft, the approved draft writes a new
revision, the builder captures the files, and the release is approved and promoted. A removal line stays a separate
line, so a person can take an update without a removal. Nothing applies itself.

**Live mode with a collection.** In live mode the host takes the newest upload of each item at each start, but the
list of items stays the one of the approved revision. A world never gains or loses a mod at a start because the
collection's author changed the collection. A change of the list is always a draft.

**When a check runs.** On demand, and once a day for every preset that follows a collection. The daily check only
writes the draft and sends a notification ([ADR-0113](0113-notifications-are-modules-topics-sources-and-channels.md));
it approves nothing.

### 8. The order of work

1. The API and the form that save a console preset, starting with Factorio and a version only.
2. The `factorio-portal` adapter and `ModPicker`, stored mode.
3. Update drafts.
4. Suggestions.
5. The `steam-workshop` adapter for Project Zomboid, stored and live.
6. Valheim with Thunderstore, after its preset schema.

A Zomboid preset that follows a collection (section 7) may go first, before steps 2 to 4, because the group plays
Zomboid with a collection today. It needs the console preset of step 1, the capture build, and the snapshot. Its first
check can show the comparison as a plain list before the draft and its approval exist; the next revision is then made
by hand.

## Consequences

**Good**

- A new game adds a source adapter and its schema; the platform and the console do not change.
- A stored release is always the same files, also when the source keeps only the latest file.
- One update flow for every game, and a person sees every change before a world gets it.

**Bad, or risky**

- A stored Zomboid preset copies Workshop files into the release store: build time and storage grow with the mods.
- A live world can change at a start without a new release. The mark in the console is the only warning.
- Each source has its own limits (rate limits, keys) that the adapter must keep.

**Mitigations**

- Stored is the default mode. Live is a choice made on the preset, and the module must declare it.
- The adapters keep a copy of search results for a short time, and read keys only from SSM.

## Alternatives considered

| Option | Why not chosen |
| --- | --- |
| Paste links only | Works, but the owner wants to browse and to see dependencies and compatibility before adding. |
| A mode for each mod | A release is then partly fixed and partly not, and it is hard to say what a world runs. The mode can move to each mod later, because each mod is its own entry. |
| Updates through a pull request ([ADR-0028](0028-update-proposals.md)) | A console preset has no repository. |
| Let updates with no dependency change apply themselves | The owner approves every change. |

## Open questions

- Whether a change of the items in a collection changes the collection's own `time_updated`. Section 7 does not
  depend on it.
- How long a capture of a large collection takes, and how much the release store grows with it.

- Whether the Steam Workshop API returns change notes. If not, a Zomboid draft line shows only the update date.
- Whether the Factorio portal API searches by text. If not, the adapter searches its own copy of the mod list.
- How the picker asks which Mod IDs of a Workshop item to load, when an item holds more than one.
