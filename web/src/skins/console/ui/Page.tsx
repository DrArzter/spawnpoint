import type { ReactNode } from "react";

/**
 * Every console page (R14): its `PageHeader` as the first child, then a column
 * of blocks parted by the section step. The page fills the screen under the top bar. Exactly one
 * block is wrapped in `Grow` and takes the height that is left; a tab panel
 * carries the column on, and its tab holds the `Grow`. Layers (dialogs, side
 * panels) go outside the page.
 */
export function Page({ label, children }: Readonly<{ /** Names a page that has no header (the front door's example). */ label?: string; children: ReactNode }>) {
  return (
    <div aria-label={label} className="c-page" data-layout="page" role={label ? "group" : undefined /* NOSONAR a named group of the page's parts; no native element means that */}>
      {children}
    </div>
  );
}

/**
 * The one block of a page or tab that takes the free height; its card bodies
 * scroll inside, and a phone lets it grow with its content. `still` declares
 * that nothing on the page can grow: the block, its last, is as tall as its
 * content and the page ends under it; no card stretches past its facts.
 * `whole` declares content that is never cut or scrolled in its card (a set of
 * choices): the block takes the free height and is never shorter than its
 * content; on a short screen the page scrolls.
 */
export function Grow({ still = false, whole = false, children }: Readonly<{ still?: boolean; whole?: boolean; children: ReactNode }>) {
  return <div className="c-grow" data-layout="grow" data-still={still || undefined} data-whole={whole || undefined}>{children}</div>;
}
