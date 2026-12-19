// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import type { StatusDescriptor } from "../../../core/status";
import { Icon, type IconName } from "../../../icons";
import { cx } from "../../../lib/cx";
import { StatusMark, statusTone } from "./Status";

/**
 * A dense mark: the drawn status mark (or a fact's icon) alone, its word in the tooltip and the accessible
 * name. Never a second line beside it. A status draws in its tone; a plain
 * fact (hosting, a granted permission) names its own icon and stays quiet.
 * `inControl` marks one inside a button: the button takes the focus and the
 * click, and the mark's name joins the button's.
 */
export function Indicator(props: Readonly<({ status: StatusDescriptor } | { icon: IconName; label: string }) & { className?: string; inControl?: boolean }>) {
  const label = "status" in props ? props.status.label : props.label;
  const tone = "status" in props ? `c-tone-${statusTone(props.status.kind)}` : "c-indicator-quiet";
  return (
    <span aria-label={label} className={cx("c-indicator", tone, props.className)} data-status={"status" in props ? props.status.kind : undefined} data-tip={label} role="img" tabIndex={props.inControl ? undefined : 0 /* NOSONAR focusable tooltip trigger */}>
      {"status" in props ? <StatusMark kind={props.status.kind} /> : <Icon name={props.icon} size={16} />}
    </span>
  );
}
