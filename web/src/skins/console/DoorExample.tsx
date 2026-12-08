import { useEffect, useState } from "react";

import type { InboxRow } from "../../core/models";
import { inboxRow } from "../../core/inbox";
import { DOOR_STILL_TICK, DOOR_TICK_MS, DOOR_TICKS, doorFrame, doorHostTime } from "../../core/door-timeline";
import type { Game } from "../../model";
import { inboxTracks } from "./InboxPanel";
import { Card } from "./ui/Card";
import { DetailList } from "./ui/DetailList";
import { GameName } from "./ui/GameGlyph";
import { Grow, Page } from "./ui/Page";
import { TrackList } from "./ui/TrackList";
import { t } from "../../i18n";


const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** The example's clock: one tick a second, round the timeline; held still on a running tick under reduced motion. */
function useTick() {
  const [tick, setTick] = useState(() => (reducedMotion() ? DOOR_STILL_TICK : 0));
  useEffect(() => {
    if (reducedMotion()) return;
    const timer = window.setInterval(() => setTick((value) => (value + 1) % DOOR_TICKS), DOOR_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return tick;
}

/**
 * The front door's example band (step 7, open item 2): a world going through its life, its host, the month's budget
 * and an inbox, all read from one timeline (core/door-timeline.ts), so they always agree; drawn with the console's
 * own primitives.
 */
/** The games Spawnpoint ships, with their own marks, come from the screen; the example names no figures. */
export function DoorExample({ games }: Readonly<{ games: readonly Game[] }>) {
  const game = games[0]!;
  const world = game.worlds[0]?.displayName ?? game.displayName;
  const frame = doorFrame(useTick(), world, game.id);
  const now = Date.now();
  const inbox: readonly InboxRow[] = frame.inbox.map((item) => inboxRow(item, (id) => games.find((candidate) => candidate.id === id) ?? null, null));
  return (
    // A page of its own inside the band: the inbox, the list that can grow, is its Grow.
    <Page label={t("landing.exampleData")}>
      <Card body="kv" title={world}>
        <DetailList
          columns="band"
          details={[
            { label: t("common.state"), value: { type: "status", status: frame.status } },
            { label: t("home.host"), value: { type: "status", status: frame.host } },
            { label: t("metrics.hostRunning"), value: { type: "text", text: doorHostTime(frame, now), mono: true } },
            { label: t("landing.budgetUsed"), value: { type: "meter", label: t("landing.budgetUsed"), value: frame.budgetPercent } },
          ]}
        />
      </Card>
      <Card title={t("common.games")}>
        <span className="c-door-games">{games.map((item) => <GameName game={item} key={item.id} />)}</span>
      </Card>
      <Grow>
        <Card body="flush" title={t("inbox.title")}>
          <TrackList header={false} label={t("inbox.title")} preview={{ whole: true }} rowKey={(row) => row.id} rows={inbox} tracks={inboxTracks} />
        </Card>
      </Grow>
    </Page>
  );
}
