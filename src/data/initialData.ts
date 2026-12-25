import { Product, PubgAccount, UcPackage, StoreSettings, HomepageConfig } from '../types';

export const INITIAL_PRODUCTS: Product[] = [];

export const INITIAL_PUBG_ACCOUNTS: PubgAccount[] = [];

export const INITIAL_UC_PACKAGES: UcPackage[] = [];

export { LIBYAN_CITIES } from './libyanCities';

export const DEFAULT_HOMEPAGE_CONFIG: HomepageConfig = {
  heroBadgeText: 'الوجهة الأولى للاعبين في ليبيا',
  heroTitle: 'ارتقِ بمستوى',
  heroHighlight: 'أدائك في اللعب',
  heroSubtitle: 'في RTG Gear X، نوفر لك أقوى معدات الألعاب، حسابات ببجي النادرة، وشدات بأسعار تنافسية. جهز السيت أب الخاص بك وانطلق نحو الاحتراف.',
  heroImage: '',
  heroBannerText: '',
  heroBannerEnabled: false,
  heroCtaText: 'تصفح المتجر',
  heroCtaTarget: 'products',
  heroSecondaryCtaText: 'شحن شدات',
  heroSecondaryCtaTarget: 'pubg_uc',
  showFeaturesSection: true,
  showCategoriesShowcase: true,
  displayedCategories: [],
  showFeaturedSection: true,
  featuredTitle: 'المنتجات المميزة',
  featuredProductIds: [],
  showLatestSection: true,
  latestTitle: 'أحدث المنتجات',
  latestSubtitle: 'تصفح تشكيلتنا المميزة من معدات الجيمنج الاحترافية المضافة حديثاً',
  latestMode: 'auto',
  latestProductIds: [],
  showBestSellingSection: true,
  bestSellingTitle: 'الأكثر مبيعاً',
  bestSellingProductIds: [],
  showUcDeliverySection: true,
  ucBannerTitle: 'شحن شدات PUBG الفوري وتوصيل لكافة مدن ليبيا',
  ucBannerSubtitle: 'شحن فوري بالـ ID مع أسعار تنافسية وتوصيل سريع خلال 24-48 ساعة',
  sectionOrder: ['hero', 'features', 'categories', 'featured', 'latest', 'best_selling', 'uc_banner', 'direct_order'],
};

export const DEFAULT_PUBG_FORM_LABELS = [
  'اسم المالك (الاسم الثلاثي)',
  'اسم الحساب المراد بيعه',
  'مستوى الحساب',
  'عدد الميثيك',
  'مستوى السكنات',
  'عدد الميثيك الذهبي',
  'الأسلحة القابلة للتطوير',
  'الأسلحة المطورة ماكس',
  'سكنات السيارات',
  'الهاشتاجات والألقاب',
  'خدمات ربط الحساب',
  'سعر البيع بالدينار الليبي',
  'رقم هاتف البائع',
  'رقم الهاتف المحول منه رسوم العرض',
];

export const INITIAL_STORE_SETTINGS: StoreSettings = {
  storeName: 'RTG GEAR X',
  tagline: 'MOBILE & GAMING ACCESSORIES',
  country: 'GAMING STORE - LIBYA',
  whatsappNumber: '218934590635',
  phoneDisplay: '+218 93 459 0635',
  supportPhoneAlt: '+2180934590635',
  transferFeePhone: '0943981577',
  googleFormUrl: 'https://forms.gle/LCS6CgXUWciHH21k8',
  googleSheetUrl: '',
  appsScriptUrl: '',
  tiktokUrl: 'https://tiktok.com/@rtggearx',
  tiktokHandle: 'rtggearx@',
  facebookUrl: 'https://facebook.com/rtggearx',
  facebookHandle: 'RTG GEARx',
  instagramUrl: 'https://instagram.com/rtg_gearx',
  instagramHandle: 'rtg_gearx@',
  aboutText: 'هو متجر متخصص في كل ما يخص عالم الألعاب (الجيمينج) وصناعة المحتوى. انطلقنا من شغفنا بالألعاب لنقدم للاعبين في ليبيا والوطن العربي أفضل المعدات بأفضل الأسعار. نحن لسنا مجرد متجر نحن مجتمع للاعبين، نختار منتجاتنا بعناية فائقة لضمان حصولك على أداء متميز يرفع من مستواك في اللعب وتمنحك أفضل تجربة ممكنة.',
  shippingText: 'توصيل سريع لكافة المدن والمناطق الليبية (داخل طرابلس 15 - 20 د.ل، شرق وغرب طرابلس والزاوية وزوارة والماية 25 د.ل، وكافة المدن والمناطق).',
  hoursText: 'متواجدون على مدار الساعة عبر الواتساب لتلبية طلباتكم.',
  currency: 'د.ل',
  pubgFormLabels: DEFAULT_PUBG_FORM_LABELS,
  homepage: DEFAULT_HOMEPAGE_CONFIG,
};
