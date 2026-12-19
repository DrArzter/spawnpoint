import type { ReactNode } from "react";

import { stageDetails, type DoorStage as Stage } from "../../core/door-stage";
import type { Game } from "../../model";
import { ActionButton } from "./ui/ActionButton";
import { Card } from "./ui/Card";
import { DetailList } from "./ui/DetailList";
import { Page } from "./ui/Page";
import { PageHeader } from "./ui/PageHeader";
import { Status } from "./ui/Status";
import { Hero } from "./tabs/Hero";
import { t } from "../../i18n";

/**
 * The front door's stage: a world's page as the console draws it, playing one session from the stage's timeline
 * (core/door-stage.ts). The header, the session's hero and the facts are the console's own parts and read one frame,
 * so they always agree. Its Start and Stop are real controls of the stage; its links lead into the demo. The page's
 * title is a second-level heading: the front door keeps the one h1. A world with no session has no hero; the front
 * door draws `rest` in its place, so the stage keeps its height.
 */
export function DoorStage({ stage, game, world, links, rest }: Readonly<{
  stage: Stage;
  game: Game;
  world: string;
  links: Readonly<{ game: string; worlds: string }>;
  rest: ReactNode;
}>) {
  const { frame } = stage;
  return (
    <Page label={t("landing.exampleData")}>
      <PageHeader
        actions={<ActionButton action={stage.session} variant={stage.session.id === "session.start" ? "primary" : "default"} />}
        after={<Status status={frame.status} />}
        level={2}
        title={world}
        trail={[{ label: game.displayName, href: links.game, game }, { label: t("common.worlds"), href: links.worlds }]}
      />
      {frame.glance.live ? <Hero glance={frame.glance} label={`${frame.status.label} ${world}`} progress={frame.progress} tint={game.presentation.tint} /> : rest}
      <Card body="kv" title={t("world.details")}>
        <DetailList columns="band" details={stageDetails(frame)} />
      </Card>
    </Page>
  );
}
