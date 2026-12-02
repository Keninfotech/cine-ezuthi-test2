/**
 * Dev-only remote log: when a tablet opens the Vite dev server over Wi-Fi, events are batched and
 * posted to /__devlog (written to ipad-debug.log on the laptop). A no-op in production builds.
 */
const queue: unknown[] = [];
let timer: number | undefined;

function flush() {
  timer = undefined;
  if (!queue.length) return;
  const batch = queue.splice(0, queue.length);
  fetch('/__devlog', { method: 'POST', body: JSON.stringify(batch), keepalive: true }).catch(() => {});
}

const SENSITIVE_EVENTS = new Set(['recognize-ink', 'recognized', 'inserted']);

export function devlog(event: string, data?: Record<string, unknown>) {
  if (!import.meta.env.DEV) return;
  // Never log raw handwriting ink or screenplay text unless explicitly opted in for local debugging
  if (SENSITIVE_EVENTS.has(event)) {
    try {
      if (localStorage.getItem('cine_devlog_sensitive') !== '1') return;
    } catch {
      return;
    }
  }
  queue.push({ t: new Date().toISOString().slice(11, 23), event, ...data });
  if (timer === undefined) timer = window.setTimeout(flush, 400);
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  devlog('page-open', {
    ua: navigator.userAgent,
    platform: navigator.platform,
    touchPoints: navigator.maxTouchPoints,
    screen: `${screen.width}x${screen.height}@${devicePixelRatio}`,
    viewport: `${innerWidth}x${innerHeight}`,
    standalone: (navigator as Navigator & { standalone?: boolean }).standalone ?? false,
  });
  window.addEventListener('error', (e) => devlog('js-error', { msg: e.message, src: e.filename, line: e.lineno }));
  window.addEventListener('unhandledrejection', (e) => devlog('promise-error', { msg: String(e.reason?.message ?? e.reason) }));
  // every pen / touch interaction anywhere on the page, captured before the app sees it
  let moves = 0;
  const opts = { capture: true, passive: true } as const;
  window.addEventListener('pointerdown', (e) => {
    moves = 0;
    devlog('pointerdown', {
      type: e.pointerType, id: e.pointerId, x: Math.round(e.clientX), y: Math.round(e.clientY),
      pressure: e.pressure, tiltX: e.tiltX, target: (e.target as Element)?.className?.toString().slice(0, 60),
    });
  }, opts);
  window.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType !== 'mouse') moves++; }, opts);
  window.addEventListener('pointerup', (e) => devlog('pointerup', { type: e.pointerType, id: e.pointerId, moves }), opts);
  window.addEventListener('pointercancel', (e) => devlog('POINTERCANCEL', { type: e.pointerType, id: e.pointerId, moves }), opts);
  window.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0] as Touch & { touchType?: string };
    devlog('touchstart', { touchType: t?.touchType, n: e.touches.length });
  }, opts);
}
