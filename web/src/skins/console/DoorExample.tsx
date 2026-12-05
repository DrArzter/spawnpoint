import { useEffect, useState } from "react";

import type { InboxRow } from "../../core/models";
import { notificationStatus, notificationText } from "../../core/notification-text";
import { DOOR_STILL_TICK, DOOR_TICK_MS, DOOR_TICKS, doorFrame } from "../../core/door-timeline";
import { hostStatus } from "../../core/status";
import { initialState } from "../../demo/data";
import { formatUptime } from "../../lib/format";
import { inboxTracks } from "./InboxPanel";
import { Card } from "./ui/Card";
import { DetailList } from "./ui/DetailList";
import { GameName } from "./ui/GameGlyph";
import { Meter } from "./ui/Meter";
import { Grow, Page } from "./ui/Page";
import { TrackList } from "./ui/TrackList";
import { t } from "../../i18n";

// The games Spawnpoint ships, with their own marks (server/games); the example names no figures.
const GAMES = initialState().snapshot.games;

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
export function DoorExample() {
  const game = GAMES[0]!;
  const world = game.worlds[0]?.displayName ?? game.displayName;
  const frame = doorFrame(useTick(), world, game.id);
  const now = Date.now();
  const inbox: readonly InboxRow[] = frame.inbox.map((item) => ({ id: item.id, text: notificationText(item, () => game.displayName), status: notificationStatus(item.severity), game: item.topic.startsWith("worlds.") ? game : null, topic: item.topic, at: item.at, open: null }));
  return (
    // A page of its own inside the band: the inbox, the list that can grow, is its Grow.
    <Page label={t("landing.exampleData")}>
      <Card body="kv" title={world}>
        <DetailList
          columns="band"
          details={[
            { label: t("common.state"), value: { type: "status", status: frame.status } },
            { label: t("home.host"), value: { type: "status", status: hostStatus(frame.hostRunning ? "running" : "stopped") } },
            { label: t("metrics.hostRunning"), value: { type: "text", text: frame.hostSeconds > 0 ? formatUptime(new Date(now - frame.hostSeconds * 1000).toISOString(), now) ?? "—" : "—", mono: true } },
          ]}
        />
      </Card>
      <Card title={t("landing.budgetUsed")}>
        <Meter label={t("landing.budgetUsed")} value={frame.budgetPercent} />
      </Card>
      <Card title={t("common.games")}>
        <span className="c-door-games">{GAMES.map((item) => <GameName game={item} key={item.id} />)}</span>
      </Card>
      <Grow>
        <Card body="flush" title={t("inbox.title")}>
          <TrackList header={false} label={t("inbox.title")} rowKey={(row) => row.id} rows={inbox} tracks={inboxTracks} />
        </Card>
      </Grow>
    </Page>
  );
}
