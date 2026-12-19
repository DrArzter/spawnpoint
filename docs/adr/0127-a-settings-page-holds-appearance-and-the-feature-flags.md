# ADR-0127 — A Settings page holds appearance and the feature flags

- Status: Accepted
- Date: 2026-12-18
- Milestone: M6
- Amends: [ADR-0107](0107-feature-flags-in-parameter-store.md) — the owner changes the flags in the panel

## Context

The feature flags (ADR-0107) live in one SSM parameter, `/spawnpoint/flags`. To change them, the owner needs AWS
access and the CLI. The owner does not keep a live AWS session, so switching a feature off can wait for a sign-in.

The panel's own settings have no page. Appearance (theme, look, language, palette, ambient, accent) is a card on the
Profile page, beside the person's name, picture and sign-in methods. Profile mixes who the person is with how the panel
looks.

## Decision

### A Settings page

- A gear at the bottom of the left rail opens `#/settings`. On a phone, the bottom bar carries it in the same place.
- The page is a list of sections on the left and the chosen section on the right, as the Access page is.
- **Appearance**, for everyone, moves here from Profile unchanged. Profile keeps the person: name, picture and sign-in
  methods.
- **Features**, for holders of `flags.manage` only: one row per capability with an on/off switch, and the recent
  changes.
- A section a person may not use is not in the list. With one section, the list still shows, so the page keeps one
  shape.

### The owner changes the flags in the panel

- A new permission, `flags.manage`, in the group Deployment. It is reserved: only the Owner role holds it, never a
  direct grant or another role.
- `GET /flags`: the capabilities this deployment routes, each with `off` true or false, and the last ten changes.
- `PUT /flags` with `{ "off": [names] }`: the API refuses a name it does not know, writes the parameter with
  `ssm:PutParameter`, and clears its own cache. Other containers read the new value within a minute, as before.
- `skins` stays as it is in the parameter. The page does not change it.
- Each change is recorded in the access table: who, when, and which capabilities went off and on. Records expire after
  a year.
- The flags routes are not a capability, so no flag can switch off the page that switches flags on again.
- The tools are off MCP: a flag changes the panel for every person, which is the owner's decision in the panel.

## Consequences

- The owner switches a feature off or on from any device, without AWS.
- The API role gains `ssm:PutParameter` on that one parameter. A stolen Owner session could switch features off; it
  could not switch on a feature the deployment does not route, and each change is recorded.
- The CLI path of ADR-0107 still works. A value written there shows on the page at its next read.
- Later sections, such as personal notifications or a saved Home layout, join the same page.
