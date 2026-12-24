import React, { useMemo } from 'react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_HOMEPAGE_CONFIG } from '../data/initialData';
import { ProductCard } from './ProductCard';
import {
  LayoutGrid,
  Sparkles,
  TrendingUp,
  Zap,
  Truck,
  ArrowLeft,
  Gamepad2,
} from 'lucide-react';

export const CategoriesShowcaseSection: React.FC = () => {
  const {
    products,
    categoryItems,
    categories,
    settings,
    setSelectedCategory,
    setCurrentPage,
  } = useStore();

  const homepage = settings.homepage || DEFAULT_HOMEPAGE_CONFIG;

  const showcaseCategories = useMemo(() => {
    const activeNames =
      categoryItems && categoryItems.length > 0
        ? categoryItems
            .filter((c) => c.status === 'نشط' && c.name !== 'الكل')
            .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
            .map((c) => c.name)
        : (categories || []).filter((c) => c !== 'الكل');

    const chosen =
      homepage.displayedCategories && homepage.displayedCategories.length > 0
        ? activeNames.filter((name) => homepage.displayedCategories.includes(name))
        : activeNames;

    return chosen.map((name) => {
      const visibleCount = products.filter(
        (p) => p.isVisible !== false && (p.category || '').trim() === name.trim()
      ).length;
      return { name, count: visibleCount };
    });
  }, [categoryItems, categories, homepage.displayedCategories, products]);

  if (showcaseCategories.length === 0) return null;

  return (
    <section className="py-10 sm:py-14 border-b border-white/5">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mb-7 text-center sm:text-right">
          <div>
            <div className="flex items-center justify-center sm:justify-start gap-2 mb-1.5">
              <LayoutGrid className="w-5 h-5 text-red-500" />
              <h2 className="text-xl sm:text-2xl font-black text-white">
                تصفح حسب القسم
              </h2>
            </div>
            <p className="text-slate-400 text-xs sm:text-sm">
              اختر الفئة المناسبة لاحتياجات السيت أب الخاص بك
            </p>
          </div>
          <button
            onClick={() => {
              setSelectedCategory('الكل');
              setCurrentPage('products');
            }}
            className="inline-flex items-center gap-1.5 text-red-400 hover:text-red-300 font-bold text-xs sm:text-sm py-2 px-4 rounded-xl bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <span>جميع الأقسام</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-4">
          {showcaseCategories.map((cat) => (
            <button
              key={cat.name}
              onClick={() => {
                setSelectedCategory(cat.name);
                setCurrentPage('products');
              }}
              className="group relative bg-[#12141e] hover:bg-[#181b28] border border-white/10 hover:border-red-500/40 rounded-2xl p-3.5 sm:p-5 text-right transition-all shadow-lg hover:shadow-red-950/20 flex items-center justify-between gap-2 cursor-pointer active:scale-[0.98]"
            >
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black text-white group-hover:text-red-400 transition-colors truncate">
                  {cat.name}
                </h3>
                <span className="text-[11px] text-slate-400 font-medium tabular-nums block mt-0.5">
                  {cat.count} منتج
                </span>
              </div>
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-red-600/15 border border-red-500/25 flex items-center justify-center text-red-400 group-hover:bg-red-600 group-hover:text-white transition-all flex-shrink-0">
                <ArrowLeft className="w-4 h-4" />
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};

export const FeaturedProductsSection: React.FC = () => {
  const { products, settings, setCurrentPage } = useStore();
  const homepage = settings.homepage || DEFAULT_HOMEPAGE_CONFIG;

  const featuredList = useMemo(() => {
    const visible = products.filter((p) => p.isVisible !== false);
    if (homepage.featuredProductIds && homepage.featuredProductIds.length > 0) {
      const idSet = new Set(homepage.featuredProductIds);
      const selected = visible.filter((p) => idSet.has(p.id));
      if (selected.length > 0) return selected.slice(0, 8);
    }
    return visible.filter((p) => p.featured).slice(0, 8);
  }, [products, homepage.featuredProductIds]);

  if (featuredList.length === 0) return null;

  return (
    <section className="py-10 sm:py-16 border-b border-white/5">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mb-8 text-center sm:text-right">
          <div>
            <div className="flex items-center justify-center sm:justify-start gap-2 mb-1.5">
              <Sparkles className="w-5 h-5 text-amber-400" />
              <h2 className="text-xl sm:text-3xl font-black text-white">
                {homepage.featuredTitle || 'المنتجات المميزة'}
              </h2>
            </div>
            <p className="text-slate-400 text-xs sm:text-sm">
              اختيارات احترافية فائقة الأداء للاعبين وصناع المحتوى
            </p>
          </div>
          <button
            onClick={() => setCurrentPage('products')}
            className="inline-flex items-center gap-1.5 text-red-400 hover:text-red-300 font-bold text-xs sm:text-sm py-2 px-4 rounded-xl bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <span>عرض الكل</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
          {featuredList.map((prod) => (
            <ProductCard key={prod.id} product={prod} />
          ))}
        </div>
      </div>
    </section>
  );
};

export const BestSellingSection: React.FC = () => {
  const { products, settings, setCurrentPage } = useStore();
  const homepage = settings.homepage || DEFAULT_HOMEPAGE_CONFIG;

  const bestList = useMemo(() => {
    const visible = products.filter((p) => p.isVisible !== false);
    if (homepage.bestSellingProductIds && homepage.bestSellingProductIds.length > 0) {
      const idSet = new Set(homepage.bestSellingProductIds);
      const manual = visible.filter((p) => idSet.has(p.id));
      if (manual.length > 0) return manual.slice(0, 8);
    }
    const sortedBySales = [...visible].sort(
      (a, b) => (b.salesCount || 0) - (a.salesCount || 0)
    );
    return sortedBySales.slice(0, 4);
  }, [products, homepage.bestSellingProductIds]);

  if (bestList.length === 0) return null;

  return (
    <section className="py-10 sm:py-16 border-b border-white/5">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mb-8 text-center sm:text-right">
          <div>
            <div className="flex items-center justify-center sm:justify-start gap-2 mb-1.5">
              <TrendingUp className="w-5 h-5 text-emerald-400" />
              <h2 className="text-xl sm:text-3xl font-black text-white">
                {homepage.bestSellingTitle || 'الأكثر مبيعاً'}
              </h2>
            </div>
            <p className="text-slate-400 text-xs sm:text-sm">
              القطع الأكثر طلباً وثقة لدى عملاء المتجر
            </p>
          </div>
          <button
            onClick={() => setCurrentPage('products')}
            className="inline-flex items-center gap-1.5 text-red-400 hover:text-red-300 font-bold text-xs sm:text-sm py-2 px-4 rounded-xl bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <span>تصفح المتجر</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
          {bestList.map((prod) => (
            <ProductCard key={prod.id} product={prod} />
          ))}
        </div>
      </div>
    </section>
  );
};

export const UcHighlightBanner: React.FC = () => {
  const { settings, setCurrentPage, ucPackages } = useStore();
  const homepage = settings.homepage || DEFAULT_HOMEPAGE_CONFIG;

  return (
    <section className="py-10 sm:py-14 border-b border-white/5">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#161824] via-[#12141e] to-[#1e1217] border border-amber-500/25 p-6 sm:p-10 shadow-2xl">
          <div className="absolute -left-20 -top-20 w-72 h-72 bg-amber-500/10 blur-[100px] pointer-events-none rounded-full" />
          <div className="relative z-10 flex flex-col lg:flex-row items-center justify-between gap-6 text-center lg:text-right">
            <div className="space-y-3 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-bold">
                <Zap className="w-3.5 h-3.5" />
                <span>شحن فوري ومضمون • {ucPackages.length} باقات متاحة</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-white leading-snug">
                {homepage.ucBannerTitle || 'شحن شدات PUBG الفوري وأسعار التوصيل'}
              </h2>
              <p className="text-slate-300 text-xs sm:text-sm leading-relaxed">
                {homepage.ucBannerSubtitle ||
                  'شحن سريع وآمن لحسابات ببجي عبر الـ ID خلال دقائق، وتوصيل سريع لكافة المدن الليبية.'}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-3 w-full lg:w-auto flex-shrink-0">
              <button
                onClick={() => setCurrentPage('pubg_uc')}
                className="w-full sm:w-auto px-6 py-3.5 bg-amber-500 hover:bg-amber-400 text-black font-black text-xs sm:text-sm rounded-xl shadow-lg shadow-amber-950/50 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Zap className="w-4 h-4 fill-black" />
                <span>شحن شدات UC</span>
              </button>
              <button
                onClick={() => setCurrentPage('pubg_accounts')}
                className="w-full sm:w-auto px-5 py-3.5 bg-white/5 hover:bg-white/10 border border-white/10 text-white font-bold text-xs sm:text-sm rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Gamepad2 className="w-4 h-4 text-red-400" />
                <span>حسابات PUBG</span>
              </button>
              <button
                onClick={() => setCurrentPage('delivery_rates')}
                className="w-full sm:w-auto px-5 py-3.5 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-bold text-xs sm:text-sm rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Truck className="w-4 h-4 text-emerald-400" />
                <span>أسعار التوصيل</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
