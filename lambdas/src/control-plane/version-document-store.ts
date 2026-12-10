import type { VersionDocuments } from "./game-versions.ts";

/*
 * Version lists over HTTPS, kept for an hour per Lambda container. A failed
 * read keeps serving the last good copy; with none it fails.
 */
export function versionDocumentStore(
  fetchJson: (url: string) => Promise<unknown> = fetchJsonOnce,
  now: () => number = Date.now,
  ttlMs = 3_600_000,
  maxEntries = 64,
): VersionDocuments {
  // Keyed by URL, which request values fill: bounded, the oldest entry leaves first.
  const cache = new Map<string, Readonly<{ at: number; document: unknown }>>();
  return {
    async read(url) {
      const cached = cache.get(url);
      if (cached !== undefined && now() - cached.at < ttlMs) return cached.document;
      try {
        const document = await fetchJson(url);
        cache.delete(url);
        cache.set(url, { at: now(), document });
        if (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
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
  // Forge's whole list is about 120 KB; a reply far past that is not a version list.
  const text = await reply.text();
  if (text.length > 4_000_000) throw new Error("version list is too large");
  return JSON.parse(text);
}
