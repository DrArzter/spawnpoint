import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

import { Icon, IconName, ProgressRing } from "../../icons";
import { Tooltip } from "./Tooltip";
import { cx } from "../../lib/cx";

export type ButtonVariant = "text" | "outlined" | "filled";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  loading?: boolean;
  size?: "small" | "medium";
  variant?: ButtonVariant;
  /** Why a refused (`disabled`) button cannot run, from the catalogue: its tooltip, reached by hover, focus or tap. */
  reason?: string;
  ref?: Ref<HTMLButtonElement>;
};

/**
 * The front door's worded button: words only, no icon (S3). A refused one stays focusable (`aria-disabled`), wears the
 * refused rule (a dashed outline, faint ink) and says why in its tooltip; a press on it runs nothing. A busy one shows
 * its ring and takes no second press.
 */
export function Button({ children, className, loading = false, size = "medium", variant = "outlined", disabled = false, reason, onClick, ref, type = "button", ...props }: Readonly<ButtonProps>) {
  const button = (
    <button
      aria-busy={loading || undefined}
      aria-disabled={disabled || undefined}
      className={cx("btn", `btn-${variant}`, size === "small" && "btn-small", className)}
      disabled={loading}
      onClick={disabled ? (event) => event.preventDefault() : onClick}
      ref={ref}
      type={type}
      {...props}
    >
      {loading && <ProgressRing size={18} />}
      {children}
    </button>
  );
  return disabled && reason ? <Tooltip text={reason}>{button}</Tooltip> : button;
}

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  icon: IconName;
  size?: "small" | "medium";
  ref?: Ref<HTMLButtonElement>;
};

// Every icon button carries its name: aria-label for readers, title for pointers.
export function IconButton({ label, icon, size = "medium", className, ref, type = "button", ...props }: Readonly<IconButtonProps>) {
  return (
    <button aria-label={label} className={cx("icon-btn", size === "small" && "icon-btn-small", className)} ref={ref} data-tip={label} type={type} {...props}>
      <Icon name={icon} size={size === "small" ? 18 : 20} />
    </button>
  );
}

// Several actions side by side, with the one rule that was missing: when the
// width runs out they stop lining up on the right and share the full width
// evenly. Only buttons stretch — a chip or a status line in the same row keeps
// its own size, because it is not an action.
export function ActionRow({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return <div className={cx("btn-row", className)}>{children}</div>;
}
