import type { AddressFacts } from "../../../core/models";
import { Icon, type IconName } from "../../../icons";
import { cx } from "../../../lib/cx";
import { Copy } from "./Copy";
import { t } from "../../../i18n";
import { noteTip } from "../../../components/ui/Tooltip";

const glyphs: Readonly<Record<AddressFacts["connectivity"], IconName>> = { raw: "public", route53: "language", zerotier: "hub" };

/** A world's address: the network glyph (its reach in the tooltip, never a line), the mono value, an optional copy. */
export function Address({ address, copy = false, className }: Readonly<{ address: AddressFacts; copy?: boolean; className?: string }>) {
  return (
    <span className={cx("c-address", className)}>
      {/* The glyph only names the network: in a row that leads somewhere a press on it opens the row; the copy button keeps its own. */}
      <span aria-label={address.network} className="c-address-glyph" data-through="" role="img" {...noteTip(address.network)}>
        <Icon name={glyphs[address.connectivity]} size={16} />
      </span>
      <span className="c-mono c-address-value" data-cut={address.value}>{address.value}</span>
      {copy && <Copy value={address.value} what={t("ui.copyAddress")} />}
    </span>
  );
}
