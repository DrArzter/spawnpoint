# ADR-0112 — Install from AWS CloudShell with nothing but an AWS account

- Status: Accepted; the Owner link is implemented, the rest lands in the changes listed below
- Date: 2026-12-03
- Milestone: M6
- Answers: the "Distribution model" note in the [ADR index](README.md#decisions-still-to-record)
- Builds on: [ADR-0055](0055-sign-in-with-email-and-password-by-default.md) (email and password are the default way
  in), [ADR-0058](0058-sign-in-with-google.md) (every other provider is optional),
  [ADR-0070](0070-give-each-group-a-space-in-an-aws-account-it-brings.md) (a group runs in its own AWS account)
- Amends: `scripts/onboard.sh` (PR #225), which becomes the `--github` option of the installer

## Context

The owner's requirement, recorded on 2026-12-03: a new group installs Spawnpoint with **no chat and no domain of its
own; AWS gives everything**. Many people cannot install the AWS CLI, Terraform or GitHub tooling, but they can follow
"paste these two lines".

Today a new account needs all of these:

- a domain delegated to Route 53, for the panel's certificate and `api.<domain>`;
- a Telegram account, because the first Owner is claimed by a Telegram ID set as a secret by hand;
- a public GitHub fork with Actions, three environments and their secrets;
- `aws`, `gh`, `terraform`, `jq`, `openssl`, `python3` and `git` on the operator's machine.

The index's note on the distribution model found that "clone, authorise in a browser, one command" mixed two shapes: a
clone needs credentials on the operator's machine, and a browser sign-in is the console's model. A hosted broker
would join them, but the author would then hold other people's AWS access.

## Decision

**The installer runs in AWS CloudShell.** CloudShell is a shell in the AWS console. It is already signed in as the
console user, has `git`, the AWS CLI, Node.js and Python, and costs nothing. The whole install is:

```bash
git clone https://github.com/DrArzter/spawnpoint.git
./spawnpoint/install.sh
```

The browser sign-in and the clone are now in one place, in the operator's own account, and nobody else holds their
credentials. The same command works on a laptop that has the tools and an `aws login`.

**No domain: the panel and the API share one CloudFront address.** Without `--domain`, the panel is served at the
distribution's own `https://<id>.cloudfront.net` with CloudFront's certificate. The access API is a second origin of the
same distribution, under its API paths. One origin keeps the session cookies first-party; an `execute-api` address
beside a `cloudfront.net` panel would make them third-party cookies, which Safari already blocks. The
distribution-wide 403 and 404 fallback to `index.html` is dropped in this mode, so the API's own 403 and 404 reach the
panel unchanged; the panel routes in the URL fragment, so it does not need the fallback. A test keeps the
distribution's API paths covering every route. Game addresses use the host's public
DNS name ([ADR-0033](0033-connectivity-as-a-strategy.md)); SES stays off. `--domain play.example.com` keeps today's
shape.

**No chat: the first Owner comes from a one-time Owner link.** The installer mints an access invitation marked
`bootstrap` and prints its link. The holder signs in with email and password and opens the link. Redeeming it creates
the identity with the protected `owner` role and writes the `SYSTEM#BOOTSTRAP` claim in the same transaction, on the
condition that no claim exists. So exactly one Owner wins, and a used or expired link changes nothing. The operator's
AWS access is the root of trust: whoever can write the access table could already make themselves Owner. Password
login and registration are on in an install without a chat, since it would otherwise have no way in.
`BOOTSTRAP_OWNER_TELEGRAM_ID` stays as an option for a deployment that has a bot.

**No GitHub: the installer applies every root itself.** It creates the state bucket, generates the secrets into SSM,
applies the Terraform roots in dependency order, builds and uploads the Lambdas and the panel, and ends with the panel
address and the Owner link. Terraform is downloaded into the user's home if missing and checked against its published
SHA-256 sum. Each step checks what exists first, so a second run finishes a stopped one, and an update is `git pull`
plus the same command. Hosts clone the public upstream repository, so no fork is needed. `--github` keeps the
pipeline route of `onboard.sh` for a group that wants pull requests and gated deploys.

## Consequences

**Good**

- A new group needs only an AWS account: no domain, no chat, no GitHub, no local tools.
- The first Owner is claimed without personal data in Terraform or a secret.
- This deployment is unchanged: it keeps its domain, its bot and its GitHub pipeline.

**Bad, or risky**

- A `cloudfront.net` address is long, and it changes if the distribution is recreated.
- The owner link is a bearer secret for seven days, until it is used.
- A local install has no plan review gate, and an update can be run from a stale clone.
- CloudShell has 1 GB of persistent home storage and ends idle sessions; a build must fit in its temporary space.

**Mitigations**

- `--domain` gives a stable address at any time; the panel moves to it without data loss.
- The link is printed only to the operator's terminal and is never logged. The token sits in the URL fragment the panel
  reads, and only its SHA-256 hash is stored. Running the installer again issues a fresh link while the bootstrap is
  unclaimed. Nothing is issued once an Owner exists.
- The installer shows each plan and stops on a plan that deletes or replaces a stateful resource, as `onboard.sh` does.
  It refuses a clone that is behind the upstream `main`.
- The build writes to CloudShell's temporary space, and the state lives in S3, so a lost session loses nothing.

## Changes

1. The Owner link: the `bootstrap` invitation, its redeem path and `lambdas/tools/owner-invitation.ts` (this change).
2. The address without a domain: the API origin and its paths in `terraform-web`, and `api_behind_panel` in
   `terraform-access-api` (PR #361).
3. `install.sh`: the local apply of every root, CloudShell-ready.
4. `--github`: `onboard.sh` as the installer's pipeline option.

## Alternatives considered

| Option | Why not chosen |
| --- | --- |
| CloudFormation "Launch Stack" that runs CodeBuild | One click, but a second deploy path written in CloudFormation beside the Terraform roots. CloudShell reaches the same "no tools" result with the code that exists. |
| Panel on CloudFront, API on its own `execute-api` address | Session cookies become third-party cookies, which Safari blocks. |
| First visitor becomes Owner | Whoever finds the address first owns the deployment. |
| A hosted installer run by the author | The author would hold other groups' AWS access. |
