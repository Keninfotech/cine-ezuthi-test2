import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor configuration for Cine Ezhuthu iOS / iPadOS native packaging.
 * Provides on-device offline handwriting recognition via Google ML Kit Digital Ink plugin.
 */
const config: CapacitorConfig = {
  appId: 'com.cineezhuthu.app',
  appName: 'Cine Ezhuthu',
  webDir: 'dist',
  ios: {
    contentInset: 'always',
    preferredContentMode: 'mobile',
    scheme: 'Cine Ezhuthu',
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    // Native ML Kit Digital Ink Recognition for on-device Malayalam, Tamil, Telugu, Kannada, English handwriting
    MLKitDigitalInk: {
      languages: ['ml', 'ta', 'te', 'kn', 'en'],
    },
  },
};

export default config;

