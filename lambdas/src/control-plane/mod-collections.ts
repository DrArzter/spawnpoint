import type { ModCollection } from "../../../contract/mod-collections.ts";

/*
 * A mod source that has collections (ADR-0118 section 7). The game module names the source on its preset schema
 * (`x-mod-source`); the platform reads a collection only through this port.
 */
export type ModCollections = Readonly<{
  /** The collection with this id as the source has it now; null when the source has no such collection. */
  read(id: string): Promise<ModCollection | null>;
}>;

/** A source that did not answer, or answered with something that is not a collection. */
export class ModSourceUnavailable extends Error {}
