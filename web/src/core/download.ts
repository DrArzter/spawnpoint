/**
 * Opens a presigned link in a new tab. The tab opens during the click, while
 * the browser still counts it as the person's own; waiting for the API first
 * makes a valid download look like an unsolicited pop-up. The link expires
 * and is never kept.
 */
/** Saves text the browser already holds as a file, during the press that asked for it. */
export function saveTextFile(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export async function openDownload<Link extends { url: string }>(request: () => Promise<Link>): Promise<Link> {
  const tab = window.open("about:blank", "_blank");
  if (tab !== null) tab.opener = null;
  try {
    const link = await request();
    if (tab !== null) tab.location.replace(link.url); else window.location.assign(link.url);
    return link;
  } catch (error) {
    tab?.close();
    throw error;
  }
}
