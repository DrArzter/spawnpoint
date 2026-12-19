# infra/terraform-notifications: the notification router

This root owns the notification router Lambda, the `spawnpoint-notifications` table (items expire after 30 days) and
the rules that feed the router: Step Functions execution events, access events, direct events and messages on the
`spawnpoint-alert` topic. The router turns them into events and into each person's inbox in the panel
([ADR-0113](../../docs/adr/0113-notifications-are-modules-topics-sources-and-channels.md)).

Every install applies it, with or without a chat. Topics, sources and channels are code in
`lambdas/src/notifications/`.
