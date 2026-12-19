# Run Spawnpoint in your own AWS account

You need only an AWS account. No domain, no chat account, no GitHub account and no tools on your computer
([ADR-0112](adr/0112-install-from-aws-cloudshell-with-nothing-but-an-aws-account.md)).

## Install

1. Sign in to the [AWS console](https://console.aws.amazon.com/) and open **CloudShell** (the `>_` icon in the top
   bar).
2. Paste these two lines:

   ```bash
   git clone https://github.com/DrArzter/spawnpoint.git
   ./spawnpoint/install.sh
   ```

3. Give an address for cost alerts when it asks, and answer `y` to each step.
4. At the end it prints the panel address and a one-time Owner link. Open the panel, create an account with your email
   and a password, then open the link. You are now the Owner. The link works once and expires in seven days.
5. Confirm the email AWS sends to the alert address, so cost alerts arrive.

Run `./spawnpoint/install.sh --dry-run` first to see what it would do; it changes nothing in AWS.

The installer:

- downloads Terraform and Node.js into temporary space when the shell does not have them, checked against their
  published checksums;
- creates the Terraform state bucket and generates every secret into SSM Parameter Store, never printed;
- applies the Terraform roots an install needs (not the bot or the GitHub identities), and stops on a plan that
  would delete or replace anything;
- serves the panel and its API at one CloudFront address, `https://<id>.cloudfront.net`;
- publishes the panel and prints the Owner link.

Every step checks what exists first, so a run that stopped part-way finishes on the next run.

## Update

```bash
cd spawnpoint && git pull && ./install.sh
```

## Your own domain

`./install.sh --domain play.example.com` serves the panel at a subdomain of a domain whose DNS you control. The
installer creates its Route 53 zone and prints the NS records to add at the parent domain's DNS provider. The panel's
certificate is issued once they resolve.

## On a laptop

The same command works on a computer that has `aws` (v2), `git`, `jq`, `curl`, `openssl`, `python3`, `zip`, `unzip`
and `tar`. Sign in
with `aws login`; set `AWS_PROFILE` to use a named profile.

## With a GitHub pipeline

A group that wants pull requests and gated deploys runs Spawnpoint from a public fork with GitHub Actions instead.
`scripts/onboard.sh` prepares the account and the fork for that.

### You need

- An AWS account and an administrator sign-in that is not the root user.
- A public fork of this repository. Launched hosts clone it without a credential.
- A domain name whose DNS you control. Spawnpoint takes a subdomain of it, such as `play.example.com`, and moves that
  subdomain's zone to Route 53.
- `aws` (v2), `gh`, `terraform` 1.15 or later, `jq`, `openssl`, `python3` and `git`.

### Steps

```bash
git clone https://github.com/<you>/spawnpoint.git
cd spawnpoint
aws login
gh auth login
scripts/onboard.sh
```

Run `scripts/onboard.sh --dry-run` first to see what it would do. It changes nothing.

The script:

1. Checks the tools, the AWS sign-in and that you are an admin of a public repository.
2. Asks for the panel domain and the alert address, and optionally a CurseForge API key for modpacks.
3. Creates the Terraform state bucket (`spawnpoint-tfstate-<account>`) and writes every root's ignored `backend.hcl`.
4. Generates the session signing secret and the host passwords into SSM Parameter Store. Values never appear on a
   command line or in the output, and an existing parameter is never overwritten.
5. Applies three roots from your machine: `terraform-github` (the deploy, plan and release identities),
   `terraform-identity-admin` (the identity that changes them) and `terraform-domain` (the Route 53 zone). It shows each
   plan and asks before applying. A plan that deletes anything stops the script.
6. Turns Actions on in the fork, creates the `production`, `production-plan`, `production-identity` and
   `production-identity-admin` environments, and sets the role ARNs, the alert address and the repository variables.
   The repository's owner approves every one but `production`. For a repository that belongs to an organisation, set
   `SPAWNPOINT_REVIEWER` to the GitHub login who approves them.
7. Prints the name servers to add as NS records for your subdomain at its parent's DNS provider.

Every step checks what exists first, so running the script again finishes a run that stopped part-way and changes
nothing else.

### After the script

- Add the NS records it printed. The panel certificate is issued only once they resolve.
- Confirm the email AWS sends to the alert address.
- Run the **Deploy production** workflow on `main`. Its first run deploys every unit. Cost anomaly detection follows on
  a later deploy, once Cost Explorer is ready in the new account.
- A new account starts in the SES sandbox. Email is optional; to send it, set a sender and ask AWS for production access
  ([ADR-0020](adr/0020-email-channel.md)).

### Not yet automated

- Claiming the first Owner from the script. After the first deploy, mint the one-time Owner link
  ([ADR-0112](adr/0112-install-from-aws-cloudshell-with-nothing-but-an-aws-account.md)) with
  `node lambdas/tools/owner-invitation.ts --table <access table> --panel-url https://<domain>`, sign in with email and
  password, and open the link. `TF_VAR_BOOTSTRAP_OWNER_TELEGRAM_ID` remains an option for a deployment with a bot.
- Starting the first deploy from the script.
- Branch protection for `main`.
