/** The games whose start and stop a person can follow; the caller passes the catalog, so access never imports it. */
export type SubscribableGame = Readonly<{ id: string }>;

export function subscriptionKeys(games: readonly SubscribableGame[]): readonly string[] {
  return [
    ...games.flatMap((game) => [`${game.id}.started`, `${game.id}.stopped`]),
    "invitation.broadcast",
    "invitation.direct",
  ];
}

export function defaultSubscriptions(games: readonly SubscribableGame[]): Record<string, boolean> {
  return Object.fromEntries(subscriptionKeys(games).map((key) => [key, false]));
}

export function validateSubscriptions(value: unknown, games: readonly SubscribableGame[]): Record<string, boolean> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const allowed = subscriptionKeys(games);
  if (Object.keys(input).some((key) => !allowed.includes(key))) return null;
  if (Object.values(input).some((enabled) => typeof enabled !== "boolean")) return null;
  const normalized = defaultSubscriptions(games);
  for (const [key, enabled] of Object.entries(input)) normalized[key] = enabled as boolean;
  return normalized;
}
