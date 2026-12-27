import type { SiteSectionBlock, SiteTemplateDefinition, SiteTemplateKey } from './siteBuilderTypes';

const makeCommonPolicyPage = (brandName: string, contactSlug = '#contact'): SiteTemplateDefinition['pages'][number] => ({
  slug: 'policy',
  title: 'قوانین و حریم خصوصی',
  page_type: 'policy',
  is_in_nav: false,
  sort_order: 60,
  seo_meta: {
    title: `قوانین و حریم خصوصی | ${brandName}`,
    description: 'شرایط استفاده، ثبت سفارش، تعویض و حفاظت از اطلاعات مشتریان.',
  },
  blocks: [
    {
      id: 'policy-text',
      type: 'rich_text',
      data: {
        title: 'قوانین استفاده و حریم خصوصی',
        paragraphs: [
          'اطلاعات تماس و سفارش مشتریان صرفاً برای هماهنگی، پیگیری درخواست و پشتیبانی استفاده می‌شود و در اختیار هیچ شخص ثالثی قرار نمی‌گیرد.',
          'برای آگاهی از آخرین وضعیت موجودی، تعرفه و زمان تحویل یا رزرو، می‌توانید پیش از ثبت نهایی از طریق شماره‌های تماس یا پیام‌رسان‌های درج‌شده در صفحهٔ تماس با ما هماهنگ کنید.',
          'در صورت نیاز به تغییر زمان، اصلاح سفارش یا بررسی شرایط مرجوعی و گارانتی، تیم پشتیبانی در ساعات کاری پاسخگوی شماست.',
        ],
        note: 'می‌توانید این متن را متناسب با مقررات و نماد اعتماد کسب‌وکار خود ویرایش کنید.',
      },
    },
    {
      id: 'policy-cta',
      type: 'cta_banner',
      data: {
        title: 'سوالی دربارهٔ شرایط سفارش دارید؟',
        subtitle: 'پشتیبانی ما آمادهٔ پاسخگویی سریع به پرسش‌های شماست.',
        ctaLabel: 'تماس با ما',
        ctaHref: contactSlug,
      },
    },
  ],
});

const FASHION_TEMPLATE: SiteTemplateDefinition = {
  key: 'fashion',
  name: 'نگار',
  industry: 'پوشاک و بوتیک',
  tagline: 'کالکشن‌محور، ادیتوریال و الهام‌گرفته از مجله‌های مد',
  description: 'مناسب مزون‌ها، بوتیک‌های پوشاک، کیف و کفش و برندهای لباس با تأکید بر تصاویر عمودی لوک‌بوک و تایپوگرافی شاخص.',
  signatureBadges: ['هدر وسط‌چین', 'کارت عمودی ۳:۴', 'خط‌کشی ظریف مجله‌ای'],
  previewColors: ['#1c1917', '#b48a64', '#faf7f2'],
  defaultTheme: {
    paletteKey: 'obsidian_sand',
    colorMode: 'light',
    headerStyle: 'centered_editorial',
    heroStyle: 'split_editorial',
    cardStyle: 'editorial_portrait',
    radiusPreset: 'sharp',
    surfaceStyle: 'hairline_editorial',
    density: 'airy',
    patternStyle: 'linen_warm',
    typographyStyle: 'editorial',
  },
  defaultHeader: {
    showLogo: true,
    showSearch: true,
    sticky: true,
    ctaLabel: 'مشاهده کالکشن',
    ctaHref: '#products',
    extraLinks: [],
  },
  defaultFooter: {
    summary: 'طراحی و عرضهٔ پوشاک معاصر با دوخت دقیق، پارچه‌های طبیعی و ارسال به سراسر کشور.',
    phone: '021-88001122',
    address: 'تهران، خیابان فرشته، پلاک ۲۸',
    trustBadgeText: 'ضمانت تعویض سایز تا ۷ روز پس از تحویل',
    copyrightText: 'تمامی حقوق برای مزون و بوتیک نگار محفوظ است.',
    showBrandCredit: true,
    links: [
      { label: 'کالکشن فصل', href: '#products' },
      { label: 'درباره برند', href: '#about' },
      { label: 'قوانین و ارسال', href: '#policy' },
    ],
    socials: [
      { network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/negar.boutique' },
      { network: 'telegram', label: 'تلگرام', url: 'https://t.me/negar_boutique' },
      { network: 'whatsapp', label: 'واتس‌اپ', url: 'https://wa.me/989120000000' },
    ],
  },
  defaultSeo: {
    titleSuffix: 'بوتیک نگار',
    description: 'خرید آنلاین و مشاهدهٔ کالکشن فصل پوشاک، مانتو، پیراهن و اکسسوری با ارسال سریع.',
  },
  defaultStoreConfig: {
    showPrices: true,
    currencyLabel: 'تومان',
    ctaMode: 'whatsapp',
    ctaLabel: 'استعلام سایز و سفارش',
    contactPhone: '+989120000000',
    whatsappNumber: '989120000000',
  },
  pages: [
    {
      slug: 'home',
      title: 'صفحهٔ اصلی',
      page_type: 'home',
      is_in_nav: true,
      sort_order: 10,
      seo_meta: {
        title: 'بوتیک نگار | کالکشن فصل پوشاک مدرن',
        description: 'جدیدترین طراحی‌های پوشاک فصل با پارچه‌های طبیعی و برش استاندارد.',
      },
      blocks: [
        {
          id: 'fashion-hero',
          type: 'hero',
          data: {
            variant: 'split_editorial',
            eyebrow: 'کالکشن پاییز و زمستان',
            title: 'سادگی ماندگار، دوخته شده برای هر روز',
            subtitle: 'برش‌های آزاد، الیاف طبیعی لینن و پشم و پالت رنگی الهام‌گرفته از زمین. هر قطعه با دقت و در تیراژ محدود آماده می‌شود.',
            imageUrl: 'artwork:fashion-hero',
            secondaryImageUrl: 'artwork:fashion-coat',
            ctaLabel: 'مشاهده کالکشن',
            ctaHref: '#products',
            secondaryCtaLabel: 'داستان برند',
            secondaryCtaHref: '#about',
            highlights: [
              { label: 'ارسال سریع', value: 'سراسر ایران' },
              { label: 'تعویض سایز', value: '۷ روز بدون قید' },
            ],
          },
        },
        {
          id: 'fashion-cats',
          type: 'categories',
          data: {
            title: 'دسته‌بندی‌های فصل',
            subtitle: 'استایل روزمره تا مجلسی را یکجا مرور کنید',
            items: [
              { title: 'مانتو و کت', subtitle: 'برش‌های ساختاریافته', imageUrl: 'artwork:fashion-coat', countLabel: '۱۸ مدل' },
              { title: 'پیراهن و شومیز', subtitle: 'لینن و نخ تنفس‌پذیر', imageUrl: 'artwork:fashion-dress', countLabel: '۲۴ مدل' },
              { title: 'شلوار و دامن', subtitle: 'راحتی و ایستایی عالی', imageUrl: 'artwork:fashion-pants', countLabel: '۱۴ مدل' },
              { title: 'شال و اکسسوری', subtitle: 'تکمیل‌کنندهٔ استایل', imageUrl: 'artwork:fashion-scarf', countLabel: '۱۹ مدل' },
            ],
          },
        },
        {
          id: 'fashion-products',
          type: 'product_grid',
          data: {
            title: 'منتخب کالکشن جدید',
            subtitle: 'محصولات واقعی سازمان شما به‌صورت خودکار اینجا نمایش داده می‌شوند',
            source: 'hybrid',
            cardStyle: 'editorial_portrait',
            columns: 4,
            limit: 8,
            showSearch: true,
            showCategoryTabs: true,
            ctaLabel: 'مشاهده و سفارش',
            items: [
              { title: 'کت اورسایز لینن سند', category: 'مانتو و کت', price: 2480000, badge: 'جدید', imageUrl: 'artwork:fashion-coat', shortDescription: 'لینن شسته با آستر نخی و جیب‌های مخفی' },
              { title: 'پیراهن ماکسی کرم', category: 'پیراهن و شومیز', price: 1890000, badge: 'پرفروش', imageUrl: 'artwork:fashion-dress', shortDescription: 'تن‌خور آزاد مناسب مهمانی و روزمره' },
              { title: 'شلوار راسته فاستونی', category: 'شلوار و دامن', price: 1650000, imageUrl: 'artwork:fashion-pants', shortDescription: 'کمر بلند با ایستایی رسمی و راحت' },
              { title: 'شال کشمیر طوسی گرم', category: 'شال و اکسسوری', price: 780000, badge: 'محدود', imageUrl: 'artwork:fashion-scarf', shortDescription: 'نرم و سبک برای ترکیب‌های مینیمال' },
            ],
          },
        },
        {
          id: 'fashion-features',
          type: 'features',
          data: {
            title: 'چرا مشتریان نگار برمی‌گردند؟',
            columns: 3,
            items: [
              { icon: 'sparkle', title: 'پارچه‌های طبیعی منتخب', description: 'انتخاب پارچه از کارگاه‌های معتبر با ثبات رنگ و شست‌وشوی آسان.' },
              { icon: 'check', title: 'دوخت تمیز و تیراژ محدود', description: 'کنترل کیفیت تک‌به‌تک پیش از بسته‌بندی و ارسال.' },
              { icon: 'swap', title: 'مشاوره سایز و تعویض آسان', description: 'راهنمای دقیق اندازه‌گیری و امکان تعویض سایز تا ۷ روز.' },
            ],
          },
        },
        {
          id: 'fashion-gallery',
          type: 'gallery',
          data: {
            title: 'لوک‌بوک فصل',
            subtitle: 'الهام‌هایی برای ست‌کردن رنگ‌ها و لایه‌های پاییزی',
            layout: 'editorial',
            images: [
              { imageUrl: 'artwork:fashion-hero', caption: 'ترکیب مونوکروم گرم', alt: 'لوک‌بوک مونوکروم گرم' },
              { imageUrl: 'artwork:fashion-coat', caption: 'کت ساختاریافته', alt: 'کت ساختاریافته' },
              { imageUrl: 'artwork:fashion-dress', caption: 'لینن طبیعی تابستانه', alt: 'پیراهن لینن' },
              { imageUrl: 'artwork:fashion-scarf', caption: 'جزئیات ظریف اکسسوری', alt: 'شال و اکسسوری' },
            ],
          },
        },
        {
          id: 'fashion-reviews',
          type: 'testimonials',
          data: {
            title: 'تجربهٔ خریداران',
            items: [
              { name: 'سارا رضایی', role: 'تهران', quote: 'کیفیت دوخت و ایستایی کت دقیقاً مثل عکس‌ها بود و بسته‌بندی فوق‌العاده مرتبی داشت.', rating: 5 },
              { name: 'مریم شریفی', role: 'اصفهان', quote: 'راهنمایی برای انتخاب سایز خیلی دقیق بود؛ اولین بار است خرید آنلاین لباس این‌قدر مطمئن بوده.', rating: 5 },
              { name: 'الهام نوری', role: 'شیراز', quote: 'پارچه لینن بعد از شست‌وشو اصلاً تغییر فرم نداد و ارسال دو روزه به دستم رسید.', rating: 5 },
            ],
          },
        },
        {
          id: 'fashion-faq',
          type: 'faq',
          data: {
            title: 'پرسش‌های متداول خرید',
            items: [
              { question: 'شرایط تعویض سایز چیست؟', answer: 'تا ۷ روز پس از تحویل، در صورت استفاده‌نشدن و حفظ تگ لباس، امکان تعویض سایز وجود دارد.' },
              { question: 'زمان ارسال سفارش‌ها چقدر است؟', answer: 'سفارش‌های تهران ظرف ۲۴ تا ۴۸ ساعت با پیک و سفارش‌های شهرستان طی ۳ تا ۵ روز کاری با پست پیشتاز ارسال می‌شوند.' },
              { question: 'چطور از سایز مناسب مطمئن شوم؟', answer: 'می‌توانید قبل از سفارش اندازهٔ سینه و قد دلخواهتان را در واتس‌اپ بفرستید تا راهنمایی‌تان کنیم.' },
            ],
          },
        },
      ],
    },
    {
      slug: 'shop',
      title: 'فروشگاه',
      page_type: 'shop',
      is_in_nav: true,
      sort_order: 20,
      seo_meta: { title: 'فروشگاه | بوتیک نگار', description: 'تمام مدل‌های موجود با امکان جست‌وجو و فیلتر دسته‌بندی.' },
      blocks: [
        {
          id: 'fashion-shop-grid',
          type: 'product_grid',
          data: {
            title: 'همهٔ محصولات',
            subtitle: 'بر اساس دسته‌بندی یا نام محصول جست‌وجو کنید',
            source: 'hybrid',
            cardStyle: 'editorial_portrait',
            columns: 4,
            limit: 24,
            showSearch: true,
            showCategoryTabs: true,
            ctaLabel: 'مشاهده و سفارش',
            items: [
              { title: 'کت اورسایز لینن سند', category: 'مانتو و کت', price: 2480000, badge: 'جدید', imageUrl: 'artwork:fashion-coat' },
              { title: 'پیراهن ماکسی کرم', category: 'پیراهن و شومیز', price: 1890000, imageUrl: 'artwork:fashion-dress' },
              { title: 'شلوار راسته فاستونی', category: 'شلوار و دامن', price: 1650000, imageUrl: 'artwork:fashion-pants' },
              { title: 'شال کشمیر طوسی گرم', category: 'شال و اکسسوری', price: 780000, imageUrl: 'artwork:fashion-scarf' },
            ],
          },
        },
      ],
    },
    {
      slug: 'about',
      title: 'درباره ما',
      page_type: 'about',
      is_in_nav: true,
      sort_order: 30,
      seo_meta: { title: 'درباره ما | بوتیک نگار' },
      blocks: [
        {
          id: 'fashion-about-text',
          type: 'rich_text',
          data: {
            title: 'داستان بوتیک نگار',
            paragraphs: [
              'بوتیک نگار با هدف طراحی پوشاکی آرام، کاربردی و بادوام راه‌اندازی شد؛ لباس‌هایی که به‌جای دنبال‌کردن ترندهای کوتاه‌مدت، سال‌ها در کمد شما می‌مانند.',
              'تمام الگوها توسط تیم طراحی داخلی آزموده می‌شوند و در کارگاه‌های منتخب با تیراژ کنترل‌شده تولید می‌گردند تا هم دوخت دقیق باشد و هم هر مدل اصالت خود را حفظ کند.',
            ],
          },
        },
        {
          id: 'fashion-about-stats',
          type: 'stats',
          data: {
            items: [
              { value: '۱۲+', label: 'کالکشن فصلی' },
              { value: '۴٬۵۰۰+', label: 'مشتری همراه' },
              { value: '۹۸٪', label: 'رضایت از کیفیت دوخت' },
              { value: '۷ روز', label: 'مهلت تعویض سایز' },
            ],
          },
        },
      ],
    },
    {
      slug: 'contact',
      title: 'تماس با ما',
      page_type: 'contact',
      is_in_nav: true,
      sort_order: 40,
      seo_meta: { title: 'تماس با ما | بوتیک نگار' },
      blocks: [
        {
          id: 'fashion-contact-map',
          type: 'contact_map',
          data: {
            title: 'همراه شما در شوروم و آنلاین',
            subtitle: 'برای مشاورهٔ سایز، رزرو بازدید حضوری یا پیگیری سفارش با ما در تماس باشید.',
            phone: '021-88001122',
            whatsapp: '989120000000',
            address: 'تهران، خیابان فرشته، پلاک ۲۸، واحد ۳',
            hours: 'شنبه تا پنجشنبه، ساعت ۱۱ تا ۲۰',
            point: { lat: 35.788, lng: 51.419 },
            socials: [
              { network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/negar.boutique' },
              { network: 'telegram', label: 'تلگرام', url: 'https://t.me/negar_boutique' },
            ],
          },
        },
      ],
    },
    makeCommonPolicyPage('بوتیک نگار'),
  ],
};

const JEWELRY_TEMPLATE: SiteTemplateDefinition = {
  key: 'jewelry',
  name: 'زرین',
  industry: 'بدلیجات و زیورآلات',
  tagline: 'لوکس، مینیمال و درخشنده با قاب‌های ظریف و فضای تنفس بالا',
  description: 'ویژهٔ گالری‌های بدلیجات استیل، اکسسوری ظریف، ساعت و هدیه با چیدمان وسط‌چین و تأکید روی جزئیات هر قطعه.',
  signatureBadges: ['قوس لوکس وسط‌چین', 'کارت قاب‌دار ظریف', 'پالت شامپاینی'],
  previewColors: ['#8f6928', '#272019', '#fcfaf5'],
  defaultTheme: {
    paletteKey: 'champagne_noir',
    colorMode: 'light',
    headerStyle: 'split_minimal',
    heroStyle: 'centered_luxury',
    cardStyle: 'luxury_framed',
    radiusPreset: 'refined',
    surfaceStyle: 'hairline_editorial',
    density: 'airy',
    patternStyle: 'soft_mesh',
    typographyStyle: 'luxury_light',
  },
  defaultHeader: {
    showLogo: true,
    showSearch: true,
    sticky: true,
    ctaLabel: 'دیدن گالری',
    ctaHref: '#products',
    extraLinks: [],
  },
  defaultFooter: {
    summary: 'زیورآلات رنگ‌ثابت، ضدحساسیت و هدیه‌پیچ اختصاصی برای لحظه‌های ماندگار.',
    phone: '021-88773344',
    address: 'تهران، بلوار اندرزگو، مرکز خرید آریا، طبقه اول',
    trustBadgeText: 'ضمانت ثبات رنگ و بسته‌بندی هدیهٔ رایگان',
    copyrightText: 'تمامی حقوق برای گالری زرین محفوظ است.',
    showBrandCredit: true,
    links: [
      { label: 'مجموعه‌ها', href: '#products' },
      { label: 'راهنمای نگهداری', href: '#faq' },
      { label: 'قوانین گارانتی', href: '#policy' },
    ],
    socials: [
      { network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/zarin.jewelry' },
      { network: 'whatsapp', label: 'واتس‌اپ', url: 'https://wa.me/989121112233' },
    ],
  },
  defaultSeo: {
    titleSuffix: 'گالری زرین',
    description: 'خرید بدلیجات و زیورآلات رنگ‌ثابت استیل و ژوپینگ با ضمانت کیفیت و ارسال فوری.',
  },
  defaultStoreConfig: {
    showPrices: true,
    currencyLabel: 'تومان',
    ctaMode: 'whatsapp',
    ctaLabel: 'سفارش و بسته‌بندی هدیه',
    contactPhone: '+989121112233',
    whatsappNumber: '989121112233',
  },
  pages: [
    {
      slug: 'home',
      title: 'صفحهٔ اصلی',
      page_type: 'home',
      is_in_nav: true,
      sort_order: 10,
      seo_meta: { title: 'گالری زرین | بدلیجات و زیورآلات ظریف و رنگ‌ثابت' },
      blocks: [
        {
          id: 'jewel-hero',
          type: 'hero',
          data: {
            variant: 'centered_luxury',
            eyebrow: 'مجموعهٔ ظرافت ۲۰۲۶',
            title: 'درخشش ظریف، امضای شخصی شما',
            subtitle: 'گردنبند، گوشواره و دستبندهای استیل آبکاری‌شده با ضمانت ثبات رنگ و ضدحساسیت؛ همراه با جعبهٔ هدیهٔ اختصاصی.',
            imageUrl: 'artwork:jewelry-ring',
            ctaLabel: 'مشاهده کلکسیون',
            ctaHref: '#products',
            secondaryCtaLabel: 'مشاوره هدیه',
            secondaryCtaHref: '#contact',
          },
        },
        {
          id: 'jewel-cats',
          type: 'categories',
          data: {
            title: 'مجموعه‌های برگزیده',
            items: [
              { title: 'گردنبند و پلاک', subtitle: 'زنجیرهای ظریف و لایه‌ای', imageUrl: 'artwork:jewelry-necklace', countLabel: '۳۲ مدل' },
              { title: 'انگشتر مینیمال', subtitle: 'فری‌سایز و آبکاری طلا', imageUrl: 'artwork:jewelry-ring', countLabel: '۲۶ مدل' },
              { title: 'گوشواره مروارید', subtitle: 'سبک و مناسب استفاده روزانه', imageUrl: 'artwork:jewelry-earring', countLabel: '۲۱ مدل' },
              { title: 'ست هدیه', subtitle: 'بسته‌بندی لوکس آماده تقدیم', imageUrl: 'artwork:jewelry-set', countLabel: '۱۲ ست' },
            ],
          },
        },
        {
          id: 'jewel-products',
          type: 'product_grid',
          data: {
            title: 'تازه‌ترین قطعه‌های گالری',
            subtitle: 'همهٔ کارها ضدحساسیت، بدون نیکل و دارای ضمانت رنگ‌ثابت هستند',
            source: 'hybrid',
            cardStyle: 'luxury_framed',
            columns: 3,
            limit: 6,
            showSearch: true,
            showCategoryTabs: true,
            ctaLabel: 'استعلام و سفارش',
            items: [
              { title: 'گردنبند مروارید پرورشی مینیاتور', category: 'گردنبند و پلاک', price: 690000, badge: 'پرفروش', imageUrl: 'artwork:jewelry-necklace', shortDescription: 'استیل ۳۱۶L آبکاری طلای ۱۸ عیار' },
              { title: 'انگشتر سولیتر ظریف شامپاینی', category: 'انگشتر مینیمال', price: 420000, badge: 'جدید', imageUrl: 'artwork:jewelry-ring', shortDescription: 'مقاوم در برابر آب و عطر' },
              { title: 'گوشواره حلقه‌ای بافت‌دار', category: 'گوشواره مروارید', price: 540000, imageUrl: 'artwork:jewelry-earring', shortDescription: 'فوق‌العاده سبک با قفل مطمئن' },
            ],
          },
        },
        {
          id: 'jewel-features',
          type: 'features',
          data: {
            title: 'تضمین کیفیت زرین',
            columns: 4,
            items: [
              { icon: 'shield', title: 'استیل رنگ‌ثابت', description: 'آبکاری PVD مقاوم در استفادهٔ روزمره.' },
              { icon: 'heart', title: 'ضدحساسیت', description: 'فاقد نیکل و مناسب پوست‌های حساس.' },
              { icon: 'gift', title: 'بسته‌بندی هدیه', description: 'جعبه مخملی و کارت پیام اختصاصی رایگان.' },
              { icon: 'truck', title: 'ارسال مطمئن', description: 'تحویل سریع با بسته‌بندی ضربه‌گیر.' },
            ],
          },
        },
        {
          id: 'jewel-faq',
          type: 'faq',
          data: {
            title: 'نگهداری و گارانتی زیورآلات',
            items: [
              { question: 'آیا این کارها در تماس با آب سیاه می‌شوند؟', answer: 'تمام قطعات استیل ۳۱۶L در برابر شست‌وشوی روزمره مقاوم‌اند؛ برای دوام بیشتر، پس از تماس با مواد شوینده با دستمال نرم خشک شوند.' },
              { question: 'آیا امکان ارسال مستقیم به‌عنوان هدیه هست؟', answer: 'بله، فاکتور قیمت داخل جعبه قرار نمی‌گیرد و کارت پیام دست‌نویس شما به‌صورت رایگان اضافه می‌شود.' },
            ],
          },
        },
      ],
    },
    {
      slug: 'shop',
      title: 'گالری محصولات',
      page_type: 'shop',
      is_in_nav: true,
      sort_order: 20,
      seo_meta: { title: 'گالری محصولات | زرین' },
      blocks: [
        {
          id: 'jewel-all-products',
          type: 'product_grid',
          data: {
            title: 'کلکسیون کامل',
            source: 'hybrid',
            cardStyle: 'luxury_framed',
            columns: 3,
            limit: 24,
            showSearch: true,
            showCategoryTabs: true,
            items: [
              { title: 'گردنبند مروارید پرورشی مینیاتور', category: 'گردنبند و پلاک', price: 690000, imageUrl: 'artwork:jewelry-necklace' },
              { title: 'انگشتر سولیتر ظریف شامپاینی', category: 'انگشتر مینیمال', price: 420000, imageUrl: 'artwork:jewelry-ring' },
              { title: 'گوشواره حلقه‌ای بافت‌دار', category: 'گوشواره مروارید', price: 540000, imageUrl: 'artwork:jewelry-earring' },
            ],
          },
        },
      ],
    },
    {
      slug: 'contact',
      title: 'تماس با ما',
      page_type: 'contact',
      is_in_nav: true,
      sort_order: 30,
      seo_meta: { title: 'تماس با ما | گالری زرین' },
      blocks: [
        {
          id: 'jewel-contact',
          type: 'contact_map',
          data: {
            title: 'ارتباط با گالری زرین',
            phone: '021-88773344',
            whatsapp: '989121112233',
            address: 'تهران، بلوار اندرزگو، مرکز خرید آریا، طبقه اول',
            hours: 'همه‌روزه ساعت ۱۰:۳۰ تا ۲۱:۳۰',
            point: { lat: 35.804, lng: 51.454 },
            socials: [{ network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/zarin.jewelry' }],
          },
        },
      ],
    },
    makeCommonPolicyPage('گالری زرین'),
  ],
};

const REAL_ESTATE_TEMPLATE: SiteTemplateDefinition = {
  key: 'real_estate',
  name: 'بام',
  industry: 'مشاوره املاک',
  tagline: 'ساختاریافته، اعتمادساز و متمرکز بر جست‌وجوی فایل‌های ملکی',
  description: 'مناسب دپارتمان‌های املاک، پروژه‌های پیش‌فروش و مشاوران تخصصی با کارت‌های مشخصات‌محور (متراژ، اتاق، محله، قیمت).',
  signatureBadges: ['هیرو جست‌وجومحور', 'کارت مشخصات ملک', 'شبکهٔ معماری'],
  previewColors: ['#0f5132', '#b08949', '#f6f8f6'],
  defaultTheme: {
    paletteKey: 'emerald_stone',
    colorMode: 'light',
    headerStyle: 'classic_inline',
    heroStyle: 'search_spotlight',
    cardStyle: 'spec_card',
    radiusPreset: 'refined',
    surfaceStyle: 'soft_elevated',
    density: 'balanced',
    patternStyle: 'architectural_grid',
    typographyStyle: 'modern_bold',
  },
  defaultHeader: {
    showLogo: true,
    showSearch: false,
    sticky: true,
    ctaLabel: 'ثبت درخواست مشاوره',
    ctaHref: '#contact',
    extraLinks: [],
  },
  defaultFooter: {
    summary: 'مشاورهٔ شفاف خرید، فروش، رهن و اجارهٔ املاک مسکونی و اداری با ارزیابی حقوقی و قیمت‌گذاری واقعی.',
    phone: '021-22334455',
    address: 'تهران، سعادت‌آباد، بلوار فرهنگ، پلاک ۱۴',
    trustBadgeText: 'دارای مجوز رسمی اتحادیهٔ مشاوران املاک',
    copyrightText: 'تمامی حقوق برای گروه املاک بام محفوظ است.',
    showBrandCredit: true,
    links: [
      { label: 'فایل‌های ویژه', href: '#listings' },
      { label: 'خدمات حقوقی', href: '#services' },
      { label: 'تماس و بازدید', href: '#contact' },
    ],
    socials: [
      { network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/bam.realestate' },
      { network: 'telegram', label: 'کانال فایل‌ها', url: 'https://t.me/bam_realestate' },
      { network: 'whatsapp', label: 'واتس‌اپ', url: 'https://wa.me/989122223344' },
    ],
  },
  defaultSeo: {
    titleSuffix: 'گروه املاک بام',
    description: 'خرید، فروش و اجارهٔ آپارتمان، ویلا و دفتر کار با کارشناسی دقیق قیمت و مشاورهٔ رایگان.',
  },
  defaultStoreConfig: {
    showPrices: true,
    currencyLabel: 'تومان',
    ctaMode: 'call',
    ctaLabel: 'هماهنگی بازدید',
    contactPhone: '+982122334455',
    whatsappNumber: '989122223344',
  },
  pages: [
    {
      slug: 'home',
      title: 'صفحهٔ اصلی',
      page_type: 'home',
      is_in_nav: true,
      sort_order: 10,
      seo_meta: { title: 'گروه املاک بام | مشاوره تخصصی خرید، فروش و اجاره ملک' },
      blocks: [
        {
          id: 're-hero',
          type: 'hero',
          data: {
            variant: 'search_spotlight',
            eyebrow: 'مشاورهٔ تخصصی املاک',
            title: 'خانهٔ بعدی خود را با اطمینان انتخاب کنید',
            subtitle: 'بررسی دقیق سند، قیمت‌گذاری کارشناسی و دسترسی به فایل‌های واقعی و به‌روز در بهترین محله‌ها.',
            imageUrl: 'artwork:realestate-villa',
            searchPlaceholder: 'جست‌وجو بر اساس محله، متراژ یا نوع ملک…',
            ctaLabel: 'دیدن فایل‌های ویژه',
            ctaHref: '#listings',
            secondaryCtaLabel: 'سپردن ملک',
            secondaryCtaHref: '#contact',
            highlights: [
              { label: 'فایل فعال و تأییدشده', value: '۲۴۰+' },
              { label: 'سابقهٔ فعالیت', value: '۱۲ سال' },
              { label: 'معاملهٔ موفق', value: '۱٬۱۸۰+' },
            ],
          },
        },
        {
          id: 're-listings',
          type: 'showcase_cards',
          data: {
            title: 'فایل‌های ویژهٔ این هفته',
            subtitle: 'برای بازدید حضوری یا دریافت فایل‌های مشابه با مشاوران ما تماس بگیرید',
            cardStyle: 'spec_card',
            columns: 3,
            items: [
              {
                badge: 'فروش ویژه',
                title: 'آپارتمان ۱۴۰ متری کلیدنخورده',
                subtitle: 'سعادت‌آباد، بلوار دریا',
                meta: 'تک‌واحدی • نورگیر دوطرفه',
                priceText: '۲۱٬۸۰۰٬۰۰۰٬۰۰۰ تومان',
                imageUrl: 'artwork:realestate-apt',
                specs: ['۱۴۰ متر', '۳ خواب', 'طبقه ۴', '۲ پارکینگ'],
                ctaLabel: 'هماهنگی بازدید',
                href: '#contact',
              },
              {
                badge: 'رهن کامل',
                title: 'واحد اداری مدرن ۱۱۰ متری',
                subtitle: 'ونک، خیابان ملاصدرا',
                meta: 'موقعیت اداری • لابی من ۲۴ ساعته',
                priceText: '۲٬۴۰۰٬۰۰۰٬۰۰۰ تومان رهن',
                imageUrl: 'artwork:realestate-office',
                specs: ['۱۱۰ متر', '۳ اتاق', 'طبقه ۲', 'آسانسور'],
                ctaLabel: 'دریافت جزئیات',
                href: '#contact',
              },
              {
                badge: 'مشارکت و ویلا',
                title: 'ویلا دوبلکس شهرکی با استخر',
                subtitle: 'لواسان بزرگ',
                meta: 'سند تک‌برگ • چشم‌انداز کوهستان',
                priceText: 'توافقی — تماس بگیرید',
                imageUrl: 'artwork:realestate-villa',
                specs: ['۳۲۰ متر زمین', '۴ خواب', 'استخر سرپوشیده'],
                ctaLabel: 'تماس با کارشناس',
                href: '#contact',
              },
            ],
          },
        },
        {
          id: 're-stats',
          type: 'stats',
          data: {
            items: [
              { value: '۲۴۰+', label: 'فایل تأییدشده' },
              { value: '۱۲ سال', label: 'تجربهٔ بازار ملک' },
              { value: '۱۰۰٪', label: 'استعلام حقوقی و ثبتی' },
              { value: '۴۸ ساعت', label: 'میانگین زمان کارشناسی' },
            ],
          },
        },
        {
          id: 're-services',
          type: 'features',
          data: {
            title: 'خدمات تخصصی دپارتمان بام',
            columns: 3,
            items: [
              { icon: 'shield', title: 'بررسی حقوقی و سند', description: 'استعلام اصالت اسناد، پایان‌کار و تنظیم قرارداد شفاف با نظارت کارشناس حقوقی.' },
              { icon: 'chart', title: 'قیمت‌گذاری واقعی', description: 'تحلیل معاملات اخیر همان محله برای جلوگیری از خرید گران یا فروش زیر قیمت.' },
              { icon: 'key', title: 'مدیریت صفر تا صد بازدید', description: 'فیلتر هوشمند گزینه‌ها و هماهنگی زمان بازدید بدون اتلاف وقت شما.' },
            ],
          },
        },
        {
          id: 're-faq',
          type: 'faq',
          data: {
            title: 'پرسش‌های متداول خریداران و مالکان',
            items: [
              { question: 'چطور می‌توانم ملک خودم را برای فروش یا اجاره بسپارم؟', answer: 'با تماس یا ارسال مشخصات و تصاویر اولیه، کارشناس منطقه ظرف ۲۴ ساعت برای بازدید و قیمت‌گذاری هماهنگ می‌کند.' },
              { question: 'آیا هزینهٔ کارشناسی اولیه رایگان است؟', answer: 'بله، مشاوره و ارزیابی اولیهٔ ارزش ملک بدون دریافت هزینه انجام می‌شود.' },
            ],
          },
        },
        {
          id: 're-cta',
          type: 'cta_banner',
          data: {
            eyebrow: 'مشاوره رایگان',
            title: 'ملک مورد نظرتان را پیدا نکردید؟',
            subtitle: 'نیاز، بودجه و محلهٔ دلخواهتان را اعلام کنید تا بهترین فایل‌های جدید را پیش از انتشار عمومی برایتان ارسال کنیم.',
            ctaLabel: 'درخواست معرفی فایل',
            ctaHref: '#contact',
          },
        },
      ],
    },
    {
      slug: 'listings',
      title: 'فایل‌های ملک',
      page_type: 'shop',
      is_in_nav: true,
      sort_order: 20,
      seo_meta: { title: 'فایل‌های ملک | گروه املاک بام' },
      blocks: [
        {
          id: 're-products-live',
          type: 'product_grid',
          data: {
            title: 'آرشیو فایل‌های ثبت‌شده',
            subtitle: 'فایل‌های ملکی ثبت‌شده در بخش محصولات/خدمات سازمان اینجا نیز به‌روزرسانی می‌شوند',
            source: 'hybrid',
            cardStyle: 'spec_card',
            columns: 3,
            limit: 18,
            showSearch: true,
            showCategoryTabs: true,
            ctaLabel: 'جزئیات و بازدید',
            items: [
              { title: 'آپارتمان ۱۴۰ متری کلیدنخورده — سعادت‌آباد', category: 'مسکونی', priceText: '۲۱٬۸۰۰ م‌تومان', imageUrl: 'artwork:realestate-apt', specs: [{ label: 'متراژ', value: '۱۴۰ متر' }, { label: 'خواب', value: '۳ خواب' }] },
              { title: 'واحد اداری مدرن ۱۱۰ متری — ونک', category: 'اداری', priceText: '۲٬۴۰۰ م‌تومان رهن', imageUrl: 'artwork:realestate-office', specs: [{ label: 'متراژ', value: '۱۱۰ متر' }, { label: 'اتاق', value: '۳ اتاق' }] },
            ],
          },
        },
      ],
    },
    {
      slug: 'contact',
      title: 'تماس و دفتر',
      page_type: 'contact',
      is_in_nav: true,
      sort_order: 30,
      seo_meta: { title: 'تماس با گروه املاک بام' },
      blocks: [
        {
          id: 're-contact',
          type: 'contact_map',
          data: {
            title: 'دفتر مرکزی املاک بام',
            phone: '021-22334455',
            whatsapp: '989122223344',
            address: 'تهران، سعادت‌آباد، بلوار فرهنگ، پلاک ۱۴',
            hours: 'همه‌روزه ۹ تا ۲۱',
            point: { lat: 35.783, lng: 51.375 },
            socials: [{ network: 'telegram', label: 'کانال فایل‌های جدید', url: 'https://t.me/bam_realestate' }],
          },
        },
      ],
    },
    makeCommonPolicyPage('گروه املاک بام'),
  ],
};

const ACADEMY_TEMPLATE: SiteTemplateDefinition = {
  key: 'academy',
  name: 'دانا',
  industry: 'آموزشگاه و دوره‌ها',
  tagline: 'ساختاریافته، مدرن و بنتوچیدمان برای معرفی دوره‌ها و جذب هنرجو',
  description: 'مناسب آموزشگاه‌های زبان، برنامه‌نویسی، هنری، فنی و اساتید مستقل با کارت‌های سرفصل و زمان‌بندی ترم‌ها.',
  signatureBadges: ['هیرو بنتو چندکارتی', 'هدر کپسولی شناور', 'پالت کبالت علمی'],
  previewColors: ['#1d4ed8', '#0f766e', '#f7f9fc'],
  defaultTheme: {
    paletteKey: 'cobalt_paper',
    colorMode: 'light',
    headerStyle: 'floating_pill',
    heroStyle: 'bento_showcase',
    cardStyle: 'spec_card',
    radiusPreset: 'soft',
    surfaceStyle: 'soft_elevated',
    density: 'balanced',
    patternStyle: 'subtle_dots',
    typographyStyle: 'modern_bold',
  },
  defaultHeader: {
    showLogo: true,
    showSearch: false,
    sticky: true,
    ctaLabel: 'مشاوره ثبت‌نام',
    ctaHref: '#contact',
    extraLinks: [],
  },
  defaultFooter: {
    summary: 'آموزش مهارت‌محور و پروژه‌محور با اساتید باتجربه، پشتیبانی مستمر و مدرک معتبر پایان‌دوره.',
    phone: '021-66445588',
    address: 'تهران، خیابان انقلاب، نرسیده به میدان فردوسی، پلاک ۱۱۲',
    trustBadgeText: 'ارائه گواهی معتبر پایان‌دوره و پشتیبانی پس از آموزش',
    copyrightText: 'تمامی حقوق برای آموزشگاه دانا محفوظ است.',
    showBrandCredit: true,
    links: [
      { label: 'دوره‌ها', href: '#courses' },
      { label: 'پرسش‌های متداول', href: '#faq' },
      { label: 'مشاوره رایگان', href: '#contact' },
    ],
    socials: [
      { network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/dana.academy' },
      { network: 'telegram', label: 'کانال آموزش', url: 'https://t.me/dana_academy' },
      { network: 'aparat', label: 'آپارات', url: 'https://www.aparat.com/dana_academy' },
    ],
  },
  defaultSeo: {
    titleSuffix: 'آموزشگاه دانا',
    description: 'دوره‌های تخصصی حضوری و آنلاین با اساتید مجرب، تمرین عملی و پشتیبانی مستقیم.',
  },
  defaultStoreConfig: {
    showPrices: true,
    currencyLabel: 'تومان',
    ctaMode: 'inquiry',
    ctaLabel: 'مشاوره و ثبت‌نام',
    contactPhone: '+982166445588',
    whatsappNumber: '989123334455',
  },
  pages: [
    {
      slug: 'home',
      title: 'صفحهٔ اصلی',
      page_type: 'home',
      is_in_nav: true,
      sort_order: 10,
      seo_meta: { title: 'آموزشگاه دانا | دوره‌های تخصصی حضوری و آنلاین' },
      blocks: [
        {
          id: 'ac-hero',
          type: 'hero',
          data: {
            variant: 'bento_showcase',
            eyebrow: 'ثبت‌نام ترم جدید آغاز شد',
            title: 'مهارتی یاد بگیرید که فردا به کارتان می‌آید',
            subtitle: 'کلاس‌های کم‌جمعیت حضوری و آنلاین با تمرکز بر پروژهٔ واقعی، منتورینگ فردی و نقشهٔ راه شفاف.',
            imageUrl: 'artwork:academy-course',
            secondaryImageUrl: 'artwork:academy-workshop',
            ctaLabel: 'مشاهده دوره‌ها',
            ctaHref: '#courses',
            secondaryCtaLabel: 'دریافت مشاوره رایگان',
            secondaryCtaHref: '#contact',
            highlights: [
              { label: 'هنرجوی فارغ‌التحصیل', value: '۶٬۲۰۰+' },
              { label: 'دورهٔ فعال', value: '۱۸ دوره' },
              { label: 'رضایت ترم اخیر', value: '۹۶٪' },
            ],
          },
        },
        {
          id: 'ac-courses',
          type: 'showcase_cards',
          data: {
            title: 'دوره‌های پرمتقاضی ترم جدید',
            subtitle: 'دورهٔ مناسب سطح خود را انتخاب کنید و از جلسهٔ مشاورهٔ رایگان استفاده نمایید',
            cardStyle: 'spec_card',
            columns: 3,
            items: [
              {
                badge: 'حضوری + آنلاین',
                title: 'دورهٔ جامع طراحی رابط کاربری (UI/UX)',
                subtitle: 'مناسب مبتدی تا ورود به بازار کار',
                meta: 'مدرس: مهندس رضایی',
                priceText: '۴٬۹۰۰٬۰۰۰ تومان',
                imageUrl: 'artwork:academy-course',
                specs: ['۴۰ ساعت', '۸ هفته', '۲ پروژه واقعی'],
                ctaLabel: 'ثبت‌نام و مشاوره',
                href: '#contact',
              },
              {
                badge: 'ظرفیت محدود',
                title: 'مکالمهٔ کاربردی زبان انگلیسی (سطح A2–B2)',
                subtitle: 'تمرکز بر مکالمه روزمره و محیط کار',
                meta: 'گروه‌های حداکثر ۱۰ نفره',
                priceText: '۳٬۲۰۰٬۰۰۰ تومان',
                imageUrl: 'artwork:academy-language',
                specs: ['۲۴ جلسه', 'تعیین سطح رایگان', 'گواهی پایان ترم'],
                ctaLabel: 'رزرو تعیین سطح',
                href: '#contact',
              },
              {
                badge: 'کارگاه عملی',
                title: 'بازاریابی محتوا و رشد در اینستاگرام',
                subtitle: 'ویژهٔ صاحبان کسب‌وکار و ادمین‌ها',
                meta: 'با بررسی پیج واقعی هنرجویان',
                priceText: '۳٬۸۵۰٬۰۰۰ تومان',
                imageUrl: 'artwork:academy-workshop',
                specs: ['۲۰ ساعت', 'تمرین هفتگی', 'پشتیبانی ۹۰ روزه'],
                ctaLabel: 'دریافت سرفصل',
                href: '#contact',
              },
            ],
          },
        },
        {
          id: 'ac-features',
          type: 'features',
          data: {
            title: 'روش آموزش در دانا چه فرقی دارد؟',
            columns: 3,
            items: [
              { icon: 'target', title: 'پروژه‌محور از روز اول', description: 'به‌جای حفظ‌کردن تئوری، در طول دوره خروجی واقعی و قابل ارائه می‌سازید.' },
              { icon: 'users', title: 'کلاس‌های کم‌جمعیت', description: 'ظرفیت محدود برای پرسش‌وپاسخ و بازخورد دقیق مدرس روی تمرین‌ها.' },
              { icon: 'award', title: 'مدرک و معرفی مسیر شغلی', description: 'ارائه گواهی معتبر و راهنمایی ساخت نمونه‌کار و مصاحبه.' },
            ],
          },
        },
        {
          id: 'ac-stats',
          type: 'stats',
          data: {
            items: [
              { value: '۶٬۲۰۰+', label: 'هنرجوی موفق' },
              { value: '۱۸', label: 'دورهٔ تخصصی' },
              { value: '۹۶٪', label: 'رضایت از اساتید' },
              { value: '۳۰+', label: 'مدرس و منتور' },
            ],
          },
        },
        {
          id: 'ac-testimonials',
          type: 'testimonials',
          data: {
            title: 'نظر هنرجویان دربارهٔ دوره‌ها',
            items: [
              { name: 'امیرحسین مرادی', role: 'فارغ‌التحصیل دوره UI/UX', quote: 'پشتیبانی بعد از کلاس و بررسی تکالیف باعث شد اولین پروژه فریلنسری‌ام را همان ماه اول بگیرم.', rating: 5 },
              { name: 'نگین کریمی', role: 'هنرجوی زبان', quote: 'فضای کلاس‌ها خیلی صمیمی است و از جلسه دوم واقعاً شروع به صحبت‌کردن کردیم.', rating: 5 },
            ],
          },
        },
        {
          id: 'ac-faq',
          type: 'faq',
          data: {
            title: 'پرسش‌های متداول ثبت‌نام',
            items: [
              { question: 'آیا امکان پرداخت اقساطی شهریه وجود دارد؟', answer: 'بله، برای دوره‌های جامع امکان پرداخت در دو یا سه قسط با هماهنگی واحد آموزش فراهم است.' },
              { question: 'اگر یک جلسه را غیبت کنم چه می‌شود؟', answer: 'ویدیوی ضبط‌شده و تمرین‌های همان جلسه در اختیار شما قرار می‌گیرد تا از روند کلاس عقب نمانید.' },
            ],
          },
        },
      ],
    },
    {
      slug: 'courses',
      title: 'فهرست دوره‌ها',
      page_type: 'shop',
      is_in_nav: true,
      sort_order: 20,
      seo_meta: { title: 'دوره‌ها | آموزشگاه دانا' },
      blocks: [
        {
          id: 'ac-all-courses',
          type: 'product_grid',
          data: {
            title: 'همهٔ دوره‌های آموزشی',
            source: 'hybrid',
            cardStyle: 'spec_card',
            columns: 3,
            limit: 18,
            showSearch: true,
            showCategoryTabs: true,
            ctaLabel: 'مشاهده سرفصل و ثبت‌نام',
            items: [
              { title: 'دوره جامع طراحی UI/UX', category: 'فناوری و طراحی', price: 4900000, imageUrl: 'artwork:academy-course' },
              { title: 'مکالمه کاربردی زبان انگلیسی', category: 'زبان', price: 3200000, imageUrl: 'artwork:academy-language' },
              { title: 'بازاریابی محتوا و اینستاگرام', category: 'کسب‌وکار', price: 3850000, imageUrl: 'artwork:academy-workshop' },
            ],
          },
        },
      ],
    },
    {
      slug: 'contact',
      title: 'مشاوره و تماس',
      page_type: 'contact',
      is_in_nav: true,
      sort_order: 30,
      seo_meta: { title: 'تماس با آموزشگاه دانا' },
      blocks: [
        {
          id: 'ac-contact',
          type: 'contact_map',
          data: {
            title: 'واحد مشاوره و ثبت‌نام',
            phone: '021-66445588',
            whatsapp: '989123334455',
            address: 'تهران، خیابان انقلاب، نرسیده به میدان فردوسی، پلاک ۱۱۲',
            hours: 'شنبه تا پنجشنبه ۹ تا ۱۹',
            point: { lat: 35.701, lng: 51.411 },
            socials: [
              { network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/dana.academy' },
              { network: 'telegram', label: 'تلگرام', url: 'https://t.me/dana_academy' },
            ],
          },
        },
      ],
    },
    makeCommonPolicyPage('آموزشگاه دانا'),
  ],
};

const BEAUTY_SALON_TEMPLATE: SiteTemplateDefinition = {
  key: 'beauty_salon',
  name: 'آرامش',
  industry: 'سالن زیبایی و کلینیک',
  tagline: 'لطیف، ارگانیک و آمادهٔ معرفی منوی خدمات و رزرو نوبت',
  description: 'مناسب سالن‌های زیبایی، کلینیک‌های پوست و مراقبت، اسپا و مراکز مشاوره با فهرست شفاف خدمات، تعرفه و زمان اجرا.',
  signatureBadges: ['فرم ارگانیک و لطیف', 'منوی خدمات و تعرفه', 'پالت رز و مریم‌گلی'],
  previewColors: ['#9d4a60', '#4d7c68', '#fdf8f8'],
  defaultTheme: {
    paletteKey: 'rose_sage',
    colorMode: 'light',
    headerStyle: 'centered_editorial',
    heroStyle: 'split_editorial',
    cardStyle: 'glass_floating',
    radiusPreset: 'organic',
    surfaceStyle: 'glassmorphism',
    density: 'airy',
    patternStyle: 'soft_mesh',
    typographyStyle: 'luxury_light',
  },
  defaultHeader: {
    showLogo: true,
    showSearch: false,
    sticky: true,
    ctaLabel: 'رزرو نوبت',
    ctaHref: '#contact',
    extraLinks: [],
  },
  defaultFooter: {
    summary: 'مراقبت تخصصی پوست، مو و زیبایی در فضایی آرام، بهداشتی و با استفاده از مواد اورجینال.',
    phone: '021-22668899',
    address: 'تهران، نیاوران، خیابان مژده، پلاک ۹',
    trustBadgeText: 'استریل کامل ابزارها و برندهای معتبر جهانی',
    copyrightText: 'تمامی حقوق برای سالن زیبایی آرامش محفوظ است.',
    showBrandCredit: true,
    links: [
      { label: 'منوی خدمات', href: '#services' },
      { label: 'نمونه‌کارها', href: '#gallery' },
      { label: 'رزرو نوبت', href: '#contact' },
    ],
    socials: [
      { network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/aramesh.beauty' },
      { network: 'whatsapp', label: 'رزرو واتس‌اپ', url: 'https://wa.me/989124445566' },
    ],
  },
  defaultSeo: {
    titleSuffix: 'سالن زیبایی آرامش',
    description: 'خدمات تخصصی رنگ و لایت، پوست و فیشیال، ناخن و میکاپ با امکان رزرو و مشاوره.',
  },
  defaultStoreConfig: {
    showPrices: true,
    currencyLabel: 'تومان',
    ctaMode: 'whatsapp',
    ctaLabel: 'رزرو نوبت',
    contactPhone: '+982122668899',
    whatsappNumber: '989124445566',
  },
  pages: [
    {
      slug: 'home',
      title: 'صفحهٔ اصلی',
      page_type: 'home',
      is_in_nav: true,
      sort_order: 10,
      seo_meta: { title: 'سالن زیبایی آرامش | زیبایی طبیعی و مراقبت تخصصی' },
      blocks: [
        {
          id: 'bt-hero',
          type: 'hero',
          data: {
            variant: 'split_editorial',
            eyebrow: 'مراقبت و زیبایی تخصصی',
            title: 'لحظه‌ای آرامش برای درخشش طبیعی شما',
            subtitle: 'تیم متخصص ما در محیطی دنج و کاملاً بهداشتی، خدمات پوست، مو، ناخن و میکاپ را متناسب با فرم و سلیقهٔ شما ارائه می‌دهد.',
            imageUrl: 'artwork:beauty-spa',
            secondaryImageUrl: 'artwork:beauty-hair',
            ctaLabel: 'مشاهده منوی خدمات',
            ctaHref: '#services',
            secondaryCtaLabel: 'رزرو نوبت تلفنی',
            secondaryCtaHref: 'tel:+982122668899',
          },
        },
        {
          id: 'bt-menu',
          type: 'services_menu',
          data: {
            title: 'منوی خدمات و تعرفه‌ها',
            subtitle: 'قیمت نهایی بسته به حجم و اندازهٔ مو پس از مشاورهٔ کوتاه اعلام می‌شود',
            ctaLabel: 'رزرو این خدمت',
            ctaHref: '#contact',
            items: [
              { category: 'مراقبت پوست', title: 'فیشیال تخصصی و آبرسانی عمیق', description: 'پاکسازی، اسکراب ملایم و ماسک درمانی متناسب با نوع پوست', duration: '۷۵ دقیقه', priceText: '۹۵۰٬۰۰۰ تومان', badge: 'محبوب' },
              { category: 'مو و رنگ', title: 'بالیاژ و آمبره با مواد اورجینال', description: 'همراه با اولاپلکس‌تراپی برای حفظ سلامت ساقه مو', duration: '۳ تا ۴ ساعت', priceText: 'از ۳٬۸۰۰٬۰۰۰ تومان' },
              { category: 'مو و رنگ', title: 'کوتاهی ژورنالی و براشینگ', description: 'بر اساس آناتومی صورت و حالت طبیعی مو', duration: '۶۰ دقیقه', priceText: '۶۸۰٬۰۰۰ تومان' },
              { category: 'ناخن', title: 'مانیکور روسی و ژلیش', description: 'ظرافت بالا و ماندگاری بدون آسیب به صدف ناخن', duration: '۷۵ دقیقه', priceText: '۵۵۰٬۰۰۰ تومان', badge: 'پرتکرار' },
              { category: 'میکاپ', title: 'میکاپ لایت و اروپایی', description: 'پوست‌سازی طبیعی با ماندگاری بالا برای مجالس', duration: '۹۰ دقیقه', priceText: '۲٬۹۰۰٬۰۰۰ تومان' },
            ],
          },
        },
        {
          id: 'bt-gallery',
          type: 'gallery',
          data: {
            title: 'بخشی از فضای سالن و نمونه‌کارها',
            layout: 'grid',
            images: [
              { imageUrl: 'artwork:beauty-spa', caption: 'اتاق مراقبت پوست', alt: 'مراقبت پوست' },
              { imageUrl: 'artwork:beauty-hair', caption: 'استایل و سلامت مو', alt: 'خدمات مو' },
              { imageUrl: 'artwork:beauty-nails', caption: 'طراحی ظریف ناخن', alt: 'خدمات ناخن' },
            ],
          },
        },
        {
          id: 'bt-features',
          type: 'features',
          data: {
            title: 'اصول کاری ما',
            columns: 3,
            items: [
              { icon: 'shield', title: 'بهداشت و استریل دقیق', description: 'استریل‌سازی ابزارها پس از هر مراجعه با اتوکلاو و پک یک‌بارمصرف.' },
              { icon: 'sparkle', title: 'مواد اورجینال و تست‌شده', description: 'استفاده از برندهای شناخته‌شده با تاریخ مصرف معتبر.' },
              { icon: 'clock', title: 'نوبت‌دهی منظم بدون معطلی', description: 'احترام به زمان شما با برنامه‌ریزی دقیق هر سرویس.' },
            ],
          },
        },
        {
          id: 'bt-reviews',
          type: 'testimonials',
          data: {
            title: 'تجربهٔ همراهان آرامش',
            items: [
              { name: 'پریسا احمدی', role: 'مشتری فیشیال', quote: 'بعد از دو جلسه پوستم واقعاً شفاف‌تر شد و آرامش فضا حس اسپا می‌دهد.', rating: 5 },
              { name: 'نازنین کاظمی', role: 'مشتری رنگ مو', quote: 'دقیقاً رنگی درآمد که می‌خواستم بدون اینکه موهایم آسیب ببیند.', rating: 5 },
            ],
          },
        },
        {
          id: 'bt-faq',
          type: 'faq',
          data: {
            title: 'پرسش‌های پیش از مراجعه',
            items: [
              { question: 'چطور نوبت رزرو یا جابه‌جا کنم؟', answer: 'از طریق واتس‌اپ یا تماس تلفنی می‌توانید نوبت جدید ثبت کنید و تا ۲۴ ساعت قبل بدون هزینه زمان را تغییر دهید.' },
              { question: 'آیا امکان مشاورهٔ رایگان قبل از رنگ مو وجود دارد؟', answer: 'بله، پیش از شروع کار تست سلامت و مشاورهٔ ترکیب رنگ رایگان انجام می‌شود.' },
            ],
          },
        },
      ],
    },
    {
      slug: 'contact',
      title: 'رزرو و تماس',
      page_type: 'contact',
      is_in_nav: true,
      sort_order: 20,
      seo_meta: { title: 'رزرو نوبت | سالن زیبایی آرامش' },
      blocks: [
        {
          id: 'bt-contact',
          type: 'contact_map',
          data: {
            title: 'هماهنگی و رزرو نوبت',
            phone: '021-22668899',
            whatsapp: '989124445566',
            address: 'تهران، نیاوران، خیابان مژده، پلاک ۹',
            hours: 'شنبه تا پنجشنبه ۹:۳۰ تا ۲۰',
            point: { lat: 35.817, lng: 51.466 },
            socials: [{ network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/aramesh.beauty' }],
          },
        },
      ],
    },
    makeCommonPolicyPage('سالن زیبایی آرامش'),
  ],
};

const SERVICE_STUDIO_TEMPLATE: SiteTemplateDefinition = {
  key: 'service_studio',
  name: 'پیشه',
  industry: 'خدمات حرفه‌ای و فروشگاه مدرن',
  tagline: 'چابک، همه‌کاره و آماده برای معرفی خدمات یا فروش محصولات متنوع',
  description: 'گزینهٔ استاندارد برای شرکت‌های خدماتی، تیم‌های فنی، آژانس‌ها و فروشگاه‌های عمومی که سرعت و خوانایی بالا می‌خواهند.',
  signatureBadges: ['فروشگاهی فشرده', 'بنتو مدرن', 'پالت سرمه‌ای و فیروزه‌ای'],
  previewColors: ['#0e7490', '#4338ca', '#f4f8fb'],
  defaultTheme: {
    paletteKey: 'midnight_cyan',
    colorMode: 'light',
    headerStyle: 'classic_inline',
    heroStyle: 'bento_showcase',
    cardStyle: 'compact_commerce',
    radiusPreset: 'soft',
    surfaceStyle: 'soft_elevated',
    density: 'balanced',
    patternStyle: 'architectural_grid',
    typographyStyle: 'modern_bold',
  },
  defaultHeader: {
    showLogo: true,
    showSearch: true,
    sticky: true,
    ctaLabel: 'درخواست مشاوره',
    ctaHref: '#contact',
    extraLinks: [],
  },
  defaultFooter: {
    summary: 'ارائهٔ محصولات و خدمات تخصصی با پشتیبانی پاسخگو، قیمت‌گذاری شفاف و تحویل به‌موقع.',
    phone: '021-44556677',
    address: 'تهران، خیابان سهروردی شمالی، پلاک ۷۲',
    trustBadgeText: 'صدور فاکتور رسمی و پشتیبانی پس از تحویل',
    copyrightText: 'تمامی حقوق محفوظ است.',
    showBrandCredit: true,
    links: [
      { label: 'محصولات و خدمات', href: '#products' },
      { label: 'درباره ما', href: '#about' },
      { label: 'قوانین', href: '#policy' },
    ],
    socials: [
      { network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/pishe.studio' },
      { network: 'whatsapp', label: 'واتس‌اپ', url: 'https://wa.me/989125556677' },
    ],
  },
  defaultSeo: {
    titleSuffix: 'استودیو پیشه',
    description: 'معرفی حرفه‌ای خدمات، کاتالوگ محصولات و ارتباط مستقیم با مشتریان.',
  },
  defaultStoreConfig: {
    showPrices: true,
    currencyLabel: 'تومان',
    ctaMode: 'inquiry',
    ctaLabel: 'درخواست و استعلام',
    contactPhone: '+982144556677',
    whatsappNumber: '989125556677',
  },
  pages: [
    {
      slug: 'home',
      title: 'صفحهٔ اصلی',
      page_type: 'home',
      is_in_nav: true,
      sort_order: 10,
      seo_meta: { title: 'پیشه | خدمات حرفه‌ای و فروشگاه مدرن' },
      blocks: [
        {
          id: 'st-hero',
          type: 'hero',
          data: {
            variant: 'bento_showcase',
            eyebrow: 'سریع، شفاف، حرفه‌ای',
            title: 'راه‌حل‌های عملی برای رشد کسب‌وکار شما',
            subtitle: 'از معرفی خدمات تخصصی تا عرضهٔ آنلاین محصولات؛ همه‌چیز در یک وب‌سایت سریع، منظم و کاملاً سازگار با موبایل.',
            imageUrl: 'artwork:studio-hero',
            secondaryImageUrl: 'artwork:studio-service',
            ctaLabel: 'دیدن محصولات و خدمات',
            ctaHref: '#products',
            secondaryCtaLabel: 'تماس با ما',
            secondaryCtaHref: '#contact',
            highlights: [
              { label: 'زمان پاسخگویی', value: 'زیر ۲ ساعت' },
              { label: 'مشتری فعال', value: '۳۲۰+' },
              { label: 'رضایت پشتیبانی', value: '۹۷٪' },
            ],
          },
        },
        {
          id: 'st-products',
          type: 'product_grid',
          data: {
            title: 'محصولات و خدمات ما',
            subtitle: 'اطلاعات به‌صورت مستقیم از فهرست محصولات سازمان خوانده می‌شود',
            source: 'hybrid',
            cardStyle: 'compact_commerce',
            columns: 3,
            limit: 9,
            showSearch: true,
            showCategoryTabs: true,
            ctaLabel: 'مشاهده جزئیات',
            items: [
              { title: 'پکیج مشاوره و راه‌اندازی اختصاصی', category: 'خدمات', price: 6500000, badge: 'پیشنهادی', imageUrl: 'artwork:studio-service', shortDescription: 'بررسی وضعیت فعلی، طراحی نقشه راه و همراهی در اجرا' },
              { title: 'قرارداد پشتیبانی ماهانه', category: 'پشتیبانی', price: 2900000, imageUrl: 'artwork:studio-hero', shortDescription: 'پاسخگویی سریع، پایش منظم و گزارش عملکرد ماهانه' },
              { title: 'طراحی و بهینه‌سازی هویت بصری', category: 'طراحی', price: 8200000, imageUrl: 'artwork:studio-brand', shortDescription: 'تنظیم رنگ، تایپوگرافی و قالب‌های ارتباطی یکپارچه' },
            ],
          },
        },
        {
          id: 'st-features',
          type: 'features',
          data: {
            title: 'چرا با ما همکاری کنید؟',
            columns: 3,
            items: [
              { icon: 'bolt', title: 'اجرای سریع و قابل پیگیری', description: 'هر درخواست زمان‌بندی روشن و مسئول مشخص دارد.' },
              { icon: 'shield', title: 'قیمت‌گذاری شفاف', description: 'بدون هزینهٔ پنهان؛ پیش از شروع تمام جزئیات مکتوب می‌شود.' },
              { icon: 'check', title: 'پشتیبانی واقعی', description: 'حتی پس از تحویل کار، تیم ما کنار شما می‌ماند.' },
            ],
          },
        },
        {
          id: 'st-stats',
          type: 'stats',
          data: {
            items: [
              { value: '۳۲۰+', label: 'پروژهٔ تحویل‌شده' },
              { value: '۹۷٪', label: 'رضایت مشتریان' },
              { value: '۸ سال', label: 'تجربهٔ تخصصی' },
              { value: '۲ ساعت', label: 'میانگین پاسخگویی' },
            ],
          },
        },
        {
          id: 'st-faq',
          type: 'faq',
          data: {
            title: 'پرسش‌های متداول',
            items: [
              { question: 'چطور سفارش یا مشاوره ثبت کنم؟', answer: 'از طریق دکمه‌های تماس و واتس‌اپ می‌توانید نیاز خود را ارسال کنید تا پیش‌فاکتور و زمان‌بندی اعلام شود.' },
              { question: 'آیا فاکتور رسمی ارائه می‌شود؟', answer: 'بله، در صورت نیاز امکان صدور فاکتور رسمی برای شرکت‌ها وجود دارد.' },
            ],
          },
        },
        {
          id: 'st-cta',
          type: 'cta_banner',
          data: {
            title: 'آمادهٔ شروع همکاری هستید؟',
            subtitle: 'برای دریافت مشاورهٔ رایگان و برآورد دقیق هزینه با ما صحبت کنید.',
            ctaLabel: 'شروع گفتگو',
            ctaHref: '#contact',
          },
        },
      ],
    },
    {
      slug: 'shop',
      title: 'محصولات',
      page_type: 'shop',
      is_in_nav: true,
      sort_order: 20,
      seo_meta: { title: 'محصولات و خدمات | پیشه' },
      blocks: [
        {
          id: 'st-shop-grid',
          type: 'product_grid',
          data: {
            title: 'کاتالوگ کامل',
            source: 'hybrid',
            cardStyle: 'compact_commerce',
            columns: 3,
            limit: 24,
            showSearch: true,
            showCategoryTabs: true,
            items: [
              { title: 'پکیج مشاوره و راه‌اندازی اختصاصی', category: 'خدمات', price: 6500000, imageUrl: 'artwork:studio-service' },
              { title: 'قرارداد پشتیبانی ماهانه', category: 'پشتیبانی', price: 2900000, imageUrl: 'artwork:studio-hero' },
            ],
          },
        },
      ],
    },
    {
      slug: 'contact',
      title: 'تماس با ما',
      page_type: 'contact',
      is_in_nav: true,
      sort_order: 30,
      seo_meta: { title: 'تماس با ما | پیشه' },
      blocks: [
        {
          id: 'st-contact',
          type: 'contact_map',
          data: {
            title: 'ارتباط با تیم ما',
            phone: '021-44556677',
            whatsapp: '989125556677',
            address: 'تهران، خیابان سهروردی شمالی، پلاک ۷۲',
            hours: 'شنبه تا چهارشنبه ۹ تا ۱۸',
            point: { lat: 35.736, lng: 51.438 },
            socials: [{ network: 'instagram', label: 'اینستاگرام', url: 'https://www.instagram.com/pishe.studio' }],
          },
        },
      ],
    },
    makeCommonPolicyPage('پیشه'),
  ],
};

export const SITE_TEMPLATES: SiteTemplateDefinition[] = [
  FASHION_TEMPLATE,
  JEWELRY_TEMPLATE,
  REAL_ESTATE_TEMPLATE,
  ACADEMY_TEMPLATE,
  BEAUTY_SALON_TEMPLATE,
  SERVICE_STUDIO_TEMPLATE,
];

export const SITE_TEMPLATES_BY_KEY: Record<SiteTemplateKey, SiteTemplateDefinition> = {
  fashion: FASHION_TEMPLATE,
  jewelry: JEWELRY_TEMPLATE,
  real_estate: REAL_ESTATE_TEMPLATE,
  academy: ACADEMY_TEMPLATE,
  beauty_salon: BEAUTY_SALON_TEMPLATE,
  service_studio: SERVICE_STUDIO_TEMPLATE,
};

export const getSiteTemplate = (key?: string | null): SiteTemplateDefinition => {
  if (key && key in SITE_TEMPLATES_BY_KEY) {
    return SITE_TEMPLATES_BY_KEY[key as SiteTemplateKey];
  }
  return SERVICE_STUDIO_TEMPLATE;
};

export const createEmptySectionBlock = (type: SiteSectionBlock['type']): SiteSectionBlock => {
  const id = `${type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  switch (type) {
    case 'hero':
      return {
        id,
        type: 'hero',
        data: {
          eyebrow: 'معرفی کوتاه',
          title: 'عنوان اصلی برند یا خدمت شما',
          subtitle: 'یک توضیح کوتاه و روشن دربارهٔ ارزشی که به مشتریان ارائه می‌دهید.',
          imageUrl: 'artwork:studio-hero',
          ctaLabel: 'مشاهده محصولات',
          ctaHref: '#products',
        },
      };
    case 'product_grid':
      return {
        id,
        type: 'product_grid',
        data: {
          title: 'محصولات و خدمات',
          subtitle: 'انتخاب‌شده از فهرست محصولات سازمان شما',
          source: 'hybrid',
          columns: 3,
          limit: 8,
          showSearch: true,
          showCategoryTabs: true,
          ctaLabel: 'مشاهده جزئیات',
          items: [
            { title: 'محصول نمونه اول', category: 'دستهٔ اول', price: 1200000, imageUrl: 'artwork:studio-service' },
            { title: 'محصول نمونه دوم', category: 'دستهٔ دوم', price: 980000, imageUrl: 'artwork:studio-brand' },
          ],
        },
      };
    case 'categories':
      return {
        id,
        type: 'categories',
        data: {
          title: 'دسته‌بندی‌ها',
          items: [
            { title: 'دستهٔ اول', subtitle: 'توضیح کوتاه', imageUrl: 'artwork:studio-hero' },
            { title: 'دستهٔ دوم', subtitle: 'توضیح کوتاه', imageUrl: 'artwork:studio-service' },
          ],
        },
      };
    case 'services_menu':
      return {
        id,
        type: 'services_menu',
        data: {
          title: 'منوی خدمات',
          ctaLabel: 'درخواست نوبت',
          ctaHref: '#contact',
          items: [
            { category: 'خدمات اصلی', title: 'عنوان خدمت نمونه', description: 'توضیح کوتاه دربارهٔ این خدمت', duration: '۶۰ دقیقه', priceText: '۵۰۰٬۰۰۰ تومان' },
          ],
        },
      };
    case 'showcase_cards':
      return {
        id,
        type: 'showcase_cards',
        data: {
          title: 'معرفی ویژه',
          columns: 3,
          items: [
            { badge: 'ویژه', title: 'مورد نمونه', subtitle: 'زیرعنوان', priceText: 'توافقی', imageUrl: 'artwork:studio-brand', specs: ['ویژگی ۱', 'ویژگی ۲'], ctaLabel: 'جزئیات', href: '#contact' },
          ],
        },
      };
    case 'features':
      return {
        id,
        type: 'features',
        data: {
          title: 'مزایا و ویژگی‌ها',
          columns: 3,
          items: [
            { icon: 'shield', title: 'ضمانت کیفیت', description: 'ارائه با تعهد کامل به استاندارد.' },
            { icon: 'bolt', title: 'سرعت در تحویل', description: 'زمان‌بندی دقیق و شفاف.' },
            { icon: 'check', title: 'پشتیبانی پاسخگو', description: 'همراهی پیش و پس از خرید.' },
          ],
        },
      };
    case 'gallery':
      return {
        id,
        type: 'gallery',
        data: {
          title: 'گالری تصاویر',
          layout: 'grid',
          images: [
            { imageUrl: 'artwork:studio-hero', caption: 'تصویر ۱' },
            { imageUrl: 'artwork:studio-service', caption: 'تصویر ۲' },
            { imageUrl: 'artwork:studio-brand', caption: 'تصویر ۳' },
          ],
        },
      };
    case 'stats':
      return {
        id,
        type: 'stats',
        data: {
          items: [
            { value: '۵۰۰+', label: 'مشتری همراه' },
            { value: '۹۸٪', label: 'رضایت مشتریان' },
            { value: '۵ سال', label: 'سابقهٔ فعالیت' },
          ],
        },
      };
    case 'testimonials':
      return {
        id,
        type: 'testimonials',
        data: {
          title: 'نظرات مشتریان',
          items: [
            { name: 'نام مشتری', role: 'تهران', quote: 'تجربهٔ خرید و پشتیبانی بسیار حرفه‌ای و منظم بود.', rating: 5 },
          ],
        },
      };
    case 'faq':
      return {
        id,
        type: 'faq',
        data: {
          title: 'پرسش‌های متداول',
          items: [
            { question: 'چطور می‌توانم سفارش یا مشاوره ثبت کنم؟', answer: 'از طریق دکمهٔ تماس یا واتس‌اپ با تیم ما در ارتباط باشید.' },
          ],
        },
      };
    case 'cta_banner':
      return {
        id,
        type: 'cta_banner',
        data: {
          title: 'آمادهٔ دریافت مشاوره هستید؟',
          subtitle: 'همین حالا با ما تماس بگیرید.',
          ctaLabel: 'تماس با ما',
          ctaHref: '#contact',
        },
      };
    case 'contact_map':
      return {
        id,
        type: 'contact_map',
        data: {
          title: 'تماس با ما',
          phone: '021-00000000',
          address: 'نشانی دفتر یا فروشگاه شما',
          hours: 'شنبه تا پنجشنبه ۹ تا ۱۸',
          socials: [],
        },
      };
    case 'rich_text':
      return {
        id,
        type: 'rich_text',
        data: {
          title: 'درباره ما',
          paragraphs: ['اینجا می‌توانید داستان برند، ارزش‌ها یا توضیحات تکمیلی خود را بنویسید.'],
        },
      };
  }
};
