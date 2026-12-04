import type { RootHomeModel } from "../../core/models";
import { t } from "../../i18n";

/** The terminal is switched off (ADR-0106); its root Home lists each game's home so the skin keeps the contract. */
export function RootHome({ model }: Readonly<{ model: RootHomeModel }>) {
  return (
    <ul aria-label={t("home.worldsByGame")} className="t-list">
      {(model.games ?? []).map((row) => <li key={row.game.id}><a href={row.href}>{row.game.displayName}</a></li>)}
    </ul>
  );
}
