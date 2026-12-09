// One small stroke-icon set, drawn on a 24px grid at 1.6px weight so every
// icon in the app shares the same visual rhythm.
import type { ReactNode } from 'react';

const PATHS: Record<string, ReactNode> = {
  home: <><path d="M4 11.2 12 4l8 7.2"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/></>,
  history: <><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/></>,
  dictionary: <><path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v14H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19"/><path d="M9 8.5h6M9 12h4"/></>,
  snippets: <><path d="M8 5H6.5A1.5 1.5 0 0 0 5 6.5v3L3.5 12 5 14.5v3A1.5 1.5 0 0 0 6.5 19H8"/><path d="M16 5h1.5A1.5 1.5 0 0 1 19 6.5v3l1.500 2.5-1.5 2.500v3a1.5 1.5 0 0 1-1.5 1.5H16"/><path d="M10 12h4"/></>,
  meetings: <><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/><path d="M8 14h5M8 17h3"/></>,
  readaloud: <><path d="M4 10v4h3l5 4V6l-5 4z"/><path d="M15.500 9a4 4 0 0 1 0 6"/><path d="M18 6.500a7.500 7.500 0 0 1 0 11"/></>,
  settings: <><path d="M4 7h10M18 7h2M4 12h3M11 12h9M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="18" cy="17" r="2"/></>,
  insights: <><path d="M4 19h16"/><path d="M7 16v-4M12 16V7M17 16v-7"/></>,
  scratchpad: <><path d="M5 19.500V5.500A1.5 1.5 0 0 1 6.5 4h8L19 8.500v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.500z"/><path d="M14 4v5h5"/><path d="M9 13h6M9 16.500h4"/></>,
  transforms: <><path d="M4 8h13l-3-3M20 16H7l3 3"/></>,
  style: <><path d="M5 19h14"/><path d="M8 15 12 5l4 10"/><path d="M9.500 12h5"/></>,
  recordings: <><path d="M5 9v6M9 6v12M13 9v6M17 4v16M21 10v4"/></>,
  diagnostics: <><path d="M3 12h4l2-6 4 12 2-6h6"/></>,
  help: <><circle cx="12" cy="12" r="8"/><path d="M9.800 9.500a2.300 2.300 0 1 1 3.400 2c-.8.500-1.200 1-1.200 2"/><path d="M12 16.500h0"/></>,
  mic: <><rect x="9" y="3.500" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/></>,
  keyboard: <><rect x="3" y="6.500" width="18" height="11" rx="2"/><path d="M7 10h0M10.500 10h0M14 10h0M17.500 10h0M7.500 14h9"/></>,
  shield: <><path d="M12 3.500 5 6v5.500c0 4.200 2.900 7.300 7 9 4.100-1.700 7-4.800 7-9V6z"/><path d="m9 12 2.200 2.200L15.500 10"/></>,
  cpu: <><rect x="7" y="7" width="10" height="10" rx="1.500"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/></>,
  cloud: <><path d="M7.500 18a4.500 4.500 0 0 1-.6-8.960A5.500 5.500 0 0 1 17.600 10 4 4 0 0 1 17 18z"/></>,
  spark: <><path d="M12 4v4M12 16v4M4 12h4M16 12h4"/><path d="m7 7 2 2M15 15l2 2M17 7l-2 2M9 15l-2 2"/></>,
  check: <path d="m5 12.500 4.500 4.500L19 7.500"/>,
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6"/>,
  arrowLeft: <path d="M19 12H5M11 6l-6 6 6 6"/>,
  download: <><path d="M12 4v11M7.500 11 12 15.500 16.500 11"/><path d="M5 19.500h14"/></>,
  upload: <><path d="M12 15.500V4.500M7.500 9 12 4.500 16.500 9"/><path d="M5 19.500h14"/></>,
  folder: <path d="M4 7.500A1.500 1.500 0 0 1 5.500 6h4l2 2.500h7A1.500 1.500 0 0 1 20 10v7.500A1.500 1.500 0 0 1 18.500 19h-13A1.500 1.500 0 0 1 4 17.500z"/>,
  database: <><ellipse cx="12" cy="6.500" rx="7" ry="2.800"/><path d="M5 6.500v5.500c0 1.500 3.100 2.800 7 2.800s7-1.300 7-2.800V6.500"/><path d="M5 12v5.500c0 1.500 3.100 2.800 7 2.800s7-1.300 7-2.800V12"/></>,
  info: <><circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8h0"/></>,
  sliders: <><path d="M6 4v6M6 14v6M12 4v2M12 10v10M18 4v9M18 17v3"/><circle cx="6" cy="12" r="2"/><circle cx="12" cy="8" r="2"/><circle cx="18" cy="15" r="2"/></>,
  refresh: <><path d="M19 12a7 7 0 1 1-2.100-5"/><path d="M19 5v4h-4"/></>,
  play: <path d="M8 5.500v13l10-6.500z"/>,
  stop: <rect x="7" y="7" width="10" height="10" rx="1.500"/>,
  eye: <><path d="M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.500"/></>,
  eyeOff: <><path d="M4 4l16 16"/><path d="M9.500 6.400A8.500 8.500 0 0 1 12 6c5.500 0 9 6 9 6a15 15 0 0 1-3 3.500M6.200 8.300A15 15 0 0 0 3 12s3.500 6 9 6a8.500 8.500 0 0 0 3-.6"/></>,
  external: <><path d="M14 5h5v5M19 5l-8 8"/><path d="M11 6H6.500A1.500 1.500 0 0 0 5 7.500v10A1.500 1.500 0 0 0 6.500 19h10a1.500 1.500 0 0 0 1.500-1.500V13"/></>,
  more: <><circle cx="6" cy="12" r="1.200"/><circle cx="12" cy="12" r="1.200"/><circle cx="18" cy="12" r="1.200"/></>,
  x: <path d="M6 6l12 12M18 6 6 18"/>,
  lock: <><rect x="5.500" y="10.500" width="13" height="9" rx="2"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/></>,
  gift: <><rect x="4" y="9" width="16" height="11" rx="1.500"/><path d="M4 13h16M12 9v11"/><path d="M12 9c-1-3-5-3.500-5-1s3 1 5 1zm0 0c1-3 5-3.500 5-1s-3 1-5 1z"/></>,
  user: <><circle cx="12" cy="8.500" r="3.500"/><path d="M5 19.500c1-3.500 4-5 7-5s6 1.500 7 5"/></>,
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  return <svg className={`icon${className ? ` ${className}` : ''}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{PATHS[name] || PATHS.info}</svg>;
}
