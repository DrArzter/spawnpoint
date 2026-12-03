import assert from "node:assert/strict";
import test from "node:test";

import { accessInvitationUsable, issueAccessInvitation, ownerInvitationItem } from "../src/access/access-invitations.ts";

test("an owner invitation is an ordinary usable invitation marked as the bootstrap", () => {
  const issued = issueAccessInvitation(1_000);
  const item = ownerInvitationItem(issued, "2026-12-03T00:00:00.000Z");
  assert.ok(accessInvitationUsable(item, 1_001));
  assert.equal(item.bootstrap, true);
  assert.equal(item.created_by, "bootstrap");
  assert.equal(item.token_hash, issued.tokenHash);
  assert.ok(!("delivery_email" in item), "an owner invitation is bound to no mailbox");
  assert.ok(!("gsi1pk" in item), "an owner invitation is not listed among the Owner's invitations");
});
