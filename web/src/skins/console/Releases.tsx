import { useState, type ReactNode } from "react";

import type { PointerRow, PresetRow, ReleasesModel } from "../../core/models";
import { sourceView } from "../../core/preset-source";
import { presetLine, releasesBehind, worldLine } from "../../core/release-line";
import { routeHash } from "../../routing";
import { BuildState } from "./BuildState";
import { ActionButton } from "./ui/ActionButton";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { Empty } from "./ui/Empty";
import { applyFilter, FilterBar, type FilterProperty, type FilterToken } from "./ui/FilterBar";
import { Indicator } from "./ui/Indicator";
import { MarkedText } from "./ui/MarkedText";
import { Overflow } from "./ui/Overflow";
import { Grow, Page } from "./ui/Page";
import { PageHeader } from "./ui/PageHeader";
import { ReleaseLine } from "./ui/ReleaseLine";
import { SourceRef } from "./ui/SourceRef";
import { Table, type Column } from "./ui/Table";
import { Changed, useArrivals } from "./ui/Tick";
import { t } from "../../i18n";

/**
 * Releases (spec §6.4): the game's presets with their builds, and the
 * release each world points at. Stacked at every width; the two share the
 * screen's height, each list scrolls inside its card and can be searched.
 */
export function Releases({ model }: Readonly<{ model: ReleasesModel }>) {
  const game = model.game;
  const header = <PageHeader actions={model.createPreset && <ActionButton action={model.createPreset} variant="primary" />} title={t("common.releases")} trail={game ? [{ label: game.displayName, href: routeHash({ page: "worlds", accessTab: "users", gameId: game.id, worldId: null, worldsView: "overview" }), game }] : []} />;
  if (!game) {
    return (
      <Page>
        {header}
        <Grow><Card label={t("common.releases")}><Empty icon="public" title={t("common.noGamesYet")} /></Card></Grow>
      </Page>
    );
  }
  const presets: Column<PresetRow>[] = [
    { id: "preset", header: t("common.preset"), kind: "lead", render: (row) => row.preset.displayName },
    { id: "build", header: t("common.build"), render: (row) => <BuildState row={row} /> },
    { id: "releases", header: t("common.releases"), render: (row) => <PresetReleases pointers={model.pointers} row={row} /> },
    { id: "source", header: t("common.source"), kind: "wide", clip: true, render: (row) => <SourceRef source={sourceView(row.preset.source)} link={false} /> },
    { id: "actions", header: t("common.actions"), kind: "act", render: (row) => <PresetActions row={row} /> },
  ];
  const pointers: Column<PointerRow>[] = [
    { id: "world", header: t("common.world"), kind: "lead", className: "c-releases-world", render: (row) => <a href={row.href} data-cut={row.world.displayName}>{row.world.displayName}</a> },
    { id: "preset", header: t("common.preset"), clip: true, render: (row) => <MarkedText mark={row.orphan && <Indicator status={row.orphan} />} text={row.presetName} /> },
    { id: "release", header: t("common.release"), render: (row) => <PointerRelease row={row} /> },
    { id: "wipe", header: t("common.wipe"), kind: "num", render: (row) => { const wipe = row.world.wipes.find((item) => item.state === "current"); return wipe ? `#${wipe.number}` : <span className="c-faint">—</span>; } },
  ];
  return (
    <Page>
      {header}
      {/* The presets are a still list at their content; the world pointers, which grow with the worlds, are the Grow. */}
        <Searchable
          columns={presets}
          empty={<Empty icon="inventory_2" size="sm" title={t("releases.noPresets")} />}
          label={t("releases.presets")}
          loading={model.loading}
          placeholder={t("releases.searchByPreset")}
          properties={[countedProperty("source", t("common.source"), model.presets, presetFacts.source!), countedProperty("build", t("common.build"), model.presets, presetFacts.build!)]}
          read={(row, property) => presetFacts[property]?.(row) ?? ""}
          rowKey={(row) => row.preset.id}
          rows={model.presets}
          search={t("releases.searchPresets")}
          text={(row) => `${row.preset.displayName} ${row.preset.latestRelease ?? ""} ${sourceView(row.preset.source).name}`}
        />
      <Grow>
        <Searchable
          columns={pointers}
          empty={<Empty game={game} icon="public" size="sm" title={t("common.noWorlds")} />}
          label={t("releases.releasePointers")}
          loading={model.loading}
          placeholder={t("releases.searchByWorld")}
          properties={[countedProperty("preset", t("common.preset"), model.pointers, (row) => row.presetName)]}
          read={(row) => row.presetName}
          rowKey={(row) => row.world.id}
          rows={model.pointers}
          search={t("releases.searchPointers")}
          text={(row) => `${row.world.displayName} ${row.presetName} ${row.world.release.activeRelease ?? ""} ${row.world.release.desiredRelease ?? ""}`}
        />
      </Grow>
    </Page>
  );
}

/** The release a world stands on in its preset's line: the one it runs, else the one it is set to. */
const standsOn = (row: PointerRow) => row.world.release.activeRelease ?? row.world.release.desiredRelease;

/**
 * A preset's releases as a line with its worlds on it: the line ends at the latest release, so a preset says at a
 * glance which worlds are behind it. A preset with no release says so with a dash.
 */
function PresetReleases({ row, pointers }: Readonly<{ row: PresetRow; pointers: readonly PointerRow[] }>) {
  if (row.preset.releases.length === 0) return <span className="c-faint">—</span>;
  const worlds = pointers.filter((pointer) => (pointer.world.preset?.id ?? pointer.world.profileId) === row.preset.id).map((pointer) => ({ name: pointer.world.displayName, release: standsOn(pointer) }));
  const stops = presetLine(row.preset.releases, worlds);
  const held = stops.flatMap((stop) => "release" in stop && stop.worlds.length > 0 ? [t("releases.lineStop", { release: stop.release, worlds: stop.worlds.join(", ") })] : []);
  return <Changed value={row.preset.latestRelease ?? ""}><ReleaseLine label={[t("releases.releaseCount", { count: row.preset.releases.length }), ...held].join(" · ")} stops={stops} /></Changed>;
}

/**
 * The release a world runs, drawn on its preset's line up to the latest release, so a world that is behind shows it;
 * a world on no listed release keeps its words. The desired release shows only while it differs from the active one (R3).
 */
function PointerRelease({ row }: Readonly<{ row: PointerRow }>) {
  const { activeRelease, desiredRelease } = row.world.release;
  const releases = row.world.preset?.releases ?? [];
  const behind = activeRelease === null ? null : releasesBehind(releases, activeRelease);
  const latest = row.world.preset?.latestRelease ?? null;
  return (
    <span className="c-releases-release">
      <Changed className={behind === null ? "c-mono" : undefined} value={activeRelease ?? row.summary}>
        {behind === null
          ? activeRelease ?? row.summary
          : <ReleaseLine label={behind === 0 || latest === null ? t("releases.onLatest") : t("releases.behind", { count: behind, latest })} stops={worldLine(releases, { name: row.world.displayName, release: activeRelease })} />}
      </Changed>
      {desiredRelease !== null && desiredRelease !== activeRelease && <Chip tip={t("common.desiredDesiredRelease", { desiredRelease })}>→ {desiredRelease}</Chip>}
    </span>
  );
}

/** One property of a list's rows, offered as a filter with each value's count. */
function countedProperty<Row>(id: string, label: string, rows: readonly Row[], value: (row: Row) => string): FilterProperty {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(value(row), (counts.get(value(row)) ?? 0) + 1);
  return { id, label, values: [...counts].map(([item, count]) => ({ value: item, count })) };
}

// What the presets' filter reads: where a preset comes from, and its build.
const presetFacts: Readonly<Record<string, (row: PresetRow) => string>> = {
  source: (row) => sourceView(row.preset.source).name,
  build: (row) => row.status.label,
};

/** A list in its own card, with a search over it once it has rows. */
function Searchable<Row>({ label, search, placeholder, columns, rows, rowKey, loading, empty, properties, read, text }: Readonly<{
  label: string;
  search: string;
  placeholder: string;
  columns: Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  loading: boolean;
  empty: ReactNode;
  properties: FilterProperty[];
  read: (row: Row, property: string) => string;
  text: (row: Row) => string;
}>) {
  const [tokens, setTokens] = useState<readonly FilterToken[]>([]);
  const shown = applyFilter(rows, tokens, read, text);
  // Over every row, so a cleared filter marks nothing: only a row that is new to the list arrives (A9).
  const arrived = useArrivals(rows.map(rowKey));
  return (
    <Card body="flush" count={loading ? null : rows.length} title={label}>
      {(loading || rows.length > 0) && <FilterBar disabled={loading} label={search} matches={shown.length} onChange={setTokens} placeholder={placeholder} properties={properties} tokens={tokens} />}
      <Table arrivals={arrived} columns={columns} empty={rows.length > 0 ? <Empty icon="search" size="sm" title={t("common.noMatches")} /> : empty} label={label} loading={loading} rowKey={rowKey} rows={shown} />
    </Card>
  );
}

/** One menu per row, as in Worlds and Access: the action column keeps one control (DESIGN.md, `Overflow`). */
function PresetActions({ row }: Readonly<{ row: PresetRow }>) {
  const actions = [row.build, row.createWorld, row.checkMods, row.remove].filter((item): item is NonNullable<typeof item> => item !== null && item !== undefined);
  return actions.length > 0 ? <Overflow actions={actions} label={t("common.moreLabel", { label: row.preset.displayName })} size="sm" /> : null;
}
