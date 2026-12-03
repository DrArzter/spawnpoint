import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

import { gameModules, LEGACY_GAME_ID } from "../control-plane/game-modules.ts";
import { dynamoTable } from "../control-plane/dynamo-table.ts";
import { parseExecutionEvent } from "../domain/notifications.ts";
import { accessAudience } from "../notifications/access-audience-store.ts";
import { notificationStore } from "../notifications/notification-store.ts";
import { route } from "../notifications/router.ts";
import { accessNotification } from "../notifications/sources/access.ts";
import { alertNotification } from "../notifications/sources/alerts.ts";
import { directNotification, notifySource } from "../notifications/sources/direct.ts";
import { executionNotification } from "../notifications/sources/step-functions.ts";
import type { NotifyEvent } from "../notifications/topic.ts";

// The notification router (ADR-0113): every source's event becomes one
// topic, checked against the catalogue and written to each recipient's inbox.

type SnsEvent = Readonly<{ Records?: ReadonlyArray<{ Sns?: { MessageId?: string; Timestamp?: string; Subject?: string | null; Message?: string } }> }>;
type BusEvent = Readonly<{ id?: string; time?: string; source?: string; "detail-type"?: string; detail?: unknown }>;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

// The composition root (ADR-0092): the clients, then the adapters over them.
const table = dynamoTable(DynamoDBDocumentClient.from(new DynamoDBClient({})));
const audience = accessAudience(table, required("ACCESS_TABLE_NAME"));
const store = notificationStore(table, required("NOTIFICATIONS_TABLE"));
const knownGames = { ids: gameModules.map((module) => module.id), legacy: LEGACY_GAME_ID };

function fromBus(event: BusEvent): NotifyEvent | null {
  const eventId = event.id ?? "";
  const at = event.time ?? new Date().toISOString();
  const detailType = event["detail-type"] ?? "";
  if (event.source === "aws.states") {
    const execution = parseExecutionEvent(event.detail);
    return execution === null ? null : executionNotification(execution, eventId, at, knownGames);
  }
  if (event.source === "spawnpoint.access") return accessNotification(detailType, event.detail, eventId, at);
  if (event.source === notifySource) return directNotification(detailType, event.detail, eventId, at);
  return null;
}

async function deliver(event: NotifyEvent | null): Promise<void> {
  if (event === null || event.eventId === "") return;
  const routed = await route(event, audience, store);
  // The topic and the outcome only: an event's arguments can name people.
  console.log(JSON.stringify(routed));
}

export async function handler(event: SnsEvent | BusEvent): Promise<void> {
  const records = (event as SnsEvent).Records;
  if (Array.isArray(records)) {
    for (const record of records) {
      const sns = record.Sns;
      if (sns?.Message === undefined) continue;
      await deliver(alertNotification(sns.Subject ?? null, sns.Message, sns.MessageId ?? "", sns.Timestamp ?? new Date().toISOString())); // NOSONAR sequential: keeps alert order
    }
    return;
  }
  await deliver(fromBus(event as BusEvent));
}
