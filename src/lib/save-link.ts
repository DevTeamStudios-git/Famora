/**
 * Saves the file behind an address that is served as an attachment. It uses a
 * hidden frame: following a link makes Firefox drop the page's live
 * connections, and would leave the app if the address had stopped working.
 */
export function saveLink(url: string) {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.referrerPolicy = "no-referrer";
  frame.src = url;
  document.body.append(frame);
  setTimeout(() => frame.remove(), 60_000);
}
