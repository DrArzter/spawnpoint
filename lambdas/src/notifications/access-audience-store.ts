import { can, identityFromRecord, isProtectedRoleId, type Permission } from "../access/domain.ts";
import { accessIndexName, activeIdentityIndex, roleIndex } from "../access/keys.ts";
import { type StoredRole, resolveRole } from "../access/roles.ts";
import type { AccessTable, StoredItem } from "../access/table.ts";
import type { Audience } from "./router.ts";

// Who holds a permission, read from the access table: the active identities
// and the roles they hold, stored or built in (ADR-0083).

export function accessAudience(table: AccessTable, tableName: string): Audience {
  async function everyPage(gsi1pk: string): Promise<StoredItem[]> {
    const items: StoredItem[] = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await table.query({ // NOSONAR paginated: the next token comes from the previous page
        TableName: tableName, IndexName: accessIndexName, KeyConditionExpression: "gsi1pk = :key",
        ExpressionAttributeValues: { ":key": gsi1pk }, ExclusiveStartKey: cursor,
      });
      items.push(...(page.Items ?? []));
      cursor = page.LastEvaluatedKey;
    } while (cursor !== undefined);
    return items;
  }

  return {
    async holders(permission: Permission) {
      const [identities, roleItems] = await Promise.all([everyPage(activeIdentityIndex), everyPage(roleIndex)]);
      const stored = new Map<string, StoredRole | null>();
      for (const item of roleItems) {
        const roleId = String(item.role_id);
        if (!isProtectedRoleId(roleId)) stored.set(roleId, resolveRole(roleId, item));
      }
      return identities.flatMap((item) => {
        const identity = identityFromRecord(item);
        const role = stored.get(identity.roleId) ?? resolveRole(identity.roleId, undefined);
        return can({ ...identity, role }, permission) ? [identity.id] : [];
      });
    },
  };
}
