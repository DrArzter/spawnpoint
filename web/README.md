# web

The panel: one React and Vite build, served as static files from S3 behind CloudFront. It runs in an ordinary browser
and inside Telegram as a Mini App. It holds no AWS credential; every way in is exchanged for the same Spawnpoint
session at the API ([ADR-0012](../docs/adr/0012-web-control-panel.md),
[ADR-0045](../docs/adr/0045-provider-neutral-login-sessions.md)).

What the product is and for whom: [PRODUCT.md](PRODUCT.md). How it looks and the rules every page keeps:
[DESIGN.md](DESIGN.md). The contributor rules for this directory: [AGENTS.md](../AGENTS.md#web-ui-consistency-is-a-contract).

## Structure

The console is two layers ([ADR-0059](../docs/adr/0059-separate-the-console-into-bones-and-skins.md)):

- **Bones**, `src/core/`: decide what is shown and what may be done. They hand each page a model of facts and actions.
- **A skin**, `src/skins/<id>/`: draws the models. Every skin must render every action a model carries;
  `test/skin-contract.test.ts` checks it. The `console` skin is on. The `terminal` skin is off but must still build
  ([ADR-0106](../docs/adr/0106-a-skin-can-be-switched-off.md)); `ENABLED_SKIN_IDS` in `src/skins/skin.ts` is the list.

`src/components/ui/` belongs to the front door (landing, sign-in, boot). Every word a person reads comes from
`src/i18n/` ([ADR-0098](../docs/adr/0098-the-console-speaks-from-one-message-catalogue.md)).

Constraints:

- Static only. No server-side rendering and nothing that needs a process.
- Slow actions are operations with state. A WebSocket tells the panel that a table changed; the panel then reloads
  its snapshot and never waits on the first request.
- An address is composed from the world's record, never configured. A public world has no address between sessions
  ([ADR-0033](../docs/adr/0033-connectivity-as-a-strategy.md)).
- No control may imply data or an action that the backend does not provide.

## Front door and routes

The API says which sign-in providers a deployment offers (`GET /auth/providers`); the panel draws no button that leads
nowhere.

| Arriving at | With no session | With a session |
| --- | --- | --- |
| `#/` | The front door | Redirected to `#/home`. The Telegram Mini App opens this way every time |
| `#/welcome` | The front door | The front door, on purpose: this is the address to send someone |
| Any console hash | The front door, with the hash left alone | The console |

Every way into the console lands on `#/home` (`CONSOLE_HOME_HASH`). The hash carries the scope, so a reload and a
shared link land on the same screen: `#/worlds/<game>/<world>/<tab>`, `#/releases/<game>`, `#/access/<tab>`,
`#/profile`, `#/settings/<section>`. `src/routing.ts` owns the routes and the old aliases.

## Develop

```bash
cd web
npm install
npm run dev     # http://127.0.0.1:5173/?demo runs the console with no backend
npm test
npm run build   # typecheck, then static files in web/dist
```

`scripts/check.sh ui` runs the UI gate ([tools/ui-audit/README.md](tools/ui-audit/README.md)).

## Demo mode

`?demo` answers every call from an in-memory control plane in `src/demo/`. It works in a production build too,
because the front door links to it. No call leaves the tab, and a reload resets it. Starting, stopping, wiping,
restoring and the other actions change the state that the console then reads back.

**The mode picks a transport and nothing else.** `src/api/contract.ts` states what the panel asks of a backend.
`src/api/live.ts` and `src/demo/api.ts` both implement it, and `src/auth.ts` chooses between them in one expression.
Above that line no code branches on the mode, so the demo exercises the shipped paths.

Other query flags (`fixture`, `session`, `drift`, `operation`, `failure`) seed states for the UI gate; each is
described in `src/demo/flag.ts`.

## Deploy

The `Deploy production` workflow publishes the panel after `Check` passes on `main`, when `web/` or
`scripts/deploy-web.sh` changed ([ADR-0043](../docs/adr/0043-deploy-production-from-reviewed-pull-requests.md)).

By hand, `scripts/deploy-web.sh` does the same. It needs `AWS_REGION`. It reads the API address and the public OIDC
client ids from the outputs of `infra/terraform-access-api`, or from `VITE_ACCESS_API_URL`,
`VITE_TELEGRAM_OIDC_CLIENT_ID` and `VITE_GOOGLE_OIDC_CLIENT_ID`, and refuses to publish a panel without an API
address. It skips the upload when the built `index.html` is unchanged.
