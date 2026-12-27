/* js/utils/sanitize.js - Untrusted String Escaping Helpers */

/**
 * Escape text for safe insertion as HTML text content (innerHTML between tags).
 * Neutralizes tag/entity breakout (e.g. <script>, </textarea>) from character
 * cards, chat messages, or any other user/import-supplied string.
 */
/**
 * True when `baseUrl` points at the Inferway API endpoint, tolerating the
 * ways a user might have typed it: a trailing slash, an uppercase host, or
 * surrounding whitespace. Used to recognize an Inferway proxy regardless of
 * how it was created, so the default-promotion in db.js and the
 * ProxyStore.getDefault() fallback do not miss a proxy that was saved with
 * `https://api.inferway.ai/v1/` instead of the canonical form.
 */
export function isInferwayEndpoint(baseUrl) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) return false;
  const normalized = baseUrl.trim().replace(/\/+$/, '').toLowerCase();
  return normalized === 'https://api.inferway.ai/v1';
}

/**
 * Rewrites a GitHub `/blob/` page URL into the raw file URL.
 * `https://github.com/<owner>/<repo>/blob/<branch>/<path>` serves an HTML
 * preview page, not the file, so an <img> pointing at it fails to load and
 * falls back to the dicebear placeholder. The raw form
 * `https://raw.githubusercontent.com/<owner>/<repo>/<branch>/<path>` serves
 * the file itself (e.g. `image/jpeg`). Non-GitHub URLs, non-blob GitHub URLs,
 * `data:` URLs, and empty/non-string input pass through unchanged.
 */
export function normalizeAvatarUrl(str) {
  if (typeof str !== 'string' || !str.trim()) return str;
  const m = str.trim().match(
    /^(https?:\/\/)([^/]+)\/(.+?)\/(?:blob|raw)\/([^/]+)\/(.+)$/i
  );
  if (!m) return str;
  const host = m[2].toLowerCase();
  const repoPath = m[3];
  if (!repoPath.includes('/') || host !== 'github.com') return str;
  return `https://${host === 'github.com' ? 'raw.githubusercontent.com' : host}/${repoPath}/${m[4]}/${m[5]}`;
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Escape text for safe insertion inside a double-quoted HTML attribute
 * (e.g. value="...", src="...", title="...").
 */
export function escapeAttr(str) {
  return escapeHtml(str)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Reverses escapeHtml(). Needed specifically for syntax-highlighting fenced
 * code blocks (js/utils/syntaxHighlight.js): chatView.js's markdown pipeline
 * escapeHtml()'s the WHOLE message before handing it to marked.parse() (the
 * load-bearing XSS guard for chat content), so by the time marked's code
 * renderer sees a fenced block's text it's already HTML-entity-escaped -
 * the highlighter needs the original characters back to tokenize
 * tags/strings/keywords correctly, then re-escapes as it builds spans.
 */
export function unescapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
