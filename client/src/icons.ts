/** Pictogrammes de l'interface, dessinés en SVG : nets à toutes les tailles, identiques sur tous les téléphones. */
const svg = (body: string, extra = '') =>
  `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${body}</svg>`;

export const ICON = {
  dash: svg('<path d="M4 6l6 6-6 6M12 6l6 6-6 6"/>'),
  emp: svg('<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4M5.3 5.3l2.6 2.6M16.1 16.1l2.6 2.6M18.7 5.3l-2.6 2.6M7.9 16.1l-2.6 2.6"/>'),
  drone: svg('<circle cx="5.5" cy="6" r="3"/><circle cx="18.5" cy="6" r="3"/><path d="M8 8l2.5 3M16 8l-2.5 3"/><rect x="8" y="11" width="8" height="6" rx="2" fill="currentColor" stroke="none"/><path d="M12 17v4M9.5 21h5"/>'),
  ai: svg('<rect x="5" y="7" width="14" height="12" rx="3"/><path d="M12 3v4M2.5 12v3M21.5 12v3"/><circle cx="9.3" cy="12.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="14.7" cy="12.5" r="1.4" fill="currentColor" stroke="none"/><path d="M9.5 16h5"/>'),
  hero: svg('<path d="M12 20V9M7 13.5L12 8.5l5 5M7 8l5-5 5 5"/>'),
  zoomIn: svg('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M10.5 7.8v5.4M7.8 10.5h5.4"/>'),
  zoomOut: svg('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M7.8 10.5h5.4"/>'),
  menu: svg('<path d="M4 6.5h16M4 12h16M4 17.5h16"/>'),
  pause: svg('<path d="M8 5v14M16 5v14" stroke-width="4"/>'),
  play: svg('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'),
  full: svg('<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>'),
  base: svg('<path d="M4 19v-5a8 8 0 0116 0v5zM2 19.5h20M12 6V3"/>'),
  star: svg('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/>'),
  duo: svg('<circle cx="8.5" cy="8" r="3.5"/><path d="M2.5 20c0-4 2.5-6.5 6-6.5s6 2.5 6 6.5"/><path d="M15.5 4.900a3.5 3.5 0 010 6.200M17.5 14c2.5.8 4 3 4 6"/>'),
  gem: svg('<path d="M7 4h10l4 5.5L12 20.5 3 9.5zM3 9.5h18M9 9.5l3 11 3-11"/>'),
  gear: svg('<circle cx="12" cy="12" r="3.200"/><path d="M12 2.800v3M12 18.200v3M2.800 12h3M18.200 12h3M5.5 5.5l2.100 2.100M16.400 16.400l2.100 2.100M18.5 5.5l-2.100 2.100M7.600 16.400l-2.100 2.100"/>'),
  dice: svg('<path d="M20 11a8 8 0 10-2.300 6.200M20 4.5V11h-6.5"/>'),
  back: svg('<path d="M14.5 5l-7 7 7 7"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  tree: svg('<circle cx="12" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M12 7.5v4M6 16.5v-2.5h12v2.5M12 11.5V14"/>'),
  aim: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5"/>'),
  up: svg('<path d="M12 20V5M5.5 11.5L12 5l6.5 6.5"/>'),
  wrench: svg('<path d="M14.5 6.5a4.5 4.5 0 015.5 5.800l-2.800-2.800-2.400 2.400 2.800 2.800a4.5 4.5 0 01-5.800-5.5L4.5 16.5a2.100 2.100 0 003 3z"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>'),
};
export type IconId = keyof typeof ICON;
