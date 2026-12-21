// A console primitive. Its contract is in web/DESIGN.md "Primitives".

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from "react";

import { action, type Action } from "../../../core/actions";
import { cx } from "../../../lib/cx";
import { noteTip } from "../../../components/ui/Tooltip";
import { ActionButton } from "./ActionButton";
import { GameGlyph, tintClass, type GlyphGame } from "./GameGlyph";
import { IconButton } from "./IconButton";
import { PANEL_MIN_WIDTH, usePanelWidth } from "./panel-width";
import { t } from "../../../i18n";
import { createPortal } from "react-dom";
import { firstFocus, restoreFocus, useLayerHost, type Face } from "./Layer";

export { FIRST_FOCUS, firstFocus, restoreFocus } from "./Layer";

/**
 * A native modal dialog for as long as it is mounted: it opens on the first
 * of FIRST_FOCUS, Escape runs `leave` (the model's cancel, or the question a
 * dirty surface asks first), and focus goes back to whatever opened it.
 */
export function useModal(ref: RefObject<HTMLDialogElement | null>, leave: () => void, own = true) {
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    const dialog = ref.current;
    if (!own || !dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      restoreFocus(opener);
    };
  }, [ref, own]);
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
export function dimPress(down: boolean, up: boolean, dirty: boolean): "none" | "close" | "ask" { // NOSONAR a pure decision: the flags are its input, the answer its output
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

export function DialogFrame({ kind, title, cancel, actions, start, dirty = false, form = false, children, className, resize, game }: Surface & Readonly<{
  kind: keyof typeof parts;
  className?: string;
  /**
   * The game the surface is about (a world or a preset of it): a top rule in the game's tint, the game's mark before
   * the title, its name the mark's tooltip and spoken text, and the mark again, large and faint, at the body's foot.
   * Identity, never a status.
   */
  game?: GlyphGame & Readonly<{ displayName: string }>;
  /** The name a panel's dragged width is kept under; a panel always has one, a dialog never. */
  resize?: string;
}>) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const id = useId();
  const [asking, setAsking] = useState(false);
  const close = () => { if (!cancel.disabled) cancel.run(); };
  const leave = () => { if (escapeOutcome(dirty) === "ask") setAsking(true); else close(); };
  // Inside the console's frame the surface draws into its kind's one dialog (Layer); alone (a test) it owns one.
  const host = useLayerHost(kind);
  useModal(ref, leave, host === null);
  const dialog = () => (host ? host.element : ref.current);
  const part = parts[kind];
  const width = usePanelWidth(kind === "panel" ? resize : undefined);
  const resizable = kind === "panel" && resize !== undefined;
  const style = width.width === null ? undefined : ({ "--c-panel-width": `${width.width}px` } as CSSProperties);
  const footer = Boolean(actions ?? start);
  // The footer's Cancel: always on a confirmation; on a form only with something to discard.
  const cancels = footer && (!form || dirty);
  const downOnDim = useRef(false);
  const pressed = (event: PointerEvent<HTMLDialogElement>) => {
    const element = dialog();
    return element !== null && event.target === element && onDim({ x: event.clientX, y: event.clientY }, element.getBoundingClientRect());
  };
  const onPointerDown = (event: PointerEvent<HTMLDialogElement>) => { downOnDim.current = pressed(event); };
  const onPointerUp = (event: PointerEvent<HTMLDialogElement>) => {
    const outcome = dimPress(downOnDim.current, pressed(event), dirty);
    downOnDim.current = false;
    if (outcome === "close") close();
    if (outcome === "ask") setAsking(true);
  };
  const face: Face = { className: cx(part.root, className, game && tintClass(game.presentation.tint)), labelledBy: titleId, style, resizing: width.dragging, leave, onPointerDown, onPointerUp };
  useLayoutEffect(() => { host?.face(id, face); });
  useLayoutEffect(() => {
    if (!host) return;
    host.open(id);
    return () => host.close(id);
  }, [host?.open, host?.close, id]);
  const mark = game?.presentation.mark;
  const parts_ = (
    <>
      {resizable && (
        <div // NOSONAR the ARIA window splitter: a focusable separator with a value and keys, which an <hr> cannot be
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
        {game && <span aria-label={game.displayName} className="c-panel-mark" role="img" {...noteTip(game.displayName)}><GameGlyph game={game} /></span>}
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
      <div className="c-dialog-body">
        {children}
        {/* The game's own mark as the panel's picture, at the foot of the body under what scrolls: decoration. */}
        {mark && <span aria-hidden="true" className="c-panel-picture" data-layer="glyph"><svg fill="currentColor" viewBox={mark.viewBox}><path d={mark.d} /></svg></span>}
      </div>
      {footer && (
        <div className={part.foot}>
          {start && <span className="c-dialog-start">{start}</span>}
          {cancels && <span data-cancel="" className="c-dialog-cancel"><ActionButton action={cancel} /></span>}
          {actions}
        </div>
      )}
    </>
  );
  if (host) return host.element && host.top === id ? createPortal(parts_, host.element) : null;
  return (
    <dialog aria-labelledby={face.labelledBy} className={face.className} data-resizing={face.resizing || undefined} onPointerDown={onPointerDown} onPointerUp={onPointerUp} ref={ref} style={style}>
      {parts_}
    </dialog>
  );
}

/** A centred dialog, 520px (760px wide); docked to the bottom on a phone. */
export function Dialog({ wide = false, ...surface }: Surface & Readonly<{ wide?: boolean }>) {
  return <DialogFrame className={wide ? "c-dialog-wide" : undefined} kind="dialog" {...surface} />;
}
