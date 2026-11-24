/**
 * Where the app is running: the installed tablet app (Capacitor, iOS / Android) or a browser.
 *
 * The tablet build (`npm run build:tablet`, VITE_TABLET=1) is pen-first: speech-to-text
 * dictation and text-to-speech read-aloud are left out, and handwriting is recognised fully
 * offline by Google ML Kit Digital Ink on the device.
 */
import { Capacitor } from '@capacitor/core';

/** True inside the installed iOS / Android app. */
export const isNativeApp = (): boolean => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

export const nativePlatform = (): 'ios' | 'android' | 'web' => {
  try {
    return Capacitor.getPlatform() as 'ios' | 'android' | 'web';
  } catch {
    return 'web';
  }
};

/** Built with `npm run build:tablet` (constant at build time, so speech UI is dropped from the bundle). */
export const TABLET_BUILD = import.meta.env.VITE_TABLET === '1';

/** Dictation and read-aloud exist only in the browser build. */
export const speechEnabled = (): boolean => !TABLET_BUILD && !isNativeApp();
