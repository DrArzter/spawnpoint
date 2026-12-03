// Mints the one-time link that makes its holder the first Owner (ADR-0112).
// The operator's AWS access is the root of trust, so a fresh deployment needs
// no chat and no email. It refuses once the deployment has an Owner.
//
//   node lambdas/tools/owner-invitation.ts --table <access table> --panel-url <https://...>
//
// Prints `owner_link=<url>` on success and `owner_link=` with `reason=` otherwise.
// Needs AWS credentials and AWS_REGION in the environment.

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";

import { accessInvitationUrl, issueAccessInvitation, ownerInvitationItem } from "../src/access/access-invitations.ts";
import { accessInvitationKey, bootstrapKey } from "../src/access/keys.ts";

function option(name: string): string {
  const index = process.argv.indexOf(`--${name}`);
  const value = index === -1 ? "" : (process.argv[index + 1] ?? "");
  if (value === "" || value.startsWith("--")) {
    console.error(`usage: node lambdas/tools/owner-invitation.ts --table <name> --panel-url <url>; --${name} is missing`);
    process.exit(2);
  }
  return value;
}

const table = option("table");
const panelUrl = option("panel-url");
const document = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const claim = await document.send(new GetCommand({ TableName: table, Key: bootstrapKey, ConsistentRead: true }));
if (claim.Item !== undefined) {
  console.log("owner_link=");
  console.log("reason=owner_already_claimed");
  process.exit(0);
}

const issued = issueAccessInvitation();
await document.send(new PutCommand({
  TableName: table,
  Item: { ...accessInvitationKey(issued.tokenHash), ...ownerInvitationItem(issued, new Date().toISOString()) },
  ConditionExpression: "attribute_not_exists(pk)",
}));
console.log(`owner_link=${accessInvitationUrl(panelUrl, issued.token)}`);
console.log("reason=");
