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
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>'),
};
export type IconId = keyof typeof ICON;
