import type { PresetSource } from "../../../contract/control-plane";
import { t } from "../i18n";
import { commitUrl, repositoryName, shortCommit } from "../lib/format";

/**
 * Where a preset came from, as a skin shows it (ADR-0116): a GitHub preset is
 * its repository at a commit, with a link to the commit; a console preset is
 * the console at its digest, without a link.
 */
export type SourceView = Readonly<{ kind: PresetSource["kind"]; name: string; short: string; href: string | null; title: string }>;

export function sourceView(source: PresetSource): SourceView {
  if (source.kind === "panel") {
    const name = t("preset.consoleSource");
    return { kind: source.kind, name, short: shortCommit(source.revision), href: null, title: `${name} ${source.revision}` };
  }
  return {
    kind: source.kind,
    name: repositoryName(source.repository),
    short: shortCommit(source.commit),
    href: commitUrl(source.repository, source.commit),
    title: `${source.repository}@${source.commit}`,
  };
}
