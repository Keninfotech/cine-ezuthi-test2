import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Cine Ezhuthu — native tablet app (iPad + Apple Pencil, Android tablets + S Pen / active stylus).
 *
 * Build: `npm run cap:sync` (web build in tablet mode → copied into ios/ and android/), then
 * `npm run cap:ios` / `npm run cap:android` to open Xcode / Android Studio. See TABLET.md.
 *
 * Handwriting is recognised on the device by Google ML Kit Digital Ink through the app's own
 * "MLKitDigitalInk" plugin (android/app/src/main/java/com/cineezhuthu/app, ios/App/App).
 */
const config: CapacitorConfig = {
  appId: 'com.cineezhuthu.app',
  appName: 'Cine Ezhuthu',
  webDir: 'dist',
  backgroundColor: '#14151D',
  ios: {
    // edge-to-edge: the web layout pads itself with env(safe-area-inset-*)
    contentInset: 'never',
    // iPad gets the full desktop-class layout, not a phone layout
    preferredContentMode: 'desktop',
    scrollEnabled: true,
    allowsLinkPreview: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: false,
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    MLKitDigitalInk: {
      languages: ['ml', 'ta', 'te', 'kn', 'hi', 'or', 'en-US'],
    },
  },
};

export default config;
