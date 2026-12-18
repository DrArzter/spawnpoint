import { GetParameterCommand, PutParameterCommand, type SSMClient } from "@aws-sdk/client-ssm";

import { ALL_ON, cachedFeatureFlags, type FeatureFlags, type FlagStore } from "./feature-flags.ts";

/**
 * The feature flags in one SSM String parameter (ADR-0107), read at most once
 * a minute per container. Without a parameter name everything is on.
 */
export function ssmFeatureFlags(client: SSMClient, capabilities: readonly string[], name = process.env.FEATURE_FLAGS_PARAMETER): FeatureFlags {
  const store = ssmFlagStore(client, name);
  return store ? cachedFeatureFlags(store.readText, { capabilities }) : ALL_ON;
}

/** The same parameter as text, read fresh and written whole, for the Settings page (ADR-0127); null without a name. */
export function ssmFlagStore(client: SSMClient, name = process.env.FEATURE_FLAGS_PARAMETER): FlagStore | null {
  if (!name) return null;
  return {
    readText: async () => (await client.send(new GetParameterCommand({ Name: name }))).Parameter?.Value ?? "{}",
    writeText: async (text) => {
      await client.send(new PutParameterCommand({ Name: name, Value: text, Type: "String", Overwrite: true }));
    },
  };
}
