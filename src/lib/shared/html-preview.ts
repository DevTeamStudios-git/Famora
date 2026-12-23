// Builds the document for an HTML file's "Rendered preview" (web only).
//
// Three layers keep an uploaded page harmless. The iframe's empty `sandbox`
// stops scripts, forms, popups and navigation of the app. The policy below
// stops every load except inline styles and data: images. And whatever a policy
// doesn't cover (links that would leave the preview when clicked, connection
// hints, redirects) is taken out here first.

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";

const REMOVED =
  "script, noscript, link, meta, base, iframe, frame, frameset, object, embed, applet, portal, template, audio, video, source, track, animate, set, animateMotion, animateTransform";
/** Attributes that hold an address. Only #fragments and data: images stay. */
const ADDRESSES = new Set([
  "href", "xlink:href", "src", "srcset", "srcdoc", "data", "action", "formaction", "poster", "background", "ping",
  "manifest", "cite", "longdesc", "usemap", "codebase", "archive", "classid", "profile", "imagesrcset", "lowsrc", "dynsrc",
  "attributionsrc",
]);

export function buildHtmlPreview(source: string): string {
  // Documents from DOMParser are inert: nothing runs or loads while it cleans.
  const page = new DOMParser().parseFromString(source, "text/html");
  for (const element of page.querySelectorAll(REMOVED)) element.remove();
  for (const element of page.querySelectorAll("*"))
    for (const { name, value } of [...element.attributes]) {
      const key = name.toLowerCase();
      const keep =
        !key.startsWith("on") &&
        (!ADDRESSES.has(key) ||
          (key.endsWith("href") && value.trim().startsWith("#")) ||
          (key === "src" && element.localName === "img" && /^data:image\//i.test(value.trim())));
      if (!keep) element.removeAttribute(name);
    }
  // The policy comes first, before anything it has to govern.
  const policy = page.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = POLICY;
  const charset = page.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  page.head.prepend(policy, charset);
  return `<!doctype html>${page.documentElement.outerHTML}`;
}
