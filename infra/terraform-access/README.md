# infra/terraform-access: the access table

This root owns one DynamoDB table, `spawnpoint-access`: observed sign-in candidates, approved identities with their
roles and direct grants, linked login providers, notification subscriptions and invitations.

It is separate from compute so that an access change cannot touch a game host. The API
([`../terraform-access-api`](../terraform-access-api/README.md)) and the bot
([`../terraform-bot`](../terraform-bot/README.md)) read the same table, so apply this root before them
([order](../../docs/README.md#infrastructure)).
