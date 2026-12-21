// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import { isValidElement, type ReactNode } from "react";

import type { ApiFailureKind } from "../../../api/contract";
import type { Action } from "../../../core/actions";
import { failureView } from "../../../core/failure";
import type { WorldsModel } from "../../../core/models";
import { Icon, type IconName } from "../../../icons";
import { cx } from "../../../lib/cx";
import { ActionButton } from "./ActionButton";
import { tintClass, type GlyphGame } from "./GameGlyph";
import { Skeleton } from "./Skeleton";
import { t } from "../../../i18n";

/**
 * An empty or failed region: one icon, one title, at most one Action, centred
 * in its box. The error variant may add the failure's own message as one line.
 */
export function Empty({ icon, title, action, size = "md", tone = "plain", message, game }: Readonly<{
  icon: IconName;
  /** The game whose list is empty: its own mark stands in the frame in its tint, in place of the icon. */
  game?: GlyphGame;
  title: string;
  action?: Action | null;
  size?: "md" | "sm";
  tone?: "plain" | "error";
  message?: string;
}>) {
  const px = size === "sm" ? 20 : 28;
  // A failure keeps its own icon: the error's mark says what went wrong, the game's would not.
  const mark = tone === "plain" && game?.presentation.mark ? { ...game.presentation.mark, tint: game.presentation.tint } : null;
  return (
    <div className={cx("c-empty", size === "sm" && "c-empty-sm", tone === "error" && "c-empty-error")} data-layout="centred" role={tone === "error" ? "alert" : undefined}>
      {mark
        ? <span aria-hidden="true" className={cx("c-empty-icon c-empty-game", tintClass(mark.tint))}><svg fill="currentColor" height={px} viewBox={mark.viewBox} width={px}><path d={mark.d} /></svg></span>
        : <span aria-hidden="true" className="c-empty-icon"><Icon name={icon} size={px} /></span>}
      <strong className="c-empty-title">{title}</strong>
      {message && message !== title && <span className="c-empty-message">{message}</span>}
      {action && <ActionButton action={action} size="sm" />}
    </div>
  );
}

/** An empty state while its list loads, on the same shell: the icon's square and the title's line, no words. */
export function EmptySkeleton({ size = "md" }: Readonly<{ size?: "md" | "sm" }>) {
  const icon = size === "sm" ? 20 : 28;
  return (
    <div className={cx("c-empty", size === "sm" && "c-empty-sm")} data-layout="centred">
      <span aria-hidden="true" className="c-empty-icon"><Skeleton height={icon} width={icon} /></span>
      <strong className="c-empty-title"><Skeleton inline width="8em" /></strong>
    </div>
  );
}

/**
 * What a loading list draws when it was empty the last time: its empty state's skeleton, at the size of the `Empty`
 * it shows when the rows are none, and announced as loading.
 */
export function EmptyLoading({ empty, label }: Readonly<{ empty: ReactNode; label: string }>) {
  const size = isValidElement<{ size?: "md" | "sm" }>(empty) && empty.type === Empty ? empty.props.size : undefined;
  return <div aria-busy="true" aria-label={label}><EmptySkeleton size={size} /></div>;
}

/**
 * A failed Loading value, worded by core/failure.ts: a role that lacks the
 * permission reads "Your role cannot <verb>" and offers nothing to press;
 * anything else keeps Retry.
 */
export function LoadError({ title, verb, error, kind, retry, size = "md" }: Readonly<{ title: string; verb: string; error: string; kind: ApiFailureKind; retry: Action; size?: "md" | "sm" }>) {
  const view = failureView(kind, title, verb, error);
  if (view.kind === "forbidden") return <Empty icon="lock" size={size} title={view.title} />;
  return <Empty action={view.retry ? retry : null} icon={view.kind === "unavailable" ? "cloud_off" : "error"} message={view.message ?? undefined} size={size} title={view.title} tone="error" />;
}

/** Why no game is listed: none declared, or the read failed (a role without the permission gets a lock and no Retry). */
export function GamesEmpty({ unavailable, refresh }: Readonly<{ unavailable: NonNullable<WorldsModel["unavailable"]>; refresh: Action }>) {
  if (!unavailable.failed) return <Empty icon="public" message={unavailable.description} title={t("common.noGamesYet")} />;
  return <Empty action={unavailable.retry ? refresh : null} icon={unavailable.retry ? "error" : "lock"} message={unavailable.description} title={unavailable.title} tone="error" />;
}
