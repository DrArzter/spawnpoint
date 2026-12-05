import { useEffect, useState } from "react";

import type { InboxEntry } from "../../api/contract";
import type { InboxRow } from "../../core/models";
import { notificationStatus, notificationText } from "../../core/notification-text";
import type { StatusKind } from "../../core/status";
import { initialState } from "../../demo/data";
import { formatUptime } from "../../lib/format";
import { useNow } from "./ui/Flashbar";
import { inboxTracks } from "./InboxPanel";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { DetailList } from "./ui/DetailList";
import { GameName } from "./ui/GameGlyph";
import { Grow, Page } from "./ui/Page";
import { TrackList } from "./ui/TrackList";
import { t } from "../../i18n";

/** A world's life, as the example plays it: cold, starting, running, stopping, stopped, and round again. */
const PHASES: readonly Readonly<{ kind: StatusKind; label: string; running: boolean }>[] = [
  { kind: "absent", label: t("world.notCreated"), running: false },
  { kind: "progress", label: t("world.starting"), running: false },
  { kind: "ok", label: t("world.online"), running: true },
  { kind: "progress", label: t("world.stopping"), running: false },
  { kind: "off", label: t("common.stopped"), running: false },
];

/** How long the example holds each phase; the running one longest, so its host time is seen to count. */
const HOLD_MS = [2400, 2400, 7200, 2400, 2400] as const;

// The games Spawnpoint ships, with their own marks (server/games); the example names no figures.
const GAMES = initialState().snapshot.games;

function exampleInbox(): readonly InboxRow[] {
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const entry = (id: string, topic: string, severity: InboxEntry["severity"], message: string, args: Record<string, string>, minutes: number): InboxEntry =>
    ({ id, topic, severity, message, args, link: null, at: at(minutes), read: true });
  const game = GAMES[0]!;
  const world = game.worlds[0]?.displayName ?? game.displayName;
  return [
    entry("x1", "worlds.started", "success", "notification.worldsStarted", { game: game.id, world, address: "play.example.test" }, 4),
    entry("x2", "worlds.invited_you", "info", "notification.worldsInvitedYou", { sender: "Sam", gameName: game.displayName, world }, 180),
    entry("x3", "releases.promoted", "success", "notification.releasesPromoted", { release: "1.3" }, 60 * 26),
    entry("x4", "worlds.started", "success", "notification.worldsStarted", { game: game.id, world, address: "play.example.test" }, 60 * 30),
    entry("x5", "releases.promoted", "success", "notification.releasesPromoted", { release: "1.2" }, 60 * 72),
    entry("x6", "worlds.started", "success", "notification.worldsStarted", { game: game.id, world, address: "play.example.test" }, 60 * 96),
    entry("x7", "releases.promoted", "success", "notification.releasesPromoted", { release: "1.1" }, 60 * 160),
    entry("x8", "worlds.started", "success", "notification.worldsStarted", { game: game.id, world, address: "play.example.test" }, 60 * 200),
  ].map((item) => ({ id: item.id, text: notificationText(item, () => game.displayName), status: notificationStatus(item.severity), game: item.topic.startsWith("worlds.") ? game : null, topic: item.topic, at: item.at, open: null }));
}

/** The lifecycle playing on its own; the host's time counts only while the world runs. */
function useLifecycle() {
  const [phase, setPhase] = useState(0);
  const [since, setSince] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = (phase + 1) % PHASES.length;
      setPhase(next);
      setSince(PHASES[next]!.running ? new Date().toISOString() : null);
    }, HOLD_MS[phase]);
    return () => window.clearTimeout(timer);
  }, [phase]);
  return { phase: PHASES[phase]!, since };
}

/**
 * The front door's example band (step 7): a world going through its life, the games and an inbox, drawn with the
 * console's own primitives and marked as example data.
 */
export function DoorExample() {
  const { phase, since } = useLifecycle();
  const now = useNow(since !== null);
  const world = GAMES[0]?.worlds[0];
  return (
    // A page of its own inside the band: the inbox, the list that can grow, is its Grow.
    <Page label={t("landing.exampleData")}>
      <Card body="kv" meta={<Chip>{t("landing.exampleData")}</Chip>} title={world?.displayName ?? GAMES[0]?.displayName ?? ""}>
        <DetailList
          columns="band"
          details={[
            { label: t("common.state"), value: { type: "status", status: { kind: phase.kind, label: phase.label } } },
            { label: t("metrics.hostRunning"), value: { type: "text", text: formatUptime(since, now) ?? "—", mono: true } },
          ]}
        />
      </Card>
      <Card title={t("common.games")}>
        <span className="c-door-games">{GAMES.map((game) => <GameName game={game} key={game.id} />)}</span>
      </Card>
      <Grow>
        <Card body="flush" title={t("inbox.title")}>
          <TrackList header={false} label={t("inbox.title")} rowKey={(row) => row.id} rows={exampleInbox()} tracks={inboxTracks} />
        </Card>
      </Grow>
    </Page>
  );
}
