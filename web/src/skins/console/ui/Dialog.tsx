import { useEffect, useId, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

import type { Action } from "../../../core/actions";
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
 * A native modal dialog for as long as it is mounted: it opens on the first
 * of FIRST_FOCUS, Escape runs the model's cancel Action, and focus goes back
 * to whatever opened it.
 */
export function useModal(ref: RefObject<HTMLDialogElement | null>, cancel: Action) {
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    firstFocus<HTMLElement>(dialog)?.focus();
    const onCancel = (event: Event) => {
      event.preventDefault();
      if (!cancelRef.current.disabled) cancelRef.current.run();
    };
    dialog.addEventListener("cancel", onCancel);
    return () => {
      dialog.removeEventListener("cancel", onCancel);
      if (dialog.open) dialog.close();
      restoreFocus(opener);
    };
  }, [ref]);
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
  children?: ReactNode;
}>;

const parts = {
  dialog: { root: "c-dialog", head: "c-dialog-head", foot: "c-dialog-foot" },
  panel: { root: "c-panel", head: "c-panel-head", foot: "c-panel-foot" },
} as const;

export function DialogFrame({ kind, title, cancel, actions, start, children, className, resize }: Surface & Readonly<{
  kind: keyof typeof parts;
  className?: string;
  /** The name a panel's dragged width is kept under; a panel always has one, a dialog never. */
  resize?: string;
}>) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useModal(ref, cancel);
  const part = parts[kind];
  const width = usePanelWidth(kind === "panel" ? resize : undefined);
  const resizable = kind === "panel" && resize !== undefined;
  const style = width.width === null ? undefined : ({ "--c-panel-width": `${width.width}px` } as CSSProperties);
  const close = () => { if (!cancel.disabled) cancel.run(); };
  const footer = Boolean(actions ?? start);
  return (
    <dialog aria-labelledby={titleId} className={cx(part.root, className)} data-resizing={width.dragging || undefined} ref={ref} style={style}>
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
        <h2 id={titleId} title={title}>{title}</h2>
        {/* One word for each control on every surface: the head's button closes, the footer's cancels. */}
        <IconButton data-action={footer ? undefined : cancel.id} disabled={cancel.disabled} icon="close" label={t("common.close")} onClick={close} />
      </div>
      <div className="c-dialog-body">{children}</div>
      {footer && (
        <div className={part.foot}>
          {start && <span className="c-dialog-start">{start}</span>}
          <span data-cancel="" className="c-dialog-cancel"><ActionButton action={{ ...cancel, label: t("common.cancel") }} /></span>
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
