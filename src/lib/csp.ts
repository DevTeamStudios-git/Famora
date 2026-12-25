/** " https://host", or nothing for an address that is not set or not one. */
function originOf(address: string) {
  try { return ` ${new URL(address).origin}`; } catch { return ""; }
}

/**
 * The content security policy of every page.
 *
 * Enforced: only Famora's own scripts run (each page gets a fresh nonce), no
 * inline handlers, no plugins, no changed base address, no foreign frames
 * around Famora. Report-only, seen in the browser's console: where pictures,
 * media, frames and connections may lead. It stays report-only until it has
 * been watched against the live storage and realtime servers.
 */
export function contentPolicies(nonce: string, { supabase, tempo, development }: { supabase: string; tempo: string; development: boolean }) {
  const storage = originOf(supabase);
  const live = storage.replace(" http", " ws");
  const enforced = [
    // pdf.js decodes some pictures with WebAssembly; React's development build uses eval.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${development ? " 'unsafe-eval'" : ""}`,
    "script-src-attr 'none'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ];
  const watched = [
    "default-src 'self'",
    ...enforced.slice(0, 3),
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https:",
    `media-src 'self' data: blob: https:${storage}`,
    `connect-src 'self' data: blob:${storage}${live}`,
    `frame-src 'self' blob: https://www.youtube-nocookie.com https://player.vimeo.com${storage}${originOf(tempo)}`,
  ];
  return { enforced: enforced.join("; "), reportOnly: watched.join("; ") };
}
