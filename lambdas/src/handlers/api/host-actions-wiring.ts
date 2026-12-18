import { awsControlPlaneSources } from "../../control-plane/aws.ts";
import { awsHostGateway } from "../../control-plane/aws-ssm-host-gateway.ts";
import { dynamoHostRecords } from "../../control-plane/dynamo-host-records.ts";
import { awsDiagnosticsLinks } from "../../control-plane/s3-diagnostics-links.ts";
import { document } from "./aws-clients.ts";
import { awsHostActionRecords } from "./host-actions-store.ts";
import { hostActionsFeature } from "./host-actions.ts";
import { readyWorldSession, worldCatalog } from "./world-state.ts";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing environment variable: ${name}`);
  return value;
}

// Operating a host as deployed (ADR-0126): its ports bound to the AWS adapters.
export const deployedHostActions = hostActionsFeature({
  sources: awsControlPlaneSources,
  catalog: worldCatalog,
  session: readyWorldSession,
  gateway: awsHostGateway,
  records: awsHostActionRecords,
  hostRecords: dynamoHostRecords(document, () => requiredEnv("LIFECYCLE_TABLE_NAME")),
  links: awsDiagnosticsLinks,
  now: () => new Date(),
});
