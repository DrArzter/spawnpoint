import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { ApiError, failureKind, type AccessCandidate, type AccessInvitation, type ApiFailureKind, type BackupEntry, type BackupInventory, type FlagChange, type GameVersionList, type ConfigFile, type ConfigFileContent, type ConfigFileList, type ConsoleEntry, type HostMetrics, type Spend, type InvitationRecipient, type InvitationSummary, type LinkedLoginAccounts, type MetricRange, type ReleaseDiff, type ReleaseMod, type ReleaseModPage, type SavedWhitelist, type SubscriptionState, type WorldLogRead, type WorldWhitelist, type SpawnpointApi } from "../api/contract";
import { useApi, useSignInConfig } from "../api/context";
import type { StatusKind } from "./status";
import { formatBytes, formatDateTime } from "../lib/format";
import { GOOGLE_CLIENT_ID } from "../lib/signin";
import type { Game, Member, OwnerBootstrap, Role, World } from "../model";
import { action, type Action } from "./actions";
import type { Notify } from "./notify";
import type { AssistantChoice, FeaturesModel, BackupsModel, CandidateRow, CreatePresetModel, PresetFieldModel, HostLogRow, WorldLogModel, ConfigEditorModel, ConfigFileRow, ConfigFilesModel, ConfirmationModel, InvitationModel, InvitationsModel, Loading, LoginAccountsModel, MetricsModel, ModsModel, ModsPage, NotificationsModel, ReleaseChangesModel, RequestSummary, RoleEditorModel, RolesModel, UsersModel, WhitelistModel } from "./models";
import { releaseChangeRows } from "./release-diff";
import { PRESET_ID_PATTERN, presetIdFor } from "./presets";
import { useCollectionReads } from "./mod-collections";
import { candidateKey, type AccessDirectory } from "./access-directory";
import { defaultRoleChoice, offeredPermissions, ROLE_ID_PATTERN, roleChoice, roleDeleteRefusal, roleEditRefusal, roleIdFor } from "./roles";
import { FRESH_MODS_VIEW, MOD_SEARCH_DELAY_MS, modListQuery, modSourceEntries, type ModsView } from "./release-mods";
import { type PlayerNameRule, whitelistNameError } from "./whitelist";
import { t } from "../i18n";

/*
 * The data each page loads for itself and what may be done with it. Every
 * hook here returns a model and nothing else; the skin that renders it never
 * touches the API. `notify` is how an outcome reaches the person, whatever
 * the skin draws it as.
 */

export type LoadState<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "error"; error: string; kind: ApiFailureKind };

/**
 * The last value of each load, for one API (one session), by the key that
 * names what it read. A page that comes back shows what it showed and
 * refreshes it silently (stale-while-revalidate), so a revisit never shows a
 * skeleton (R10); a failed refresh keeps the value. A null key keeps nothing.
 */
export class KeptLoads {
  private readonly values = new Map<string, unknown>();

  /** What a load shows while it runs: the kept value, else a placeholder. */
  start<T>(key: string | null): LoadState<T> {
    return key !== null && this.values.has(key) ? { status: "ready", value: this.values.get(key) as T } : { status: "loading" };
  }

  succeeded<T>(key: string | null, value: T): LoadState<T> {
    if (key !== null) this.values.set(key, value);
    return { status: "ready", value };
  }

  /** A failed read shows its error, or null: the kept value stays in its place. */
  failed<T>(key: string | null, error: Extract<LoadState<T>, { status: "error" }>): LoadState<T> | null {
    return key !== null && this.values.has(key) ? null : error;
  }
}

const kept = new WeakMap<SpawnpointApi, KeptLoads>();

export function keptLoads(api: SpawnpointApi): KeptLoads {
  let loads = kept.get(api);
  if (!loads) {
    loads = new KeptLoads();
    kept.set(api, loads);
  }
  return loads;
}

/**
 * One read of the API. `key` names what it reads (the same key, the same
 * thing), so a revisit shows the kept value while it reads again; `deps` adds
 * what only asks for a fresh read, such as an operation that settled.
 */
function useLoad<T>(load: (() => Promise<T>) | null, key: string, deps: readonly unknown[] = []): [LoadState<T>, () => void, (update: (value: T) => T) => void] {
  const loads = keptLoads(useApi());
  const [state, setState] = useState<LoadState<T>>(() => loads.start<T>(key));
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (load === null) return;
    let current = true;
    setState(loads.start<T>(key));
    load()
      .then((value) => { if (current) setState(loads.succeeded(key, value)); })
      .catch((cause: unknown) => {
        if (!current) return;
        const shown = loads.failed<T>(key, { status: "error", error: cause instanceof Error ? cause.message : t("common.requestFailed"), kind: failureKind(cause) });
        if (shown) setState(shown);
      });
    return () => { current = false; };
  // The caller names what the load depends on; the loader itself is recreated every render.
  }, [key, ...deps, revision]);
  const retry = useCallback(() => setRevision((value) => value + 1), []);
  const update = useCallback((updater: (value: T) => T) => setState((current) => (current.status === "ready" ? loads.succeeded(key, updater(current.value)) : current)), [key, loads]);
  return [state, retry, update];
}

function asLoading<T>(state: LoadState<T>, retry: () => void, retryId: string): Loading<T> {
  if (state.status === "error") return { status: "error", error: state.error, kind: state.kind, retry: action(retryId, t("common.tryAgain"), retry) };
  return state;
}

// --- backups -----------------------------------------------------------------

export function useBackups(gameId: string, world: World, opts: Readonly<{ canRead: boolean; canRestore: boolean; busy: boolean; settled: string; onRestore: (entry: BackupEntry) => void; onDownload: ((entry: BackupEntry) => void) | null }>): BackupsModel {
  const api = useApi();
  const [filter, setFilter] = useState<string | null>(null);
  useEffect(() => { setFilter(null); }, [world.id]);
  const [state, retry] = useLoad<BackupInventory>(opts.canRead ? () => api.loadBackups(gameId, world.id) : null, `backups:${gameId}/${world.id}`, [opts.canRead, opts.settled]);
  const onDownload = opts.onDownload;
  const inventory = useMemo<Loading<{ entries: readonly BackupEntry[]; unverified: number; truncated: boolean }>>(() => {
    if (state.status !== "ready") return asLoading(state, retry, "backups.retry");
    return { status: "ready", value: { entries: state.value.entries.filter((entry) => filter === null || entry.generationId === filter), unverified: state.value.unverified, truncated: state.value.truncated } };
  }, [state, filter, retry]);
  return {
    canRead: opts.canRead,
    canRestore: opts.canRestore,
    filter,
    setFilter,
    wipes: world.wipes,
    inventory,
    wipeNumber: (generationId) => world.wipes.find((wipe) => wipe.id === generationId)?.number,
    restore: (entry) => action("backup.restore", t("common.restore"), () => opts.onRestore(entry), {
      icon: "restore",
      disabled: !opts.canRestore || entry.generationId === null || opts.busy,
      hint: restoreHint(entry, opts.canRestore),
    }),
    download: onDownload === null ? null : (entry) => action("backup.download", t("backups.downloadArchive"), () => onDownload(entry), {
      icon: "download",
      hint: t("backups.linkWorksFiveMinutes"),
    }),
  };
}

// --- whitelist (ADR-0066) ------------------------------------------------------

/**
 * A world's whitelist, read only while its tab is open. Every change saves the
 * whole list; a running world reloads it at once, a stopped one at its start.
 */
export function useWhitelist(gameId: string, world: World, open: boolean, notify: Notify, playerName: PlayerNameRule | null): WhitelistModel {
  const api = useApi();
  const [state, retry, update] = useLoad<WorldWhitelist>(open ? () => api.loadWhitelist(gameId, world.id) : null, `whitelist:${gameId}/${world.id}`, [open]);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const names = state.status === "ready" ? state.value.names : [];
  const name = draft.trim();
  const draftError = name === "" ? null : whitelistNameError(name, names, playerName);
  const when = (saved: SavedWhitelist) => saved.applied === "reloading" ? t("whitelist.runningServerReloadsList") : t("common.worldDisplayNameReadsNextStart", { worldDisplayName: world.displayName });
  const save = async (next: readonly string[], said: (saved: SavedWhitelist) => string): Promise<boolean> => {
    setSaving(true);
    try {
      const saved = await api.updateWhitelist(gameId, world.id, next);
      update(() => saved);
      notify({ tone: "success", message: said(saved) });
      return true;
    } catch (error) {
      notify({ tone: "error", message: error instanceof Error ? error.message : t("common.whitelistCouldNotSaved") });
      return false;
    } finally {
      setSaving(false);
    }
  };
  const add = action("whitelist.add", t("whitelist.addPlayer"), () => {
    if (name === "" || draftError !== null) return;
    void save([...names, name], (saved) => t("whitelist.nameWhitelistWhen", { name, when: when(saved) })).then((saved) => { if (saved) setDraft(""); });
  }, { icon: "add", disabled: state.status !== "ready" || name === "" || draftError !== null || saving, busy: saving });
  const list: WhitelistModel["list"] = state.status !== "ready" ? asLoading(state, retry, "whitelist.retry") : {
    status: "ready",
    value: {
      managed: state.value.managed,
      updatedAt: state.value.updatedAt,
      updatedBy: state.value.updatedBy,
      rows: state.value.names.map((player) => ({
        name: player,
        remove: action(`whitelist.remove.${player}`, t("whitelist.remove"), () => void save(names.filter((item) => item !== player), (saved) => t("whitelist.playerOffWhitelistWhen", { player, when: when(saved) })), {
          icon: "close", danger: true, disabled: saving, hint: t("whitelist.removePlayerFromWhitelist", { player }),
        }),
      })),
    },
  };
  return { world, list, ...(world.whitelistCount === undefined ? {} : { expected: world.whitelistCount }), draft, setDraft, draftError, add };
}

// --- config files (ADR-0093) --------------------------------------------------

/** The rows of a world's config files, sorted by path; a file that is not text cannot be opened. */
function configRows(files: readonly ConfigFile[], select: (path: string) => void): readonly ConfigFileRow[] {
  return [...files].sort((a, b) => a.path.localeCompare(b.path)).map((file) => ({
    path: file.path,
    bytes: file.bytes,
    edited: file.source !== "release",
    added: file.source === "world_only",
    releaseChanged: file.releaseChanged,
    updatedAt: file.updatedAt,
    updatedBy: file.updatedBy,
    open: action(`config.open.${file.path}`, t("common.edit"), () => select(file.path), {
      icon: "edit",
      disabled: !file.editable,
      hint: file.editable ? t("common.editPath", { path: file.path }) : t("whitelist.bytesNotTextToo", { bytes: formatBytes(file.bytes) }),
    }),
  }));
}

/** The open file's state as the editor shows it: its text lives in the model, a failure offers a retry. */
function editorContent(content: LoadState<ConfigFileContent>, reload: () => void): ConfigEditorModel["content"] {
  if (content.status === "ready") return { status: "ready", value: null };
  if (content.status === "loading") return content;
  return { status: "error", error: content.error, kind: content.kind, retry: action("config.retry", t("common.tryAgain"), reload) };
}

type ConfigEdit = Readonly<{
  api: ReturnType<typeof useApi>;
  gameId: string;
  worldId: string;
  path: string;
  when: string;
  notify: Notify;
  setWorking: (working: boolean) => void;
  setDraft: (draft: string | null) => void;
  setStale: (stale: boolean) => void;
  refresh: () => Promise<void>;
  fail: (error: unknown, message: string) => void;
}>;

async function refreshConfigList(api: ReturnType<typeof useApi>, gameId: string, worldId: string, updateList: (update: () => ConfigFileList) => void): Promise<void> {
  try {
    const fresh = await api.loadConfigFiles(gameId, worldId);
    updateList(() => fresh);
  } catch {
    // The list is shown again from the server when it is opened; a failed refresh keeps the old one.
  }
}

// A save or reset refused because the file changed meanwhile marks the editor stale.
function reportConfigFailure(error: unknown, message: string, setStale: (stale: boolean) => void, notify: Notify): void {
  if (error instanceof ApiError && error.code === "config_file_changed") setStale(true);
  notify({ tone: "error", message: error instanceof Error ? error.message : message });
}

function saveConfigFile(edit: ConfigEdit, draft: string, sha256: string, onSaved: (saved: Readonly<{ sha256: string }>) => void): void {
  edit.setWorking(true);
  void edit.api.saveConfigFile(edit.gameId, edit.worldId, edit.path, draft, sha256)
    .then(async (saved) => {
      onSaved(saved);
      edit.setDraft(null);
      edit.notify({ tone: "success", message: t("config.pathSavedWhen", { path: edit.path, when: edit.when }) });
      await edit.refresh();
    })
    .catch((error: unknown) => edit.fail(error, t("common.fileCouldNotSaved")))
    .finally(() => edit.setWorking(false));
}

function resetConfigFile(edit: ConfigEdit, worldSha256: string | null, reloadContent: () => void): void {
  edit.setWorking(true);
  void edit.api.resetConfigFile(edit.gameId, edit.worldId, edit.path, worldSha256)
    .then(async () => {
      edit.setDraft(null);
      edit.setStale(false);
      edit.notify({ tone: "success", message: t("config.pathReleasesFileAgain", { path: edit.path, when: edit.when }) });
      reloadContent();
      await edit.refresh();
    })
    .catch((error: unknown) => edit.fail(error, t("common.fileCouldNotReset")))
    .finally(() => edit.setWorking(false));
}

function configEditorModel(c: Readonly<{
  path: string;
  content: ConfigEditorModel["content"];
  text: string;
  setText: (text: string) => void;
  dirty: boolean;
  stale: boolean;
  working: boolean;
  saveable: boolean;
  resettable: boolean;
  onSave: () => void;
  onReset: () => void;
  onReload: () => void;
  onClose: () => void;
}>): ConfigEditorModel {
  return {
    path: c.path,
    content: c.content,
    text: c.text,
    setText: c.setText,
    dirty: c.dirty,
    save: action("config.save", t("config.save"), c.onSave, { icon: "check", disabled: !c.saveable || c.stale || c.working, busy: c.working, hint: c.dirty ? undefined : t("config.nothingSave") }),
    reset: c.resettable ? action("config.reset", t("config.resetRelease"), c.onReset, { icon: "restore", disabled: c.working, hint: t("config.dropWorldsVersionUse") }) : null,
    reload: c.stale ? action("config.reload", t("config.reload"), c.onReload, { icon: "refresh" }) : null,
    close: action("config.close", t("common.cancel"), c.onClose),
  };
}

/**
 * A world's config files, read only while its tab is open. One file opens at a
 * time. A save names the digest the editor loaded, so a change made meanwhile
 * is refused; the world reads its files at its next start.
 */
export function useConfigFiles(gameId: string, world: World, open: boolean, notify: Notify): ConfigFilesModel {
  const api = useApi();
  const [state, retry, updateList] = useLoad<ConfigFileList>(open ? () => api.loadConfigFiles(gameId, world.id) : null, `config:${gameId}/${world.id}`, [open]);
  const [path, setPath] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [working, setWorking] = useState(false);
  useEffect(() => { setPath(null); setDraft(null); setStale(false); }, [open, gameId, world.id]);
  const [loaded, reloadContent, updateContent] = useLoad<ConfigFileContent>(open && path !== null ? () => api.loadConfigFile(gameId, world.id, path) : null, `config:${gameId}/${world.id}:${path}`, [open]);
  // A file's text is its own: the state of the file shown before it is never the new one's.
  const content: LoadState<ConfigFileContent> = loaded.status === "ready" && loaded.value.path !== path ? { status: "loading" } : loaded;

  const refresh = () => refreshConfigList(api, gameId, world.id, updateList);
  const fail = (error: unknown, message: string) => reportConfigFailure(error, message, setStale, notify);
  const when = t("common.worldDisplayNameReadsNextStart", { worldDisplayName: world.displayName });
  const close = () => { setPath(null); setDraft(null); setStale(false); };
  const edit = (file: string): ConfigEdit => ({ api, gameId, worldId: world.id, path: file, when, notify, setWorking, setDraft, setStale, refresh, fail });
  const row = state.status === "ready" && path !== null ? state.value.files.find((file) => file.path === path) : undefined;

  const rows = state.status === "ready"
    ? configRows(state.value.files, (file) => { setPath(file); setDraft(null); setStale(false); })
    : [];

  const loadedText = content.status === "ready" ? content.value.text : null;
  const text = draft ?? loadedText ?? "";
  const dirty = loadedText !== null && draft !== null && draft !== loadedText;
  const editor = path === null ? null : configEditorModel({
    path, content: editorContent(content, reloadContent), text, setText: setDraft, dirty, stale, working,
    saveable: content.status === "ready" && dirty && draft !== null,
    resettable: row?.source === "world",
    onSave: () => {
      if (content.status !== "ready" || draft === null) return;
      saveConfigFile(edit(path), draft, content.value.sha256, (saved) => updateContent((current) => ({ ...current, text: draft, sha256: saved.sha256 })));
    },
    onReset: () => resetConfigFile(edit(path), row?.worldSha256 ?? null, reloadContent),
    onReload: () => { setDraft(null); setStale(false); reloadContent(); void refresh(); },
    onClose: close,
  });
  const list: ConfigFilesModel["list"] = state.status !== "ready" ? asLoading(state, retry, "config.list.retry") : { status: "ready", value: { release: state.value.release, rows } };
  return { world, list, editor };
}

// --- a world's recent log (ADR-0094) ------------------------------------------

const LOG_POLL_MS = 1500;
const LOG_POLL_LIMIT = 40;

type Polled<T> = { status: "idle" } | LoadState<T>;

const wait = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });

/**
 * One request whose answer arrives later: `start` sends it, then `next` reads
 * it again until `settled` says it is final. A newer start, a change of `key`
 * or leaving the page drops the older one.
 */
function usePolled<T>(key: string, intervalMs: number, limit: number, settled: (value: T) => boolean, next: (value: T) => Promise<T>): [Polled<T>, (first: () => Promise<T>) => void] {
  const [state, setState] = useState<Polled<T>>({ status: "idle" });
  const run = useRef(0);
  useEffect(() => {
    run.current += 1;
    setState({ status: "idle" });
    return () => { run.current += 1; };
  }, [key]);
  const start = useCallback((first: () => Promise<T>) => {
    run.current += 1;
    const mine = run.current;
    setState({ status: "loading" });
    void (async () => {
      try {
        let value = await first();
        let tries = 0;
        while (!settled(value)) {
          if (tries >= limit) throw new Error(t("common.noAnswerCameTime"));
          tries += 1;
          await wait(intervalMs); // NOSONAR each poll starts from the last answer
          if (run.current !== mine) return;
          value = await next(value); // NOSONAR each poll starts from the last answer
        }
        if (run.current === mine) setState({ status: "ready", value });
      } catch (cause) {
        if (run.current === mine) setState({ status: "error", error: cause instanceof Error ? cause.message : t("common.requestFailed"), kind: failureKind(cause) });
      }
    })();
  // `settled` and `next` are recreated every render; the run counter guards what they act on.
  }, [key]);
  return [state, start];
}

/** How a game's line reads: an error or warning by the words games use for them. */
export function logLineTone(text: string): HostLogRow["tone"] {
  if (/\b(?:ERROR|FATAL|SEVERE)\b|Exception\b/.test(text)) return "error";
  if (/\bWARN(?:ING)?\b/.test(text)) return "warning";
  return "plain";
}

/** Why a read that the host answered has no lines. */
const LOG_FAILURE: Readonly<Record<Exclude<WorldLogRead["status"], "pending" | "succeeded">, string>> = {
  unavailable: t("log.gameDidNotAnswer"),
  failed: t("log.hostCouldNotRead"),
  timed_out: t("log.hostDidNotAnswer"),
};

function readFailure(status: WorldLogRead["status"]): string {
  if (status === "pending") return t("common.noAnswerCameTime");
  return status === "succeeded" ? LOG_FAILURE.failed : LOG_FAILURE[status];
}

function logState(polled: Polled<WorldLogRead>, retry: Action): WorldLogModel["log"] {
  if (polled.status === "idle") return null;
  if (polled.status === "loading") return polled;
  if (polled.status === "error") return { ...polled, retry };
  const read = polled.value;
  if (read.status === "succeeded" && read.lines !== null) {
    return { status: "ready", value: { rows: read.lines.map((text, index) => ({ id: `${read.id}:${index}`, at: null, text, tone: logLineTone(text) })) } };
  }
  return { status: "error", error: readFailure(read.status), kind: "failed", retry };
}

export const ASSISTANT_CHOICES: readonly AssistantChoice[] = [
  { value: "haiku", label: "Haiku", hint: t("assistant.fastCheapShortReading") },
  { value: "sonnet", label: "Sonnet", hint: t("assistant.slowerDearerCloserReading") },
];

/**
 * A world's recent log while its tab is open. Once the world runs, the game's
 * own lines, read when the tab opens and again on request; before that, the
 * host's lines of the last start, which the operation's progress already reads.
 * A closed tab costs the host nothing.
 */
export function useWorldLog(gameId: string, world: World, open: boolean, running: boolean, startRows: readonly HostLogRow[] | null): WorldLogModel {
  const api = useApi();
  const loads = keptLoads(api);
  const key = `${gameId}/${world.id}`;
  const [read, startRead] = usePolled<WorldLogRead>(key, LOG_POLL_MS, LOG_POLL_LIMIT, (value) => value.status !== "pending", (value) => api.loadWorldLog(gameId, world.id, value.id));
  const readLog = () => startRead(() => api.requestWorldLog(gameId, world.id));
  const latest = useRef(readLog);
  latest.current = readLog;
  useEffect(() => {
    if (open && running) latest.current();
  }, [open, running, key]);

  const reading = read.status === "loading";
  const readAction = action("log.read", t("log.readLog"), readLog, {
    icon: "refresh",
    disabled: !running || reading,
    busy: reading,
    hint: running ? undefined : t("log.worldNotRunning"),
  });
  if (running) {
    const log = logState(read, action("log.retry", t("common.tryAgain"), readLog));
    const logKey = `log:${key}`;
    if (log?.status === "ready") loads.succeeded(logKey, log.value);
    // Until the new read answers, the tab shows the lines it showed last time.
    const shown = log === null || log.status === "loading" ? loads.start<{ rows: readonly HostLogRow[] }>(logKey) : log;
    return { world, source: "game", read: readAction, log: shown.status === "ready" ? shown : log };
  }
  const rows = startRows ?? [];
  return { world, source: "start", read: readAction, log: rows.length === 0 ? null : { status: "ready", value: { rows } } };
}

// --- release files (ADR-0065) -------------------------------------------------

function modsPending(state: Exclude<LoadState<ReleaseModPage>, { status: "ready" }>, retry: () => void): Loading<ModsPage> {
  return state.status === "error" ? { status: "error", error: state.error, kind: state.kind, retry: action("mods.retry", t("common.tryAgain"), retry) } : state;
}

type ModsState = Readonly<{ key: string; view: ModsView }>;

// Whether a release's players install their own set, as its manifest said it
// this session: a release read once knows its packs before the next read lands.
const splitReleases = new Map<string, boolean>();

/**
 * A release's mods of both sides, read only while the tab that shows them is
 * open (ADR-0065, ADR-0069), one page at a time. The server searches, filters,
 * sorts and pages; the search waits for a pause in typing, and any other choice
 * returns to page 1. What a person chose stays while pages load and while the
 * tab is closed, and starts again for another release.
 */
export function useReleaseMods(gameId: string, release: Readonly<{ presetId: string; version: string }> | null, onDownload: (presetId: string, version: string, mod: ReleaseMod) => void): ModsModel | null {
  const api = useApi();
  const key = release === null ? "" : `${gameId}/${release.presetId}/${release.version}`;
  const [kept, setKept] = useState<ModsState>({ key, view: FRESH_MODS_VIEW });
  const view = kept.key === key ? kept.view : FRESH_MODS_VIEW;
  const change = useCallback((patch: Partial<ModsView>) => setKept((current) => ({ key, view: { ...(current.key === key ? current.view : FRESH_MODS_VIEW), ...patch } })), [key]);
  useEffect(() => {
    if (view.search === view.applied) return;
    const timer = window.setTimeout(() => change({ applied: view.search, page: 1 }), MOD_SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [view.search, view.applied, change]);

  const query = modListQuery(view);
  const [state, retry] = useLoad<ReleaseModPage>(release === null ? null : () => api.loadReleaseMods(gameId, release.presetId, release.version, query), `mods:${key}:${JSON.stringify([query.search, query.source, query.sort, query.order, query.page])}`);
  const [held, setHeld] = useState<Readonly<{ key: string; split: boolean; pages: number; sources: ReleaseModPage["sources"] }> | null>(null);
  useEffect(() => {
    if (state.status !== "ready") return;
    splitReleases.set(key, state.value.split);
    setHeld({ key, split: state.value.split, pages: state.value.pages, sources: state.value.sources });
  }, [state, key]);
  if (release === null) return null;

  const ready = state.status === "ready" ? state.value : null;
  const facts = held?.key === key ? held : null;
  const narrowed = view.applied.trim() !== "" || view.source !== null;
  const files: Loading<ModsPage> = state.status !== "ready" ? modsPending(state, retry) : {
    status: "ready",
    value: {
      total: state.value.total,
      all: state.value.all,
      rows: state.value.mods.map((mod) => ({
        ...mod,
        source: mod.source ?? null,
        download: action(`mod.download.${mod.sha256}`, t("common.download"), () => onDownload(release.presetId, release.version, mod), { icon: "download" }),
      })),
    },
  };
  return {
    release: release.version,
    // Unknown only until the first page lands; a release that cannot be read offers the one pack.
    split: ready?.split ?? facts?.split ?? splitReleases.get(key) ?? (state.status === "error" ? false : null),
    search: view.search,
    setSearch: (value) => change({ search: value }),
    source: view.source,
    setSource: (source) => change({ source, page: 1 }),
    sources: modSourceEntries(ready?.sources ?? facts?.sources ?? []),
    sort: view.sort,
    setSort: (sortKey, direction) => change({ sort: { key: sortKey, direction }, page: 1 }),
    page: ready?.page ?? view.page,
    pages: ready?.pages ?? facts?.pages ?? 1,
    setPage: (page) => change({ page }),
    narrowed,
    clear: () => change({ search: "", applied: "", source: null, page: 1 }),
    files,
  };
}

/**
 * What a release changes (P3), read only while the Releases tab is open:
 * against `from` while a promotion waits, otherwise against what its build compared.
 */
export function useReleaseChanges(gameId: string, release: Readonly<{ presetId: string; version: string; from: string | null }> | null): ReleaseChangesModel | null {
  const api = useApi();
  const [state, retry] = useLoad<ReleaseDiff | null>(release === null ? null : () => api.loadReleaseDiff(gameId, release.presetId, release.version, release.from), `changes:${JSON.stringify([gameId, release?.presetId, release?.version, release?.from])}`);
  if (release === null) return null;
  if (state.status !== "ready") return { release: release.version, changes: asLoading(state, retry, "changes.retry") };
  const diff = state.value;
  return { release: release.version, changes: { status: "ready", value: diff === null ? null : { from: diff.from, ...releaseChangeRows(diff) } } };
}

function restoreHint(entry: BackupEntry, canRestore: boolean): string {
  if (entry.generationId === null) return t("releases.legacyBackupNotTied");
  return canRestore ? t("releases.restoreIntoNewWipe") : t("releases.roleCannotRestoreBackups");
}

// --- metrics -----------------------------------------------------------------

export const METRIC_RANGES: readonly { id: MetricRange; label: string }[] = [
  { id: "6h", label: t("metrics.n6Hours") },
  { id: "24h", label: t("metrics.n24Hours") },
  { id: "7d", label: t("metrics.n7Days") },
];

/** The host one world runs on, measured; read only while the tab is open, and again when its session starts or ends. */
export function useWorldMetrics(gameId: string | undefined, worldId: string | undefined, sessionId: string | null): MetricsModel {
  const api = useApi();
  const [range, setRange] = useState<MetricRange>("24h");
  const [state, retry] = useLoad<HostMetrics | null>(gameId === undefined || worldId === undefined ? null : () => api.loadWorldMetrics(gameId, worldId, range), `metrics:${gameId}/${worldId}:${range}`, [sessionId]);
  return { range, ranges: METRIC_RANGES, setRange, metrics: asLoading(state, retry, "metrics.retry") };
}

// --- console (ADR-0063) --------------------------------------------------------

const CONSOLE_POLL_PENDING_MS = 1500;
const CONSOLE_POLL_IDLE_MS = 5000;

export type ConsoleGateway = Readonly<{
  entries: LoadState<readonly ConsoleEntry[]>;
  sending: boolean;
  /** Resolves true when the command was accepted; a refusal reaches `notify`. */
  run: (command: string) => Promise<boolean>;
  retry: () => void;
}>;

/**
 * A world's console history, kept fresh without flicker: the first read shows
 * as loading, later reads replace the list in place. A command that waits for
 * its answer is read again sooner than a quiet log.
 */
export function useConsoleGateway(gameId: string | undefined, worldId: string | undefined, notify: Notify): ConsoleGateway {
  const api = useApi();
  const loads = keptLoads(api);
  const key = gameId === undefined || worldId === undefined ? null : `console:${gameId}/${worldId}`;
  const [entries, setEntries] = useState<LoadState<readonly ConsoleEntry[]>>(() => loads.start(key));
  const [sending, setSending] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (gameId === undefined || worldId === undefined) return;
    let current = true;
    setEntries(loads.start(key));
    api.loadConsole(gameId, worldId)
      .then((value) => { if (current) setEntries(loads.succeeded(key, value)); })
      .catch((cause: unknown) => {
        if (!current) return;
        const shown = loads.failed<readonly ConsoleEntry[]>(key, { status: "error", error: cause instanceof Error ? cause.message : t("rcon.consoleHistoryCouldNot"), kind: failureKind(cause) });
        if (shown) setEntries(shown);
      });
    return () => { current = false; };
  }, [gameId, worldId, revision]);

  const pending = entries.status === "ready" && entries.value.some((entry) => entry.status === "pending");
  useEffect(() => {
    if (gameId === undefined || worldId === undefined || entries.status !== "ready") return;
    let current = true;
    const timer = window.setTimeout(() => {
      api.loadConsole(gameId, worldId)
        .then((value) => { if (current) setEntries(loads.succeeded(key, value)); })
        .catch(() => undefined);
    }, pending ? CONSOLE_POLL_PENDING_MS : CONSOLE_POLL_IDLE_MS);
    return () => { current = false; window.clearTimeout(timer); };
  }, [gameId, worldId, entries, pending]);

  const run = useCallback(async (command: string) => {
    if (gameId === undefined || worldId === undefined) return false;
    setSending(true);
    try {
      const entry = await api.runConsoleCommand(gameId, worldId, command);
      setEntries((state) => state.status === "ready" ? loads.succeeded(key, [entry, ...state.value.filter((item) => item.id !== entry.id)]) : state);
      return true;
    } catch (cause) {
      notify({ tone: "error", message: cause instanceof Error ? cause.message : t("rcon.commandCouldNotSent") });
      return false;
    } finally {
      setSending(false);
    }
  }, [gameId, worldId, notify]);

  return { entries, sending, run, retry: () => setRevision((value) => value + 1) };
}

// --- access: users -------------------------------------------------------------

// How a waiting account introduces itself: its Telegram handle, or its email.
function candidateAccount(candidate: AccessCandidate): string {
  if (candidate.platform === "password") return candidate.email ?? t("access.emailAccount");
  return candidate.username ? `@${candidate.username}` : t("access.telegramAccount");
}

export function bootstrapDescription(bootstrap: OwnerBootstrap): string | undefined {
  if (bootstrap.state === "claimed") return undefined;
  const configuredAccount = bootstrap.telegramId ? ` (${bootstrap.telegramId})` : "";
  return t("access.signConfiguredTelegramAccount", { configuredAccount });
}

/**
 * The people waiting for access (asked, or signed in and not approved), for Needs attention's access row. They are
 * the directory's candidates, so the count and the Access page agree.
 */
export function accessRequests(directory: AccessDirectory): Loading<readonly RequestSummary[]> {
  const { candidates } = directory;
  if (candidates.status !== "ready") return candidates;
  return { status: "ready", value: candidates.value.map((candidate) => ({ id: candidateKey(candidate), displayName: candidate.displayName, platform: candidate.platform, account: candidateAccount(candidate), since: candidate.requestedAt ?? candidate.lastSeenAt, photoUrl: candidate.photoUrl })) };
}

/** Delete is reachable where the API says the caller may delete this identity. */
export function memberRemoval(member: Member, open: (member: Member) => void): Action | null {
  if (!member.canDelete) return null;
  return action("access.delete", t("access.deleteUser"), () => open(member), { danger: true, icon: "delete_forever" });
}

export function deletionConfirmation(member: Member, opts: Readonly<{ typed: string; setTyped: (value: string) => void; busy: boolean; error: string | null; confirm: () => void; cancel: () => void }>): ConfirmationModel {
  const expected = member.name.trim();
  return {
    title: t("access.deleteExpected", { expected }),
    description: t("access.removesTheirSignInMethods"),
    destructive: true,
    confirm: action("access.delete.confirm", t("access.deleteUser"), opts.confirm, { danger: true, disabled: opts.busy || opts.typed.trim() !== expected, busy: opts.busy }),
    cancel: action("access.delete.cancel", t("common.cancel"), opts.cancel, { disabled: opts.busy }),
    releaseChoice: null,
    typedConfirmation: { label: t("access.userName"), expected, value: opts.typed, set: opts.setTyped },
    error: opts.error,
  };
}

/**
 * Deletes one person; on success the row goes and the panel showing them
 * closes. A refusal changes nothing and is returned for the open dialog,
 * which keeps it in view until the next attempt.
 */
export async function deleteMember(member: Member, deps: Readonly<{ remove: (identityId: string) => Promise<void>; members: readonly Member[]; onMembersChange: (members: Member[]) => void; managing: string | null; closeManaged: () => void; notify: Notify }>): Promise<string | null> {
  try {
    await deps.remove(member.id);
  } catch (cause) {
    return cause instanceof Error ? cause.message : t("access.userCouldNotDeleted");
  }
  deps.onMembersChange(deps.members.filter((item) => item.id !== member.id));
  if (deps.managing === member.id) deps.closeManaged();
  deps.notify({ tone: "success", message: t("access.trimWasDeleted", { trim: member.name.trim() }) });
  return null;
}

export function useUsers(opts: Readonly<{ bootstrap: OwnerBootstrap; canInvite: boolean; directory: AccessDirectory; notify: Notify }>): UsersModel {
  const api = useApi();
  const { directory, notify } = opts;
  const { members, candidates: waiting, working } = directory;
  const { roles, defaultRoleId } = directory.roles;
  const [managing, setManaging] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [removing, setRemoving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [candidateRoles, setCandidateRoles] = useState<Record<string, string>>({});
  const invitations = useInvitations(opts.canInvite, notify);

  function openDeletion(member: Member) {
    setTyped("");
    setRefusal(null);
    setDeleting(member.id);
  }

  async function confirmDeletion(member: Member) {
    setRemoving(true);
    setRefusal(null);
    const refused = await deleteMember(member, { remove: api.deleteIdentity, members, onMembersChange: directory.setMembers, managing, closeManaged: () => setManaging(null), notify });
    setRemoving(false);
    if (refused === null) setDeleting(null);
    else setRefusal(refused);
  }

  const rolesReady = roles.length > 0 && defaultRoleId !== null;
  const target = members.find((member) => member.id === deleting) ?? null;
  const candidates: Loading<readonly CandidateRow[]> = waiting.status !== "ready"
    ? waiting
    : {
      status: "ready",
      value: waiting.value.map((candidate) => {
        const key = candidateKey(candidate);
        const chosen = candidateRoles[key] ?? defaultRoleId;
        return {
          id: key,
          candidate,
          account: candidateAccount(candidate),
          since: `${candidate.status === "REQUESTED" ? t("access.requestedAccess") : t("access.signed")} ${formatDateTime(candidate.status === "REQUESTED" ? candidate.requestedAt : candidate.lastSeenAt)}`,
          role: roleChoice(roles, chosen ?? "", working === key),
          setRoleId: (roleId: string) => setCandidateRoles((current) => ({ ...current, [key]: roleId })),
          approve: action("access.approve", t("access.approve"), () => { if (chosen !== null) void directory.approve(candidate, chosen); }, { icon: "check", disabled: !rolesReady, busy: working === key, hint: rolesReady ? t("access.approveChosenRole") : t("access.rolesStillLoading") }),
          dismiss: action("access.dismiss", t("access.dismiss"), () => void directory.dismiss(candidate), { icon: "close", disabled: working === key }),
        };
      }),
    };

  return {
    bootstrap: opts.bootstrap,
    bootstrapDescription: bootstrapDescription(opts.bootstrap),
    candidates,
    membersLoading: directory.membersLoading,
    members: members.map((member) => ({
      member,
      role: roleChoice(roles, member.roleId, working === member.id),
      setRoleId: (roleId: string) => void directory.changeRole(member, roleId),
      changing: working === member.id,
      linkedAccounts: action("access.linked", t("access.linkedAccounts"), () => setManaging(member.id), { icon: "link" }),
      remove: memberRemoval(member, openDeletion),
    })),
    roles,
    invitations,
    managed: members.find((member) => member.id === managing) ?? null,
    closeManaged: action("sheet.close", t("common.cancel"), () => setManaging(null)),
    deletion: target === null ? null : deletionConfirmation(target, { typed, setTyped, busy: removing, error: refusal, confirm: () => void confirmDeletion(target), cancel: () => setDeleting(null) }),
  };
}

// --- access: invitations to the project -------------------------------------------

function useInvitations(enabled: boolean, notify: Notify): InvitationsModel | null {
  const api = useApi();
  const [email, setEmail] = useState("");
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ url: string; id: string; email: string } | null>(null);
  const [state, retry] = useLoad<AccessInvitation[]>(enabled ? () => api.loadAccessInvitations() : null, "access.invitations", [enabled]);
  const [emailState] = useLoad<boolean>(enabled ? () => api.loadLoginOptions().then((options) => options.emailActions) : null, "access.emailMode", [enabled]);
  const emailMode = emailState.status === "ready" ? emailState.value : null;
  if (!enabled) return null;

  async function create() {
    setCreating(true);
    setIssued(null);
    try {
      const recipient = emailMode ? email.trim() : null;
      const result = await api.createAccessInvitation(recipient);
      setIssued({ url: result.url, id: result.id, email: recipient ?? "" });
      setEmail("");
      notify({ tone: result.delivery === "failed" ? "error" : "success", message: result.delivery === "failed" ? t("access.invitationCreatedButEmail") : t("access.invitationCreated") });
      retry();
    } catch (cause) {
      notify({ tone: "error", message: cause instanceof Error ? cause.message : t("access.invitationCouldNotCreated2") });
    } finally {
      setCreating(false);
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      notify({ tone: "success", message: t("access.invitationLinkCopied") });
    } catch {
      notify({ tone: "error", message: t("access.clipboardAccessFailedSelect") });
    }
  }

  async function revoke(invitation: AccessInvitation) {
    setRevoking(invitation.id);
    try {
      await api.revokeAccessInvitation(invitation.id);
      if (issued?.id === invitation.id) setIssued(null);
      retry();
      notify({ message: t("access.invitationRevoked") });
    } catch (cause) {
      notify({ tone: "error", message: cause instanceof Error ? cause.message : t("access.invitationCouldNotRevoked2") });
    } finally {
      setRevoking(null);
    }
  }

  return {
    emailMode,
    email,
    setEmail,
    create: action("invitation.create", t("access.createInvitation"), () => void create(), { disabled: emailMode === null, busy: creating }),
    issued: issued ? { url: issued.url, email: issued.email, copy: action("invitation.copy", t("access.copyLink"), () => void copy(issued.url)) } : null,
    list: state.status !== "ready"
      ? asLoading(state, retry, "invitation.retry")
      : { status: "ready", value: state.value.map((invitation) => ({ invitation, revoke: invitation.status === "PENDING" ? action("invitation.revoke", t("access.revoke"), () => void revoke(invitation), { busy: revoking === invitation.id }) : null })) },
  };
}

// --- access: roles --------------------------------------------------------------

/** Edit is offered where the API says `editable`; a refused one says why. */
export function roleEditAction(role: Role, run: () => void): Action {
  const reason = roleEditRefusal(role);
  return action("access.role.edit", t("common.edit"), run, { icon: "edit", disabled: reason !== null, hint: reason ?? undefined });
}

/** Delete is offered where the API says `deletable`; a refused one says why. */
export function roleRemoveAction(role: Role, defaultRoleId: string | null, run: () => void): Action {
  const reason = roleDeleteRefusal(role, defaultRoleId);
  return action("access.role.delete", t("access.deleteRole"), run, { danger: true, icon: "delete_forever", disabled: reason !== null, hint: reason ?? undefined });
}

type RoleForm = Readonly<{ mode: "create" } | { mode: "edit"; roleId: string; version: number }>;

const sameSet = (a: ReadonlySet<string>, b: readonly string[]) => a.size === b.length && b.every((item) => a.has(item));

type RoleDraft = { id: string; idTouched: boolean; name: string; description: string; permissions: Set<string> };

function roleEditorModel(c: Readonly<{
  form: RoleForm;
  editing: Role | undefined;
  draft: RoleDraft;
  draftId: string;
  idError: string | null;
  valid: boolean;
  changed: boolean;
  busy: boolean;
  refusal: string | null;
  permissions: ReturnType<typeof offeredPermissions>;
  setDraft: Dispatch<SetStateAction<RoleDraft>>;
  onSubmit: () => void;
  onCancel: () => void;
}>): RoleEditorModel | null {
  const { form, editing, draft, busy, setDraft } = c;
  if (form.mode === "edit" && !editing) return null;
  return {
    mode: form.mode,
    title: form.mode === "create" ? t("access.newRole") : t("common.editPath", { path: editing!.name }),
    id: c.draftId,
    setId: (value) => setDraft((current) => ({ ...current, id: value, idTouched: value !== "" })),
    idError: c.idError,
    name: draft.name,
    setName: (value) => setDraft((current) => ({ ...current, name: value })),
    description: draft.description,
    setDescription: (value) => setDraft((current) => ({ ...current, description: value })),
    permissions: c.permissions.map(({ permission, locked }) => {
      const checked = draft.permissions.has(permission.id);
      return {
        permission,
        checked,
        toggle: action(`access.role.permission.${permission.id}`, permission.label, () => setDraft((current) => {
          const next = new Set(current.permissions);
          if (checked) next.delete(permission.id);
          else next.add(permission.id);
          return { ...current, permissions: next };
        }), { disabled: locked || busy, hint: locked ? t("access.doNotHoldPermission") : undefined }),
      };
    }),
    error: c.refusal,
    dirty: form.mode === "edit" ? c.changed : draft.name.trim() !== "" || draft.description.trim() !== "" || draft.permissions.size > 0,
    submit: action("access.role.save", form.mode === "create" ? t("access.createRole") : t("access.saveRole"), c.onSubmit, { disabled: busy || !c.valid || c.idError !== null || !c.changed, busy }),
    cancel: action("access.role.cancel", t("common.cancel"), c.onCancel, { disabled: busy }),
  };
}

export function useRoles(opts: Readonly<{ directory: AccessDirectory; granted: ReadonlySet<string>; notify: Notify }>): RolesModel {
  const api = useApi();
  const { granted, notify } = opts;
  const directory = opts.directory.roles;
  const state = opts.directory.rolesState;
  const [reading, setReading] = useState<string | null>(null);
  const [form, setForm] = useState<RoleForm | null>(null);
  const [draft, setDraft] = useState<RoleDraft>({ id: "", idTouched: false, name: "", description: "", permissions: new Set<string>() });
  const [deleting, setDeleting] = useState<Readonly<{ roleId: string; version: number }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const roles = state.status === "ready" ? state.value : [];
  const canManage = granted.has("access.manage");
  const why = canManage ? undefined : t("access.roleCannotManageAccess");

  // Holders and versions change under a write, so the directory reads the roles again, quietly.
  const refresh = opts.directory.refreshRoles;

  // A write refused as out of date closes its form: the role is read again and the person reopens it.
  async function refused(cause: unknown, fallback: string): Promise<string | null> {
    if (cause instanceof ApiError && cause.code === "role_changed") {
      setForm(null);
      setDeleting(null);
      notify({ tone: "error", message: t("access.someoneChangedRoleList") });
      await refresh();
      return null;
    }
    return cause instanceof Error ? cause.message : fallback;
  }

  function open(next: RoleForm, from: { id: string; name: string; description: string; permissions: readonly string[] }) {
    setRefusal(null);
    setDraft({ id: from.id, idTouched: from.id !== "", name: from.name, description: from.description, permissions: new Set(from.permissions) });
    setForm(next);
  }

  async function submit(current: RoleForm) {
    const body = { name: draft.name.trim(), description: draft.description.trim(), permissions: [...draft.permissions] };
    setBusy(true);
    setRefusal(null);
    try {
      const saved = current.mode === "create" ? await api.createAccessRole(draftId, body) : await api.updateAccessRole(current.roleId, body, current.version);
      setForm(null);
      notify({ message: current.mode === "create" ? t("access.savedNameCreated", { savedName: saved.name }) : t("access.savedNameSaved", { savedName: saved.name }) });
      await refresh();
    } catch (cause) {
      setRefusal(await refused(cause, current.mode === "create" ? t("access.roleCouldNotCreated") : t("access.roleCouldNotSaved")));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeletion(role: Role, version: number) {
    setBusy(true);
    setRefusal(null);
    try {
      await api.deleteAccessRole(role.id, version);
      setDeleting(null);
      notify({ message: t("access.roleNameDeleted", { roleName: role.name }) });
      await refresh();
    } catch (cause) {
      setRefusal(await refused(cause, t("access.roleCouldNotDeleted")));
    } finally {
      setBusy(false);
    }
  }

  async function chooseDefault(roleId: string) {
    setBusy(true);
    try {
      await api.updateDefaultRole(roleId);
      notify({ message: t("access.newPeopleNowGet", { value: roles.find((role) => role.id === roleId)?.name ?? roleId }) });
      await refresh();
    } catch (cause) {
      notify({ tone: "error", message: cause instanceof Error ? cause.message : t("access.defaultRoleCouldNot") });
    } finally {
      setBusy(false);
    }
  }

  const editing = form?.mode === "edit" ? roles.find((role) => role.id === form.roleId) : undefined;
  // A new role's id is suggested from its name, never one another role has, until the person types one.
  const takenRoleIds = new Set(roles.map((role) => role.id));
  const draftId = form?.mode === "create" && !draft.idTouched ? roleIdFor(draft.name, takenRoleIds) : draft.id;
  const roleIdError = (): string | null => {
    if (!ROLE_ID_PATTERN.test(draftId)) return t("access.useLowerCaseLetterFirst");
    return takenRoleIds.has(draftId) ? t("error.role_exists") : null;
  };
  const idError = form?.mode !== "create" || draftId === "" ? null : roleIdError();
  const valid = draft.name.trim() !== "" && (form?.mode !== "create" || (ROLE_ID_PATTERN.test(draftId) && !takenRoleIds.has(draftId)));
  const changed = form?.mode !== "edit" || !editing || draft.name.trim() !== editing.name || draft.description.trim() !== editing.description || !sameSet(draft.permissions, editing.permissions);
  const removing = deleting === null ? undefined : roles.find((role) => role.id === deleting.roleId);

  const editor = form === null ? null : roleEditorModel({
    form, editing, draft, draftId, idError, valid, changed, busy, refusal,
    permissions: offeredPermissions(directory.permissions, granted),
    setDraft, onSubmit: () => void submit(form), onCancel: () => setForm(null),
  });

  const deletion: ConfirmationModel | null = deleting === null || !removing ? null : {
    title: t("access.deleteExpected", { expected: removing.name }),
    description: t("access.removesRoleCannotUndone"),
    destructive: true,
    confirm: action("access.role.delete.confirm", t("access.deleteRole"), () => void confirmDeletion(removing, deleting.version), { danger: true, disabled: busy, busy }),
    cancel: action("access.role.delete.cancel", t("common.cancel"), () => setDeleting(null), { disabled: busy }),
    releaseChoice: null,
    typedConfirmation: null,
    error: refusal,
  };

  return {
    roles: state,
    reading: roles.find((item) => item.id === reading) ?? null,
    read: (role) => action("access.role.read", t("access.permissionCount", { count: role.permissions.length }), () => setReading(role.id), { icon: "chevron_right" }),
    closeReading: action("sheet.close", t("common.cancel"), () => setReading(null)),
    create: action("access.role.create", t("access.newRole"), () => open({ mode: "create" }, { id: "", name: "", description: "", permissions: [] }), { icon: "add", disabled: !canManage, hint: why }),
    edit: (role) => roleEditAction(role, () => { setReading(null); open({ mode: "edit", roleId: role.id, version: role.version }, role); }),
    remove: (role) => roleRemoveAction(role, directory.defaultRoleId, () => { setReading(null); setRefusal(null); setDeleting({ roleId: role.id, version: role.version }); }),
    editor,
    deletion,
    defaultRole: { choice: defaultRoleChoice(roles, directory.defaultRoleId, busy || !canManage), set: (roleId) => void chooseDefault(roleId) },
  };
}

// --- access: notifications ------------------------------------------------------

function saveStatusLabel(state: "loading" | "ready" | "saving" | "error"): string {
  if (state === "saving") return t("access.saving");
  return state === "ready" ? t("access.savedIdentity") : "";
}

/**
 * The owner's feature switches on the Settings page (ADR-0127); null without
 * flags.manage. A switch saves at once, as a notification switch does, and the
 * answer's changes replace the list.
 */
export function useFeatureFlags(enabled: boolean, notify: Notify, changed: () => void): FeaturesModel | null {
  const api = useApi();
  const [capabilities, setCapabilities] = useState<FeaturesModel["capabilities"]>([]);
  const [changes, setChanges] = useState<readonly FlagChange[]>([]);
  const [state, setState] = useState<FeaturesModel["state"]>("loading");
  const [error, setError] = useState<Readonly<{ message: string; kind: ApiFailureKind }> | null>(null);
  const [reading, setReading] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setState("loading");
    setError(null);
    try {
      const view = await api.loadFlags();
      setCapabilities(view.capabilities);
      setChanges(view.changes);
      setState("ready");
    } catch (cause) {
      setError({ message: cause instanceof Error ? cause.message : t("settings.featuresCouldNotLoad"), kind: failureKind(cause) });
      setState("error");
    }
  }, []);

  useEffect(() => { if (enabled) void reload(); }, [enabled, reload]);

  async function toggle(id: string) {
    if (state !== "ready") return;
    const previous = capabilities;
    const next = capabilities.map((item) => (item.id === id ? { ...item, off: !item.off } : item));
    setCapabilities(next);
    setState("saving");
    try {
      await api.saveFlags(next.filter((item) => item.off).map((item) => item.id));
      const view = await api.loadFlags();
      setCapabilities(view.capabilities);
      setChanges(view.changes);
      setState("ready");
      // The console re-reads what the session may use, so the switched feature appears or goes at once.
      changed();
    } catch (cause) {
      setCapabilities(previous);
      setState("ready");
      notify({ tone: "error", message: cause instanceof Error ? cause.message : t("settings.featuresCouldNotSave") });
    }
  }

  if (!enabled) return null;
  const disabled = state !== "ready";
  return {
    state,
    error: error?.message ?? "",
    kind: error?.kind ?? null,
    retry: state === "error" ? action("features.retry", t("common.tryAgain"), () => void reload()) : null,
    saveStatus: saveStatusLabel(state),
    capabilities,
    changes,
    toggle: (id, label) => action(`features.${id}`, label, () => void toggle(id), { disabled }),
    reading,
    open: (id, label, hint) => action(`features.open.${id}`, label, () => setReading(id), { hint }),
    close: action("features.close", t("common.close"), () => setReading(null)),
  };
}

export function useNotifications(games: readonly Game[], notify: Notify): NotificationsModel {
  const api = useApi();
  const [subscriptions, setSubscriptions] = useState<SubscriptionState>({});
  const [state, setState] = useState<"loading" | "ready" | "saving" | "error">("loading");
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setState("loading");
    setError("");
    try {
      setSubscriptions(await api.loadSubscriptions());
      setState("ready");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("common.notificationSubscriptionsCouldNot"));
      setState("error");
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  async function toggle(id: string) {
    if (state === "loading" || state === "saving") return;
    const previous = subscriptions;
    const next = { ...subscriptions, [id]: !subscriptions[id] };
    setSubscriptions(next);
    setState("saving");
    try {
      setSubscriptions(await api.updateSubscriptions(next));
      setState("ready");
    } catch (cause) {
      setSubscriptions(previous);
      setState("ready");
      notify({ tone: "error", message: cause instanceof Error ? cause.message : t("common.notificationSubscriptionsCouldNotSaved") });
    }
  }

  const disabled = state === "loading" || state === "saving";
  return {
    state,
    error,
    retry: state === "error" ? action("notifications.retry", t("common.tryAgain"), () => void reload()) : null,
    saveStatus: saveStatusLabel(state),
    games,
    subscriptions,
    toggle: (id, label) => action(`notifications.${id}`, label, () => void toggle(id), { disabled }),
  };
}

// --- inviting players to a world ---------------------------------------------------

function invitationStatusLabel(status: InvitationSummary["status"]): string {
  const labels: Record<InvitationSummary["status"], string> = {
    READY: t("access.queued"), DELIVERING: t("access.delivering"), DELIVERED: t("access.delivered"), PARTIAL: t("access.partial"),
    FAILED: t("common.failed"), NO_RECIPIENTS: t("access.noRecipients"), PUBLISH_FAILED: t("access.queueFailed"),
  };
  return labels[status];
}

function invitationStatusKind(status: InvitationSummary["status"]): StatusKind {
  if (status === "DELIVERED") return "ok";
  if (status === "FAILED" || status === "PUBLISH_FAILED") return "error";
  if (status === "PARTIAL") return "warning";
  if (status === "READY" || status === "DELIVERING") return "progress";
  return "off";
}

function deliveryDetail(item: InvitationSummary): string {
  if (item.status === "READY" || item.status === "DELIVERING") return t("access.waitingNotifier");
  if (item.status === "NO_RECIPIENTS") return t("access.nobodyWasSubscribed");
  if (item.status === "FAILED" && item.targetCount === 0) return t("access.deliveryProcessFailed");
  if (item.targetCount === null || item.successCount === null) return t("access.noDeliveryResult");
  return t("access.successCountTargetCountDelivered", { successCount: item.successCount, targetCount: item.targetCount });
}

function deliveryLabel(recipient: InvitationRecipient): string {
  if (recipient.delivery === "ready") return t("access.acceptsDirectInvitations");
  if (recipient.delivery === "notifications_off") return t("access.directInvitationsTurnedOff");
  return t("access.mustOpenBotPrivately");
}

function players(count: number): string {
  return t("common.playerCount", { count });
}

function sendHint(audience: "broadcast" | "direct", selected: number): string {
  if (audience === "broadcast") return t("access.oneTelegramMessageGroup");
  return selected === 0 ? t("access.chooseLeastOnePlayer") : t("access.playersSelected", { players: players(selected) });
}

type PickedValues = Readonly<Record<string, string>>;

// Each value in form order: a list waits for the fields it depends on.
function presetFields(
  form: NonNullable<Game["presetForm"]>,
  picked: PickedValues,
  setPicked: Dispatch<SetStateAction<PickedValues>>,
  lists: ReturnType<typeof useVersionLists>,
  collection: ReturnType<typeof useCollectionReads>,
): { fields: PresetFieldModel[]; values: Record<string, string> } {
  const values: Record<string, string> = {};
  const omitted = new Set<string>();
  const fields: PresetFieldModel[] = [];
  for (const field of form) {
    if ([...omitted].some((object) => field.path.startsWith(`${object}.`))) continue;
    const set = (value: string) => setPicked((current) => ({ ...current, [field.path]: value }));
    if (field.kind === "collection") {
      // Optional: a preset may follow no collection. A typed link counts once it was read.
      const model = collection(field, picked[field.path] ?? "", set);
      if (model.collection?.status === "ready") values[field.path] = model.value.trim();
      fields.push(model);
      continue;
    }
    fields.push(field.kind === "choice"
      ? choiceFieldModel(field, picked, set, values, omitted)
      : listFieldModel(field, picked, set, values, lists));
  }
  return { fields, values };
}

type PresetFormField = NonNullable<Game["presetForm"]>[number];

// A choice records its value, and a choice left out hides the fields of the object it stands for.
function choiceFieldModel(field: PresetFormField, picked: PickedValues, set: (value: string) => void, values: Record<string, string>, omitted: Set<string>): PresetFieldModel {
  const value = picked[field.path] ?? (field.none !== null ? "" : field.options[0]?.value ?? "");
  values[field.path] = value;
  if (value === "" && field.none !== null) omitted.add(field.none.omits);
  const options = [...(field.none !== null ? [{ value: "", label: field.none.label }] : []), ...field.options];
  return { kind: "select", path: field.path, label: field.label, options: { status: "ready", value: options }, value, set };
}

function listFieldModel(field: PresetFormField, picked: PickedValues, set: (value: string) => void, values: Record<string, string>, lists: ReturnType<typeof useVersionLists>): PresetFieldModel {
  const needed = field.dependsOn.map((path) => [path, values[path] ?? ""] as const);
  const list = needed.every(([, value]) => value !== "") ? lists.read(field.path, Object.fromEntries(needed)) : { status: "loading" } as const;
  if (list.status !== "ready") return { kind: "select", path: field.path, label: field.label, options: list, value: "", set };
  const listed = list.value.versions;
  const value = listed.some((version) => version.id === picked[field.path]) ? picked[field.path]! : list.value.latest ?? listed[0]?.id ?? "";
  values[field.path] = value;
  return {
    kind: "select", path: field.path, label: field.label, value, set,
    options: { status: "ready", value: listed.map((version, index) => ({ value: version.id, label: index === 0 ? t("world.versionLatest", { version: version.id }) : version.id })) },
  };
}

// Mounted only while the form is open: its drafts and lists start fresh each
// time. The id follows the name until someone types one. The fields are the
// game's schema form (ADR-0116); the hook names no game and no field.
export function useCreatePreset(game: Game, opts: Readonly<{ onClose: () => void; onCreated: () => void; notify: Notify }>): CreatePresetModel {
  const api = useApi();
  const form = game.presetForm ?? [];
  const [name, setName] = useState("");
  const [typedId, setTypedId] = useState<string | null>(null);
  const [picked, setPicked] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);

  const lists = useVersionLists(game.id);
  const collections = useCollectionReads(game);

  const { fields, values } = presetFields(form, picked, setPicked, lists, collections);
  // After the reads: load the lists this render read that are not loaded yet.
  useEffect(lists.load, [game.id, lists.signature(), lists.revision]);

  // The id is suggested from the name and the choices made (a loader, say), never one another preset has.
  const presetIds = new Set(game.presets.map((preset) => preset.id));
  const choices = form.filter((field) => field.kind === "choice").map((field) => values[field.path] ?? "").filter((value) => value !== "");
  const id = typedId ?? presetIdFor(name, choices, presetIds);
  const taken = presetIds.has(id);
  const idInvalid = id !== "" && (!PRESET_ID_PATTERN.test(id) || taken);
  const trimmed = name.trim();
  const unfilled = fields.find((field) => field.kind === "collection"
    ? field.value.trim() !== "" && field.collection?.status !== "ready"
    : field.options.status !== "ready" || !field.options.value.some((option) => option.value === field.value));
  // The first reason the preset cannot be made, as the refused button's tooltip.
  const firstRefusal = (): string | null => {
    if (trimmed === "") return t("releases.presetNeedsName");
    if (!PRESET_ID_PATTERN.test(id)) return t("releases.presetIdShape");
    if (taken) return t("error.preset_exists");
    if (unfilled === undefined) return null;
    return unfilled.kind === "collection" ? t("mods.readCollectionFirst") : t("releases.presetNeedsField", { field: unfilled.label });
  };
  const refusal = firstRefusal();

  async function create() {
    if (refusal !== null || busy) return;
    setBusy(true);
    try {
      await api.requestCreatePreset(game.id, { id, displayName: trimmed, spec: specOf(fields) });
      opts.notify({ tone: "success", message: t("releases.presetCreated", { name: trimmed }) });
      opts.onCreated();
    } catch (error) {
      opts.notify({ tone: "error", message: error instanceof Error ? error.message : t("releases.presetCouldNotCreated") });
    } finally {
      setBusy(false);
    }
  }

  return {
    game,
    name,
    setName,
    id,
    setId: (value) => setTypedId(value === "" ? null : value),
    idInvalid,
    fields,
    dirty: trimmed !== "" || typedId !== null || Object.keys(picked).length > 0,
    submit: action("preset.create", t("releases.createPreset"), () => void create(), {
      icon: "add", disabled: refusal !== null || busy, busy, ...(refusal !== null ? { hint: refusal } : {}),
    }),
    cancel: action("sheet.close", t("common.cancel"), opts.onClose),
  };
}

/** The spec the shown fields make: each value at its dotted path; a choice left out adds nothing. */
export function specOf(fields: readonly PresetFieldModel[]): Record<string, unknown> {
  const spec: Record<string, unknown> = {};
  for (const field of fields) {
    const value = field.value.trim();
    if (value === "") continue;
    const parts = field.path.split(".");
    let node = spec;
    for (const part of parts.slice(0, -1)) {
      node[part] ??= {};
      node = node[part] as Record<string, unknown>;
    }
    node[parts.at(-1)!] = value;
  }
  return spec;
}

// The version lists a form reads in one render, each by its field and the
// values it is read with; load is the effect that fetches the ones missing.
function useVersionLists(gameId: string) {
  const api = useApi();
  const loads = keptLoads(api);
  const [loaded, setLoaded] = useState<Readonly<Record<string, LoadState<GameVersionList>>>>({});
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => {
    setLoaded((now) => Object.fromEntries(Object.entries(now).filter(([, state]) => state.status !== "error")));
    setRevision((value) => value + 1);
  }, []);
  const wanted: Record<string, Readonly<{ path: string; values: Readonly<Record<string, string>> }>> = {};
  return {
    revision,
    signature: (): string => JSON.stringify(Object.keys(wanted).sort((a, b) => a.localeCompare(b))),
    read(path: string, values: Readonly<Record<string, string>>): Loading<GameVersionList> {
      const key = JSON.stringify([path, values]);
      wanted[key] = { path, values };
      // A list read before in this session shows while it is read again.
      const state = loaded[key] ?? loads.start<GameVersionList>(`versions:${gameId}:${key}`);
      return asLoading(state, retry, "preset.versions.retry");
    },
    load() {
      let current = true;
      for (const [key, { path, values }] of Object.entries(wanted)) {
        if (loaded[key] !== undefined) continue;
        api.loadGameVersions(gameId, path, values)
          .then((list) => { if (current) setLoaded((now) => ({ ...now, [key]: loads.succeeded(`versions:${gameId}:${key}`, list) })); })
          .catch((cause: unknown) => {
            if (current) setLoaded((now) => ({ ...now, [key]: { status: "error", error: cause instanceof Error ? cause.message : t("common.requestFailed"), kind: failureKind(cause) } }));
          });
      }
      return () => { current = false; };
    },
  };
}

export function useInvitation(game: Game, world: World, opts: Readonly<{ onClose: () => void; notify: Notify }>): InvitationModel {
  const api = useApi();
  const [audience, setAudience] = useState<"broadcast" | "direct">("broadcast");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [sending, setSending] = useState(false);
  const [recipientState, retryRecipients] = useLoad<InvitationRecipient[]>(() => api.loadInvitationRecipients(), "invitation.recipients");
  const [historyState, refreshHistory] = useLoad<InvitationSummary[]>(() => api.loadInvitationHistory(game.id, world.id), `invitation.history:${game.id}/${world.id}`);
  const recipients = recipientState.status === "ready" ? recipientState.value : [];
  const needle = query.trim().toLocaleLowerCase();

  function toggle(recipient: InvitationRecipient) {
    if (recipient.delivery !== "ready") return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(recipient.id)) {
        next.delete(recipient.id);
      } else {
        next.add(recipient.id);
      }
      return next;
    });
  }

  async function submit() {
    setSending(true);
    try {
      await api.sendInvitation(game.id, world.id, audience, [...selected]);
      opts.notify({ tone: "success", message: audience === "broadcast" ? t("invitations.invitationAcceptedDeliveryEveryone") : t("invitations.invitationAcceptedPlayers", { players: players(selected.size) }) });
      setSelected(new Set());
      refreshHistory();
    } catch (error) {
      opts.notify({ tone: "error", message: error instanceof Error ? error.message : t("common.invitationCouldNotSent") });
    } finally {
      setSending(false);
    }
  }

  return {
    game,
    world,
    audience,
    setAudience,
    query,
    setQuery,
    recipients: recipientState.status !== "ready"
      ? asLoading(recipientState, retryRecipients, "invitation.recipients.retry")
      : { status: "ready", value: recipients.filter((recipient) => needle === "" || recipient.displayName.toLocaleLowerCase().includes(needle)).map((recipient) => ({ id: recipient.id, displayName: recipient.displayName, ready: recipient.delivery === "ready", delivery: deliveryLabel(recipient), selected: selected.has(recipient.id), toggle: () => toggle(recipient) })) },
    reachable: recipients.filter((recipient) => recipient.delivery === "ready").length,
    selectedCount: selected.size,
    clearSelection: action("invitation.clear", t("common.clearSelection"), () => setSelected(new Set()), { disabled: selected.size === 0 }),
    history: historyState.status !== "ready"
      ? asLoading(historyState, refreshHistory, "invitation.history.retry")
      : { status: "ready", value: historyState.value.slice(0, 5).map((item) => ({ id: item.id, status: { kind: invitationStatusKind(item.status), label: invitationStatusLabel(item.status) }, audience: item.audience === "broadcast" ? t("common.everyone") : t("invitations.valueSelected", { value: item.recipientCount ?? 0 }), detail: deliveryDetail(item), createdAt: item.createdAt })) },
    dirty: invitationDirty(audience, query, selected.size),
    refreshHistory: action("invitation.history.refresh", t("common.refresh"), refreshHistory, { icon: "refresh", disabled: historyState.status === "loading" }),
    send: action("invitation.send", t("invitations.sendInvitation"), () => void submit(), { icon: "send", busy: sending, disabled: sending || (audience === "direct" && selected.size === 0), hint: sendHint(audience, selected.size) }),
    close: action("sheet.close", t("common.cancel"), opts.onClose),
  };
}

// --- profile: sign-in methods -------------------------------------------------------

export function useLoginAccounts(displayName: string, notify: Notify): LoginAccountsModel {
  const api = useApi();
  const signIn = useSignInConfig();
  const [state, retry] = useLoad<LinkedLoginAccounts>(() => api.loadLinkedAccounts(), "profile.linkedAccounts");
  const [form, setForm] = useState<"add" | "change" | null>(null);
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = state.status === "ready" ? state.value : null;
  const accounts = ready?.accounts ?? [];
  const passwordAccount = accounts.find((account) => account.provider === "password");

  async function connect(link: (idToken: string) => Promise<void>, label: string, idToken: string) {
    await link(idToken);
    notify({ tone: "success", message: t("profile.labelNowSignInMethod", { label }) });
    retry();
  }

  function openForm(next: "add" | "change", account?: { email: string | null }) {
    setForm(next);
    setEmail(account?.email ?? "");
    setCurrentPassword("");
    setPassword("");
    setConfirmation("");
    setError("");
  }

  async function submit() {
    setError("");
    if (password !== confirmation) { setError(t("common.passwordsDoNotMatch")); return; }
    setBusy(true);
    try {
      if (form === "add") {
        await api.linkPassword(email, password, displayName);
        notify({ tone: "success", message: t("profile.verificationLinkWasSent", { email }) });
      } else {
        await api.changePassword(email, currentPassword, password);
        notify({ tone: "success", message: t("profile.passwordChangedExistingPassword") });
      }
      setForm(null);
      retry();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("profile.signInMethodCouldNot"));
    } finally {
      setBusy(false);
    }
  }

  async function recover(kind: "verify" | "reset", address: string) {
    setBusy(true);
    try {
      if (kind === "verify") await api.resendEmailVerification(address); else await api.requestPasswordReset(address);
      notify({ tone: "success", message: kind === "verify" ? t("profile.newVerificationLinkWas", { address }) : t("profile.ifAccountEligibleReset", { address }) });
    } catch (cause) {
      notify({ tone: "error", message: cause instanceof Error ? cause.message : t("profile.emailCouldNotSent") });
    } finally {
      setBusy(false);
    }
  }

  const linkable = ready?.linkableProviders ?? [];
  const has = (provider: string) => accounts.some((account) => account.provider === provider);
  return {
    accounts: state.status !== "ready" ? asLoading(state, retry, "accounts.retry") : { status: "ready", value: accounts },
    linkable,
    connectTelegram: ready !== null && !has("telegram") && linkable.includes("telegram") && /^[1-9]\d+$/.test(signIn.telegramClientId) ? (idToken) => connect(api.linkTelegram, "Telegram", idToken) : null,
    connectGoogle: ready !== null && !has("google") && linkable.includes("google") && GOOGLE_CLIENT_ID.test(signIn.googleClientId) ? (idToken) => connect(api.linkGoogle, "Google", idToken) : null,
    addPassword: ready !== null && passwordAccount === undefined && ready.passwordManagementAvailable ? action("accounts.password.add", t("profile.addEmailPassword"), () => openForm("add"), { icon: "add" }) : null,
    form: form === null ? null : {
      kind: form,
      email, setEmail, currentPassword, setCurrentPassword, password, setPassword, confirmation, setConfirmation,
      error,
      busy,
      dirty: currentPassword !== "" || password !== "" || confirmation !== "" || (form === "add" && email.trim() !== ""),
      submit: action("accounts.password.submit", form === "add" ? t("profile.sendVerification") : t("common.changePassword"), () => void submit(), { busy }),
      cancel: action("accounts.password.cancel", t("common.cancel"), () => setForm(null), { disabled: busy }),
    },
    rowActions: (account) => {
      if (account.provider !== "password" || !account.email) return [];
      const address = account.email;
      return account.verified
        ? [
          action("accounts.password.change", t("common.changePassword"), () => openForm("change", account), { disabled: busy }),
          action("accounts.password.reset", t("common.sendResetLink"), () => void recover("reset", address), { disabled: busy }),
        ]
        : [action("accounts.password.verify", t("profile.resendVerification"), () => void recover("verify", address), { disabled: busy })];
    },
  };
}

/** An invitation a close would lose: a changed audience (a Segmented pick fires no input event), a search or a pick. */
export function invitationDirty(audience: "broadcast" | "direct", query: string, selected: number): boolean {
  return audience !== "broadcast" || query !== "" || selected > 0;
}

/** A meter's reading: the newest value and the 6-hour peak, in percent. */
export type MeterReading = Readonly<{ value: number | null; peak: number | null }>;

/** A host's load over 6 hours: the meters' readings and the series its charts draw. */
export type HostLoad = Readonly<{ cpu: MeterReading; memory: MeterReading; metrics: HostMetrics | null }>;

function reading(metrics: HostMetrics | null, id: string): MeterReading {
  const points = metrics?.series.find((series) => series.id === id)?.points.filter((point) => point.value !== null && !point.interpolated) ?? [];
  const values = points.map((point) => point.value!);
  return { value: values.at(-1) ?? null, peak: values.length > 0 ? Math.max(...values) : null };
}

/**
 * The hosts' load for the root Home: each running world's host, read through that world's own metrics over 6
 * hours (no host-level route exists), so the live client and the demo answer alike. `keys` are game and world ids.
 */
export function useHostMeters(keys: readonly Readonly<{ gameId: string; worldId: string }>[] | null): Loading<ReadonlyMap<string, HostLoad>> {
  const api = useApi();
  const id = keys === null ? null : keys.map((key) => `${key.gameId}/${key.worldId}`).join(",");
  const [state, retry] = useLoad(keys === null ? null : () => Promise.all(keys.map(async (key) => {
    const metrics = await api.loadWorldMetrics(key.gameId, key.worldId, "6h");
    return [key.worldId, { cpu: reading(metrics, "cpu"), memory: reading(metrics, "memory"), metrics }] as const;
  })).then((entries) => new Map(entries)), `root-home-hosts:${id}`);
  return asLoading(state, retry, "home.hosts.retry");
}

/** This month's AWS spend for the root Home (ADR-0124), kept between page switches like the hosts' load; null while not asked for. */
export function useSpend(enabled: boolean): Loading<Spend> | null {
  const api = useApi();
  const [state, retry] = useLoad(enabled ? () => api.loadSpend() : null, "root-home-spend", [enabled]);
  return enabled ? asLoading(state, retry, "home.spend.retry") : null;
}
