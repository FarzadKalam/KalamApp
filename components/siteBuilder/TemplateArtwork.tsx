import { normalizePublicAssetUrl } from '../../utils/assetUrl';

type ArtworkProps = {
  src?: string | null;
  alt?: string;
  className?: string;
  loading?: 'lazy' | 'eager';
};

export const TEMPLATE_ARTWORK_OPTIONS = [
  { value: 'artwork:fashion-hero', label: 'مد و بوتیک — صحنه اصلی' },
  { value: 'artwork:fashion-coat', label: 'مد و بوتیک — کت و مانتو' },
  { value: 'artwork:fashion-dress', label: 'مد و بوتیک — پیراهن و لینن' },
  { value: 'artwork:fashion-pants', label: 'مد و بوتیک — شلوار و استایل' },
  { value: 'artwork:fashion-scarf', label: 'مد و بوتیک — شال و اکسسوری' },
  { value: 'artwork:jewelry-ring', label: 'زیورآلات — انگشتر' },
  { value: 'artwork:jewelry-necklace', label: 'زیورآلات — گردنبند' },
  { value: 'artwork:jewelry-earring', label: 'زیورآلات — گوشواره' },
  { value: 'artwork:jewelry-set', label: 'زیورآلات — ست هدیه' },
  { value: 'artwork:realestate-villa', label: 'املاک — ویلا و معماری' },
  { value: 'artwork:realestate-apt', label: 'املاک — آپارتمان مدرن' },
  { value: 'artwork:realestate-office', label: 'املاک — فضای اداری' },
  { value: 'artwork:academy-course', label: 'آموزشگاه — طراحی و کلاس' },
  { value: 'artwork:academy-language', label: 'آموزشگاه — زبان و گفتگو' },
  { value: 'artwork:academy-workshop', label: 'آموزشگاه — کارگاه عملی' },
  { value: 'artwork:beauty-spa', label: 'زیبایی — مراقبت پوست و اسپا' },
  { value: 'artwork:beauty-hair', label: 'زیبایی — مو و استایل' },
  { value: 'artwork:beauty-nails', label: 'زیبایی — ناخن و ظرافت' },
  { value: 'artwork:studio-hero', label: 'خدمات — صحنه اصلی' },
  { value: 'artwork:studio-service', label: 'خدمات — مشاوره و اجرا' },
  { value: 'artwork:studio-brand', label: 'خدمات — هویت بصری' },
] as const;

const renderArtworkSvg = (token: string, title: string) => {
  const safeToken = token.replace(/^artwork:/, '');
  if (safeToken.startsWith('fashion-')) {
    const variant = safeToken.replace('fashion-', '');
    return (
      <svg viewBox="0 0 600 480" role="img" aria-label={title} preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={`bg-${safeToken}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--sb-surface-alt)" />
            <stop offset="100%" stopColor="color-mix(in srgb, var(--sb-accent) 26%, var(--sb-bg))" />
          </linearGradient>
        </defs>
        <rect width="600" height="480" fill={`url(#bg-${safeToken})`} />
        <rect x="44" y="42" width="512" height="396" fill="none" stroke="color-mix(in srgb, var(--sb-ink) 16%, transparent)" strokeWidth="1.5" />
        <circle cx="430" cy="130" r="88" fill="color-mix(in srgb, var(--sb-accent) 30%, transparent)" />
        {variant === 'coat' || variant === 'hero' ? (
          <g fill="var(--sb-primary)" opacity="0.9">
            <path d="M235 120 L275 100 L325 100 L365 120 L405 230 L368 242 L350 185 L362 390 L238 390 L250 185 L232 242 L195 230 Z" />
            <path d="M275 100 L300 175 L325 100" fill="var(--sb-surface)" opacity="0.85" />
            <line x1="300" y1="175" x2="300" y2="390" stroke="var(--sb-surface)" strokeWidth="3" opacity="0.5" />
          </g>
        ) : variant === 'dress' ? (
          <g fill="var(--sb-accent)" opacity="0.9">
            <path d="M262 110 Q300 132 338 110 L356 205 L418 392 L182 392 L244 205 Z" />
            <rect x="242" y="200" width="116" height="10" rx="5" fill="var(--sb-primary)" />
          </g>
        ) : variant === 'pants' ? (
          <g fill="var(--sb-ink)" opacity="0.86">
            <path d="M236 116 L364 116 L384 388 L322 388 L300 220 L278 388 L216 388 Z" />
            <rect x="236" y="116" width="128" height="22" fill="var(--sb-accent)" />
          </g>
        ) : (
          <g>
            <path d="M180 310 C220 140, 380 140, 420 310 C380 360, 220 360, 180 310 Z" fill="var(--sb-accent)" opacity="0.72" />
            <path d="M210 215 Q300 320 390 215" fill="none" stroke="var(--sb-primary)" strokeWidth="14" strokeLinecap="round" opacity="0.85" />
          </g>
        )}
        <text x="68" y="408" fill="var(--sb-muted)" fontSize="14" fontWeight="600" letterSpacing="3">ATELIER</text>
      </svg>
    );
  }

  if (safeToken.startsWith('jewelry-')) {
    return (
      <svg viewBox="0 0 600 480" role="img" aria-label={title} preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id={`jg-${safeToken}`} cx="50%" cy="42%" r="60%">
            <stop offset="0%" stopColor="color-mix(in srgb, var(--sb-primary) 26%, var(--sb-surface))" />
            <stop offset="100%" stopColor="var(--sb-surface-alt)" />
          </radialGradient>
        </defs>
        <rect width="600" height="480" fill={`url(#jg-${safeToken})`} />
        <path d="M180 430 L180 205 A120 120 0 0 1 420 205 L420 430" fill="none" stroke="var(--sb-primary)" strokeWidth="1.8" opacity="0.45" />
        <circle cx="300" cy="240" r="82" fill="none" stroke="var(--sb-primary)" strokeWidth="18" />
        <circle cx="300" cy="240" r="72" fill="none" stroke="var(--sb-surface)" strokeWidth="2.5" opacity="0.7" />
        <polygon points="300,118 334,154 300,188 266,154" fill="var(--sb-surface)" stroke="var(--sb-primary)" strokeWidth="3" />
        <circle cx="205" cy="148" r="6" fill="var(--sb-primary)" opacity="0.7" />
        <circle cx="398" cy="312" r="4" fill="var(--sb-primary)" opacity="0.55" />
        <path d="M402 150 L406 164 L420 168 L406 172 L402 186 L398 172 L384 168 L398 164 Z" fill="var(--sb-primary)" opacity="0.75" />
      </svg>
    );
  }

  if (safeToken.startsWith('realestate-')) {
    return (
      <svg viewBox="0 0 600 480" role="img" aria-label={title} preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={`re-${safeToken}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="color-mix(in srgb, var(--sb-primary) 16%, var(--sb-bg))" />
            <stop offset="100%" stopColor="var(--sb-surface-alt)" />
          </linearGradient>
        </defs>
        <rect width="600" height="480" fill={`url(#re-${safeToken})`} />
        <rect x="0" y="362" width="600" height="118" fill="color-mix(in srgb, var(--sb-primary) 14%, var(--sb-surface-alt))" />
        <circle cx="470" cy="112" r="46" fill="color-mix(in srgb, var(--sb-accent) 48%, transparent)" />
        <rect x="115" y="160" width="235" height="206" fill="var(--sb-surface)" stroke="var(--sb-border)" strokeWidth="2" />
        <rect x="300" y="112" width="175" height="254" fill="var(--sb-primary)" opacity="0.9" />
        <g fill="color-mix(in srgb, var(--sb-surface) 85%, var(--sb-accent))">
          <rect x="148" y="196" width="52" height="58" />
          <rect x="218" y="196" width="52" height="58" />
          <rect x="148" y="280" width="52" height="58" />
          <rect x="330" y="152" width="44" height="44" opacity="0.82" />
          <rect x="392" y="152" width="44" height="44" opacity="0.82" />
          <rect x="330" y="220" width="44" height="44" opacity="0.82" />
          <rect x="392" y="220" width="44" height="44" opacity="0.82" />
        </g>
        <rect x="220" y="284" width="48" height="82" fill="var(--sb-accent)" />
        <line x1="88" y1="366" x2="512" y2="366" stroke="var(--sb-ink)" strokeWidth="3" opacity="0.25" />
      </svg>
    );
  }

  if (safeToken.startsWith('academy-')) {
    return (
      <svg viewBox="0 0 600 480" role="img" aria-label={title} preserveAspectRatio="xMidYMid slice">
        <rect width="600" height="480" fill="var(--sb-surface-alt)" />
        <circle cx="140" cy="110" r="120" fill="color-mix(in srgb, var(--sb-primary) 18%, transparent)" />
        <circle cx="485" cy="360" r="130" fill="color-mix(in srgb, var(--sb-accent) 20%, transparent)" />
        <rect x="108" y="112" width="384" height="256" rx="24" fill="var(--sb-surface)" stroke="var(--sb-border)" strokeWidth="2" />
        <rect x="142" y="152" width="146" height="16" rx="8" fill="var(--sb-primary)" />
        <rect x="142" y="184" width="240" height="12" rx="6" fill="var(--sb-border)" />
        <rect x="142" y="208" width="198" height="12" rx="6" fill="var(--sb-border)" />
        <rect x="142" y="256" width="96" height="72" rx="14" fill="color-mix(in srgb, var(--sb-primary) 14%, transparent)" />
        <rect x="252" y="256" width="96" height="72" rx="14" fill="color-mix(in srgb, var(--sb-accent) 18%, transparent)" />
        <rect x="362" y="256" width="96" height="72" rx="14" fill="color-mix(in srgb, var(--sb-primary) 80%, var(--sb-accent))" />
        <circle cx="428" cy="176" r="24" fill="var(--sb-accent)" opacity="0.85" />
      </svg>
    );
  }

  if (safeToken.startsWith('beauty-')) {
    return (
      <svg viewBox="0 0 600 480" role="img" aria-label={title} preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id={`bt-${safeToken}`} cx="32%" cy="28%" r="72%">
            <stop offset="0%" stopColor="color-mix(in srgb, var(--sb-primary) 22%, var(--sb-bg))" />
            <stop offset="100%" stopColor="color-mix(in srgb, var(--sb-accent) 16%, var(--sb-surface-alt))" />
          </radialGradient>
        </defs>
        <rect width="600" height="480" fill={`url(#bt-${safeToken})`} />
        <ellipse cx="290" cy="250" rx="150" ry="170" fill="color-mix(in srgb, var(--sb-surface) 72%, transparent)" />
        <path d="M290 120 C350 180, 360 280, 290 360 C220 280, 230 180, 290 120 Z" fill="var(--sb-primary)" opacity="0.62" />
        <path d="M210 190 C270 215, 295 270, 290 360 C215 320, 185 260, 210 190 Z" fill="var(--sb-accent)" opacity="0.58" />
        <path d="M370 190 C310 215, 285 270, 290 360 C365 320, 395 260, 370 190 Z" fill="var(--sb-accent)" opacity="0.45" />
        <circle cx="430" cy="140" r="28" fill="color-mix(in srgb, var(--sb-primary) 24%, transparent)" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 600 480" role="img" aria-label={title} preserveAspectRatio="xMidYMid slice">
      <rect width="600" height="480" fill="var(--sb-surface-alt)" />
      <rect x="64" y="64" width="290" height="190" rx="22" fill="var(--sb-primary)" opacity="0.88" />
      <rect x="378" y="64" width="158" height="190" rx="22" fill="var(--sb-surface)" stroke="var(--sb-border)" strokeWidth="2" />
      <rect x="64" y="278" width="176" height="138" rx="22" fill="var(--sb-accent)" opacity="0.82" />
      <rect x="264" y="278" width="272" height="138" rx="22" fill="var(--sb-surface)" stroke="var(--sb-border)" strokeWidth="2" />
      <circle cx="145" cy="158" r="38" fill="rgba(255,255,255,0.22)" />
      <rect x="406" y="106" width="102" height="14" rx="7" fill="var(--sb-primary)" opacity="0.5" />
      <rect x="406" y="136" width="76" height="12" rx="6" fill="var(--sb-border)" />
      <rect x="298" y="318" width="190" height="16" rx="8" fill="var(--sb-ink)" opacity="0.16" />
      <rect x="298" y="350" width="140" height="12" rx="6" fill="var(--sb-border)" />
    </svg>
  );
};

export default function SiteMedia({ src, alt = '', className = '', loading = 'lazy' }: ArtworkProps) {
  const clean = String(src || '').trim();
  if (!clean || clean.startsWith('artwork:')) {
    return (
      <div className={className} style={{ width: '100%', height: '100%' }}>
        {renderArtworkSvg(clean || 'artwork:studio-hero', alt || 'تصویر نمایشی')}
      </div>
    );
  }
  const normalized = normalizePublicAssetUrl(clean);
  if (!normalized) {
    return (
      <div className={className} style={{ width: '100%', height: '100%' }}>
        {renderArtworkSvg('artwork:studio-hero', alt || 'تصویر')}
      </div>
    );
  }
  return (
    <img
      src={normalized}
      alt={alt}
      className={className}
      loading={loading}
      decoding="async"
    />
  );
}
