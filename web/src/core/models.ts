// The models the bones hand to a skin (web/README.md "Structure").

import type { ReactNode } from "react";

import type { AccessCandidate, AccessInvitation, ApiFailureKind, AssistantModel, BackupEntry, HostMetrics, LinkedLoginAccount, MetricRange, ModSortKey, ModSource, ModSourceFilter, Spend, SubscriptionState } from "../api/contract";
import type { ModSortDirection } from "./release-mods";
import type { StatusDescriptor } from "./status";
import type { AccessTab, ControlPlaneSnapshot, Game, Member, Operation, OwnerBootstrap, Page, PermissionInfo, Preset, Role, ServerState, SettingsSection, Wipe, World, WorldTab } from "../model";
import type { FlagChange } from "../../../contract/flags";
import type { WorldsView } from "../routing";
import type { SessionReason } from "../session";
import type { Theme, ThemePreference, ViewerProfile } from "../telegram";
import type { Palette } from "../styles/palette";
import type { Action } from "./actions";
import type { SourceView } from "./preset-source";

/*
 * The bones hand each surface one of these. A model carries facts and
 * actions and nothing about how they look: no class names, no icons of its
 * own, no markup. A skin is a set of views that draw them, and the skin
 * contract test checks that every action in a model reaches the screen.
 *
 * Every value here is data a view can render directly, so a skin never has to
 * reach back into the API or into the domain helpers to finish a sentence.
 */

/** `least`, while loading: the rows the list holds at least, when the snapshot already says, so its skeleton draws no fewer. */
export type Loading<T> = Readonly<{ status: "loading"; least?: number } | { status: "ready"; value: T } | { status: "error"; error: string; kind: ApiFailureKind; retry: Action }>;

// --- shell -----------------------------------------------------------------

export type NavigationItem = Readonly<{ id: Page; label: string; href: string; current: boolean }>;

export type ScopeModel = Readonly<{
  /** The scoped game, or nothing when the control plane lists none. */
  game: Game | undefined;
  games: readonly Game[];
  /** On the root Home no game is current; pressing one opens that game's home. */
  atRoot: boolean;
  statusOf: (game: Game) => StatusDescriptor;
  /** A short note on a game an Owner may try before it has run here (ADR-0109); null for any other. */
  noteOf: (game: Game) => string | null;
  open: boolean;
  show: Action;
  close: Action;
  select: (gameId: string) => void;
}>;

export type AppearanceModel = Readonly<{
  preference: ThemePreference;
  theme: Theme;
  accent: string;
  setPreference: (next: ThemePreference) => Promise<void>;
  setAccent: (next: string) => Promise<void>;
  palette: Palette;
  setPalette: (next: Palette) => Promise<void>;
  /** The live signs move by themselves (A22, A23); off holds them still. */
  ambient: boolean;
  setAmbient: (next: boolean) => Promise<void>;
}>;

/** A world of the scoped game, as data a frame can list and link to; its verbs are asked for through `ShellModel.worldActions`. */
export type ShellWorld = Readonly<{ id: string; name: string; href: string; status: StatusDescriptor }>;

/*
 * The optional fields below serve a skin that draws more than the list of
 * worlds (the console skin). Actions there are asked for through functions, so
 * a skin that ignores them is never asked to draw them.
 */
export type ShellModel = Readonly<{
  navigation: readonly NavigationItem[];
  page: Page;
  scope: ScopeModel;
  viewer: ViewerProfile;
  demo: boolean;
  observedAt: string | undefined;
  openProfile: Action;
  /** The scoped game's home: the worlds page as an overview. `navigation` keeps its Worlds item current there too. */
  overview?: NavigationItem;
  /** When this browser last loaded the control plane, for the Refresh button's tooltip. */
  refreshedAtIso?: string;
  worlds?: readonly ShellWorld[];
  /** People waiting for access, as the Access page lists them, when they were read; null or absent while unknown. */
  requests?: number | null;
  refreshAction?: () => Action;
  /** Start or stop and invite for one world of the scoped game; null for a world it does not list. */
  worldActions?: (worldId: string) => Readonly<{ session: Action; invite: Action | null }> | null;
  /** The scoped game's running operations, for a skin's notification area. */
  flash?: Readonly<{ operations: readonly FlashOperation[] }>;
  /** The Owner's assistant; null for anyone else, or while the deployment keeps it off. */
  assistant?: AssistantChatModel | null;
  /** The person's notification inbox (ADR-0113); absent where a skin's host has none. */
  inbox?: InboxModel;
}>;

/** One inbox entry as a skin draws it: its words, its state and where it leads. */
export type InboxRow = Readonly<{
  id: string;
  text: string;
  status: StatusDescriptor;
  /** The game of the world the entry is about; null for an entry about no world. */
  game: Game | null;
  /** What the entry is about (`worlds.started`, `releases.promoted`, `costs.budget`), for its mark when it names no world. */
  topic: string;
  at: string;
  /** Opens the record the entry is about and marks the entry read; null for an entry about no record. */
  open: Action | null;
}>;

/**
 * The notification inbox (ADR-0113): the count on the frame's button, and the
 * entries while the panel is open. Opening the panel reads it again and marks
 * everything read; what was unread then stays under New until it closes.
 */
export type InboxModel = Readonly<{
  open: Action;
  close: Action;
  shown: boolean;
  unread: number;
  /** The alarm whose drawer is open: what it means and what to do; null while none is. */
  alarm: AlarmView | null;
  rows: Loading<Readonly<{ fresh: readonly InboxRow[]; earlier: readonly InboxRow[] }>>;
}>;

/** An alarm notification opened in its drawer. */
export type AlarmView = Readonly<{
  /** The alarm's name in AWS, as CloudWatch and its logs know it. */
  name: string;
  problem: string;
  status: StatusDescriptor;
  at: string;
  meaning: string;
  steps: string;
  /** The log group, queue or state machine to read; null when the alarm names none. */
  where: string | null;
  close: Action;
}>;

/** One line of a conversation as both skins draw it (ADR-0096). */
export type ThreadEntry =
  | Readonly<{ kind: "owner"; id: string; text: string }>
  | Readonly<{ kind: "assistant"; id: string; text: string }>
  | Readonly<{ kind: "read"; id: string; title: string; status: StatusDescriptor }>
  | Readonly<{
    kind: "proposal"; id: string; title: string; destructive: boolean;
    /** The arguments the model gave, as indented JSON. */
    detail: string;
    status: StatusDescriptor;
    result: string | null;
    /** Null once the proposal is decided. */
    apply: Action | null;
    reject: Action | null;
  }>;

export type ConversationRow = Readonly<{ id: string; title: string; status: StatusDescriptor; updatedAt: string; current: boolean; select: Action }>;

/**
 * The Owner's assistant panel, opened from the frame anywhere (ADR-0096): the
 * conversations, the open one, and the message box with the model to ask.
 */
export type AssistantChatModel = Readonly<{
  open: Action;
  shown: boolean;
  close: Action;
  conversations: Loading<readonly ConversationRow[]>;
  /** The open conversation; null for a new one. */
  thread: Readonly<{ title: string; status: StatusDescriptor; entries: Loading<readonly ThreadEntry[]>; note: string | null; working: boolean }> | null;
  startNew: Action;
  choices: readonly AssistantChoice[];
  model: AssistantModel;
  setModel: (value: AssistantModel) => void;
  draft: string;
  setDraft: (value: string) => void;
  send: Action;
}>;

export type FlashOperation = Readonly<{ id: string; label: string; worldName: string; worldId: string; startedAt: string; expectedSeconds?: number; expectedSamples?: number }>;

// --- worlds -----------------------------------------------------------------

export type Notice = Readonly<{ id: string; tone: "info" | "warning" | "error" | "success"; title: string; description?: string; action?: Action }>;

export type HostFacts = Readonly<{
  name: string;
  status: StatusDescriptor;
  instanceType: string | null;
  zone: string | null;
  launchedAt: string | null;
}>;

export type SessionOverview = Readonly<{
  fleet: boolean;
  state: ServerState;
  status: StatusDescriptor;
  /** "Survival online", the active world and its state. */
  headline: string;
  reason: SessionReason;
  players: number | null;
  observedAt: string | undefined;
  host: HostFacts | null;
  fleetHosts: Readonly<{ running: number; pending: number; spot: number }>;
}>;

export type AddressFacts = Readonly<{ value: string; connectivity: World["connectivity"]; network: string }>;

export type WorldRow = Readonly<{
  world: World;
  href: string;
  status: StatusDescriptor;
  presetName: string;
  releaseSummary: string;
  /** The current wipe and when it began. */
  wipe: WorldLife | null;
  /** What stands where a wipe would: "Legacy world", "No wipes yet". */
  wipeAbsent: string;
  address: AddressFacts | null;
  addressAbsent: string;
  actions: readonly Action[];
  /** Players on this world's own session; null when unknown or none runs. */
  players?: number | null;
  /** When the host this world runs on was launched, where core can tell. */
  launchedAt?: string | null;
  /** Start or stop, with the reason it may be refused (the world page's verb). */
  sessionAction?: () => Action;
  /** The newest running operation that names this world; null when none runs. */
  operation?: Operation | null;
}>;

/** One running operation of the game, named by the world it holds. */
export type OperationRow = Readonly<{ operation: Operation; label: string; worldName: string; href: string }>;

/** One person asking for access, as data (`since` is an ISO time). */
export type RequestSummary = Readonly<{ id: string; displayName: string; platform: AccessCandidate["platform"]; account: string; since: string; photoUrl: string | null }>;

export type WorldsModel = Readonly<{
  status: "loading" | "ready" | "error";
  error: string;
  errorKind: ApiFailureKind;
  game: Game | undefined;
  /** Why a list is not shown: no games at all, or the read failed. `retry` is false when the role is the reason. */
  unavailable: Readonly<{ failed: boolean; title: string; description: string; retry: boolean }> | null;
  notices: readonly Notice[];
  overview: SessionOverview;
  rows: readonly WorldRow[];
  /** Why the list is empty and no world can be created; null when Create world says enough. */
  emptyDescription: string | null;
  refresh: Action;
  createWorld: Action | null;
  /** Absent means "list". */
  view?: WorldsView;
  views?: Readonly<{ overview: string; list: string }>;
  operations?: readonly OperationRow[];
  builds?: readonly Readonly<{ preset: Preset; status: StatusDescriptor; revision: StatusDescriptor | null }>[];
}>;

// --- one world ---------------------------------------------------------------

export type DetailValue =
  /** `wrap`: a long text runs over lines instead of one cut line. */
  | Readonly<{ type: "text"; text: string; mono?: boolean; wrap?: boolean }>
  | Readonly<{ type: "absent"; text: string }>
  /** Not known yet: the skin draws a placeholder of one line. */
  | Readonly<{ type: "loading" }>
  | Readonly<{ type: "status"; status: StatusDescriptor }>
  | Readonly<{ type: "time"; at: string | number | null | undefined }>
  | Readonly<{ type: "number"; value: number }>
  /** A share of a whole in percent, drawn as a Meter with its spoken label. */
  | Readonly<{ type: "meter"; value: number; label: string }>
  | Readonly<{ type: "release"; active: string | null; desired: string | null }>
  | Readonly<{ type: "address"; address: AddressFacts }>
  /** A preset's name and, when it was built from Git, the commit it came from. */
  | Readonly<{ type: "preset"; name: string; source: SourceView | null }>;

/** What a detail is about, so a skin that shows a fact elsewhere can leave it out here. */
export type DetailKey = "meaning" | "steps" | "where" | "alarm" | "session" | "host" | "launched" | "players" | "observed" | "world-id" | "availability" | "preset" | "release" | "wipe" | "address" | "hosting" | "connection" | "game-settings" | "cause" | "caught-cause" | "operation";

export type Detail = Readonly<{
  key?: DetailKey;
  label: string;
  value: DetailValue;
  hint?: string;
  hintAttention?: boolean;
  hintTime?: string | number | null;
  explain?: string;
  copy?: string;
}>;

export type BackupsModel = Readonly<{
  canRead: boolean;
  canRestore: boolean;
  filter: string | null;
  setFilter: (wipeId: string | null) => void;
  wipes: readonly Wipe[];
  inventory: Loading<Readonly<{ entries: readonly BackupEntry[]; unverified: number; truncated: boolean }>>;
  wipeNumber: (generationId: string | null) => number | undefined;
  restore: (entry: BackupEntry) => Action;
  /** The archive itself (ADR-0065); null when the role or the deployment offers no download. */
  download: ((entry: BackupEntry) => Action) | null;
}>;

/**
 * `downloads`: the client pack, or with side lists (ADR-0069) the client, server
 * and full packs. `packsPending`: the manifest that says which is not read yet;
 * `downloads` holds the client pack meanwhile.
 */
export type ReleaseRow = Readonly<{ name: string; status: string; downloadable: boolean; source: SourceView | null; downloads: readonly Action[]; packsPending?: boolean }>;

/** One player on a world's whitelist, and the way off it (ADR-0066). */
export type WhitelistRow = Readonly<{ name: string; remove: Action }>;
export type WhitelistModel = Readonly<{
  world: World;
  /** The names the world's record keeps; managed is false while it keeps none. */
  list: Loading<Readonly<{ managed: boolean; rows: readonly WhitelistRow[]; updatedAt: string | null; updatedBy: string | null }>>;
  /** How many names the snapshot says the list holds, so its placeholder draws that many; absent when it does not say. */
  expected?: number;
  draft: string;
  setDraft: (value: string) => void;
  /** Why the draft cannot be added; null while it is empty or can be. */
  draftError: string | null;
  add: Action;
}>;

/**
 * One file a world may edit (ADR-0093). `edited`: the world keeps its own
 * version, `added`: the release has no such file. `open` is refused for a
 * file the panel cannot show (not text, or over the size limit).
 */
export type ConfigFileRow = Readonly<{
  path: string;
  bytes: number;
  edited: boolean;
  added: boolean;
  /** The release's file changed after the world's edit started from it. */
  releaseChanged: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  open: Action;
}>;

/** The one open file: its text as typed, and what may be done with it. */
export type ConfigEditorModel = Readonly<{
  path: string;
  /** Whether the text has been read; the value is nothing, the text is `text`. */
  content: Loading<null>;
  text: string;
  setText: (value: string) => void;
  dirty: boolean;
  save: Action;
  /** Drops the world's own version; null while the world keeps none or the release has no such file. */
  reset: Action | null;
  /** Someone else changed the file since it was opened: reads it again, and the typed text is lost. Null otherwise. */
  reload: Action | null;
  close: Action;
}>;

export type ConfigFilesModel = Readonly<{
  world: World;
  list: Loading<Readonly<{ release: string | null; rows: readonly ConfigFileRow[] }>>;
  /** The file being edited; null while the list shows. */
  editor: ConfigEditorModel | null;
}>;

/** One model the owner may ask, with what it is good for as its tooltip (ADR-0094). */
export type AssistantChoice = Readonly<{ value: AssistantModel; label: string; hint: string }>;

/**
 * A world's recent log (ADR-0094), with its addresses and player names replaced
 * by tokens. While the world runs it is the game's own log; before that, the
 * host's lines of its last start.
 */
export type WorldLogModel = Readonly<{
  world: World;
  source: "game" | "start";
  /** Reads the game's newest lines again; refused while the world is not running. */
  read: Action;
  /** The lines, oldest first; null when there are none to show yet. */
  log: Loading<Readonly<{ rows: readonly HostLogRow[] }>> | null;
}>;

/** One mod of the release a world starts with, of either side, and its download (ADR-0065, ADR-0069). `source` is null for a release built before sources were recorded. */
export type ModRow = Readonly<{ file: string; bytes: number; sha256: string; source: ModSource | null; download: Action }>;
/** The rows of the page on screen: what the search and filter match (`total`) and the whole release (`all`). */
export type ModsPage = Readonly<{ rows: readonly ModRow[]; total: number; all: number }>;
/**
 * A release's mods, one page at a time: the server searches, filters, sorts and
 * pages, and the model holds the page on screen and the choices that asked for it.
 * `split`: players install a set of their own, so the release offers its server
 * and full packs too; null until the release's manifest is read. `split`,
 * `sources` and `pages` outlast a page load.
 */
export type ModsModel = Readonly<{
  release: string;
  split: boolean | null;
  /** The text in the search field; the page follows it after a pause. */
  search: string;
  setSearch: (value: string) => void;
  source: ModSourceFilter | null;
  setSource: (source: ModSourceFilter | null) => void;
  /** The sources the release holds, unknown last; empty when it recorded none. */
  sources: readonly Readonly<{ source: ModSourceFilter; label: string; count: number }>[];
  sort: Readonly<{ key: ModSortKey; direction: ModSortDirection }>;
  setSort: (key: ModSortKey, direction: ModSortDirection) => void;
  /** The page on screen, from 1, and how many pages the search and filter leave. */
  page: number;
  pages: number;
  setPage: (page: number) => void;
  /** True while a search or a source narrows the list. */
  narrowed: boolean;
  clear: () => void;
  files: Loading<ModsPage>;
}>;

/** One line of a release diff (P3): what changed, in which part of the release, and the item. */
export type ChangeRow = Readonly<{ id: string; change: "added" | "removed" | "changed"; part: string; name: string; detail: string | null }>;
/**
 * What the release a world starts with changes compared with the release it
 * replaces, or with what its build compared it with. A ready value of null is
 * a release whose build kept no plan.
 */
export type ReleaseChangesModel = Readonly<{
  release: string;
  changes: Loading<Readonly<{ from: string | null; rows: readonly ChangeRow[]; unchanged: number }> | null>;
}>;

export type WorldModel = Readonly<{
  game: Game;
  world: World;
  /** The game's home, where the game's crumb leads on every page. */
  homeHref: string;
  worldsHref: string;
  availability: StatusDescriptor;
  /** This world's own session, never the game's (ADR-0062). */
  sessionStatus: StatusDescriptor;
  notices: readonly Notice[];
  tabs: readonly Readonly<{ id: WorldTab; label: string; count?: number }>[];
  tab: WorldTab;
  setTab: (tab: WorldTab) => void;
  /** Start or stop, with the reason it may be refused. */
  session: Action;
  refresh: Action;
  invite: Action | null;
  /** The overflow: pack, hosting, wipe, archive, purge. */
  more: readonly Action[];
  sessionDetails: readonly Detail[];
  worldDetails: readonly Detail[];
  /** The operations that hold the world, less the one `progress` tells. */
  operations: readonly Readonly<{ operation: Operation; label: string }>[];
  /** The newest running operation of this world, or the one that just ended badly; null when there is none or the API offers none. */
  progress: OperationProgressModel | null;
  wipes: readonly Readonly<{ wipe: Wipe; showBackups: Action }>[];
  backups: BackupsModel;
  /** The newest backup in a few facts (empty when there is none); null when the role reads no backups. */
  backupOverview: Loading<readonly Detail[]> | null;
  /** Opens the Backups tab. */
  showBackups: Action;
  releases: Readonly<{
    rows: readonly ReleaseRow[];
    state: World["release"]["state"];
    /** The server mods of the release the world starts with; null when none can be read. */
    mods: ModsModel | null;
    /** What that release changes; null when the role or the deployment offers no diff. */
    changes: ReleaseChangesModel | null;
  }>;
  /** The players who may join; null when the role, the game or the world keeps no whitelist here. */
  whitelist: WhitelistModel | null;
  /** The files the world may edit; null when the role, the deployment or the world offers none. */
  config: ConfigFilesModel | null;
  /** The world's recent log; null when the role or the deployment offers none. */
  log: WorldLogModel | null;
  /** This world's console and its host's metrics; null when the role or the deployment offers neither tab. */
  console: ConsoleModel | null;
  metrics: MetricsModel | null;
  /** Every world of the game, this one included, as data. */
  siblings?: readonly SiblingRow[];
  glance?: WorldGlance;
}>;

export type SiblingRow = Readonly<{
  id: string;
  name: string;
  href: string;
  status: StatusDescriptor;
  releaseSummary: string;
  wipe: number | null;
  players: number | null;
  placement: WorldPlacement;
  address: AddressFacts | null;
  /** The newest running operation that names this world; null when none runs. */
  operation: Operation | null;
}>;

/** One world operation as the page tells it: while it runs and, once it failed, why. */
export type OperationProgressModel = Readonly<{
  id: string;
  title: string;
  status: StatusDescriptor;
  running: boolean;
  startedAt: string;
  /** Seconds the operation ran, once it has ended. */
  ranSeconds: number | null;
  expectation: Readonly<{ expectedSeconds?: number; expectedSamples?: number }>;
  /** The API has answered for this operation; until then its step and log are placeholders. */
  known: boolean;
  /** The operation runs a nested start or stop, so it reserves a sub-step row while it runs. */
  nests: boolean;
  /** The operation reads the host's log, so it reserves the log region while it runs. */
  logged: boolean;
  step: string | null;
  child: string | null;
  failure: Readonly<{ error: string; cause: string }> | null;
  caught: Readonly<{ error: string; cause: string; step: string | null }> | null;
  /** The host's own lines of a start, oldest first. */
  log: readonly HostLogRow[];
}>;

/** One line of the host log: `tone` marks a fault; `at` is a time the skin prints. */
/** One log line; `at` is null for a game's own line, which carries its time in its text. */
export type HostLogRow = Readonly<{ id: string; at: string | null; text: string; tone: "plain" | "warning" | "error" }>;

/** This world's session in a few facts; `busy` while an operation holds it. */
/**
 * `life`: the current wipe and when it began, so a skin can say the world's day; null for a world with no wipe.
 * `addressAbsent`: what stands where the address would, as the world list words it.
 */
export type WorldGlance = Readonly<{ live: boolean; players: number | null; address: AddressFacts | null; launchedAt: string | null; busy: boolean; stopping?: boolean; life?: WorldLife | null; addressAbsent?: string }>;

/** A world's current wipe: its number and when it began. */
export type WorldLife = Readonly<{ number: number; since: string }>;

// --- other console pages -----------------------------------------------------

/** The host one world runs on, measured (ADR-0062): never another world's. */
export type MetricsModel = Readonly<{
  range: MetricRange;
  ranges: readonly Readonly<{ id: MetricRange; label: string }>[];
  setRange: (range: MetricRange) => void;
  /** Ready with null when the world runs on no host, as a stopped fleet world does. */
  metrics: Loading<HostMetrics | null>;
}>;

/** One command in the console's log and what the game answered (ADR-0063). */
export type ConsoleLine = Readonly<{
  id: string;
  at: string;
  who: string;
  command: string;
  status: StatusDescriptor;
  output: string | null;
  pending: boolean;
}>;

export type ConsoleModel = Readonly<{
  game: Game | undefined;
  /** The world the console speaks to, and its session's state. */
  world: World | null;
  session: StatusDescriptor;
  online: boolean;
  /** Newest last, as a terminal prints; null while no world runs. */
  log: Loading<readonly ConsoleLine[]> | null;
  draft: string;
  setDraft: (value: string) => void;
  run: Action;
  quickCommands: readonly Action[];
  /** Why the console cannot be used right now, when it cannot. */
  unavailable: string | null;
}>;

/** `remove` deletes a console preset (ADR-0119); on a repository's preset it is off, as it is deleted there. */
export type PresetRow = Readonly<{ preset: Preset; status: StatusDescriptor; revision: StatusDescriptor | null; createWorld: Action | null; build?: Action | null; checkMods?: Action | null; remove?: Action | null }>;
/** `orphan`: the world's preset left the catalog; the world keeps its releases (ADR-0119). */
export type PointerRow = Readonly<{ world: World; href: string; presetName: string; summary: string; orphan: StatusDescriptor | null }>;

export type ReleasesModel = Readonly<{
  game: Game | undefined;
  loading: boolean;
  /** Opens the preset form; null where this game, deployment or role cannot make a preset (ADR-0116). */
  createPreset: Action | null;
  presets: readonly PresetRow[];
  pointers: readonly PointerRow[];
}>;

// --- access ------------------------------------------------------------------

export type CandidateRow = Readonly<{
  /** The candidate's one key (platform and platform user id): rows, selections and role choices use it. */
  id: string;
  candidate: AccessCandidate;
  account: string;
  since: string;
  /** The role to approve with: the roles the caller may give, and the one chosen. */
  role: RoleChoice;
  setRoleId: (roleId: string) => void;
  approve: Action;
  dismiss: Action;
}>;

export type MemberRow = Readonly<{
  member: Member;
  role: RoleChoice;
  setRoleId: (roleId: string) => void;
  changing: boolean;
  linkedAccounts: Action;
  /** `access.delete`; null where the API says the caller may not delete this identity. */
  remove: Action | null;
}>;

export type InvitationsModel = Readonly<{
  emailMode: boolean | null;
  email: string;
  setEmail: (value: string) => void;
  create: Action;
  issued: Readonly<{ url: string; email: string; copy: Action }> | null;
  list: Loading<readonly Readonly<{ invitation: AccessInvitation; revoke: Action | null }>[]>;
}>;

export type UsersModel = Readonly<{
  bootstrap: OwnerBootstrap;
  bootstrapDescription: string | undefined;
  candidates: Loading<readonly CandidateRow[]>;
  members: readonly MemberRow[];
  /** The people are being read: `members` is not the list yet. */
  membersLoading: boolean;
  roles: readonly Role[];
  invitations: InvitationsModel | null;
  managed: Member | null;
  closeManaged: Action;
  /** The open "Delete <name>?" dialog, if any. */
  deletion: ConfirmationModel | null;
}>;

/** What a role select draws: the roles the caller may give, and the value held now. */
export type RoleChoice = Readonly<{
  value: string;
  options: readonly Readonly<{ value: string; label: string }>[];
  disabled: boolean;
}>;

/** The open role form. Create asks for an id; edit keeps it. Reserved permissions are not in the list. */
export type RoleEditorModel = Readonly<{
  mode: "create" | "edit";
  title: string;
  id: string;
  setId: (value: string) => void;
  /** Why the id cannot be used; null while it is empty or valid. */
  idError: string | null;
  name: string;
  setName: (value: string) => void;
  description: string;
  setDescription: (value: string) => void;
  /** One row per offered permission; a permission the caller does not hold is a disabled toggle. */
  permissions: readonly Readonly<{ permission: PermissionInfo; checked: boolean; toggle: Action }>[];
  /** Why the last attempt was refused; the form stays open and shows it. */
  error: string | null;
  /** A drafted name, description or permission that a close would lose. */
  dirty: boolean;
  submit: Action;
  cancel: Action;
}>;

export type RolesModel = Readonly<{
  roles: Loading<readonly Role[]>;
  reading: Role | null;
  read: (role: Role) => Action;
  closeReading: Action;
  create: Action;
  /** Disabled, with the reason as its hint, where the role cannot be changed. */
  edit: (role: Role) => Action;
  /** Disabled, with the reason as its hint, while the role is built in, protected or held. */
  remove: (role: Role) => Action;
  editor: RoleEditorModel | null;
  deletion: ConfirmationModel | null;
  /** The role an approval gives when nobody picks one; the choice never offers the protected role. */
  defaultRole: Readonly<{ choice: RoleChoice; set: (roleId: string) => void }>;
}>;

export type NotificationsModel = Readonly<{
  state: "loading" | "ready" | "saving" | "error";
  error: string;
  /** Present only while the load failed: there is nothing to retry otherwise. */
  retry: Action | null;
  saveStatus: string;
  games: readonly Game[];
  subscriptions: SubscriptionState;
  toggle: (id: string, label: string) => Action;
}>;

export type AccessModel = Readonly<{
  tab: AccessTab;
  setTab: (tab: AccessTab) => void;
  roleCount: number;
  /** The served permission catalogue: the words and the groups of every permission. */
  catalogue: readonly PermissionInfo[];
  users: UsersModel;
  roles: RolesModel;
  notifications: NotificationsModel;
}>;

// --- profile -----------------------------------------------------------------

export type LoginAccountsModel = Readonly<{
  accounts: Loading<readonly LinkedLoginAccount[]>;
  linkable: readonly string[];
  connectTelegram: ((idToken: string) => Promise<void>) | null;
  connectGoogle: ((idToken: string) => Promise<void>) | null;
  addPassword: Action | null;
  form: Readonly<{
    kind: "add" | "change";
    email: string;
    setEmail: (value: string) => void;
    currentPassword: string;
    setCurrentPassword: (value: string) => void;
    password: string;
    setPassword: (value: string) => void;
    confirmation: string;
    setConfirmation: (value: string) => void;
    error: string;
    busy: boolean;
    /** Typed text that a close would lose. */
    dirty: boolean;
    submit: Action;
    cancel: Action;
  }> | null;
  rowActions: (account: LinkedLoginAccount) => readonly Action[];
}>;

/** Which face the console wears; choosing one reloads the page in it. */
export type LookModel = Readonly<{
  current: string;
  options: readonly Readonly<{ id: string; name: string; choose: Action }>[];
}>;

/** The person's picture: Change opens a file chooser, Remove exists only while there is a picture. */
export type AvatarModel = Readonly<{
  change: Action;
  remove: Action | null;
}>;

export type ProfileModel = Readonly<{
  member: Member;
  role: Role | undefined;
  viewer: ViewerProfile;
  avatar: AvatarModel;
  signOut: Action;
  openInBrowser: Action | null;
  loginAccounts: LoginAccountsModel;
  /** What the person may do, by area, in the catalogue's words; null or absent while the catalogue is not read. */
  may?: readonly Readonly<{ group: string; permissions: readonly PermissionInfo[] }>[] | null;
}>;

// --- settings (ADR-0127) -------------------------------------------------------

/** The Settings page: how the panel looks for this person, and the owner's feature switches. */
export type SettingsModel = Readonly<{
  section: SettingsSection;
  appearance: AppearanceModel;
  /** Null while only one face is switched on: there is nothing to choose. */
  look: LookModel | null;
  /** The language the console speaks, chosen per browser; the same shape as the look. */
  language: LookModel;
  /** Null without flags.manage: the section is not offered. */
  features: FeaturesModel | null;
}>;

/** The feature flags as the owner switches them; the same states as the notification switches. */
export type FeaturesModel = Readonly<{
  state: "loading" | "ready" | "saving" | "error";
  error: string;
  kind: ApiFailureKind | null;
  /** Present only while the load failed: there is nothing to retry otherwise. */
  retry: Action | null;
  saveStatus: string;
  capabilities: readonly Readonly<{ id: string; off: boolean }>[];
  changes: readonly FlagChange[];
  /** Switches one capability on or off for every person. */
  toggle: (id: string, label: string) => Action;
  /** The capability whose drawer is open: what it does and what switching it off takes away. */
  reading: string | null;
  open: (id: string, label: string, hint: string | undefined) => Action;
  close: Action;
}>;

// --- dialogs and sheets ------------------------------------------------------

export type ConfirmationModel = Readonly<{
  title: string;
  description: string;
  destructive: boolean;
  confirm: Action;
  cancel: Action;
  /** `label` names what the release is for: a new wipe, or the update of the open one. */
  releaseChoice: Readonly<{ label: string; value: string; options: readonly Readonly<{ version: string; latest: boolean }>[]; set: (value: string) => void }> | null;
  /** `label` names what is typed: "World ID" for a purge. */
  typedConfirmation: Readonly<{ label: string; expected: string; value: string; set: (value: string) => void }> | null;
  /** A choice the request carries, asked each time: whether a host's data disk is kept as a snapshot (ADR-0100). */
  option?: Readonly<{ checked: boolean; toggle: Action }> | null;
  /** Why the last attempt was refused; the dialog stays open and shows it. */
  error?: string | null;
}>;

export type WorldPlacement = "configured" | "fleet";
/** Spot where the game allows it, or always On-Demand (ADR-0102). */
export type WorldMarket = NonNullable<World["market"]>;

export type ConnectionFieldsModel = Readonly<{
  placement: WorldPlacement;
  setPlacement: (placement: WorldPlacement) => void;
  fleetAvailable: boolean;
  connectivity: World["connectivity"];
  setConnectivity: (connectivity: World["connectivity"]) => void;
  dnsAvailable: boolean;
  /** The connections this placement offers, decided once for both skins (ADR-0085). */
  connections: readonly ConnectionOption[];
}>;

export type ConnectionOption = Readonly<{ value: World["connectivity"]; label: string; disabled: boolean; hint?: string }>;

export type CreateWorldModel = Readonly<{
  game: Game;
  presets: readonly Preset[];
  presetId: string;
  setPresetId: (id: string) => void;
  preset: Preset | null;
  name: string;
  setName: (value: string) => void;
  release: string;
  setRelease: (value: string) => void;
  connection: ConnectionFieldsModel;
  valid: boolean;
  /** Something was typed or picked that a close would lose. */
  dirty: boolean;
  submit: Action;
  cancel: Action;
}>;

/** One field of the preset form, as the game's schema describes it: a choice, or a value from a version list. */
export type PresetFieldModel = Readonly<{
  kind: "select";
  path: string;
  label: string;
  /** A list's first option is its newest; a choice that may be left out offers its none first, as "". */
  options: Loading<readonly Readonly<{ value: string; label: string }>[]>;
  value: string;
  set: (value: string) => void;
}> | CollectionFieldModel;

/** A mod collection a preset follows (ADR-0118 section 7): its link, read once to show what it holds. */
export type CollectionFieldModel = Readonly<{
  kind: "collection";
  path: string;
  label: string;
  /** The link or id as typed. */
  value: string;
  set: (value: string) => void;
  /** Reads the collection the value names; null while nothing is typed. */
  read: Action;
  /** The collection the value names, once read; null before a read. */
  collection: Loading<ModCollectionView> | null;
}>;

export type ModCollectionView = Readonly<{
  title: string;
  href: string;
  /** The items in load order; `size` is the newest upload's, as text, or null. */
  items: readonly Readonly<{ id: string; title: string; href: string; updated: string; image: string | null; size: string | null }>[];
  /** All items' uploads together, as text; null when the source gave no sizes. */
  size: string | null;
  gone: number;
}>;

/** A change in a followed collection since the preset's revision took its snapshot. */
export type ModChangeRow = Readonly<{ id: string; status: StatusDescriptor; title: string; href: string | null; updated: string | null }>;

/** What changed in the collection a preset follows; it changes nothing (ADR-0118 section 7). */
export type ModChangesModel = Readonly<{
  presetName: string;
  changes: Loading<Readonly<{ title: string; href: string; checkedAt: string; rows: readonly ModChangeRow[] }>>;
  recheck: Action;
  close: Action;
}>;

/** A preset made in the console (ADR-0116): a name, an id taken from it, and the fields the game's schema describes. */
export type CreatePresetModel = Readonly<{
  game: Game;
  name: string;
  setName: (value: string) => void;
  id: string;
  setId: (value: string) => void;
  /** The id cannot be used: its shape, or another preset of the game has it. */
  idInvalid: boolean;
  /** The fields the form shows now: a field under a choice left out is not shown. */
  fields: readonly PresetFieldModel[];
  /** A name was typed or a value picked that a close would lose. */
  dirty: boolean;
  submit: Action;
  cancel: Action;
}>;

/** How a fleet world's launched host is bought (ADR-0102). */
export type MarketFieldModel = Readonly<{
  value: WorldMarket;
  set: (market: WorldMarket) => void;
}>;

export type WorldSettingsModel = Readonly<{
  game: Game;
  world: World;
  stopped: boolean;
  connection: ConnectionFieldsModel;
  /** Null when the world has no choice: off the fleet, a game without Spot, or Spot off for the deployment. */
  market: MarketFieldModel | null;
  valid: boolean;
  /** The drafted hosting differs from the world's. */
  dirty: boolean;
  save: Action;
  cancel: Action;
}>;

/** One game setting in the sheet (ADR-0064), drawn by its kind. */
export type GameSettingField = Readonly<{ id: string; label: string; hint?: string } & (
  | { kind: "choice"; value: string; options: readonly Readonly<{ value: string; label: string }>[]; set: (value: string) => void }
  | { kind: "number"; value: string; min: number; max: number; set: (value: string) => void; error: string | null }
  | { kind: "text"; value: string; maxLength: number; set: (value: string) => void; error: string | null }
  | { kind: "toggle"; checked: boolean; toggle: Action }
)>;

export type GameSettingsModel = Readonly<{
  game: Game;
  world: World;
  /** The world runs, so what is saved reaches it at its next start. */
  running: boolean;
  fields: readonly GameSettingField[];
  /** A field differs from what the world has. */
  dirty: boolean;
  save: Action;
  restoreDefaults: Action;
  cancel: Action;
}>;

export type InvitationModel = Readonly<{
  game: Game;
  world: World;
  audience: "broadcast" | "direct";
  setAudience: (audience: "broadcast" | "direct") => void;
  query: string;
  setQuery: (query: string) => void;
  recipients: Loading<readonly Readonly<{ id: string; displayName: string; photoUrl?: string | null; ready: boolean; delivery: string; selected: boolean; toggle: () => void }>[]>;
  reachable: number;
  selectedCount: number;
  clearSelection: Action;
  history: Loading<readonly Readonly<{ id: string; status: StatusDescriptor; audience: string; detail: string; createdAt: string }>[]>;
  refreshHistory: Action;
  /** An audience, a search or a pick that a close would lose. */
  dirty: boolean;
  send: Action;
  close: Action;
}>;

export type DialogsModel = Readonly<{
  confirmation: ConfirmationModel | null;
  createWorld: CreateWorldModel | null;
  worldSettings: WorldSettingsModel | null;
  gameSettings: GameSettingsModel | null;
  invitation: InvitationModel | null;
}>;

// --- the console --------------------------------------------------------------

export type PageModel =
  | Readonly<{ page: "worlds"; worlds: WorldsModel }>
  | Readonly<{ page: "world"; world: WorldModel }>
  | Readonly<{ page: "releases"; releases: ReleasesModel }>
  | Readonly<{ page: "access"; access: AccessModel }>
  | Readonly<{ page: "profile"; profile: ProfileModel }>
  | Readonly<{ page: "settings"; settings: SettingsModel }>;

export type ConsoleShellModel = Readonly<{
  shell: ShellModel;
  content: PageModel;
  dialogs: DialogsModel;
  snapshot: ControlPlaneSnapshot | null;
}>;

/** `step` of `steps`: which part of the way in this is (the session, then the first read), for a skin that draws it. */
export type BootModel = Readonly<{ title: string; description?: string; step?: number; steps?: number }>;

export type Rendered = ReactNode;

/** The root Home (step 6): every game at once, each card by permission. */
export type RootHomeModel = Readonly<{
  status: "loading" | "ready" | "error";
  /** Whose Home this is: a skin that keeps something for the person in the browser keys it by this (ADR-0128). */
  identityId?: string;
  /** Worlds that run now, across every game; null without status.read. */
  running: readonly (WorldRow & Readonly<{ game: Game }>)[] | null;
  /** One row per game with its worlds by state, linking to the game's home; null without status.read. */
  games: readonly Readonly<{ game: Game; href: string; list: string; rows: readonly WorldRow[] }>[] | null;
  /** Needs attention: failed builds, unfinished stops, releases behind and the access requests waiting; null without release.read or access.manage. */
  attention: Loading<readonly AttentionRow[]> | null;
  /** Each running world's host with its load; null without metrics.read. `shape` is the instance type, with access.manage. */
  hosts: Loading<readonly HostRow[]> | null;
  /** This month's AWS spend for the whole account; null without cost.read, or where the API does not serve it. */
  thisMonth: Loading<Spend> | null;
  /** How many hosts run, known from the running worlds before their load arrives, so placeholders keep the loaded shape. */
  hostCount: number;
  /** The newest notifications from the shared inbox store, so nothing reloads on a page switch. */
  notifications: Loading<readonly InboxRow[]>;
  /** Opens the inbox panel, the full list a Notifications preview leads to; null where the shell has no inbox. */
  openInbox: Action | null;
  refresh: Action;
}>;

/** One row of Needs attention: what it is about, why in words (toned by `status`), and at most one action; the row opens `href`. */
export type AttentionRow = Readonly<{
  id: string;
  status: StatusDescriptor;
  subject: string;
  /** The game it belongs to; null for the access requests. */
  game: Game | null;
  reason: string;
  href: string;
  action: Action | null;
}>;

/** A host on the root Home: what runs on it and its load (a percent, its 6-hour peak in the tooltip). */
export type HostRow = Readonly<{
  id: string;
  name: string;
  /** The first running world on it. */
  world: WorldRow & Readonly<{ game: Game }>;
  /** The host's own view: that world's Metrics tab, its host's full charts (metrics are a world's tab, never a page). */
  href: string;
  /** The one configured host every configured world shares, which belongs to no single game. */
  shared: boolean;
  /** How many running worlds it holds. */
  worlds: number;
  shape: string | null;
  cpu: Readonly<{ value: number | null; peak: number | null }>;
  memory: Readonly<{ value: number | null; peak: number | null }>;
  /** Its CPU and memory over the last 6 hours, for the row's sparklines; null when it reported nothing. */
  metrics: HostMetrics | null;
}>;
