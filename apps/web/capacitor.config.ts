import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.otogeranker.or',
  appName: 'OtogeRanker',
  webDir: 'dist',
  server: {
    // Allow cleartext traffic so a local dev server can be used if needed.
    androidScheme: 'https',
  },
};

export default config;
