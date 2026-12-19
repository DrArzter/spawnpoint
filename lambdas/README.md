# lambdas

Every piece of code that is not the game server and not the panel: the API, the bot and the tasks the workflows call.
Before you change the HTTP API, read [`src/handlers/api/README.md`](src/handlers/api/README.md).

## Lambda or Step Functions

**If it must answer now, it is a Lambda. If it takes minutes and can fail halfway, it is a state machine**
([ADR-0025](../docs/adr/0025-step-functions-for-long-operations.md)). Start, stop, the idle watchdog, the host drain,
promotion, the world lifecycle and the release build are state machines in [`workflows/`](../workflows/README.md).
A Lambda holds the logic of one step: it checks a manifest, verifies an archive or judges a health check. Sequencing,
waiting, retrying and rollback stay in the machine. A step that would only wrap an AWS call is a direct service
integration instead.

## Layout

| Directory | Holds |
| --- | --- |
| `src/handlers/` | One file per Lambda entry. An entry is its composition root ([ADR-0092](../docs/adr/0092-a-lambda-entry-is-its-composition-root.md)) |
| `src/handlers/api/` | The HTTP API: route groups, the dispatcher and feature handlers |
| `src/domain/` | Pure rules: the session lifecycle, backup retention, notifications. It imports only itself and `contract/` |
| `src/control-plane/` | The read model, worlds, releases, hosts, the console and their ports and AWS adapters |
| `src/access/` | Identities, roles, permissions, invitations, OAuth |
| `src/lifecycle/` | The session coordinator and the placement coordinator, with their DynamoDB stores |
| `src/builder/` | The release writer that CodeBuild runs |
| `src/notifications/` | Topics, sources and the router ([ADR-0113](../docs/adr/0113-notifications-are-modules-topics-sources-and-channels.md)) |
| `src/bot/`, `src/email/` | The Telegram bot and notifier; the email senders and the one layout |

Sixteen functions are declared across the Terraform roots in `infra/`. Each `aws_lambda_function` names its entry.

## Rules

- **Dependency direction.** Business code depends on ports; only an adapter imports the AWS SDK. The rule and its
  file-name convention are in [AGENTS.md](../AGENTS.md#backend-dependency-direction);
  `test/module-boundaries.test.ts` enforces it.
- **One IAM role per function**, scoped to what that function does.
- **Hosts are reached through SSM only.** No SSH, no VPC attachment, no key material
  ([ADR-0007](../docs/adr/0007-ssm-instead-of-ssh.md)).
- **Secrets come from SSM Parameter Store at run time**, never from an environment variable set in Terraform.
- **Anything slow is an operation with a record**, not a long request
  ([ADR-0105](../docs/adr/0105-every-operation-writes-its-own-record.md)).
- **The input builders are the one source of workflow timings.** A test checks that they reproduce
  `workflows/*.input.example.json`.
- **Pin each function's runtime** in Terraform. Today one function runs `nodejs24.x` and the others `nodejs22.x`.

## The Telegram bot

The bot is built on grammY. `src/bot/bot.ts` is its composition root; `src/bot/commands/` are thin and call the API's
own routes ([ADR-0087](../docs/adr/0087-a-chat-runs-the-apis-own-routes.md)). Two transport rules:

- The Function URL has `authorization_type = NONE`, because Telegram cannot sign requests. grammY's `secretToken`
  checks the webhook secret before any handler runs.
- `bot.catch` turns a handler error into a logged 200. A non-200 makes Telegram deliver the update again, and a broken
  bot becomes a retry storm.

## Checks

```bash
npm ci --include=dev
npm run typecheck
npm test
npm run build
```

`--include=dev` matters where `NODE_ENV=production` is set. After a change to a route's tool, also run
`npm run export-mcp-tools` ([mcp/README.md](../mcp/README.md#which-tools)).
