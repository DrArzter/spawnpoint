import type { WorldModel } from "../../core/models";
import { ActionButton } from "./ui/ActionButton";
import { Notices } from "./ui/Notice";
import { Overflow } from "./ui/Overflow";
import { Page } from "./ui/Page";
import { gameTint } from "./ui/GameGlyph";
import { PageHeader } from "./ui/PageHeader";
import { SplitPage } from "./ui/SplitPage";
import { Status } from "./ui/Status";
import { TabPanel, Tabs } from "./ui/Tabs";
import { BackupsTab } from "./tabs/Backups";
import { ConfigTab } from "./tabs/Config";
import { ConsoleTab } from "./tabs/Console";
import { LogTab } from "./tabs/Log";
import { CARD_ACTIONS, DetailsTab } from "./tabs/Details";
import { Hero } from "./tabs/Hero";
import { MetricsTab } from "./tabs/Metrics";
import { ReleasesTab } from "./tabs/Releases";
import { Siblings } from "./tabs/Siblings";
import { WhitelistTab } from "./tabs/Whitelist";
import { WipesTab } from "./tabs/Wipes";
import { t } from "../../i18n";

/**
 * One world: the game's worlds in the list column (≥ 1024px), then the page.
 * The breadcrumb is the title and the pill the only state mark; the verbs sit
 * at the end edge, the hero is the world's banner and holds the live session, the tabs the rest.
 */
export function World({ model }: Readonly<{ model: WorldModel }>) {
  const siblings = model.siblings ?? [];
  const more = model.more.filter((item) => !CARD_ACTIONS.includes(item.id));
  const page = (
    <Page>
      <PageHeader
        actions={(
          <>
            <ActionButton action={model.session} reasonOf={model.sessionStatus.reason ? "world-why" : undefined} variant={model.session.id === "session.start" ? "primary" : "default"} />
            {model.invite && <ActionButton action={model.invite} />}
            <Overflow groups={[{ actions: more.filter((item) => !item.danger) }, { actions: more.filter((item) => item.danger) }]} label={t("world.moreActions")} />
          </>
        )}
        after={<Status reasonId="world-why" status={model.sessionStatus} />}
        title={model.world.displayName}
        trail={[{ label: model.game.displayName, href: model.homeHref, game: model.game }, { label: t("common.worlds"), href: model.worldsHref }]}
      />
      <Notices notices={model.notices} />
      {/* Keyed by the world: another world's hero starts with no moment of this one's. */}
      {model.glance && <Hero key={model.world.id} glance={model.glance} label={`${model.sessionStatus.label} ${model.world.displayName}`} game={model.game} progress={model.progress} />}
      <Tabs label={t("common.world")} onChange={model.setTab} prefix="world" tabs={model.tabs} value={model.tab} />
      <TabPanel id={model.tab} prefix="world">
        <Panel model={model} />
      </TabPanel>
    </Page>
  );
  // The world is always the chosen item, so a narrow screen shows the page; the breadcrumb leads back to the list.
  return siblings.length > 0 ? <SplitPage list={<Siblings model={model} rows={siblings} />} selected>{page}</SplitPage> : page;
}

function Panel({ model }: Readonly<{ model: WorldModel }>) {
  switch (model.tab) {
    case "wipes": return <WipesTab model={model} />;
    case "backups": return <BackupsTab model={model.backups} tint={gameTint(model.game.presentation.tint)} worldId={model.world.id} />;
    case "releases": return <ReleasesTab model={model} />;
    case "whitelist": return model.whitelist ? <WhitelistTab model={model.whitelist} /> : <DetailsTab model={model} />;
    case "config": return model.config ? <ConfigTab model={model.config} /> : <DetailsTab model={model} />;
    case "console": return model.console ? <ConsoleTab model={model.console} world={model.world.displayName} /> : <DetailsTab model={model} />;
    case "log": return model.log ? <LogTab model={model.log} /> : <DetailsTab model={model} />;
    case "metrics": return model.metrics ? <MetricsTab model={model.metrics} worldId={model.world.id} /> : <DetailsTab model={model} />;
    default: return <DetailsTab model={model} />;
  }
}
