export type CandidateTeamTheme = {
  hex: string;
  rgb: string;
  inkText: string;
  softBg: string;
  softBorder: string;
};

const TEAM_THEMES: { needles: string[]; theme: CandidateTeamTheme }[] = [
  {
    needles: ['cosmix', 'unit a'],
    theme: {
      hex: '#6D28D9',
      rgb: '109, 40, 217',
      inkText: '#5B21B6',
      softBg: 'rgba(109, 40, 217, 0.10)',
      softBorder: 'rgba(109, 40, 217, 0.28)',
    },
  },
  {
    needles: ['cognix', 'unit b'],
    theme: {
      hex: '#E11D48',
      rgb: '225, 29, 72',
      inkText: '#BE123C',
      softBg: 'rgba(225, 29, 72, 0.10)',
      softBorder: 'rgba(225, 29, 72, 0.28)',
    },
  },
  {
    needles: ['clarix', 'unit c'],
    theme: {
      hex: '#2563EB',
      rgb: '37, 99, 235',
      inkText: '#1D4ED8',
      softBg: 'rgba(37, 99, 235, 0.10)',
      softBorder: 'rgba(37, 99, 235, 0.28)',
    },
  },
  {
    needles: ['glifix', 'unit d'],
    theme: {
      hex: '#10B981',
      rgb: '16, 185, 129',
      inkText: '#047857',
      softBg: 'rgba(16, 185, 129, 0.11)',
      softBorder: 'rgba(16, 185, 129, 0.30)',
    },
  },
  {
    needles: ['zenix', 'unit e'],
    theme: {
      hex: '#F59E0B',
      rgb: '245, 158, 11',
      inkText: '#B45309',
      softBg: 'rgba(245, 158, 11, 0.12)',
      softBorder: 'rgba(245, 158, 11, 0.34)',
    },
  },
];

export function resolveCandidateTeamTheme(organisationName?: string | null): CandidateTeamTheme | null {
  const raw = String(organisationName ?? '').trim();
  if (!raw) return null;

  const lower = raw.toLowerCase();
  const normalized = lower.replace(/[^a-z0-9]/g, '');

  for (const entry of TEAM_THEMES) {
    if (entry.needles.some((needle) => lower.includes(needle) || normalized.includes(needle.replace(/\s+/g, '')))) {
      return entry.theme;
    }
  }

  // Deterministic fallback into the 5-color festival palette for Campus / custom units
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (Math.imul(hash, 31) + normalized.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % TEAM_THEMES.length;
  return TEAM_THEMES[index].theme;
}
