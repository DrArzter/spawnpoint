// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import { forwardRef, type MouseEvent } from "react";

import type { Action } from "../../../core/actions";
import type { StatusDescriptor } from "../../../core/status";
import { Icon, ProgressRing, type IconName } from "../../../icons";
import { cx } from "../../../lib/cx";
import { useToast } from "./Toast";
import { t } from "../../../i18n";

export type ButtonVariant = "primary" | "default" | "danger" | "ghost";
export type ButtonSize = "md" | "sm";

type Look = Readonly<{ variant?: ButtonVariant; size?: ButtonSize; className?: string }>;

function buttonClass({ variant = "default", size = "md", className }: Look, iconOnly: boolean): string {
  return cx("c-btn", `c-btn-${variant}`, size === "sm" && "c-btn-sm", iconOnly && "c-btn-icon", className);
}

/**
 * A refused action whose reason a status beside it already says (Host in use) keeps no tooltip of its own, so the
 * reason is said once; where the status has an id, the button points to it with `reasonOf`.
 */
export function withoutRepeatedReason(action: Action, status: StatusDescriptor): Action {
  return action.disabled && status.reason ? { ...action, hint: undefined } : action;
}

/** The tooltip a control shows: why it is refused, else what it does when the label is hidden. */
export function actionTip(action: Action, iconOnly = false): string | undefined {
  if (action.disabled && action.hint) return action.hint;
  return iconOnly ? action.hint ?? action.label : action.hint;
}

/** Props a button takes when it opens a menu: the menu's id and whether it is open. */
export type MenuTrigger = Readonly<{ id: string; expanded: boolean }>;

/**
 * Draws one Action. It stays focusable while refused, says why in its tooltip
 * and its accessible name, and a press on it shows the reason instead of
 * running anything. `name` replaces the accessible name where the label alone
 * is ambiguous ("Remove Taylor" for a row's Remove); `menu` marks a button that
 * opens a menu.
 */
export const ActionButton = forwardRef<HTMLButtonElement, Readonly<{ action: Action; iconOnly?: boolean; name?: string; menu?: MenuTrigger; /** The id of the state that says why it is refused, so the reason is not repeated. */ reasonOf?: string } & Look>>(
  function ActionButton({ action, iconOnly = false, name, menu, reasonOf, ...look }, ref) {
    const toast = useToast();
    const refused = action.disabled === true;
    const onClick = (event: MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      if (refused) {
        if (action.hint) toast(action.hint, "why");
        return;
      }
      if (!action.busy) action.run();
    };
    return (
      <button
        aria-busy={action.busy || undefined}
        aria-controls={menu?.id}
        aria-describedby={refused && reasonOf ? reasonOf : undefined}
        aria-disabled={refused || undefined}
        aria-expanded={menu ? menu.expanded : undefined}
        aria-haspopup={menu ? "menu" : undefined}
        aria-label={name ?? (iconOnly ? action.label : undefined)}
        className={buttonClass(look, iconOnly)}
        data-action={action.id}
        data-tip={refused && reasonOf ? undefined : actionTip(action, iconOnly)}
        onClick={onClick}
        ref={ref}
        type="button"
      >
        {/* A worded button draws no icon (ADR-0115); the busy spinner keeps its slot. */}
        {action.busy ? <ProgressRing className="c-spin" size={18} /> : iconOnly && action.icon && <Icon name={action.icon} size={18} />}
        {!iconOnly && <span data-cut={action.label}>{action.label}</span>}
        {menu && !iconOnly && <Icon className="c-btn-caret" name="expand_more" size={18} />}
        {refused && action.hint && !reasonOf && <span className="c-sr">{t("ui.unavailableBecause", { reason: action.hint })}</span>}
      </button>
    );
  },
);

/** A link that looks like a button: All worlds, Open, Releases. Only an icon-only link draws its icon, and keeps the label as its name and tooltip. */
export function LinkButton({ href, label, icon, iconOnly = false, ...look }: Readonly<{ href: string; label: string; icon?: IconName; iconOnly?: boolean } & Look>) {
  return (
    <a aria-label={iconOnly ? label : undefined} className={buttonClass(look, iconOnly)} data-tip={iconOnly ? label : undefined} href={href}>
      {iconOnly && icon && <Icon name={icon} size={18} />}
      {!iconOnly && <span>{label}</span>}
    </a>
  );
}
