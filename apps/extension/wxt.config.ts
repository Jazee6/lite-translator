import tailwindcss from '@tailwindcss/vite';
import remToPx from 'postcss-rem-to-responsive-pixel';
import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    minimum_chrome_version: '138',
    permissions: ['storage', 'unlimitedStorage', 'offscreen', 'sidePanel', 'contextMenus'],
    host_permissions: ['<all_urls>'],
    action: { default_title: '__MSG_extName__' },
    commands: {
      'toggle-page': {
        suggested_key: { default: 'Alt+A' },
        description: '__MSG_commandTogglePage__',
      },
      _execute_action: {
        suggested_key: { default: 'Alt+S' },
      },
    },
  },
  zip: { artifactTemplate: 'lite-translator-{{version}}-{{browser}}.zip' },
  vite: () => ({
    plugins: [tailwindcss()],
    css: {
      postcss: {
        // rem follows the host page's root font size inside shadow roots; emit px instead.
        plugins: [remToPx({ rootValue: 16, propList: ['*'], transformUnit: 'px' })],
      },
    },
  }),
});
