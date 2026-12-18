import { SendCommandCommand, SSMClient } from "@aws-sdk/client-ssm";

import { readInvocation } from "./aws-ssm-console-gateway.ts";
import type { HostGateway } from "./host-control.ts";

const INSTANCE_ID = /^i-[0-9a-f]{8,32}$/;

/** The host gateway over SSM Run Command: one fixed document, `spawnpoint-host` (ADR-0126). */
export function ssmHostGateway(ssm: SSMClient, document: () => string): HostGateway {
  return {
    send: async (hostId, request) => {
      if (!INSTANCE_ID.test(hostId)) throw new Error(`invalid host id: ${hostId}`);
      const sent = await ssm.send(new SendCommandCommand({
        DocumentName: document(),
        InstanceIds: [hostId],
        Parameters: {
          action: [request.action],
          worldId: [request.worldId],
          slot: [request.slot],
          diagnosticsKey: [request.diagnosticsKey],
        },
        TimeoutSeconds: 60,
        Comment: `host ${request.action}`,
      }));
      const commandId = sent.Command?.CommandId;
      if (!commandId) throw new Error(`host ${request.action} did not return an id`);
      return commandId;
    },
    read: (commandId, hostId) => readInvocation(ssm, commandId, hostId),
  };
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing environment variable: ${name}`);
  return value;
}

/** The deployed gateway: the document is read when an action is sent, not at load. */
export const awsHostGateway: HostGateway = ssmHostGateway(new SSMClient({}), () => requiredEnv("HOST_DOCUMENT_NAME"));
