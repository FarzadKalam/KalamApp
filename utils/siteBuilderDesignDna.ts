import type { CSSProperties } from 'react';
import { DEFAULT_BRANDING, getReadableBrandButtonTextColor, mergeBrandingConfig, type BrandingSettingsPayload } from '../theme/brandTheme';
import type { CardBrand } from './digitalBusinessCard';
import type {
  SiteCardStyle,
  SiteColorMode,
  SiteDensityPreset,
  SiteHeaderStyle,
  SiteHeroStyle,
  SitePaletteKey,
  SitePatternStyle,
  SiteRadiusPreset,
  SiteSurfaceStyle,
  SiteTemplateKey,
  SiteThemeConfig,
  SiteTypographyStyle,
} from './siteBuilderTypes';

export type PaletteTokens = {
  key: SitePaletteKey;
  label: string;
  description: string;
  primary: string;
  accent: string;
  lightBg: string;
  lightSurface: string;
  lightSurfaceAlt: string;
  lightInk: string;
  lightMuted: string;
  lightBorder: string;
  darkBg: string;
  darkSurface: string;
  darkSurfaceAlt: string;
  darkInk: string;
  darkMuted: string;
  darkBorder: string;
};

export const SITE_PALETTES: Record<SitePaletteKey, PaletteTokens> = {
  brand_sync: {
    key: 'brand_sync',
    label: 'همگام با برند سازمان',
    description: 'رنگ اصلی خودکار از تنظیمات برند سازمان خوانده می‌شود.',
    primary: '#be185d',
    accent: '#0f766e',
    lightBg: '#fafafa',
    lightSurface: '#ffffff',
    lightSurfaceAlt: '#f4f4f5',
    lightInk: '#18181b',
    lightMuted: '#52525b',
    lightBorder: '#e4e4e7',
    darkBg: '#0b0d12',
    darkSurface: '#13161f',
    darkSurfaceAlt: '#1b202c',
    darkInk: '#f4f4f5',
    darkMuted: '#a1a1aa',
    darkBorder: '#272c3a',
  },
  obsidian_sand: {
    key: 'obsidian_sand',
    label: 'ذغالی و شنی',
    description: 'مینیمال ادیتوریال؛ ایده‌آل برای بوتیک و پوشاک مدرن.',
    primary: '#1c1917',
    accent: '#b48a64',
    lightBg: '#faf7f2',
    lightSurface: '#ffffff',
    lightSurfaceAlt: '#f2ece2',
    lightInk: '#1c1917',
    lightMuted: '#5f564d',
    lightBorder: '#e5dccf',
    darkBg: '#12100e',
    darkSurface: '#1b1815',
    darkSurfaceAlt: '#26221d',
    darkInk: '#f7f3ed',
    darkMuted: '#b7ac9e',
    darkBorder: '#352f28',
  },
  champagne_noir: {
    key: 'champagne_noir',
    label: 'شامپاینی و آبنوس',
    description: 'لوکس و گرم؛ انتخاب اول زیورآلات و بدلیجات خاص.',
    primary: '#8f6928',
    accent: '#272019',
    lightBg: '#fcfaf5',
    lightSurface: '#ffffff',
    lightSurfaceAlt: '#f5efe1',
    lightInk: '#1f1a14',
    lightMuted: '#655848',
    lightBorder: '#e8dec8',
    darkBg: '#0e0c0a',
    darkSurface: '#171410',
    darkSurfaceAlt: '#221d17',
    darkInk: '#faf6ee',
    darkMuted: '#c0b299',
    darkBorder: '#332b20',
  },
  emerald_stone: {
    key: 'emerald_stone',
    label: 'زمردی معماری',
    description: 'معتبر و باوقار؛ مناسب املاک، معماری و مشاورهٔ تخصصی.',
    primary: '#0f5132',
    accent: '#b08949',
    lightBg: '#f6f8f6',
    lightSurface: '#ffffff',
    lightSurfaceAlt: '#ecf1ed',
    lightInk: '#112119',
    lightMuted: '#4b5f55',
    lightBorder: '#d7e0d9',
    darkBg: '#0a120e',
    darkSurface: '#121e18',
    darkSurfaceAlt: '#1b2b23',
    darkInk: '#edf5f0',
    darkMuted: '#9db3a7',
    darkBorder: '#273c31',
  },
  cobalt_paper: {
    key: 'cobalt_paper',
    label: 'کبالت علمی',
    description: 'پر انرژی و خوانا؛ عالی برای آموزشگاه و دوره‌های آنلاین.',
    primary: '#1d4ed8',
    accent: '#0f766e',
    lightBg: '#f7f9fc',
    lightSurface: '#ffffff',
    lightSurfaceAlt: '#edf2fa',
    lightInk: '#0f172a',
    lightMuted: '#475569',
    lightBorder: '#d8e1ef',
    darkBg: '#081020',
    darkSurface: '#101a30',
    darkSurfaceAlt: '#182644',
    darkInk: '#f1f5f9',
    darkMuted: '#9fb0ca',
    darkBorder: '#253659',
  },
  rose_sage: {
    key: 'rose_sage',
    label: 'رز و مریم‌گلی',
    description: 'لطیف و آرام‌بخش؛ ویژهٔ سالن زیبایی و کلینیک.',
    primary: '#9d4a60',
    accent: '#4d7c68',
    lightBg: '#fdf8f8',
    lightSurface: '#ffffff',
    lightSurfaceAlt: '#f7ecef',
    lightInk: '#27191d',
    lightMuted: '#69535a',
    lightBorder: '#ecdbe0',
    darkBg: '#160f12',
    darkSurface: '#21171b',
    darkSurfaceAlt: '#2d2025',
    darkInk: '#fcf2f5',
    darkMuted: '#c2a6af',
    darkBorder: '#3e2d34',
  },
  terracotta_linen: {
    key: 'terracotta_linen',
    label: 'سفال و کتان',
    description: 'گرم، صمیمی و دست‌ساز؛ مناسب مد، دکوراسیون و کافه.',
    primary: '#a44a2a',
    accent: '#3f5a4b',
    lightBg: '#fbf6f1',
    lightSurface: '#ffffff',
    lightSurfaceAlt: '#f3e8dd',
    lightInk: '#261812',
    lightMuted: '#675044',
    lightBorder: '#e5d4c5',
    darkBg: '#150e0b',
    darkSurface: '#201511',
    darkSurfaceAlt: '#2c1e18',
    darkInk: '#fbf2eb',
    darkMuted: '#c2a696',
    darkBorder: '#3e2c23',
  },
  midnight_cyan: {
    key: 'midnight_cyan',
    label: 'سرمه‌ای و فیروزه‌ای',
    description: 'مدرن و فناورانه؛ برای استودیوهای خدمات و فروشگاه دیجیتال.',
    primary: '#0e7490',
    accent: '#4338ca',
    lightBg: '#f4f8fb',
    lightSurface: '#ffffff',
    lightSurfaceAlt: '#e6eff5',
    lightInk: '#0c1926',
    lightMuted: '#43586b',
    lightBorder: '#d2dfe9',
    darkBg: '#07111a',
    darkSurface: '#0f1c29',
    darkSurfaceAlt: '#162839',
    darkInk: '#eef6fc',
    darkMuted: '#99b0c2',
    darkBorder: '#23384c',
  },
  plum_cream: {
    key: 'plum_cream',
    label: 'آلبالویی و کرم',
    description: 'متمایز و هنری؛ مناسب گالری، بوتیک و برندهای خلاق.',
    primary: '#6d214f',
    accent: '#c27d38',
    lightBg: '#fcf7f9',
    lightSurface: '#ffffff',
    lightSurfaceAlt: '#f5eaf0',
    lightInk: '#21131c',
    lightMuted: '#634c5a',
    lightBorder: '#e8d7e1',
    darkBg: '#140c11',
    darkSurface: '#1f131a',
    darkSurfaceAlt: '#2b1b24',
    darkInk: '#faf1f6',
    darkMuted: '#bfa5b5',
    darkBorder: '#3d2834',
  },
  slate_amber: {
    key: 'slate_amber',
    label: 'دودی و کهربایی',
    description: 'جدی و حرفه‌ای؛ مناسب شرکت‌های B2B و پروژه‌های ساختمانی.',
    primary: '#1f2937',
    accent: '#b45309',
    lightBg: '#f8f9fa',
    lightSurface: '#ffffff',
    lightSurfaceAlt: '#eef0f2',
    lightInk: '#111827',
    lightMuted: '#4b5563',
    lightBorder: '#d9dde2',
    darkBg: '#0d1015',
    darkSurface: '#151921',
    darkSurfaceAlt: '#1e2430',
    darkInk: '#f3f4f6',
    darkMuted: '#9ca3af',
    darkBorder: '#2c3342',
  },
};

export const SITE_COLOR_MODE_OPTIONS: Array<{ value: SiteColorMode; label: string }> = [
  { value: 'light', label: 'روشن' },
  { value: 'dark', label: 'تیره' },
  { value: 'auto', label: 'هماهنگ با دستگاه' },
];

export const SITE_HEADER_STYLE_OPTIONS: Array<{ value: SiteHeaderStyle; label: string }> = [
  { value: 'classic_inline', label: 'کلاسیک یک‌خطی' },
  { value: 'centered_editorial', label: 'وسط‌چین مجله‌ای' },
  { value: 'floating_pill', label: 'کپسولی شناور' },
  { value: 'split_minimal', label: 'مینیمال دوقسمتی' },
];

export const SITE_HERO_STYLE_OPTIONS: Array<{ value: SiteHeroStyle; label: string }> = [
  { value: 'split_editorial', label: 'دوقسمتی مجله‌ای' },
  { value: 'fullscreen_immersive', label: 'تمام‌عرض تصویری' },
  { value: 'bento_showcase', label: 'بنتو چندکارتی' },
  { value: 'centered_luxury', label: 'وسط‌چین لوکس با قاب' },
  { value: 'search_spotlight', label: 'متمرکز بر جست‌وجو' },
];

export const SITE_CARD_STYLE_OPTIONS: Array<{ value: SiteCardStyle; label: string }> = [
  { value: 'editorial_portrait', label: 'عمودی لوک‌بوک (۳:۴)' },
  { value: 'luxury_framed', label: 'قاب‌دار ظریف' },
  { value: 'spec_card', label: 'مشخصات‌محور (املاک/دوره)' },
  { value: 'glass_floating', label: 'شیشه‌ای شناور' },
  { value: 'compact_commerce', label: 'فروشگاهی فشرده' },
];

export const SITE_RADIUS_OPTIONS: Array<{ value: SiteRadiusPreset; label: string }> = [
  { value: 'sharp', label: 'تیز و معماری' },
  { value: 'refined', label: 'متعادل و ظریف' },
  { value: 'soft', label: 'نرم و مدرن' },
  { value: 'organic', label: 'منحنی و لطیف' },
];

export const SITE_SURFACE_OPTIONS: Array<{ value: SiteSurfaceStyle; label: string }> = [
  { value: 'clean_flat', label: 'تخت و تمیز' },
  { value: 'soft_elevated', label: 'سایهٔ ملایم' },
  { value: 'hairline_editorial', label: 'خط‌کشی ظریف مجله‌ای' },
  { value: 'glassmorphism', label: 'شیشه‌ای (Glass)' },
  { value: 'brutalist_border', label: 'کانتور پررنگ مدرن' },
];

export const SITE_DENSITY_OPTIONS: Array<{ value: SiteDensityPreset; label: string }> = [
  { value: 'airy', label: 'باز و نفس‌دار' },
  { value: 'balanced', label: 'متعادل' },
  { value: 'compact', label: 'فشرده و پربازده' },
];

export const SITE_PATTERN_OPTIONS: Array<{ value: SitePatternStyle; label: string }> = [
  { value: 'none', label: 'ساده و خالص' },
  { value: 'subtle_dots', label: 'نقطه‌چین لطیف' },
  { value: 'architectural_grid', label: 'شبکهٔ معماری' },
  { value: 'soft_mesh', label: 'هالهٔ رنگی ملایم' },
  { value: 'linen_warm', label: 'بافت گرم کتان' },
];

export const SITE_TYPOGRAPHY_OPTIONS: Array<{ value: SiteTypographyStyle; label: string }> = [
  { value: 'editorial', label: 'تیترهای بزرگ مجله‌ای' },
  { value: 'luxury_light', label: 'ظریف و لوکس' },
  { value: 'modern_bold', label: 'محکم و مدرن' },
  { value: 'classic_readable', label: 'کلاسیک و فوق‌خوانا' },
];

const RADIUS_VALUES: Record<SiteRadiusPreset, { sm: string; md: string; lg: string; pill: string }> = {
  sharp: { sm: '0px', md: '2px', lg: '4px', pill: '2px' },
  refined: { sm: '6px', md: '10px', lg: '16px', pill: '999px' },
  soft: { sm: '10px', md: '16px', lg: '24px', pill: '999px' },
  organic: { sm: '14px', md: '22px', lg: '34px', pill: '999px' },
};

const DENSITY_VALUES: Record<SiteDensityPreset, { sectionPy: string; gap: string; cardPad: string }> = {
  airy: { sectionPy: 'clamp(3.25rem, 6vw, 5.5rem)', gap: '1.5rem', cardPad: '1.35rem' },
  balanced: { sectionPy: 'clamp(2.5rem, 4.5vw, 4.25rem)', gap: '1.15rem', cardPad: '1.1rem' },
  compact: { sectionPy: 'clamp(1.75rem, 3.2vw, 2.75rem)', gap: '0.85rem', cardPad: '0.85rem' },
};

const safeHexColor = (value: unknown, fallback: string) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(text) ? text : fallback;
};

export const DEFAULT_SITE_THEME: SiteThemeConfig = {
  paletteKey: 'midnight_cyan',
  colorMode: 'light',
  headerStyle: 'classic_inline',
  heroStyle: 'bento_showcase',
  cardStyle: 'compact_commerce',
  radiusPreset: 'soft',
  surfaceStyle: 'soft_elevated',
  density: 'balanced',
  patternStyle: 'soft_mesh',
  typographyStyle: 'modern_bold',
};

export const normalizeSiteTheme = (raw?: Partial<SiteThemeConfig> | null): SiteThemeConfig => {
  const paletteKey = raw?.paletteKey && raw.paletteKey in SITE_PALETTES ? raw.paletteKey : DEFAULT_SITE_THEME.paletteKey;
  return {
    paletteKey,
    primaryColor: raw?.primaryColor && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw.primaryColor) ? raw.primaryColor : undefined,
    accentColor: raw?.accentColor && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw.accentColor) ? raw.accentColor : undefined,
    colorMode: raw?.colorMode && ['light', 'dark', 'auto'].includes(raw.colorMode) ? raw.colorMode : DEFAULT_SITE_THEME.colorMode,
    headerStyle: raw?.headerStyle && SITE_HEADER_STYLE_OPTIONS.some((i) => i.value === raw.headerStyle) ? raw.headerStyle : DEFAULT_SITE_THEME.headerStyle,
    heroStyle: raw?.heroStyle && SITE_HERO_STYLE_OPTIONS.some((i) => i.value === raw.heroStyle) ? raw.heroStyle : DEFAULT_SITE_THEME.heroStyle,
    cardStyle: raw?.cardStyle && SITE_CARD_STYLE_OPTIONS.some((i) => i.value === raw.cardStyle) ? raw.cardStyle : DEFAULT_SITE_THEME.cardStyle,
    radiusPreset: raw?.radiusPreset && SITE_RADIUS_OPTIONS.some((i) => i.value === raw.radiusPreset) ? raw.radiusPreset : DEFAULT_SITE_THEME.radiusPreset,
    surfaceStyle: raw?.surfaceStyle && SITE_SURFACE_OPTIONS.some((i) => i.value === raw.surfaceStyle) ? raw.surfaceStyle : DEFAULT_SITE_THEME.surfaceStyle,
    density: raw?.density && SITE_DENSITY_OPTIONS.some((i) => i.value === raw.density) ? raw.density : DEFAULT_SITE_THEME.density,
    patternStyle: raw?.patternStyle && SITE_PATTERN_OPTIONS.some((i) => i.value === raw.patternStyle) ? raw.patternStyle : DEFAULT_SITE_THEME.patternStyle,
    typographyStyle: raw?.typographyStyle && SITE_TYPOGRAPHY_OPTIONS.some((i) => i.value === raw.typographyStyle) ? raw.typographyStyle : DEFAULT_SITE_THEME.typographyStyle,
  };
};

export const resolveSiteCssVariables = (
  rawTheme: Partial<SiteThemeConfig> | null | undefined,
  brand?: CardBrand | null,
  visitorModeOverride?: 'light' | 'dark' | null,
): CSSProperties & { [key: `--${string}`]: string } => {
  const theme = normalizeSiteTheme(rawTheme);
  const palette = SITE_PALETTES[theme.paletteKey];

  let brandPrimary = palette.primary;
  let brandAccent = palette.accent;
  if (theme.paletteKey === 'brand_sync' && brand) {
    const merged = mergeBrandingConfig(DEFAULT_BRANDING, {
      palette_key: brand.palette_key,
      ...(brand.theme || {}),
    } as BrandingSettingsPayload);
    brandPrimary = merged.palette.primary;
    brandAccent = merged.palette.secondary || palette.accent;
  }

  const primary = safeHexColor(theme.primaryColor, brandPrimary);
  const accent = safeHexColor(theme.accentColor, brandAccent);
  const onPrimary = getReadableBrandButtonTextColor(primary);
  const onAccent = getReadableBrandButtonTextColor(accent);
  const radius = RADIUS_VALUES[theme.radiusPreset];
  const density = DENSITY_VALUES[theme.density];
  const useDark = visitorModeOverride ? visitorModeOverride === 'dark' : theme.colorMode === 'dark';

  const bg = useDark ? palette.darkBg : palette.lightBg;
  const surface = useDark ? palette.darkSurface : palette.lightSurface;
  const surfaceAlt = useDark ? palette.darkSurfaceAlt : palette.lightSurfaceAlt;
  const ink = useDark ? palette.darkInk : palette.lightInk;
  const muted = useDark ? palette.darkMuted : palette.lightMuted;
  const border = useDark ? palette.darkBorder : palette.lightBorder;

  return {
    '--sb-bg': bg,
    '--sb-surface': surface,
    '--sb-surface-alt': surfaceAlt,
    '--sb-ink': ink,
    '--sb-muted': muted,
    '--sb-border': border,
    '--sb-primary': primary,
    '--sb-on-primary': onPrimary,
    '--sb-accent': accent,
    '--sb-on-accent': onAccent,
    '--sb-radius-sm': radius.sm,
    '--sb-radius': radius.md,
    '--sb-radius-lg': radius.lg,
    '--sb-radius-pill': radius.pill,
    '--sb-section-py': density.sectionPy,
    '--sb-gap': density.gap,
    '--sb-card-pad': density.cardPad,
    '--sb-bg-light': palette.lightBg,
    '--sb-surface-light': palette.lightSurface,
    '--sb-surface-alt-light': palette.lightSurfaceAlt,
    '--sb-ink-light': palette.lightInk,
    '--sb-muted-light': palette.lightMuted,
    '--sb-border-light': palette.lightBorder,
    '--sb-bg-dark': palette.darkBg,
    '--sb-surface-dark': palette.darkSurface,
    '--sb-surface-alt-dark': palette.darkSurfaceAlt,
    '--sb-ink-dark': palette.darkInk,
    '--sb-muted-dark': palette.darkMuted,
    '--sb-border-dark': palette.darkBorder,
  };
};

const INDUSTRY_DNA_POOLS: Record<SiteTemplateKey, {
  palettes: SitePaletteKey[];
  headers: SiteHeaderStyle[];
  heroes: SiteHeroStyle[];
  cards: SiteCardStyle[];
  radii: SiteRadiusPreset[];
  surfaces: SiteSurfaceStyle[];
  patterns: SitePatternStyle[];
  typographies: SiteTypographyStyle[];
}> = {
  fashion: {
    palettes: ['obsidian_sand', 'terracotta_linen', 'plum_cream', 'champagne_noir', 'brand_sync'],
    headers: ['centered_editorial', 'split_minimal', 'classic_inline'],
    heroes: ['split_editorial', 'fullscreen_immersive', 'centered_luxury'],
    cards: ['editorial_portrait', 'luxury_framed', 'compact_commerce'],
    radii: ['sharp', 'refined', 'soft'],
    surfaces: ['hairline_editorial', 'clean_flat', 'soft_elevated'],
    patterns: ['none', 'linen_warm', 'subtle_dots'],
    typographies: ['editorial', 'luxury_light', 'classic_readable'],
  },
  jewelry: {
    palettes: ['champagne_noir', 'plum_cream', 'obsidian_sand', 'rose_sage', 'emerald_stone'],
    headers: ['centered_editorial', 'floating_pill', 'split_minimal'],
    heroes: ['centered_luxury', 'split_editorial', 'fullscreen_immersive'],
    cards: ['luxury_framed', 'editorial_portrait', 'glass_floating'],
    radii: ['refined', 'sharp', 'organic'],
    surfaces: ['hairline_editorial', 'glassmorphism', 'soft_elevated'],
    patterns: ['none', 'soft_mesh', 'linen_warm'],
    typographies: ['luxury_light', 'editorial', 'classic_readable'],
  },
  real_estate: {
    palettes: ['emerald_stone', 'slate_amber', 'obsidian_sand', 'midnight_cyan', 'brand_sync'],
    headers: ['classic_inline', 'split_minimal', 'floating_pill'],
    heroes: ['search_spotlight', 'bento_showcase', 'split_editorial'],
    cards: ['spec_card', 'luxury_framed', 'compact_commerce'],
    radii: ['refined', 'sharp', 'soft'],
    surfaces: ['soft_elevated', 'hairline_editorial', 'clean_flat'],
    patterns: ['architectural_grid', 'none', 'subtle_dots'],
    typographies: ['modern_bold', 'classic_readable', 'editorial'],
  },
  academy: {
    palettes: ['cobalt_paper', 'midnight_cyan', 'emerald_stone', 'slate_amber', 'brand_sync'],
    headers: ['floating_pill', 'classic_inline', 'split_minimal'],
    heroes: ['bento_showcase', 'split_editorial', 'search_spotlight'],
    cards: ['spec_card', 'compact_commerce', 'glass_floating'],
    radii: ['soft', 'refined', 'organic'],
    surfaces: ['soft_elevated', 'brutalist_border', 'glassmorphism'],
    patterns: ['subtle_dots', 'architectural_grid', 'soft_mesh'],
    typographies: ['modern_bold', 'classic_readable', 'editorial'],
  },
  beauty_salon: {
    palettes: ['rose_sage', 'terracotta_linen', 'plum_cream', 'champagne_noir', 'obsidian_sand'],
    headers: ['centered_editorial', 'floating_pill', 'split_minimal'],
    heroes: ['split_editorial', 'centered_luxury', 'fullscreen_immersive'],
    cards: ['editorial_portrait', 'glass_floating', 'luxury_framed'],
    radii: ['organic', 'soft', 'refined'],
    surfaces: ['glassmorphism', 'soft_elevated', 'clean_flat'],
    patterns: ['soft_mesh', 'linen_warm', 'none'],
    typographies: ['luxury_light', 'editorial', 'classic_readable'],
  },
  service_studio: {
    palettes: ['midnight_cyan', 'slate_amber', 'cobalt_paper', 'emerald_stone', 'brand_sync'],
    headers: ['floating_pill', 'classic_inline', 'split_minimal'],
    heroes: ['bento_showcase', 'split_editorial', 'search_spotlight'],
    cards: ['compact_commerce', 'spec_card', 'glass_floating'],
    radii: ['soft', 'refined', 'sharp'],
    surfaces: ['soft_elevated', 'brutalist_border', 'hairline_editorial'],
    patterns: ['architectural_grid', 'soft_mesh', 'subtle_dots'],
    typographies: ['modern_bold', 'editorial', 'classic_readable'],
  },
};

const pickDifferent = <T,>(pool: T[], current: T, hash: number, salt: number): T => {
  if (pool.length <= 1) return pool[0] ?? current;
  const idx = Math.abs(hash + salt * 7) % pool.length;
  if (pool[idx] !== current) return pool[idx];
  return pool[(idx + 1) % pool.length];
};

const hashSeed = (seed: number | string) => {
  const s = String(seed);
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
};

export const generateUniqueDesignDna = (
  current: Partial<SiteThemeConfig> | null | undefined,
  templateKey: SiteTemplateKey,
  seed: number | string = Date.now(),
): SiteThemeConfig => {
  const base = normalizeSiteTheme(current);
  const pool = INDUSTRY_DNA_POOLS[templateKey] || INDUSTRY_DNA_POOLS.service_studio;
  const h = hashSeed(seed);
  return {
    ...base,
    primaryColor: undefined,
    accentColor: undefined,
    paletteKey: pickDifferent(pool.palettes, base.paletteKey, h, 1),
    headerStyle: pickDifferent(pool.headers, base.headerStyle, h, 2),
    heroStyle: pickDifferent(pool.heroes, base.heroStyle, h, 3),
    cardStyle: pickDifferent(pool.cards, base.cardStyle, h, 4),
    radiusPreset: pickDifferent(pool.radii, base.radiusPreset, h, 5),
    surfaceStyle: pickDifferent(pool.surfaces, base.surfaceStyle, h, 6),
    patternStyle: pickDifferent(pool.patterns, base.patternStyle, h, 7),
    typographyStyle: pickDifferent(pool.typographies, base.typographyStyle, h, 8),
  };
};
