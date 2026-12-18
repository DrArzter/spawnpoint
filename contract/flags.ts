// The feature flags as the Settings page reads and writes them (ADR-0127).

/** One change, as recorded: who switched which capabilities off and on. */
export type FlagChange = Readonly<{
  id: string;
  at: string;
  identityId: string;
  /** Null once the person is deleted (ADR-0071). */
  displayName: string | null;
  turnedOff: readonly string[];
  turnedOn: readonly string[];
}>;

export type FlagsView = Readonly<{
  /** Every capability this deployment routes, and whether the flags switch it off. */
  capabilities: readonly Readonly<{ id: string; off: boolean }>[];
  /** The newest changes first. */
  changes: readonly FlagChange[];
}>;
