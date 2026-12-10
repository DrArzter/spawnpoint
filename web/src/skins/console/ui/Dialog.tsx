import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from "react";

import { action, type Action } from "../../../core/actions";
import { cx } from "../../../lib/cx";
import { ActionButton } from "./ActionButton";
import { IconButton } from "./IconButton";
import { PANEL_MIN_WIDTH, usePanelWidth } from "./panel-width";
import { t } from "../../../i18n";

const FIRST_FIELD = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not(:disabled), select:not(:disabled), textarea:not(:disabled)";

/**
 * Where a dialog opens, in order: its first field, the chosen option of a
 * choice, Cancel (the safe place in a confirmation), the first control of
 * its body, and last the close button in its head.
 */
export const FIRST_FOCUS = [
  `.c-dialog-body :is(${FIRST_FIELD})`,
  ".c-dialog-body [aria-checked=true]",
  "[data-cancel] button",
  ".c-dialog-body button",
  ":is(.c-dialog-head, .c-panel-head) button",
] as const;

export function firstFocus<T>(root: Readonly<{ querySelector: (selector: string) => T | null }>): T | null {
  for (const selector of FIRST_FOCUS) {
    const found = root.querySelector(selector);
    if (found) return found;
  }
  return null;
}

/**
 * Focus goes back to what opened the dialog without scrolling to it. iOS
 * does not focus a tapped button, so the opener can be the page title at the
 * top; scrolling to it would throw the page there on every close.
 */
export function restoreFocus(opener: Readonly<{ isConnected: boolean; focus: (options?: FocusOptions) => void }> | null) {
  if (opener?.isConnected) opener.focus({ preventScroll: true });
}

/**
 * How soon after one surface closes another of the same kind counts as taking
 * its place: one action that closes a drawer and opens the next lands within it.
 */
export const HANDOVER_MS = 200;

/** When a surface of each kind last closed; 0 while none has. */
const lastClosed: Record<string, number> = {};

/**
 * Whether a surface opens in the place of one of its kind that has just
 * closed (owner rule): it then opens still, with no slide and no fading dim,
 * so a drawer that opens another, or a dialog that leads to the next, never
 * looks as if it closed and opened again. One rule for every surface.
 */
export function handsOver(now: number, closedAt: number | undefined): boolean {
  return closedAt !== undefined && closedAt > 0 && now - closedAt <= HANDOVER_MS;
}

/**
 * A native modal dialog for as long as it is mounted: it opens on the first
 * of FIRST_FOCUS, Escape runs `leave` (the model's cancel, or the question a
 * dirty surface asks first), and focus goes back to whatever opened it. A
 * surface that takes the place of one of its `kind` opens still (handsOver).
 */
export function useModal(ref: RefObject<HTMLDialogElement | null>, leave: () => void, kind = "dialog") {
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (handsOver(performance.now(), lastClosed[kind])) dialog.dataset.handover = "";
    if (!dialog.open) dialog.showModal();
    firstFocus<HTMLElement>(dialog)?.focus();
    const onCancel = (event: Event) => {
      event.preventDefault();
      leaveRef.current();
    };
    dialog.addEventListener("cancel", onCancel);
    return () => {
      dialog.removeEventListener("cancel", onCancel);
      if (dialog.open) dialog.close();
      // Only a surface that left the page closed; a remount that keeps it (strict mode) is no hand-over.
      if (!dialog.isConnected) lastClosed[kind] = performance.now();
      restoreFocus(opener);
    };
  }, [ref]);
}

type Point = Readonly<{ x: number; y: number }>;
type Box = Readonly<{ left: number; top: number; right: number; bottom: number }>;

/** A point on the dim area: outside the surface's own box. */
export function onDim(point: Point, box: Box): boolean {
  return point.x < box.left || point.x > box.right || point.y < box.top || point.y > box.bottom;
}

/**
 * What a press on the dim area does, on every dialog and side panel (owner
 * rule): it closes as Cancel does, but only when it went down and came up
 * there (a drag or a selection that starts inside never closes), and a dirty
 * surface asks before it lets its draft go.
 */
export function dimPress(down: boolean, up: boolean, dirty: boolean): "none" | "close" | "ask" {
  if (!down || !up) return "none";
  return dirty ? "ask" : "close";
}

/** What Escape does: a dirty surface asks before its draft goes; any other closes. */
export function escapeOutcome(dirty: boolean): "ask" | "close" {
  return dirty ? "ask" : "close";
}

type Surface = Readonly<{
  title: string;
  /** Escape, the close button and the footer's first button run it. */
  cancel: Action;
  /**
   * The footer's end: the primary or danger Action after Cancel. A surface
   * with neither this nor `start` has nothing to cancel and draws no footer;
   * it closes from its head or with Escape.
   */
  actions?: ReactNode;
  /** The footer's start: a secondary control such as Restore defaults. */
  start?: ReactNode;
  /**
   * The model's draft differs from what is saved: a press on the dim area or
   * Escape asks before the draft goes. The close button and Cancel close.
   */
  dirty?: boolean;
  /**
   * A settings form (open item 3): its footer shows Cancel only while there is something to discard (`dirty`); with
   * nothing changed, the head's close button is the way out.
   */
  form?: boolean;
  children?: ReactNode;
}>;

const parts = {
  dialog: { root: "c-dialog", head: "c-dialog-head", foot: "c-dialog-foot" },
  panel: { root: "c-panel", head: "c-panel-head", foot: "c-panel-foot" },
} as const;

export function DialogFrame({ kind, title, cancel, actions, start, dirty = false, form = false, children, className, resize }: Surface & Readonly<{
  kind: keyof typeof parts;
  className?: string;
  /** The name a panel's dragged width is kept under; a panel always has one, a dialog never. */
  resize?: string;
}>) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [asking, setAsking] = useState(false);
  const close = () => { if (!cancel.disabled) cancel.run(); };
  const leave = () => { if (escapeOutcome(dirty) === "ask") setAsking(true); else close(); };
  useModal(ref, leave, kind);
  const part = parts[kind];
  const width = usePanelWidth(kind === "panel" ? resize : undefined);
  const resizable = kind === "panel" && resize !== undefined;
  const style = width.width === null ? undefined : ({ "--c-panel-width": `${width.width}px` } as CSSProperties);
  const footer = Boolean(actions ?? start);
  // The footer's Cancel: always on a confirmation; on a form only with something to discard.
  const cancels = footer && (!form || dirty);
  const downOnDim = useRef(false);
  const pressed = (event: PointerEvent<HTMLDialogElement>) => event.target === ref.current && onDim({ x: event.clientX, y: event.clientY }, ref.current!.getBoundingClientRect());
  const onPointerDown = (event: PointerEvent<HTMLDialogElement>) => { downOnDim.current = pressed(event); };
  const onPointerUp = (event: PointerEvent<HTMLDialogElement>) => {
    const outcome = dimPress(downOnDim.current, pressed(event), dirty);
    downOnDim.current = false;
    if (outcome === "close") close();
    if (outcome === "ask") setAsking(true);
  };
  return (
    <dialog aria-labelledby={titleId} className={cx(part.root, className)} data-resizing={width.dragging || undefined} onPointerDown={onPointerDown} onPointerUp={onPointerUp} ref={ref} style={style}>
      {resizable && (
        <div
          aria-label={t("ui.panelWidth")}
          aria-orientation="vertical"
          aria-valuemax={width.max}
          aria-valuemin={PANEL_MIN_WIDTH}
          aria-valuenow={width.width ?? undefined}
          className="c-panel-grip"
          data-tip={t("ui.dragResizeDoubleClickReset")}
          onDoubleClick={width.reset}
          onKeyDown={width.onKeyDown}
          onPointerDown={width.onPointerDown}
          role="separator"
          tabIndex={0}
        />
      )}
      <div className={part.head}>
        <h2 id={titleId} data-cut={title}>{title}</h2>
        {/* One word for each control on every surface: the head's button closes, the footer's cancels. */}
        <IconButton data-action={cancels ? undefined : cancel.id} disabled={cancel.disabled} icon="close" label={t("common.close")} onClick={close} />
      </div>
      {asking && (
        <div className="c-dialog-ask" role="alert">
          <span>{t("ui.discardChanges")}</span>
          <ActionButton action={action("ui.keep-editing", t("ui.keepEditing"), () => setAsking(false))} size="sm" />
          <ActionButton action={action("ui.discard", t("ui.discard"), close, { disabled: cancel.disabled })} size="sm" variant="danger" />
        </div>
      )}
      <div className="c-dialog-body">{children}</div>
      {footer && (
        <div className={part.foot}>
          {start && <span className="c-dialog-start">{start}</span>}
          {cancels && <span data-cancel="" className="c-dialog-cancel"><ActionButton action={cancel} /></span>}
          {actions}
        </div>
      )}
    </dialog>
  );
}

/** A centred dialog, 520px (760px wide); docked to the bottom on a phone. */
export function Dialog({ wide = false, ...surface }: Surface & Readonly<{ wide?: boolean }>) {
  return <DialogFrame className={wide ? "c-dialog-wide" : undefined} kind="dialog" {...surface} />;
}
