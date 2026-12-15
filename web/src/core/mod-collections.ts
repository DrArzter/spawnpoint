import { useCallback, useEffect, useRef, useState } from "react";

import { failureKind, type ModChange, type ModChanges, type ModCollection } from "../api/contract";
import { useApi } from "../api/context";
import type { Game, Preset } from "../model";
import { t } from "../i18n";
import { formatBytes } from "../lib/format";
import { action } from "./actions";
import type { CollectionFieldModel, Loading, ModChangeRow, ModChangesModel, ModCollectionView } from "./models";

/*
 * A preset that follows a mod collection (ADR-0118 section 7). The form reads the collection a link names, to show
 * what it holds; a check reads what changed since the preset's revision took its snapshot. Neither changes anything.
 */

/** A mod's or a collection's own page at its source; null for a source with no pages. */
export function modSourceHref(source: string | undefined, id: string): string | null {
  return source === "steam-workshop" ? `https://steamcommunity.com/sharedfiles/filedetails/?id=${encodeURIComponent(id)}` : null;
}

export function collectionView(source: string | undefined, collection: ModCollection): ModCollectionView {
  const sized = collection.items.filter((item) => item.bytes !== null);
  return {
    title: collection.title,
    href: modSourceHref(source, collection.id) ?? "",
    items: collection.items.map((item) => ({
      id: item.id, title: item.title, href: modSourceHref(source, item.id) ?? "", updated: item.updated,
      image: item.image, size: item.bytes === null ? null : formatBytes(item.bytes),
    })),
    size: sized.length === 0 ? null : formatBytes(sized.reduce((total, item) => total + item.bytes!, 0)),
    gone: collection.gone.length,
  };
}

// The words and marks of a release's changes (the world's Releases tab); gone is the one a collection adds.
const CHANGE_STATUS = {
  added: () => ({ kind: "ok", label: t("common.added") }),
  updated: () => ({ kind: "info", label: t("common.changed") }),
  removed: () => ({ kind: "warning", label: t("common.removed") }),
  gone: () => ({ kind: "error", label: t("mods.changeGone") }),
  reordered: () => ({ kind: "info", label: t("common.changed") }),
} as const satisfies Readonly<Record<ModChange["kind"], () => ModChangeRow["status"]>>;

/** One row per change, in the order the API gives them: new and updated items first, then what left, then the order. */
export function modChangeRows(source: string | undefined, changes: readonly ModChange[]): ModChangeRow[] {
  return changes.map((change) => {
    const status = CHANGE_STATUS[change.kind]();
    if (change.kind === "reordered") return { id: "reordered", status, title: t("mods.orderChanged"), href: null, updated: null };
    const item = change.kind === "updated" ? change.after : change.item;
    return { id: `${change.kind}:${item.id}`, status, title: item.title, href: modSourceHref(source, item.id), updated: change.kind === "gone" || change.kind === "removed" ? null : item.updated };
  });
}

type Read = Readonly<{ link: string; state: Loading<ModCollectionView> }>;

/**
 * The collections a preset form has read, by field. A read is kept with the link it read, so a changed link shows
 * no stale collection; an answer for a link no longer typed is dropped.
 */
export function useCollectionReads(game: Game) {
  const api = useApi();
  const [reads, setReads] = useState<Readonly<Record<string, Read>>>({});
  const typed = useRef<Record<string, string>>({});

  const read = useCallback((path: string, source: string | undefined, link: string) => {
    const wanted = link.trim();
    if (wanted === "") return;
    typed.current[path] = wanted;
    const settle = (state: Loading<ModCollectionView>) => {
      if (typed.current[path] === wanted) setReads((current) => ({ ...current, [path]: { link: wanted, state } }));
    };
    settle({ status: "loading" });
    api.loadModCollection(game.id, wanted).then(
      (collection) => settle({ status: "ready", value: collectionView(source, collection) }),
      (cause: unknown) => settle({
        status: "error", error: cause instanceof Error ? cause.message : t("common.requestFailed"), kind: failureKind(cause),
        retry: action("preset.collection.retry", t("common.tryAgain"), () => read(path, source, link), { icon: "refresh" }),
      }),
    );
  }, [api, game.id]);

  /** The field's model for the link typed now. */
  return (field: Readonly<{ path: string; label: string; source?: string }>, value: string, set: (value: string) => void): CollectionFieldModel => {
    const held = reads[field.path];
    const collection = held !== undefined && held.link === value.trim() ? held.state : null;
    return {
      kind: "collection", path: field.path, label: field.label, value, collection,
      set: (next) => { typed.current[field.path] = next.trim(); set(next); },
      read: action("preset.collection.read", t("mods.readCollection"), () => read(field.path, field.source, value), {
        icon: "sync", busy: collection?.status === "loading",
        disabled: value.trim() === "" || collection?.status === "loading",
        ...(value.trim() === "" ? { hint: t("mods.collectionLinkFirst") } : {}),
      }),
    };
  };
}

/** What changed in the collection a preset follows, read once when the view opens and again on Check again. */
export function useModChanges(game: Game, preset: Preset, onClose: () => void): ModChangesModel {
  const api = useApi();
  const source = game.presetForm?.find((field) => field.kind === "collection")?.source;
  const [state, setState] = useState<Loading<ModChanges>>({ status: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    setState({ status: "loading" });
    api.loadModChanges(game.id, preset.id).then(
      (changes) => { if (current) setState({ status: "ready", value: changes }); },
      (cause: unknown) => {
        if (current) setState({
          status: "error", error: cause instanceof Error ? cause.message : t("common.requestFailed"), kind: failureKind(cause),
          retry: action("preset.mods.retry", t("common.tryAgain"), () => setRound((value) => value + 1), { icon: "refresh" }),
        });
      },
    );
    return () => { current = false; };
  }, [api, game.id, preset.id, round]);
  const changes: ModChangesModel["changes"] = state.status === "ready"
    ? { status: "ready", value: {
      title: state.value.collection.title,
      href: modSourceHref(source, state.value.collection.id) ?? "",
      checkedAt: state.value.checkedAt,
      rows: modChangeRows(source, state.value.changes),
    } }
    : state;
  return {
    presetName: preset.displayName,
    changes,
    recheck: action("preset.mods.recheck", t("mods.checkAgain"), () => setRound((value) => value + 1), { icon: "sync", busy: state.status === "loading", disabled: state.status === "loading" }),
    close: action("sheet.close", t("common.close"), onClose),
  };
}
