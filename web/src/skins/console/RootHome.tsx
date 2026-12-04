import type { RootHomeModel } from "../../core/models";
import { ByState } from "./Home";
import { HostingChip, Players, Uptime } from "./WorldFacts";
import { Address } from "./ui/Address";
import { Card } from "./ui/Card";
import { Empty } from "./ui/Empty";
import { GameGlyph } from "./ui/GameGlyph";
import { Grid } from "./ui/Grid";
import { PageHeader } from "./ui/PageHeader";
import { Status } from "./ui/Status";
import { Tick } from "./ui/Tick";
import { TrackList, TrackTitle } from "./ui/TrackList";
import { t } from "../../i18n";

/**
 * The root Home (step 6): every game at once, in one ruled panel of bands. Running now, the list that can grow,
 * takes the free height; Worlds by game is as tall as its rows. A card shows only with its permission.
 */
export function RootHome({ model }: Readonly<{ model: RootHomeModel }>) {
  const loading = model.status === "loading";
  const players = (model.running ?? []).reduce((sum, row) => sum + (row.players ?? 0), 0);
  return (
    <div className="c-page">
      <PageHeader title={t("shell.home")} />
      <Grid fill kind="stack">
        {model.running && (
          <Grid fill kind="band">
            <Card body="flush" count={model.running.length} fill meta={players > 0 && <><Tick value={players} /> {t("common.playersWord", { count: players })}</>} title={t("home.runningNow")}>
              <TrackList
                arrivals
                empty={<Empty icon="bedtime" size="sm" title={t("app.nothingOnline")} />}
                label={t("home.runningNow")}
                loading={loading}
                rowKey={(row) => row.world.id}
                rows={model.running}
                tracks={[
                  { id: "world", header: t("common.world"), width: "minmax(180px, 1fr)", compactWidth: "minmax(0, 1fr)", kind: "stack", render: (row) => <TrackTitle href={row.href} line={<><GameGlyph game={row.game} size="sm" /> {row.game.displayName} <HostingChip row={row} /></>} title={row.world.displayName} /> },
                  { id: "state", header: t("common.state"), width: "auto", render: (row) => <Status status={row.status} /> },
                  { id: "uptime", header: t("common.uptime"), width: "110px", kind: "optional", render: (row) => <Uptime since={row.launchedAt} /> },
                  { id: "address", header: t("common.address"), width: "minmax(220px, 1.4fr)", kind: "optional", render: (row) => row.address ? <Address address={row.address} copy /> : <span className="c-faint">—</span> },
                  { id: "players", header: t("common.players"), width: "80px", compactWidth: "auto", kind: "num", render: (row) => <Players count={row.players} /> },
                ]}
              />
            </Card>
          </Grid>
        )}
        {model.games && (
          <Grid kind="band">
            <Card body="flush" count={model.games.length} title={t("home.worldsByGame")}>
              <TrackList
                label={t("home.worldsByGame")}
                loading={loading}
                rowKey={(row) => row.game.id}
                rows={model.games}
                tracks={[
                  { id: "game", header: t("common.game"), width: "minmax(160px, 1fr)", kind: "stack", render: (row) => <TrackTitle href={row.href} line={<GameGlyph game={row.game} size="sm" />} title={row.game.displayName} /> },
                  { id: "states", header: t("common.worlds"), width: "minmax(0, 2fr)", kind: "optional", render: (row) => <ByState list={row.list} onState={() => undefined} rows={row.rows} /> },
                  { id: "count", header: t("common.worlds"), width: "80px", kind: "num", quietHeader: true, render: (row) => <Tick value={row.rows.length} /> },
                ]}
              />
            </Card>
          </Grid>
        )}
      </Grid>
    </div>
  );
}
