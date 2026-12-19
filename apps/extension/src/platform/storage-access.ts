/**
 * Restrict the local and sync storage areas to trusted extension contexts so content scripts
 * cannot read API keys (ADR-0002). Verified working on Chromium 161 on 2026-12-18.
 */
export async function lockStorageToTrustedContexts(): Promise<void> {
  await Promise.all([
    browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
    browser.storage.sync.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
  ]);
}
