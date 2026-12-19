# infra/terraform-bot: the Telegram bot and notifier

This root owns the Telegram command bot (a Lambda behind a Function URL) and the notifier Lambda that sends chat
messages, with their roles and log groups. It reads the access table, the release bucket and the session workflows and
owns none of them, so a bot plan cannot touch a host or a workflow. An install without a chat does not apply this root.

- The bot runs only when Telegram calls its webhook. Telegram's webhook secret gates the public Function URL; the
  access table then resolves the Telegram account to an identity and checks the command's permission.
- The bot serves one world, `bot_world`. `/server_start` calls the API's start route
  ([ADR-0087](../../docs/adr/0087-a-chat-runs-the-apis-own-routes.md)).
- Secrets are SSM parameters, named and never passed: `/spawnpoint/bot/token` and `/spawnpoint/bot/webhook-secret`
  (`SecureString`), `/spawnpoint/bot/chat-ids` (`String`, the chats the notifier writes to), and the optional
  `/spawnpoint/email/resend-api-key`.
- `mini_app_url` must be one public HTTPS URL. The pipeline reads it from the `SPAWNPOINT_MINI_APP_URL` repository
  variable.
- `enable_notifications` switches the notifier's rules.
- Both log groups keep 14 days, because the logs hold Telegram chat ids.
- **Registering the Telegram webhook is a separate step after the first apply**
  ([docs/runbook.md](../../docs/runbook.md#telegram-bot)). Applying Terraform sends no message.

Build the Lambda bundles (`npm run build` in `lambdas/`) before a plan.
