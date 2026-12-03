import { GetLogEventsCommand, ResourceNotFoundException, type CloudWatchLogsClient } from "@aws-sdk/client-cloudwatch-logs";

import { filterHostLog, type HostLogLine, type RawLogEvent } from "./host-log.ts";
import type { HostCommand } from "./operation-record-progress.ts";

/** The log group the host's start commands write their output to (infra/terraform/iam.tf). */
export const SESSION_COMMAND_LOG_GROUP = "/spawnpoint/session-commands";
/** Events read from the end of each stream; the filter keeps the few worth showing. */
export const LOG_EVENTS_PER_STREAM = 200;
const COMMAND_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INSTANCE_ID = /^i-[0-9a-f]{8,17}$/;
/**
 * The stream segment of the one step of `spawnpoint-start-session`, the
 * document the host start sends (infra/terraform/session-documents.tf, ADR-0082).
 */
const START_SESSION_STEP = "startSession";

/**
 * The host log of a command the record names (ADR-0105), as filtered lines.
 * A stream that does not exist yet reads as empty.
 */
export function createCommandLogReader(deps: Readonly<{ logs: Pick<CloudWatchLogsClient, "send"> }>): (command: HostCommand) => Promise<readonly HostLogLine[]> {
  return async ({ instanceId, commandId }) => {
    if (!INSTANCE_ID.test(instanceId) || !COMMAND_ID.test(commandId)) return [];
    const tails = await Promise.all(["stdout", "stderr"].map(async (stream) => {
      try {
        const page = await deps.logs.send(new GetLogEventsCommand({
          logGroupName: SESSION_COMMAND_LOG_GROUP,
          logStreamName: `${commandId}/${instanceId}/${START_SESSION_STEP}/${stream}`,
          startFromHead: false,
          limit: LOG_EVENTS_PER_STREAM,
        }));
        return (page.events ?? []).flatMap((event): RawLogEvent[] => event.timestamp === undefined || event.message === undefined ? [] : [{ timestamp: event.timestamp, message: event.message }]);
      } catch (error) {
        if (error instanceof ResourceNotFoundException) return [];
        throw error;
      }
    }));
    return filterHostLog(tails.flat());
  };
}
