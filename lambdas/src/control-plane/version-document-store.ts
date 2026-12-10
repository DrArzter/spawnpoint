import type { VersionDocuments } from "./game-versions.ts";

/*
 * Version lists over HTTPS, kept for an hour per Lambda container. A failed
 * read keeps serving the last good copy; with none it fails.
 */
export function versionDocumentStore(
  fetchJson: (url: string) => Promise<unknown> = fetchJsonOnce,
  now: () => number = Date.now,
  ttlMs = 3_600_000,
): VersionDocuments {
  const cache = new Map<string, Readonly<{ at: number; document: unknown }>>();
  return {
    async read(url) {
      const cached = cache.get(url);
      if (cached !== undefined && now() - cached.at < ttlMs) return cached.document;
      try {
        const document = await fetchJson(url);
        cache.set(url, { at: now(), document });
        return document;
      } catch (error) {
        if (cached !== undefined) return cached.document;
        throw error;
      }
    },
  };
}

async function fetchJsonOnce(url: string): Promise<unknown> {
  const reply = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  if (!reply.ok) throw new Error(`version list answered ${reply.status}`);
  return reply.json();
}
