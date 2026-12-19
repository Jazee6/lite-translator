/**
 * Fails when a t('key') literal or __MSG_key__ has no entry in every locale,
 * when a locale has keys the others lack, or when a key is defined but never used.
 * t() silently falls back to the key at runtime.
 */
import { Glob } from 'bun';

const root = new URL('..', import.meta.url).pathname;
const used = new Set<string>();
for (const pattern of ['entrypoints/**/*.{ts,tsx,html}', 'src/**/*.{ts,tsx}', 'wxt.config.ts']) {
  for await (const path of new Glob(pattern).scan(root)) {
    const src = await Bun.file(root + path).text();
    for (const m of src.matchAll(/\bt\(\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) used.add(m[1]);
  }
}

const locales = ['en', 'zh_CN'];
const keys = new Map<string, Set<string>>();
for (const l of locales) {
  const json = (await Bun.file(`${root}public/_locales/${l}/messages.json`).json()) as Record<
    string,
    unknown
  >;
  keys.set(l, new Set(Object.keys(json)));
}

const problems: string[] = [];
for (const [l, set] of keys) {
  for (const k of used) if (!set.has(k)) problems.push(`${l}: missing "${k}"`);
  for (const [other, otherSet] of keys)
    if (other !== l)
      for (const k of set)
        if (!otherSet.has(k)) problems.push(`${other}: missing "${k}" (present in ${l})`);
}
// Dynamic keys (t(variable)) cannot be checked; keep them in this allow-list.
const dynamic = ['engineMicrosoftFree', 'engineGoogleFree', 'alwaysSites', 'neverSites'];
for (const k of dynamic)
  for (const [l, set] of keys) if (!set.has(k)) problems.push(`${l}: missing "${k}"`);
for (const k of keys.get('en')!)
  if (!used.has(k) && !dynamic.includes(k)) problems.push(`en: unused "${k}"`);

if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
console.log(`i18n ok: ${used.size} keys used, ${keys.get('en')!.size} defined`);
