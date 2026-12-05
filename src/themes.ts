export interface ThemeDefinition {
  id: string;
  name: string;
  description: string;
  badge?: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
  bgApp: string;
  bgSurface: string;
  bgCard: string;
  bgCardHover: string;
  bgCardSelected: string;
  bgSidebar: string;
  bgHeader: string;
  bgInput: string;
  border: string;
  borderHover: string;
  borderHighlight: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  tagColor: string;
}

export const DARK_THEME: ThemeDefinition = {
  id: 'dark',
  name: 'Dark',
  description: 'Neutral carbon dark surfaces with crisp white highlights',
  badge: 'Default',
  accent: '#f4f4f5',
  accentHover: '#ffffff',
  accentSoft: 'rgba(244, 244, 245, 0.12)',
  bgApp: '#0b0b0d',
  bgSurface: '#121215',
  bgCard: '#161619',
  bgCardHover: '#1c1c20',
  bgCardSelected: '#222227',
  bgSidebar: '#0b0b0d',
  bgHeader: '#0b0b0d',
  bgInput: '#18181c',
  border: 'rgba(255, 255, 255, 0.08)',
  borderHover: 'rgba(255, 255, 255, 0.16)',
  borderHighlight: '#f4f4f5',
  textPrimary: '#f4f4f5',
  textSecondary: '#a1a1aa',
  textMuted: '#71717a',
  tagColor: '#f4f4f5',
};

export const THEMES: ThemeDefinition[] = [DARK_THEME];

export const DEFAULT_THEME = DARK_THEME;

export function getTheme(_idOrName?: string, customAccent?: string): ThemeDefinition {
  const baseTheme = DARK_THEME;

  if (!customAccent || customAccent === baseTheme.accent) {
    return baseTheme;
  }

  return {
    ...baseTheme,
    accent: customAccent,
    accentHover: customAccent,
    accentSoft: `${customAccent}22`,
    borderHighlight: customAccent,
    tagColor: customAccent,
  };
}

export function getContrastColor(hex?: string): '#0b0b0d' | '#ffffff' {
  if (!hex || !hex.startsWith('#')) return '#0b0b0d';
  let clean = hex.slice(1).trim();
  if (clean.length === 3) {
    clean = clean
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (clean.length !== 6) return '#0b0b0d';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '#0b0b0d';
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance > 150 ? '#0b0b0d' : '#ffffff';
}

export function applyThemeToDom(theme: ThemeDefinition = DARK_THEME): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  root.style.setProperty('--accent-color', theme.accent);
  root.style.setProperty('--accent-hover', theme.accentHover);
  root.style.setProperty('--accent-soft', theme.accentSoft);
  root.style.setProperty('--accent-contrast', getContrastColor(theme.accent));

  root.style.setProperty('--theme-bg-app', theme.bgApp);
  root.style.setProperty('--theme-bg-surface', theme.bgSurface);
  root.style.setProperty('--theme-bg-card', theme.bgCard);
  root.style.setProperty('--theme-bg-card-hover', theme.bgCardHover);
  root.style.setProperty('--theme-bg-card-selected', theme.bgCardSelected);
  root.style.setProperty('--theme-bg-sidebar', theme.bgSidebar);
  root.style.setProperty('--theme-bg-header', theme.bgHeader);
  root.style.setProperty('--theme-bg-input', theme.bgInput);

  root.style.setProperty('--theme-border', theme.border);
  root.style.setProperty('--theme-border-hover', theme.borderHover);
  root.style.setProperty('--theme-border-highlight', theme.borderHighlight);

  root.style.setProperty('--theme-text-primary', theme.textPrimary);
  root.style.setProperty('--theme-text-secondary', theme.textSecondary);
  root.style.setProperty('--theme-text-muted', theme.textMuted);

  root.setAttribute('data-theme', theme.id);
  root.classList.add('dark-mode');
  root.classList.remove('light-mode');
}
