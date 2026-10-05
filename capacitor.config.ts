import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Store identity: the iOS Bundle ID and Android applicationId. It can never change after
  // the first store release, so confirm it before uploading (see STORE_RELEASE_GUIDE.md).
  appId: 'com.luiszarazua.openskies',
  appName: 'Open Skies',
  webDir: 'dist/public',
  backgroundColor: '#02070d',
  ios: { contentInset: 'never' },
  android: {
    // Game assets are bundled; no mixed or cleartext content is needed.
    allowMixedContent: false,
  },
  // No server.url: production must load the bundled game, not the WebDev website.
};

export default config;
