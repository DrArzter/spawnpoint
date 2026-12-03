# ADR-0113 — Notifications are modules: topics, sources and channels

- Status: Proposed
- Date: 2026-12-03
- Milestone: M6
- Builds on: [ADR-0088](0088-a-game-declares-its-facts-once.md) (a module declares its facts once),
  [ADR-0098](0098-the-console-speaks-from-one-message-catalogue.md) (one message catalogue),
  [ADR-0104](0104-the-tables-send-the-panels-reload-message.md) (the tables send the panel's reload message),
  [ADR-0107](0107-feature-flags-in-parameter-store.md) (feature flags without a release),
  [ADR-0112](0112-install-from-aws-cloudshell-with-nothing-but-an-aws-account.md) (an install with no chat)
- Replaces: the Telegram notifier's own routing (`lambdas/src/bot/notifier.ts`, `domain/notifications.ts`) and the
  fixed subscription keys (`access/subscriptions.ts`)

## Context

The owner's requirement, recorded on 2026-12-03: notifications are **modular in everything**, and **anything** can be
sent.

Today one notifier Lambda decides everything in code:

- **What is said:** a fixed list in `domain/notifications.ts`: a world started or stopped, an invitation, an access
  approval, and the guardrail alerts from SNS.
- **Who hears it:** subscription keys built by hand (`<game>.started`, `<game>.stopped`, `invitation.*`), all off by
  default, plus a list of chat IDs in SSM.
- **How it is sent:** Telegram, and email only for an invitation.

It lives in `terraform-bot`. An install without a chat (ADR-0112) does not apply that root, so a new group receives no
notification at all, not even a budget alert in the panel. Every new kind of message means editing the notifier, its
EventBridge rules and the subscription list. A stop failure (ADR-0111), a finished release build or an update has no
way to reach a person.

## Decision

Notifications are made of three kinds of module, joined by one router and one table. No code outside a module names
a topic, a channel or a game.

### 1. Topics: what can be said

A topic is declared once, by the module that owns it, in a typed catalogue:

```ts
{
  id: "world.stop_failed",                    // <module>.<event>, stable
  module: "worlds",
  audience: { permission: "world.manage" },   // or { self: true }, or { owner: true }
  severity: "warning",                        // info | success | warning | critical
  message: "notification.world.stopFailed",   // ids in the message catalogue
  schema: worldStopFailedDetail,              // the detail the topic carries
}
```

- **By default every topic goes only to the inbox.** No topic sends a push, an email or a chat message until the
  person turns that channel on for it. The owner's decision of 2026-12-03; a topic carries no defaults of its own.
- **Audience** is a permission, not a list of people. Roles are owner-defined data, so the Owner decides who hears what
  by editing roles. `self` is for an event about one identity (an invitation for them). `owner` is for the account's
  costs and safety.
- **Wording** comes from the message catalogue in every language (ADR-0098). The catalogue test fails on a topic
  without its messages.
- **A game declares its own topics** in `server/games/<id>/game.json` under `notifications`, such as a player joining
  or a crash its health check found. The platform lists them through the game modules and never names the game.
- **Every part of the platform is a topic module, not only the games.** The first modules and examples of their
  topics:

  | Module | Example topics |
  | --- | --- |
  | `worlds` | started, stopped, start failed, stop failed (ADR-0111), idle stop |
  | `backups` | done, failed, restored |
  | `releases` | built, build failed, promoted, retired |
  | `hosts` | launched, Spot interruption, host lost |
  | `access` | access requested, approved, invitation, a new sign-in method linked |
  | `costs` | budget threshold, cost anomaly, running-hours alarm |
  | `platform` | update installed, update stopped on a deleting plan, a feature flag changed |
  | `alarms` | any CloudWatch alarm of the deployment going into or out of alarm |
  | `aws` | AWS Health events for the account's services and region |
  | a game | its own topics from `game.json` |

  A new module adds its topics the same way; nothing else changes.
- **Sensitive detail** stays out of the topic: a notification names the world and the outcome, and links to the record
  that holds the rest. A secret, a token or an address never goes in a detail.

### 2. Sources: one way in

Every notification enters as an EventBridge event on the default bus with `source` = `spawnpoint.notify` and
`detail-type` = the topic ID. Anything that can publish an event can notify:

- a Lambda, through the existing `aws-event-bus.ts` port;
- a game host, which may publish only its own game's topics: its role allows `events:PutEvents` with a condition on
  `detail-type`;
- AWS's own events, through small source adapters that translate them into topics: Step Functions executions,
  Budgets and Cost Anomaly Detection through the alert topic, CodeBuild for the updater, and AWS Health.
- **Every CloudWatch alarm**, through one generic adapter: an alarm's state change becomes the `alarms.state_changed`
  topic with the alarm's name and new state. A new alarm in any root notifies with no change to the notification code.

The router refuses an event whose topic is not in the catalogue, or whose detail does not match the topic's schema. It
logs the refusal with the topic ID only.

### 3. Channels: how it is delivered

A channel is one adapter file that implements one port:

```ts
type Channel = {
  id: string;                                    // "inbox", "push", "email", "telegram", ...
  configured(env: Environment): boolean;         // off when its configuration is missing
  deliver(to: Recipient, note: Rendered): Promise<Delivery>;   // sent | failed | unreachable
};
```

The registry lists the channels. A new channel is one file and one line, and the panel's settings draw it from the
registry. First channels:

| Channel | Needs | Notes |
| --- | --- | --- |
| `inbox` | nothing | Always on. The panel's bell. |
| `push` | VAPID keys in SSM, generated by the installer | Web Push from the Lambda; no AWS service. |
| `email` | SNS (no domain) or SES (a domain) | SNS sends from an AWS address after the person confirms it once. |
| `telegram` | the bot | The current notifier's sending, moved into an adapter. |

A feature flag (ADR-0107) switches off any topic or channel without a release.

### The router and the table

The table `spawnpoint-notifications` is on-demand, has a TTL and a stream. Each key shape has one builder.

| Item | Key | Written by | Holds |
| --- | --- | --- | --- |
| Event | `EVENT#<eventId>` / `EVENT` | router | topic, detail, time; the conditional write makes a repeated event a no-op |
| Inbox entry | `INBOX#<identityId>` / `<time>#<eventId>` | router | rendered message ids and arguments, read time; TTL 30 days |
| Delivery | `DELIVERY#<eventId>` / `<channel>#<identityId>` | delivery Lambda | outcome and error class; TTL 30 days |
| Preferences | `PREFS#<identityId>` / `PREFS` | the panel | the channels a person turned on per topic, beyond the inbox |

The flow:

1. The **router Lambda** receives the event, checks it against the catalogue and writes the event once.
2. It resolves the audience to identities through roles, and writes one inbox entry per recipient.
3. The **table's stream** drives the **delivery Lambda**. For each new inbox entry it reads the person's preferences
   and sends through each chosen, configured channel. It records each outcome as a delivery item. A failed channel is
   retried by the stream; an unreachable one (an expired push subscription) is removed.
4. The panel's bell updates through the reload message the tables already send (ADR-0104).

The router and the delivery Lambda live in a new root, `terraform-notifications`, which every install applies. The
Telegram channel is the only part that needs the bot.

### The panel

- A bell in the top bar with the unread count, and a list of the person's inbox. Opening an entry marks it read and
  goes to the record it names.
- The notification settings are a matrix of topics and channels, grouped by module and drawn from the catalogue. A
  person sees only topics their role allows.
- The API: `GET /me/notifications`, `POST /me/notifications/read`, `GET` and `PUT /me/notification-preferences`,
  and the push subscription routes. `/me/subscriptions` is replaced.

## Consequences

**Good**

- Every install has notifications, also without a chat.
- A new message is a topic in its module, not a change to the notifier. A new channel is one adapter.
- A game adds its own notifications without the platform naming it.
- One place decides who hears what, from roles the Owner already controls.
- Every notification has a record of what was sent where.

**Bad, or risky**

- More moving parts: two Lambdas, a table and a new root.
- Too many notifications make people switch them all off.
- An inbox entry holds a world name and, for some topics, a person's display name.
- Web Push on an iPhone works only for a panel added to the Home Screen.

**Mitigations**

- The router and the delivery Lambda are small and tested through their ports; the topics are data.
- Only the inbox is on by default; a person turns on push, email or chat per topic.
- The 30-day TTL bounds how long names are kept, and deleting an identity deletes its inbox, deliveries and
  preferences (UK GDPR storage limitation).
- The panel says once, where push is offered, that an iPhone needs the Home Screen app.

## Enforcement

Tests in the style of `module-boundaries.test.ts`:

- every topic has its messages in every language and a schema;
- every topic ID that code publishes is in the catalogue, and every catalogued topic has a publisher;
- only channel adapters import a delivery service's SDK;
- a game's topics are declared only in its own module.

## Changes

1. This ADR, the catalogue, the router, the table, `terraform-notifications` and the panel inbox. The current topics
   move into the catalogue.
2. Web Push.
3. Email through SNS, and SES where a domain exists.
4. The Telegram notifier becomes the `telegram` channel; `notifier.ts`, its rules and the old subscription keys are
   deleted.
5. New topics, each in its own module: stop failed, release built, backup done or failed, update installed or stopped,
   access requested, and game topics.

## Alternatives considered

| Option | Why not chosen |
| --- | --- |
| Keep the notifier and add channels to it | Every topic stays a code change in one file, and an install without a chat still gets nothing. |
| Amazon SNS topics per subject, people subscribe | SNS cannot reach the panel inbox or Web Push, and its subscriptions cannot follow roles. |
| AWS User Notifications | Made for AWS console users, not for a panel's members. |
| A notifications SaaS | A third party would hold members' contact data, and the install would need an account outside AWS. |
| Store the inbox in the access table | The access table holds identities and credentials; a high-volume, short-lived inbox with its own stream belongs in its own table. |
