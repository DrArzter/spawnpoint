import type { CollectionFieldModel, ConfirmationModel, ConnectionFieldsModel, CreatePresetModel, ModChangesModel, CreateWorldModel, GameSettingField, GameSettingsModel, InvitationModel, MarketFieldModel, WorldMarket, WorldPlacement, WorldSettingsModel } from "../../core/models";
import type { ApiFailureKind } from "../../api/contract";
import { action, type Action } from "../../core/actions";
import { failureView } from "../../core/failure";
import { startableLatest, startableReleases } from "../../core/presets";
import type { World } from "../../model";
import { routeHash } from "../../routing";
import { ActionButton } from "./ui/ActionButton";
import { Avatar, AvatarSkeleton } from "./ui/Avatar";
import { Ago } from "./ui/Ago";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { Choice, type ChoiceOption } from "./ui/Choice";
import { Dialog } from "./ui/Dialog";
import { Empty, LoadError } from "./ui/Empty";
import { Checkbox, Field, FieldAction, NumberInput, Select, TextInput, Toggle, type SelectOption } from "./ui/Fields";
import { Indicator } from "./ui/Indicator";
import { Notice } from "./ui/Notice";
import { Person } from "./ui/Person";
import { Segmented } from "./ui/Segmented";
import { SidePanel } from "./ui/SidePanel";
import { Status } from "./ui/Status";
import { TrackList, TrackTitle, type Track } from "./ui/TrackList";
import { Skeleton } from "./ui/Skeleton";
import { t } from "../../i18n";
import { noteTip } from "../../components/ui/Tooltip";

// Dialogs and side panels (spec §6.7). The scope dialog lives in Scope.tsx.

export function ConfirmationDialog({ model }: Readonly<{ model: ConfirmationModel | null }>) {
  if (model === null) return null;
  const { releaseChoice, typedConfirmation, option } = model;
  return (
    <Dialog actions={<ActionButton action={model.confirm} variant={model.destructive ? "danger" : "primary"} />} cancel={model.cancel} title={model.title}>
      {model.description && <p className="c-line">{model.description}</p>}
      {releaseChoice && (
        <Field label={releaseChoice.label}>
          <Select
            onChange={(event) => releaseChoice.set(event.target.value)}
            options={[
              ...(releaseChoice.value === "" ? [{ value: "", label: t("world.chooseRelease"), disabled: true }] : []),
              ...releaseChoice.options.map((option) => ({ value: option.version, label: option.latest ? t("world.versionLatest", { version: option.version }) : option.version })),
            ]}
            value={releaseChoice.value}
          />
        </Field>
      )}
      {typedConfirmation && (
        <Field label={typedConfirmation.label}>
          <TextInput autoComplete="off" mono onChange={(event) => typedConfirmation.set(event.target.value)} placeholder={typedConfirmation.expected} spellCheck={false} value={typedConfirmation.value} />
        </Field>
      )}
      {option && <Checkbox actionId={option.toggle.id} checked={option.checked} label={option.toggle.label} onChange={() => option.toggle.run()} />}
      {model.error && <p className="c-field-error" role="alert">{model.error}</p>}
    </Dialog>
  );
}

const CONNECTION_ICONS = { zerotier: "hub", raw: "public", route53: "language" } as const;

/**
 * Where a world runs and how players reach it: one field a setting, each a Choice (open item 3). A refused option says
 * why in its tooltip. A public game port is one line, with the private network as its way out where it is offered.
 */
function ConnectionRows({ model, market = null }: Readonly<{ model: ConnectionFieldsModel; market?: MarketFieldModel | null }>) {
  const hosting: readonly ChoiceOption<WorldPlacement>[] = [
    { value: "configured", label: t("world.persistent"), icon: "dns" },
    { value: "fleet", label: t("world.fleet"), icon: "bolt", disabled: !model.fleetAvailable, hint: model.fleetAvailable ? undefined : t("world.fleetHostingOffDeployment") },
  ];
  const markets: readonly ChoiceOption<WorldMarket>[] = [
    { value: "spot", label: t("host.marketSpot"), icon: "sync" },
    { value: "on-demand", label: t("world.marketOnDemand"), icon: "lock" },
  ];
  const connection: readonly ChoiceOption<World["connectivity"]>[] = model.connections.map((option) => ({ value: option.value, label: option.label, icon: CONNECTION_ICONS[option.value], disabled: option.disabled, hint: option.hint }));
  const privateNetwork = model.connections.some((option) => option.value === "zerotier" && !option.disabled);
  return <>
    <Field group label={t("world.hosting")}><Choice label={t("world.hosting")} name="hosting" onChange={model.setPlacement} options={hosting} value={model.placement} /></Field>
    {market && <Field group label={t("world.pricing")}><Choice label={t("world.pricing")} name="market" onChange={market.set} options={markets} value={market.value} /></Field>}
    <Field group label={t("world.connection")}><Choice label={t("world.connection")} name="connection" onChange={model.setConnectivity} options={connection} value={model.connectivity} /></Field>
    {model.connectivity !== "zerotier" && (
      <Notice detail="tooltip" notice={{
        id: "public-port", tone: "warning", title: t("world.gamePortPublic"), description: t("world.setGamesPasswordAllowlist"),
        ...(privateNetwork ? { action: action("world.connection.private", t("world.usePrivateNetwork"), () => model.setConnectivity("zerotier")) } : {}),
      }} />
    )}
  </>;
}

export function CreateWorldSheet({ model }: Readonly<{ model: CreateWorldModel }>) {
  const ready = model.presets.some((preset) => startableReleases(preset).length > 0);
  const presets: readonly SelectOption[] = model.presets.map((preset) => ({ value: preset.id, label: startableReleases(preset).length > 0 ? preset.displayName : `${preset.displayName} · ${preset.buildStatus}`, disabled: startableReleases(preset).length === 0 }));
  const releases: readonly SelectOption[] = [
    ...(model.release === "" ? [{ value: "", label: t("world.chooseRelease"), disabled: true }] : []),
    ...[...(model.preset ? startableReleases(model.preset) : [])].reverse().map((version) => ({ value: version, label: version === (model.preset && startableLatest(model.preset)) ? t("world.versionLatest", { version }) : version })),
  ];
  const releasesHref = routeHash({ page: "releases", accessTab: "users", gameId: model.game.id, worldId: null });
  // A side panel, as every form that makes or changes a preset or a world.
  return (
    <SidePanel actions={<ActionButton action={model.submit} variant="primary" />} cancel={model.cancel} dirty={model.dirty} form game={model.game} title={t("common.createWorld")}>
      <Field label={t("common.name")}>
        <TextInput autoComplete="off" maxLength={80} onChange={(event) => model.setName(event.target.value)} value={model.name} />
      </Field>
      {ready
        ? (
          <Field label={t("common.preset")}>
            <Select onChange={(event) => model.setPresetId(event.target.value)} options={presets} value={model.presetId} />
          </Field>
        )
        : <Field group label={t("common.preset")}><a href={releasesHref}>{t("world.noReadyPreset")}</a></Field>}
      {ready && (
        <Field label={t("common.release")}>
          <Select disabled={!model.preset} onChange={(event) => model.setRelease(event.target.value)} options={releases} value={model.release} />
        </Field>
      )}
      <ConnectionRows model={model.connection} />
    </SidePanel>
  );
}

/**
 * A preset made in the console (ADR-0116): a side panel, so a collection the preset follows shows every item it holds
 * (ADR-0118 section 7).
 */
export function CreatePresetSheet({ model }: Readonly<{ model: CreatePresetModel }>) {
  return (
    <SidePanel actions={<ActionButton action={model.submit} variant="primary" />} cancel={model.cancel} dirty={model.dirty} form game={model.game} title={t("releases.createPreset")}>
      <Field label={t("common.name")}>
        <TextInput autoComplete="off" maxLength={80} onChange={(event) => model.setName(event.target.value)} value={model.name} />
      </Field>
      <Field label={t("releases.presetId")}>
        <TextInput aria-invalid={model.idInvalid} autoComplete="off" maxLength={32} mono onChange={(event) => model.setId(event.target.value)} spellCheck={false} value={model.id} />
      </Field>
      {model.fields.map((field) => field.kind === "collection" ? <CollectionField field={field} key={field.path} /> : (
        <Field key={field.path} label={field.label}>
          {field.options.status === "error"
            ? <ListUnavailable label={field.label} state={field.options} />
            : (
              <Select
                aria-busy={field.options.status === "loading"}
                disabled={field.options.status === "loading"}
                onChange={(event) => field.set(event.target.value)}
                options={field.options.status === "loading" ? [{ value: "", label: t("common.loading") }] : field.options.value}
                value={field.value}
              />
            )}
        </Field>
      ))}
    </SidePanel>
  );
}

/** A collection a preset follows (ADR-0118 section 7): its link, read on Read or Enter, and every item it holds now. */
function CollectionField({ field }: Readonly<{ field: CollectionFieldModel }>) {
  const state = field.collection;
  return (
    <>
      <Field label={field.label}>
        <FieldAction>
          <TextInput
            autoComplete="off"
            mono
            onChange={(event) => field.set(event.target.value)}
            // Enter reads the link; it never submits the preset form around it.
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); field.read.run(); } }}
            placeholder={t("mods.collectionLinkPlaceholder")}
            spellCheck={false}
            value={field.value}
          />
          <ActionButton action={field.read} />
        </FieldAction>
      </Field>
      {state?.status === "error" && <LoadError error={state.error} kind={state.kind} retry={state.retry} size="sm" title={t("mods.collectionCouldNotRead")} verb={t("mods.readCollection")} />}
      {state !== null && state.status !== "error" && (
        <section aria-label={t("mods.collectionItems")} className="c-collection">
          <span className="c-collection-head">
            {state.status === "ready"
              ? <a href={state.value.href} rel="noreferrer" target="_blank">{state.value.title}</a>
              : <Skeleton text width="12em" />}
            {/* The facts take a line of their own, loading or not, so the head is one height however long the title. */}
            <span className="c-collection-facts">
              {state.status === "ready"
                ? <>
                  <Chip>{t("mods.modCount", { count: state.value.items.length })}</Chip>
                  {state.value.size !== null && <Chip>{state.value.size}</Chip>}
                  {state.value.gone > 0 && <Status status={{ kind: "warning", label: t("mods.goneShort", { count: state.value.gone }), reason: t("mods.goneCount", { count: state.value.gone }) }} />}
                </>
                : <Skeleton height="var(--c-chip)" width="5em" />}
            </span>
          </span>
          <TrackList
            header={false}
            label={t("mods.collectionItems")}
            loading={state.status === "loading"}
            rowKey={(item) => item.id}
            rows={state.status === "ready" ? state.value.items : []}
            tracks={[
              { id: "picture", header: t("mods.picture"), width: "auto", kind: "plain", quietHeader: true, placeholder: <AvatarSkeleton />, render: (item) => <Avatar name={item.title} photoUrl={item.image} tone="quiet" /> },
              { id: "mod", header: t("common.item"), width: "minmax(0, 1fr)", kind: "stack", lines: 1, render: (item) => <TrackTitle href={item.href} title={<span data-cut={item.title}>{item.title}</span>} /> },
              { id: "size", header: t("mods.size"), width: "auto", kind: "num", blank: (item) => item.size === null, render: (item) => item.size },
              { id: "updated", header: t("mods.updated"), width: "auto", kind: "end", render: (item) => <Ago at={item.updated} /> },
            ]}
          />
        </section>
      )}
    </>
  );
}

/** What changed in the collection a preset follows since its revision took its snapshot; it changes nothing. */
export function ModChangesSheet({ model }: Readonly<{ model: ModChangesModel }>) {
  const state = model.changes;
  const value = state.status === "ready" ? state.value : null;
  return (
    <Dialog actions={<ActionButton action={model.recheck} />} cancel={model.close} title={t("mods.changesOf", { preset: model.presetName })} wide>
      {state.status === "error"
        ? <LoadError error={state.error} kind={state.kind} retry={state.retry} title={t("mods.changesCouldNotRead")} verb={t("mods.checkMods")} />
        : (
          <div className="c-collection">
            <span className="c-collection-head">
              {value ? <a href={value.href} rel="noreferrer" target="_blank">{value.title}</a> : <Skeleton text width="12em" />}
              {value && <Ago at={value.checkedAt} prefix={t("mods.checked")} />}
            </span>
            <TrackList
              empty={<Empty icon="done_all" size="sm" title={t("mods.noChanges")} />}
              label={t("mods.changes")}
              loading={state.status === "loading"}
              rowKey={(row) => row.id}
              rows={value?.rows ?? []}
              tracks={[
                { id: "item", header: t("common.item"), width: "minmax(0, 1fr)", kind: "stack", lines: 1, render: (row) => <TrackTitle href={row.href ?? undefined} title={<span data-cut={row.title}>{row.title}</span>} /> },
                { id: "change", header: t("common.change"), width: "auto", render: (row) => <Status status={row.status} /> },
                { id: "updated", header: t("mods.updated"), width: "auto", kind: "end", blank: (row) => row.updated === null, render: (row) => row.updated !== null && <Ago at={row.updated} /> },
              ]}
            />
          </div>
        )}
    </Dialog>
  );
}

/** A failed version list: one short word in the field, its reason as Try again's tooltip. */
function ListUnavailable({ label, state }: Readonly<{ label: string; state: Readonly<{ error: string; kind: ApiFailureKind; retry: Action }> }>) {
  const failure = failureView(state.kind, t("error.version_list_unavailable"), t("releases.createPreset"), state.error);
  return (
    <FieldAction>
      <Select aria-label={label} disabled options={[{ value: "", label: failure.kind === "failed" ? t("common.unavailable") : failure.title }]} value="" />
      {failure.retry && <ActionButton action={{ ...state.retry, hint: failure.message ?? failure.title }} />}
    </FieldAction>
  );
}

export function WorldSettingsSheet({ model }: Readonly<{ model: WorldSettingsModel }>) {
  return (
    <SidePanel actions={<ActionButton action={model.save} variant="primary" />} cancel={model.cancel} dirty={model.dirty} form game={model.game} title={t("world.hostingConnection")}>
      <ConnectionRows market={model.market} model={model.connection} />
    </SidePanel>
  );
}

function GameSettingInput({ field }: Readonly<{ field: GameSettingField }>) {
  switch (field.kind) {
    case "choice":
      return (
        <Field hint={field.hint} label={field.label}>
          <Select onChange={(event) => field.set(event.target.value)} options={field.options} value={field.value} />
        </Field>
      );
    case "number":
      return (
        <Field error={field.error} hint={field.hint} label={field.label}>
          <NumberInput max={field.max} min={field.min} onChange={(event) => field.set(event.target.value)} value={field.value} />
        </Field>
      );
    case "text":
      return (
        <Field error={field.error} hint={field.hint} label={field.label}>
          <TextInput maxLength={field.maxLength} onChange={(event) => field.set(event.target.value)} value={field.value} />
        </Field>
      );
    case "toggle":
      return (
        <div className="c-sheet-switch">
          <span className="c-field-label" {...noteTip(field.hint)}>{field.label}</span>
          <Toggle action={field.toggle} checked={field.checked} label={field.label} />
        </div>
      );
  }
}

export function GameSettingsSheet({ model }: Readonly<{ model: GameSettingsModel }>) {
  return (
    <SidePanel
      actions={<ActionButton action={model.save} variant="primary" />}
      cancel={model.cancel}
      dirty={model.dirty}
      form
      game={model.game}
      start={<ActionButton action={model.restoreDefaults} variant="ghost" />}
      title={t("world.gameSettings")}
    >
      {model.fields.map((field) => <GameSettingInput field={field} key={field.id} />)}
      {model.running && <p className="c-line">{t("world.savedSettingsApplyFrom")}</p>}
    </SidePanel>
  );
}

type Recipient = InvitationModel["recipients"] extends infer L ? L extends { status: "ready"; value: readonly (infer R)[] } ? R : never : never;
type Sent = InvitationModel["history"] extends infer L ? L extends { status: "ready"; value: readonly (infer R)[] } ? R : never : never;

const recipientTracks: readonly Track<Recipient>[] = [
  { id: "pick", header: t("world.select"), width: "auto", quietHeader: true, kind: "plain", render: (row) => <Checkbox checked={row.selected} disabled={!row.ready} label={row.displayName} labelHidden onChange={() => row.toggle()} /> },
  { id: "player", header: t("common.player"), width: "minmax(0, 1fr)", kind: "stack", render: (row) => <Person name={row.displayName} photoUrl={row.photoUrl} /> },
  { id: "reach", header: t("world.reach"), width: "auto", quietHeader: true, kind: "end", render: (row) => (row.ready ? null : <Indicator status={{ kind: "absent", label: t("world.noReachableChannelDelivery", { delivery: row.delivery }) }} />) },
];

const historyTracks: readonly Track<Sent>[] = [
  { id: "status", header: t("common.status"), width: "auto", compactWidth: "auto", kind: "plain", render: (row) => <Status status={row.status} /> },
  { id: "detail", header: t("common.detail"), width: "minmax(0, 1fr)", kind: "stack", render: (row) => <TrackTitle line={<Chip>{row.audience}</Chip>} title={row.detail} /> },
  { id: "sent", header: t("world.sent"), width: "auto", kind: "end", render: (row) => <Ago at={row.createdAt} /> },
];

export function InvitationSheet({ model }: Readonly<{ model: InvitationModel }>) {
  const { recipients, history } = model;
  const searching = model.query.trim() !== "";
  return (
    <SidePanel actions={<ActionButton action={model.send} variant="primary" />} cancel={model.close} dirty={model.dirty} game={model.game} title={t("world.invitePlayersWorldDisplayName", { worldDisplayName: model.world.displayName })}>
      <Segmented
        label={t("world.audience")}
        onChange={model.setAudience}
        options={[{ value: "broadcast", label: t("world.broadcast") }, { value: "direct", label: t("world.direct") }]}
        value={model.audience}
      />
      {model.audience === "direct" && <>
        <Field
          end={<span className="c-sheet-count"><span className="c-faint">{t("ui.countOfTotal", { count: model.selectedCount, total: model.reachable })}</span><ActionButton action={model.clearSelection} size="sm" variant="ghost" /></span>}
          label={t("common.players")}
        >
          <TextInput autoComplete="off" onChange={(event) => model.setQuery(event.target.value)} type="search" value={model.query} />
        </Field>
        {recipients.status === "error" && <LoadError error={recipients.error} kind={recipients.kind} retry={recipients.retry} size="sm" title={t("world.playersCouldNotLoaded2")} verb={t("world.listPlayers")} />}
        {recipients.status !== "error" && (
          <TrackList
            empty={<Empty icon={searching ? "search" : "group"} size="sm" title={searching ? t("common.noMatches") : t("world.noPlayersInvite")} />}
            header={false}
            label={t("common.players")}
            loading={recipients.status === "loading"}
            rowKey={(row) => row.id}
            rows={recipients.status === "ready" ? recipients.value : []}
            tracks={recipientTracks}
          />
        )}
      </>}
      <Card actions={<ActionButton action={model.refreshHistory} size="sm" />} body="flush" title={t("world.history")}>
        {history.status === "error" && <LoadError error={history.error} kind={history.kind} retry={history.retry} size="sm" title={t("world.historyCouldNotLoaded")} verb={t("common.readInvitations")} />}
        {history.status !== "error" && <TrackList empty={<Empty icon="send" size="sm" title={t("world.noInvitationsYet")} />} label={t("world.history")} loading={history.status === "loading"} rowKey={(row) => row.id} rows={history.status === "ready" ? history.value : []} tracks={historyTracks} />}
      </Card>
    </SidePanel>
  );
}
