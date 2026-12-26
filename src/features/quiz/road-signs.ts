export type RoadSignId =
  | 'stop'
  | 'yield'
  | 'double-yellow'
  | 'roundabout'
  | 'hydroplane'
  | 'safe-gap'
  | 'speed-limit'
  | 'high-beam'
  | 'emergency'
  | 'warning-curve';

/**
 * Crisp authentic international / RTO vector SVG road signs rendered directly
 * inside the Question Card so Road Rules & Signs works as a real visual trainer.
 */
const SIGN_SVGS: Record<RoadSignId, { label: string; svg: string }> = {
  stop: {
    label: 'Octagonal red STOP sign',
    svg: `<svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="Octagonal STOP sign">
      <polygon points="20,4 44,4 60,20 60,44 44,60 20,60 4,44 4,20" fill="#dc2626" stroke="#ffffff" stroke-width="3"/>
      <polygon points="21.5,8 42.5,8 56,21.5 56,42.5 42.5,56 21.5,56 8,42.5 8,21.5" fill="none" stroke="#ffffff" stroke-width="1.5"/>
      <text x="32" y="38" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-weight="900" font-size="14" letter-spacing="0.8">STOP</text>
    </svg>`,
  },
  yield: {
    label: 'Inverted red-bordered Give Way triangle sign',
    svg: `<svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="Inverted Give Way triangle sign">
      <polygon points="6,10 58,10 32,56" fill="#ffffff" stroke="#dc2626" stroke-width="6" stroke-linejoin="round"/>
      <text x="32" y="27" text-anchor="middle" fill="#111827" font-family="system-ui,sans-serif" font-weight="800" font-size="8.5">YIELD</text>
    </svg>`,
  },
  'double-yellow': {
    label: 'Roadway with double solid yellow center lines',
    svg: `<svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="Double solid yellow center lines">
      <rect x="6" y="6" width="52" height="52" rx="10" fill="#1f2937" stroke="#475569" stroke-width="2"/>
      <line x1="28.5" y1="10" x2="28.5" y2="54" stroke="#facc15" stroke-width="3.5"/>
      <line x1="35.5" y1="10" x2="35.5" y2="54" stroke="#facc15" stroke-width="3.5"/>
      <path d="M16 40 V24 m-4 5 4-5 4 5" stroke="#e2e8f0" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M48 24 V40 m-4-5 4 5 4-5" stroke="#e2e8f0" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  roundabout: {
    label: 'Circular roundabout traffic sign',
    svg: `<svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="Roundabout sign">
      <circle cx="32" cy="32" r="27" fill="#2563eb" stroke="#ffffff" stroke-width="3"/>
      <path d="M22 26 A12 12 0 0 1 38 20" stroke="#ffffff" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <polygon points="39,15 44,22 35,23" fill="#ffffff"/>
      <path d="M44 34 A12 12 0 0 1 30 44" stroke="#ffffff" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <polygon points="27,49 24,41 33,42" fill="#ffffff"/>
      <path d="M20 38 A12 12 0 0 1 20 28" stroke="#ffffff" stroke-width="3.5" fill="none" stroke-linecap="round"/>
    </svg>`,
  },
  hydroplane: {
    label: 'Slippery wet road warning triangle',
    svg: `<svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="Slippery road warning sign">
      <polygon points="32,7 58,54 6,54" fill="#fef08a" stroke="#dc2626" stroke-width="5" stroke-linejoin="round"/>
      <rect x="24" y="25" width="16" height="8" rx="3" fill="#111827"/>
      <path d="M23 40 q3 4 0 8 M41 40 q-3 4 0 8" stroke="#111827" stroke-width="2.6" fill="none" stroke-linecap="round"/>
    </svg>`,
  },
  'safe-gap': {
    label: 'Safe following distance spacing diagram',
    svg: `<svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="Following distance sign">
      <rect x="6" y="6" width="52" height="52" rx="10" fill="#0f172a" stroke="#38bdf8" stroke-width="2.5"/>
      <rect x="12" y="27" width="14" height="10" rx="3" fill="#e2e8f0"/>
      <rect x="38" y="27" width="14" height="10" rx="3" fill="#38bdf8"/>
      <line x1="27" y1="32" x2="37" y2="32" stroke="#facc15" stroke-width="2.5" stroke-dasharray="3 2"/>
      <text x="32" y="50" text-anchor="middle" fill="#facc15" font-family="monospace" font-weight="700" font-size="10">GAP</text>
    </svg>`,
  },
  'speed-limit': {
    label: 'Circular red-bordered speed limit sign showing 60',
    svg: `<svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="Speed limit 60 sign">
      <circle cx="32" cy="32" r="26" fill="#ffffff" stroke="#dc2626" stroke-width="6"/>
      <text x="32" y="40" text-anchor="middle" fill="#111827" font-family="system-ui,sans-serif" font-weight="900" font-size="24">60</text>
    </svg>`,
  },
  'high-beam': {
    label: 'Dashboard high-beam headlight indicator',
    svg: `<svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="High beam headlight indicator">
      <rect x="6" y="6" width="52" height="52" rx="10" fill="#0f172a" stroke="#3b82f6" stroke-width="2.5"/>
      <path d="M34 21 C45 21 50 26 50 32 C50 38 45 43 34 43 Z" fill="none" stroke="#60a5fa" stroke-width="3"/>
      <line x1="15" y1="24" x2="29" y2="24" stroke="#60a5fa" stroke-width="3" stroke-linecap="round"/>
      <line x1="15" y1="32" x2="29" y2="32" stroke="#60a5fa" stroke-width="3" stroke-linecap="round"/>
      <line x1="15" y1="40" x2="29" y2="40" stroke="#60a5fa" stroke-width="3" stroke-linecap="round"/>
    </svg>`,
  },
  emergency: {
    label: 'Emergency vehicle priority cross sign',
    svg: `<svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="Emergency vehicle priority sign">
      <rect x="6" y="6" width="52" height="52" rx="10" fill="#ffffff" stroke="#dc2626" stroke-width="4"/>
      <rect x="27" y="16" width="10" height="32" rx="2" fill="#dc2626"/>
      <rect x="16" y="27" width="32" height="10" rx="2" fill="#dc2626"/>
    </svg>`,
  },
  'warning-curve': {
    label: 'Yellow diamond sharp curve hazard sign',
    svg: `<svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="Warning sharp curve sign">
      <polygon points="32,5 59,32 32,59 5,32" fill="#facc15" stroke="#111827" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M26 44 V32 Q26 24 34 24 H39" stroke="#111827" stroke-width="4" fill="none" stroke-linecap="round"/>
      <polygon points="38,18 46,24 38,30" fill="#111827"/>
    </svg>`,
  },
};

export function getRoadSignSvg(signId?: RoadSignId): string | null {
  if (!signId) return null;
  return SIGN_SVGS[signId]?.svg ?? null;
}
