/**
 * Tailwind v4 relies on @property, which is ignored inside shadow roots (tailwindcss#15005).
 * Property registrations are document-wide, so re-declare them once in the page's <head>.
 */
export function hoistPropertyRules(shadow: ShadowRoot) {
  if (document.getElementById('lt-property-rules')) return;
  const css = [...shadow.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  const rules = css.match(/@property\s+--[\w-]+\s*\{[^}]*\}/g);
  if (!rules?.length) return;
  const style = document.createElement('style');
  style.id = 'lt-property-rules';
  style.textContent = rules.join('\n');
  (document.head ?? document.documentElement).append(style);
}
