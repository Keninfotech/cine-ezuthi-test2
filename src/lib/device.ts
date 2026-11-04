/**
 * Device detection helpers for Cine Ezhuthu.
 * Distinguishes tablet devices (iPad, Android tablets) from desktop computers
 * so full-page Apple Pencil writing is enabled specifically on tablets.
 */

export function isTablet(): boolean {
  if (typeof window === 'undefined') return false;

  // 1. iPad detection: iPadOS 13+ identifies as MacIntel with touch points >= 2
  const isIPad = (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || /iPad/i.test(navigator.userAgent);
  if (isIPad) return true;

  // 2. Android tablet detection: Android without 'Mobile' in user agent
  const isAndroidTablet = /Android/i.test(navigator.userAgent) && !/Mobile/i.test(navigator.userAgent);
  if (isAndroidTablet) return true;

  // 3. Generic tablet dimensions with coarse pointer (touch screen >= 500px min dimension)
  const hasTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0;
  const minDim = Math.min(window.innerWidth, window.innerHeight);
  const maxDim = Math.max(window.innerWidth, window.innerHeight);
  const isTabletDimension = minDim >= 500 && maxDim >= 700;

  return hasTouch && isTabletDimension;
}

