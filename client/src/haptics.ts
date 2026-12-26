/** Vibrations : courtes, réservées aux moments forts. Android seulement ; Safari sur iPhone ne les propose pas aux sites. */
const KEY = 'td:vibration';
export const canVibrate = typeof navigator.vibrate === 'function' && matchMedia('(pointer: coarse)').matches;
let on = true;
try {
  on = localStorage.getItem(KEY) !== 'off';
} catch {
  /* stockage indisponible : vibrations actives */
}
export const vibrationOn = () => on;
export function setVibration(v: boolean) {
  on = v;
  try {
    localStorage.setItem(KEY, v ? 'on' : 'off');
  } catch {
    /* réglage valable pour cette fois seulement */
  }
  if (v) buzz('chain');
}
const PATTERN = { place: [12], chain: [18], evolve: [20, 30, 45], fuse: [25, 25, 60], hurt: [70], boss: [40, 40, 40, 40, 160] };
export function buzz(kind: keyof typeof PATTERN) {
  if (canVibrate && on) navigator.vibrate(PATTERN[kind]);
}
