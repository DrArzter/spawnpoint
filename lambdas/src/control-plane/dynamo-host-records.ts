import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

import { dynamoLifecycleStores } from "../lifecycle/dynamo-lifecycle-stores.ts";
import type { HostRecords } from "./host-control.ts";

/** The host records placement keeps (ADR-0054), through the lifecycle's own store. */
export function dynamoHostRecords(client: DynamoDBDocumentClient, table: () => string): HostRecords {
  const store = () => dynamoLifecycleStores(client, table()).placementStore;
  return {
    read: (hostId) => store().readHost(hostId),
    compareAndSet: (hostId, revision, record) => store().compareAndSetHost(hostId, revision, record),
  };
}
