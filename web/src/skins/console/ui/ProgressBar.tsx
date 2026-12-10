import { cx } from "../../../lib/cx";

/**
 * Work with no known progress (A11): a bar that travels, never a percentage.
 * `busy` (the default) is an operation's status colour; `accent` is the
 * console's own colour, for its first load, where no operation runs.
 */
export function ProgressBar({ label, tone = "busy", className }: Readonly<{ label: string; tone?: "busy" | "accent"; className?: string }>) {
  return (
    <span aria-label={label} className={cx("c-progress", tone === "accent" && "c-progress-accent", className)} role="progressbar" /* NOSONAR an indeterminate bar drawn by a moving child; <progress> cannot hold it */>
      <span className="c-progress-run" />
    </span>
  );
}
