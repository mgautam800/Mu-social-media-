/**
 * Me&U Original Theme Studio
 * Curated Play-Store-ready palettes + custom user accent color engine.
 */

export type MuThemePresetId = 'emerald' | 'ocean' | 'sunset' | 'royal' | 'rose' | 'graphite' | 'custom';

export interface MuThemePreset {
  id: Exclude<MuThemePresetId, 'custom'>;
  name: string;
  tagline: string;
  accent: string;
  accentStrong: string;
  accentSecondary: string;
  lightCanvas: string;
  darkCanvas: string;
  lightTint: string;
}

export const MU_THEME_PRESETS: MuThemePreset[] = [
  {
    id: 'emerald',
    name: 'Me&U Teal',
    tagline: 'Signature fresh teal & warm coral',
    accent: '#0D9488',
    accentStrong: '#0F766E',
    accentSecondary: '#EA580C',
    lightCanvas: '#F6F9F8',
    darkCanvas: '#0A1010',
    lightTint: '#E6F5F3',
  },
  {
    id: 'ocean',
    name: 'Coastal Blue',
    tagline: 'Crisp sky blue & deep slate',
    accent: '#0284C7',
    accentStrong: '#0369A1',
    accentSecondary: '#0D9488',
    lightCanvas: '#F4F8FC',
    darkCanvas: '#081018',
    lightTint: '#E5F3FC',
  },
  {
    id: 'sunset',
    name: 'Saffron Clay',
    tagline: 'Warm terracotta & sunlit amber',
    accent: '#C2410C',
    accentStrong: '#9A3412',
    accentSecondary: '#B45309',
    lightCanvas: '#FBF7F4',
    darkCanvas: '#140E0B',
    lightTint: '#FCECE4',
  },
  {
    id: 'royal',
    name: 'Ink Indigo',
    tagline: 'Sharp editorial indigo & slate',
    accent: '#4338CA',
    accentStrong: '#3730A3',
    accentSecondary: '#0E7490',
    lightCanvas: '#F5F6FB',
    darkCanvas: '#0B0D18',
    lightTint: '#EAEAFE',
  },
  {
    id: 'rose',
    name: 'Crimson Berry',
    tagline: 'Rich berry rose & soft pearl',
    accent: '#BE123C',
    accentStrong: '#9F1239',
    accentSecondary: '#B45309',
    lightCanvas: '#FBF6F7',
    darkCanvas: '#150B0E',
    lightTint: '#FCE8ED',
  },
  {
    id: 'graphite',
    name: 'Minimal Mono',
    tagline: 'Classic paper & charcoal ink',
    accent: '#18181B',
    accentStrong: '#09090B',
    accentSecondary: '#52525B',
    lightCanvas: '#FAFAFA',
    darkCanvas: '#09090B',
    lightTint: '#ECECEF',
  },
];

const LS_MODE_KEY = 'meandu_mode';
const LS_PRESET_KEY = 'meandu_theme_preset';
const LS_CUSTOM_HEX_KEY = 'meandu_custom_accent';

export function isValidHexColor(hex: string | undefined | null): hex is string {
  return typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex.trim());
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function darkenHex(hex: string, factor = 0.82): string {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function getReadableInk(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#0F172A' : '#FFFFFF';
}

export function loadSavedAppearance(): {
  mode: 'light' | 'dark';
  preset: MuThemePresetId;
  customAccent: string;
} {
  try {
    const rawMode = localStorage.getItem(LS_MODE_KEY);
    const mode: 'light' | 'dark' = rawMode === 'dark' ? 'dark' : 'light';
    const rawPreset = localStorage.getItem(LS_PRESET_KEY) as MuThemePresetId | null;
    const preset: MuThemePresetId =
      rawPreset === 'custom' || MU_THEME_PRESETS.some((p) => p.id === rawPreset)
        ? (rawPreset as MuThemePresetId)
        : 'emerald';
    const rawHex = localStorage.getItem(LS_CUSTOM_HEX_KEY);
    const customAccent = isValidHexColor(rawHex) ? rawHex : '#0D9488';
    return { mode, preset, customAccent };
  } catch {
    return { mode: 'light', preset: 'emerald', customAccent: '#0D9488' };
  }
}

export function applyMuTheme(
  mode: 'light' | 'dark',
  preset: MuThemePresetId,
  customAccent?: string | null
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', mode === 'dark');

  const basePreset =
    preset !== 'custom'
      ? MU_THEME_PRESETS.find((p) => p.id === preset) || MU_THEME_PRESETS[0]
      : MU_THEME_PRESETS[0];

  const accent =
    preset === 'custom' && isValidHexColor(customAccent) ? customAccent.trim() : basePreset.accent;
  const accentStrong =
    preset === 'custom' && isValidHexColor(customAccent) ? darkenHex(accent, 0.8) : basePreset.accentStrong;
  const accentSecondary =
    preset === 'custom' && isValidHexColor(customAccent) ? darkenHex(accent, 0.65) : basePreset.accentSecondary;

  const { r, g, b } = hexToRgb(accent);
  const onAccent = getReadableInk(accent);

  root.dataset.muTheme = preset;
  root.style.setProperty('--mu-accent', accent);
  root.style.setProperty('--mu-accent-strong', accentStrong);
  root.style.setProperty('--mu-accent-secondary', accentSecondary);
  root.style.setProperty('--mu-accent-rgb', `${r}, ${g}, ${b}`);
  root.style.setProperty('--mu-accent-soft', `rgba(${r}, ${g}, ${b}, ${mode === 'dark' ? '0.20' : '0.11'})`);
  root.style.setProperty('--mu-accent-border', `rgba(${r}, ${g}, ${b}, ${mode === 'dark' ? '0.42' : '0.28'})`);
  root.style.setProperty('--mu-accent-ink', onAccent);
  root.style.setProperty('--mu-canvas', mode === 'dark' ? basePreset.darkCanvas : basePreset.lightCanvas);

  try {
    localStorage.setItem(LS_MODE_KEY, mode);
    localStorage.setItem(LS_PRESET_KEY, preset);
    if (isValidHexColor(customAccent)) {
      localStorage.setItem(LS_CUSTOM_HEX_KEY, customAccent.trim());
    }
  } catch {
    // ignore storage errors
  }
}
