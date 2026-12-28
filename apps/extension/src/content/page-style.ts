const STYLE_ID = 'lt-page-style';

/** Hand-written page stylesheet for Translation nodes (architecture.md §5.3); no Tailwind here. */
const CSS = `
[data-lt-hidden] { display: none !important; }
lt-translation { display: inline; }
lt-translation[data-lt-break]:not([data-lt-only])::before { content: "\\A"; white-space: pre; }
lt-translation[data-lt-block] { display: block; margin-top: 0.3em; }
lt-translation[data-lt-only] { display: contents; }
lt-translation[data-lt-unfit]:not([data-lt-only]) { display: none; }
lt-translation:not([data-lt-only]) [data-lt-media] { display: none !important; }
lt-translation[data-lt-nowrap] { white-space: nowrap; }
lt-translation[data-lt-style="muted"]:not([data-lt-only]) { opacity: 0.78; }
lt-translation[data-lt-style="underline"]:not([data-lt-only]) { text-decoration: underline dashed; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); text-underline-offset: 0.25em; }
lt-translation[data-lt-style="highlight"]:not([data-lt-only]) { background: color-mix(in srgb, #facc15 22%, transparent); border-radius: 2px; }
lt-translation[data-lt-style="blur"]:not([data-lt-only]) { filter: blur(4px); transition: filter 0.15s; }
lt-translation[data-lt-style="blur"]:not([data-lt-only]):hover { filter: none; }
lt-translation[data-lt-state="loading"]::after {
  content: ""; display: inline-block; width: 0.8em; height: 0.8em; vertical-align: -0.1em;
  border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%;
  opacity: 0.45; animation: lt-spin 0.8s linear infinite;
}
lt-translation[data-lt-state="streaming"] { opacity: 0.6; }
lt-translation [data-lt-retry] {
  all: unset; cursor: pointer; font-size: 0.85em; color: #dc2626; text-decoration: underline;
}
@keyframes lt-spin { to { transform: rotate(360deg); } }
`;

export function injectPageStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  (document.head ?? document.documentElement).append(style);
}

export function removePageStyle() {
  document.getElementById(STYLE_ID)?.remove();
}
