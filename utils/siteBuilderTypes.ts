import type { LocationLatLng } from './location';
import type { CardBrand, SocialNetwork } from './digitalBusinessCard';

export type SiteTemplateKey =
  | 'fashion'
  | 'jewelry'
  | 'real_estate'
  | 'academy'
  | 'beauty_salon'
  | 'service_studio';

export type SitePageType =
  | 'home'
  | 'shop'
  | 'about'
  | 'contact'
  | 'policy'
  | 'booking'
  | 'custom';

export type SitePaletteKey =
  | 'brand_sync'
  | 'obsidian_sand'
  | 'champagne_noir'
  | 'emerald_stone'
  | 'cobalt_paper'
  | 'rose_sage'
  | 'terracotta_linen'
  | 'midnight_cyan'
  | 'plum_cream'
  | 'slate_amber';

export type SiteColorMode = 'light' | 'dark' | 'auto';
export type SiteHeaderStyle = 'classic_inline' | 'centered_editorial' | 'floating_pill' | 'split_minimal';
export type SiteHeroStyle = 'split_editorial' | 'fullscreen_immersive' | 'bento_showcase' | 'centered_luxury' | 'search_spotlight';
export type SiteCardStyle = 'editorial_portrait' | 'luxury_framed' | 'spec_card' | 'glass_floating' | 'compact_commerce';
export type SiteRadiusPreset = 'sharp' | 'refined' | 'soft' | 'organic';
export type SiteSurfaceStyle = 'clean_flat' | 'soft_elevated' | 'hairline_editorial' | 'glassmorphism' | 'brutalist_border';
export type SiteDensityPreset = 'airy' | 'balanced' | 'compact';
export type SitePatternStyle = 'none' | 'subtle_dots' | 'architectural_grid' | 'soft_mesh' | 'linen_warm';
export type SiteTypographyStyle = 'editorial' | 'luxury_light' | 'modern_bold' | 'classic_readable';

export type SiteThemeConfig = {
  paletteKey: SitePaletteKey;
  primaryColor?: string;
  accentColor?: string;
  colorMode: SiteColorMode;
  headerStyle: SiteHeaderStyle;
  heroStyle: SiteHeroStyle;
  cardStyle: SiteCardStyle;
  radiusPreset: SiteRadiusPreset;
  surfaceStyle: SiteSurfaceStyle;
  density: SiteDensityPreset;
  patternStyle: SitePatternStyle;
  typographyStyle: SiteTypographyStyle;
};

export type SiteNavLink = {
  label: string;
  href: string;
};

export type SiteSocialLink = {
  network: SocialNetwork;
  label?: string;
  url: string;
};

export type SiteHeaderConfig = {
  showLogo: boolean;
  showSearch: boolean;
  sticky: boolean;
  ctaLabel?: string;
  ctaHref?: string;
  extraLinks?: SiteNavLink[];
};

export type SiteFooterConfig = {
  summary: string;
  phone?: string;
  email?: string;
  address?: string;
  trustBadgeText?: string;
  copyrightText?: string;
  showBrandCredit: boolean;
  links: SiteNavLink[];
  socials: SiteSocialLink[];
};

export type SiteSeoDefaults = {
  titleSuffix?: string;
  description?: string;
  keywords?: string;
  ogImageUrl?: string;
};

export type SiteStoreConfig = {
  showPrices: boolean;
  currencyLabel: string;
  ctaMode: 'inquiry' | 'call' | 'whatsapp' | 'order_soon';
  ctaLabel: string;
  contactPhone?: string;
  whatsappNumber?: string;
};

export type SitePageSeoMeta = {
  title?: string;
  description?: string;
  ogImageUrl?: string;
  noindex?: boolean;
};

export type LegacySiteBlock = {
  type: 'heading' | 'paragraph' | 'button';
  text: string;
  href?: string;
  level?: number;
};

export type SiteSectionBlockType =
  | 'hero'
  | 'product_grid'
  | 'categories'
  | 'services_menu'
  | 'showcase_cards'
  | 'features'
  | 'gallery'
  | 'stats'
  | 'testimonials'
  | 'faq'
  | 'cta_banner'
  | 'contact_map'
  | 'rich_text';

export type HeroSectionData = {
  variant?: SiteHeroStyle;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  imageUrl?: string;
  secondaryImageUrl?: string;
  ctaLabel?: string;
  ctaHref?: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  searchPlaceholder?: string;
  highlights?: Array<{ label: string; value: string }>;
};

export type ProductDemoItem = {
  title: string;
  category?: string;
  price?: number | null;
  priceText?: string;
  badge?: string;
  imageUrl?: string;
  shortDescription?: string;
  specs?: Array<{ label: string; value: string }>;
  href?: string;
};

export type ProductGridSectionData = {
  title: string;
  subtitle?: string;
  source: 'live' | 'demo' | 'hybrid';
  cardStyle?: SiteCardStyle;
  columns?: 2 | 3 | 4;
  limit?: number;
  categoryFilter?: string;
  showSearch?: boolean;
  showCategoryTabs?: boolean;
  ctaLabel?: string;
  items?: ProductDemoItem[];
};

export type CategoriesSectionData = {
  title: string;
  subtitle?: string;
  items: Array<{
    title: string;
    subtitle?: string;
    imageUrl?: string;
    href?: string;
    countLabel?: string;
  }>;
};

export type ServicesMenuSectionData = {
  title: string;
  subtitle?: string;
  ctaLabel?: string;
  ctaHref?: string;
  items: Array<{
    category?: string;
    title: string;
    description?: string;
    duration?: string;
    priceText?: string;
    badge?: string;
  }>;
};

export type ShowcaseCardsSectionData = {
  title: string;
  subtitle?: string;
  cardStyle?: SiteCardStyle;
  columns?: 2 | 3;
  items: Array<{
    badge?: string;
    title: string;
    subtitle?: string;
    meta?: string;
    priceText?: string;
    imageUrl?: string;
    specs?: string[];
    ctaLabel?: string;
    href?: string;
  }>;
};

export type FeaturesSectionData = {
  title: string;
  subtitle?: string;
  columns?: 2 | 3 | 4;
  items: Array<{
    icon?: string;
    title: string;
    description: string;
  }>;
};

export type GallerySectionData = {
  title: string;
  subtitle?: string;
  layout?: 'grid' | 'masonry' | 'editorial';
  images: Array<{
    imageUrl: string;
    caption?: string;
    alt?: string;
  }>;
};

export type StatsSectionData = {
  title?: string;
  items: Array<{
    value: string;
    label: string;
    note?: string;
  }>;
};

export type TestimonialsSectionData = {
  title: string;
  subtitle?: string;
  items: Array<{
    name: string;
    role?: string;
    quote: string;
    rating?: number;
  }>;
};

export type FaqSectionData = {
  title: string;
  subtitle?: string;
  items: Array<{
    question: string;
    answer: string;
  }>;
};

export type CtaBannerSectionData = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  imageUrl?: string;
};

export type ContactMapSectionData = {
  title: string;
  subtitle?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  address?: string;
  hours?: string;
  point?: LocationLatLng | null;
  socials?: SiteSocialLink[];
};

export type RichTextSectionData = {
  title?: string;
  paragraphs: string[];
  note?: string;
};

export type SiteSectionDataMap = {
  hero: HeroSectionData;
  product_grid: ProductGridSectionData;
  categories: CategoriesSectionData;
  services_menu: ServicesMenuSectionData;
  showcase_cards: ShowcaseCardsSectionData;
  features: FeaturesSectionData;
  gallery: GallerySectionData;
  stats: StatsSectionData;
  testimonials: TestimonialsSectionData;
  faq: FaqSectionData;
  cta_banner: CtaBannerSectionData;
  contact_map: ContactMapSectionData;
  rich_text: RichTextSectionData;
};

export type SiteSectionBlock<T extends SiteSectionBlockType = SiteSectionBlockType> = {
  id: string;
  type: T;
  data: SiteSectionDataMap[T];
};

export type TenantSiteBlock = LegacySiteBlock | SiteSectionBlock;

export type SitePageDraft = {
  id: string;
  slug: string;
  title: string;
  page_type: SitePageType;
  is_in_nav: boolean;
  sort_order: number;
  seo_meta: SitePageSeoMeta;
  draft_version_id: string | null;
  published_version_id: string | null;
  published_at: string | null;
  version_number: number;
  version_count: number;
  blocks: TenantSiteBlock[];
  updated_at: string;
};

export type TenantSiteConfig = {
  id?: string;
  site_slug: string | null;
  template_key: SiteTemplateKey;
  site_title: string;
  tagline: string;
  is_published: boolean;
  home_page_slug: string;
  theme_config: SiteThemeConfig;
  header_config: SiteHeaderConfig;
  footer_config: SiteFooterConfig;
  seo_defaults: SiteSeoDefaults;
  store_config: SiteStoreConfig;
  published_at?: string | null;
  has_published_snapshot?: boolean;
  updated_at?: string;
};

export type SiteEntitlements = {
  site_builder: boolean;
  site_store: boolean;
  site_booking: boolean;
  custom_domain?: boolean;
  white_label?: boolean;
};

export type PublicSiteProduct = {
  id: string;
  slug: string;
  title: string;
  short_description?: string;
  description?: string;
  seo_title?: string;
  seo_description?: string;
  category?: string;
  brand_name?: string;
  product_type?: string;
  delivery_time?: string;
  sell_price: number | null;
  in_stock: boolean;
  image_url?: string;
  image_alt?: string;
  gallery?: string[];
  tags?: string[];
  specs?: Record<string, string>;
};

export type SiteNavPageItem = {
  slug: string;
  title: string;
  page_type: SitePageType;
  sort_order: number;
};

export type TenantSiteStudioPayload = {
  org_slug: string;
  effective_slug: string;
  brand: CardBrand;
  entitlements: SiteEntitlements;
  can_publish: boolean;
  site: TenantSiteConfig | null;
  pages: SitePageDraft[];
  product_categories: string[];
  products_preview: PublicSiteProduct[];
};

export type PublicSiteSnapshot = {
  template_key: SiteTemplateKey;
  site_title: string;
  tagline: string;
  home_page_slug: string;
  theme_config: SiteThemeConfig;
  header_config: SiteHeaderConfig;
  footer_config: SiteFooterConfig;
  seo_defaults: SiteSeoDefaults;
  store_config: SiteStoreConfig;
};

export type PublicSiteBundle = {
  org_slug: string;
  brand: CardBrand;
  site: PublicSiteSnapshot;
  entitlements: Pick<SiteEntitlements, 'site_store' | 'site_booking' | 'white_label'>;
  page: {
    slug: string;
    title: string;
    page_type: SitePageType;
    seo_meta: SitePageSeoMeta;
    blocks: TenantSiteBlock[];
    published_at: string;
  };
  nav_pages: SiteNavPageItem[];
  products: PublicSiteProduct[];
};

export type PublicProductBundle = {
  org_slug: string;
  brand: CardBrand;
  site: PublicSiteSnapshot;
  entitlements: Pick<SiteEntitlements, 'site_store' | 'site_booking' | 'white_label'>;
  nav_pages: SiteNavPageItem[];
  product: PublicSiteProduct;
  related_products: PublicSiteProduct[];
};

export type SiteTemplateDefinition = {
  key: SiteTemplateKey;
  name: string;
  industry: string;
  tagline: string;
  description: string;
  signatureBadges: string[];
  previewColors: [string, string, string];
  defaultTheme: SiteThemeConfig;
  defaultHeader: SiteHeaderConfig;
  defaultFooter: SiteFooterConfig;
  defaultSeo: SiteSeoDefaults;
  defaultStoreConfig: SiteStoreConfig;
  pages: Array<{
    slug: string;
    title: string;
    page_type: SitePageType;
    is_in_nav: boolean;
    sort_order: number;
    seo_meta: SitePageSeoMeta;
    blocks: SiteSectionBlock[];
  }>;
};

export const SITE_SECTION_LABELS: Record<SiteSectionBlockType, string> = {
  hero: 'بخش آغازین (هیرو)',
  product_grid: 'شبکهٔ محصولات و خدمات',
  categories: 'دسته‌بندی‌ها',
  services_menu: 'منوی خدمات و تعرفه‌ها',
  showcase_cards: 'کارت‌های معرفی ویژه',
  features: 'مزایا و ویژگی‌ها',
  gallery: 'گالری تصاویر',
  stats: 'آمار و اعتمادسازی',
  testimonials: 'نظرات مشتریان',
  faq: 'پرسش‌های متداول',
  cta_banner: 'فراخوان اقدام (CTA)',
  contact_map: 'تماس و موقعیت روی نقشه',
  rich_text: 'متن و داستان برند',
};

export const SITE_PAGE_TYPE_LABELS: Record<SitePageType, string> = {
  home: 'صفحهٔ اصلی',
  shop: 'فروشگاه / کاتالوگ',
  about: 'درباره ما',
  contact: 'تماس با ما',
  policy: 'قوانین و حریم خصوصی',
  booking: 'رزرو آنلاین',
  custom: 'صفحهٔ دلخواه',
};
