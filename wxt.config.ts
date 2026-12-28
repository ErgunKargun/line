import { resolve } from 'node:path';
import { defineConfig } from 'wxt';
import { PROVIDER_IDS, PROVIDERS } from './src/core/online-providers';
import { SERVER } from './src/core/server';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifestVersion: 3,
  imports: false,
  vite: () => ({ build: { target: 'chrome138', sourcemap: false } }),
  hooks: {
    // The licenses travel with every copy of the extension.
    'build:publicAssets': (_, files) => {
      files.push({ absoluteSrc: resolve('LICENSE'), relativeDest: 'LICENSE.txt' });
      files.push({ absoluteSrc: resolve('src/ui/font/LICENSE.txt'), relativeDest: 'font/LICENSE.txt' });
    },
  },
  zip: { artifactTemplate: 'satir-{{version}}-{{browser}}.zip' },
  manifest: {
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'tr',
    minimum_chrome_version: '138',
    permissions: ['activeTab', 'scripting', 'storage', 'sidePanel', 'contextMenus'],
    // Asked for when the user signs in.
    optional_permissions: ['identity'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: { default_title: '__MSG_actionTitle__' },
    // connect-src pins secret-bearing requests to these origins.
    content_security_policy: {
      extension_pages:
        `script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'self' ${PROVIDER_IDS.map((id) => PROVIDERS[id].origin).join(' ')} ${SERVER}`,
    },
    commands: {
      _execute_action: { suggested_key: { default: 'Alt+Shift+S' } },
      'add-selection': {
        suggested_key: { default: 'Alt+Shift+K' },
        description: '__MSG_commandAddSelection__',
      },
      'next-mark': {
        suggested_key: { default: 'Alt+Shift+N' },
        description: '__MSG_commandNextMark__',
      },
    },
  },
});
