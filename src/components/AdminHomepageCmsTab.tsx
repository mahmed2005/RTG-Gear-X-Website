import React, { useState, useEffect, useMemo } from 'react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_HOMEPAGE_CONFIG } from '../data/initialData';
import { HomepageConfig, HomepageSectionKey } from '../types';
import { compressImage } from '../utils/imageCompressor';
import {
  LayoutTemplate,
  Save,
  Loader2,
  ArrowUp,
  ArrowDown,
  Upload,
  Image as ImageIcon,
  Sparkles,
  Flame,
  TrendingUp,
  Zap,
  LayoutGrid,
  CheckCircle2,
  X,
} from 'lucide-react';

interface AdminHomepageCmsTabProps {
  showToast: (type: 'success' | 'error', text: string) => void;
}

const SECTION_LABELS: Record<HomepageSectionKey, { title: string; toggleField?: keyof HomepageConfig }> = {
  hero: { title: 'قسم الترحيب الرئيسي (Hero Banner)' },
  features: { title: 'مميزات المتجر والثقة', toggleField: 'showFeaturesSection' },
  categories: { title: 'الأقسام المختصرة (تصفح حسب القسم)', toggleField: 'showCategoriesShowcase' },
  featured: { title: 'المنتجات المميزة', toggleField: 'showFeaturedSection' },
  latest: { title: 'أحدث المنتجات', toggleField: 'showLatestSection' },
  best_selling: { title: 'الأكثر مبيعاً', toggleField: 'showBestSellingSection' },
  uc_banner: { title: 'بانر شحن شدات UC والتوصيل', toggleField: 'showUcDeliverySection' },
  direct_order: { title: 'بانر الطلب المباشر وواتساب' },
};

export const AdminHomepageCmsTab: React.FC<AdminHomepageCmsTabProps> = ({ showToast }) => {
  const { settings, products, categoryItems, categories, updateHomepageConfig } = useStore();
  const [form, setForm] = useState<HomepageConfig>(
    settings.homepage || DEFAULT_HOMEPAGE_CONFIG
  );
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (settings.homepage) {
      setForm({
        ...DEFAULT_HOMEPAGE_CONFIG,
        ...settings.homepage,
        sectionOrder:
          Array.isArray(settings.homepage.sectionOrder) &&
          settings.homepage.sectionOrder.length > 0
            ? settings.homepage.sectionOrder
            : DEFAULT_HOMEPAGE_CONFIG.sectionOrder,
      });
    }
  }, [settings.homepage]);

  const activeCategoryNames = useMemo(() => {
    if (categoryItems && categoryItems.length > 0) {
      return categoryItems
        .filter((c) => c.status === 'نشط' && c.name !== 'الكل')
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
        .map((c) => c.name);
    }
    return (categories || []).filter((c) => c !== 'الكل');
  }, [categoryItems, categories]);

  const visibleProducts = useMemo(
    () => products.filter((p) => p.isVisible !== false),
    [products]
  );

  const handleHeroImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, {
        maxWidth: 1200,
        maxHeight: 900,
        quality: 0.82,
      });
      setForm((prev) => ({ ...prev, heroImage: compressed }));
      showToast('success', 'تم ضغط صورة البانر وتحويلها إلى WebP بنجاح!');
    } catch {
      showToast('error', 'تعذر معالجة الصورة المختارة');
    }
  };

  const handleMoveSection = (index: number, dir: 'up' | 'down') => {
    const order = [...form.sectionOrder];
    const target = dir === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= order.length) return;
    const tmp = order[index];
    order[index] = order[target];
    order[target] = tmp;
    setForm((prev) => ({ ...prev, sectionOrder: order }));
  };

  const toggleIdInList = (
    field: 'featuredProductIds' | 'latestProductIds' | 'bestSellingProductIds' | 'displayedCategories',
    value: string
  ) => {
    setForm((prev) => {
      const current = Array.isArray(prev[field]) ? prev[field] : [];
      const exists = current.includes(value);
      return {
        ...prev,
        [field]: exists ? current.filter((x) => x !== value) : [...current, value],
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await updateHomepageConfig(form);
      showToast('success', '✓ تم حفظ إعدادات الصفحة الرئيسية ومزامنتها مع المتجر وGoogle Sheets بنجاح!');
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر حفظ إعدادات الصفحة الرئيسية');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 animate-fadeIn">
      <div className="bg-[#12141e] border border-white/10 rounded-3xl p-5 sm:p-6 shadow-xl space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <LayoutTemplate className="w-5 h-5 text-red-500" />
              <span>إدارة الصفحة الرئيسية للمتجر (Homepage CMS)</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              تحكم كامل في نصوص وصور الترحيب، ترتيب وإظهار أقسام الرئيسية، المنتجات المميزة، والأقسام المعروضة للزوار.
            </p>
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="px-6 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg shadow-red-950/40 disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isSaving ? 'جارٍ الحفظ...' : 'حفظ إعدادات الصفحة الرئيسية'}</span>
          </button>
        </div>

        {/* 1. Hero & Promo Banner */}
        <div className="bg-[#151824] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
          <h3 className="text-xs font-bold text-red-400 flex items-center gap-2">
            <Sparkles className="w-4 h-4" />
            <span>1. شريط الإعلانات وقسم الترحيب الرئيسي (Hero Banner)</span>
          </h3>

          {/* Promo Strip */}
          <div className="bg-[#0e1017] border border-white/10 rounded-xl p-3.5 space-y-3">
            <label className="flex items-center gap-2 text-xs font-bold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={!!form.heroBannerEnabled}
                onChange={(e) => setForm({ ...form, heroBannerEnabled: e.target.checked })}
                className="w-4 h-4 rounded text-red-600"
              />
              <span>تفعيل شريط إعلان ترويجي أعلى الصفحة الرئيسية</span>
            </label>
            {form.heroBannerEnabled && (
              <input
                type="text"
                value={form.heroBannerText || ''}
                onChange={(e) => setForm({ ...form, heroBannerText: e.target.value })}
                placeholder="مثال: 🔥 توصيل سريع لكافة المدن الليبية + عروض حصرية على شدات ببجي"
                className="w-full px-3.5 py-2 rounded-xl bg-[#151824] border border-white/10 text-white text-xs outline-none focus:border-red-500"
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">شارة الترحيب الصغيرة</label>
              <input
                type="text"
                value={form.heroBadgeText}
                onChange={(e) => setForm({ ...form, heroBadgeText: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none focus:border-red-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">العنوان الرئيسي (السطر الأول)</label>
              <input
                type="text"
                value={form.heroTitle}
                onChange={(e) => setForm({ ...form, heroTitle: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none focus:border-red-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">الكلمة المميزة بالأحمر</label>
              <input
                type="text"
                value={form.heroHighlight}
                onChange={(e) => setForm({ ...form, heroHighlight: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none focus:border-red-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">صورة خلفية الترحيب (اختياري)</label>
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  dir="ltr"
                  value={form.heroImage || ''}
                  onChange={(e) => setForm({ ...form, heroImage: e.target.value })}
                  placeholder="https://..."
                  className="flex-1 px-3 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs font-mono outline-none focus:border-red-500"
                />
                <label className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200 cursor-pointer flex items-center gap-1 flex-shrink-0">
                  <Upload className="w-3.5 h-3.5 text-red-400" />
                  <span>رفع</span>
                  <input type="file" accept="image/*" onChange={handleHeroImageUpload} className="hidden" />
                </label>
                {form.heroImage && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, heroImage: '' })}
                    className="p-2.5 rounded-xl bg-red-500/15 text-red-400 hover:bg-red-500/25"
                    title="إزالة الصورة"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-300 mb-1">الوصف أسفل العنوان</label>
              <textarea
                rows={2}
                value={form.heroSubtitle}
                onChange={(e) => setForm({ ...form, heroSubtitle: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none focus:border-red-500 resize-none"
              />
            </div>

            {/* CTA Buttons */}
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">نص الزر الأساسي ووجهته</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={form.heroCtaText}
                  onChange={(e) => setForm({ ...form, heroCtaText: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none"
                />
                <select
                  value={form.heroCtaTarget}
                  onChange={(e) =>
                    setForm({ ...form, heroCtaTarget: e.target.value as HomepageConfig['heroCtaTarget'] })
                  }
                  className="px-3 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none"
                >
                  <option value="products">المتجر والمعدات</option>
                  <option value="pubg_uc">شحن شدات UC</option>
                  <option value="pubg_accounts">حسابات PUBG</option>
                  <option value="delivery_rates">أسعار التوصيل</option>
                  <option value="contact">اتصل بنا</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">نص الزر الثانوي ووجهته</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={form.heroSecondaryCtaText}
                  onChange={(e) => setForm({ ...form, heroSecondaryCtaText: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none"
                />
                <select
                  value={form.heroSecondaryCtaTarget}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      heroSecondaryCtaTarget: e.target.value as HomepageConfig['heroSecondaryCtaTarget'],
                    })
                  }
                  className="px-3 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none"
                >
                  <option value="pubg_uc">شحن شدات UC</option>
                  <option value="products">المتجر والمعدات</option>
                  <option value="pubg_accounts">حسابات PUBG</option>
                  <option value="delivery_rates">أسعار التوصيل</option>
                  <option value="contact">اتصل بنا</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Section Ordering & Visibility */}
        <div className="bg-[#151824] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 className="text-xs font-bold text-amber-400 flex items-center gap-2">
            <LayoutGrid className="w-4 h-4" />
            <span>2. ترتيب وإظهار أقسام الصفحة الرئيسية</span>
          </h3>

          <div className="space-y-2">
            {form.sectionOrder.map((secKey, idx) => {
              const meta = SECTION_LABELS[secKey];
              if (!meta) return null;
              const toggleKey = meta.toggleField;
              const isEnabled = toggleKey ? Boolean(form[toggleKey]) : true;

              return (
                <div
                  key={secKey}
                  className="bg-[#0e1017] border border-white/10 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-lg bg-white/5 text-slate-400 font-mono text-[11px] flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <span className="text-xs font-bold text-white">{meta.title}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    {toggleKey && (
                      <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
                        <input
                          type="checkbox"
                          checked={isEnabled}
                          onChange={(e) => setForm({ ...form, [toggleKey]: e.target.checked })}
                          className="w-3.5 h-3.5 rounded text-emerald-500"
                        />
                        <span className={isEnabled ? 'text-emerald-400' : 'text-slate-400'}>
                          {isEnabled ? 'ظاهر' : 'مخفي'}
                        </span>
                      </label>
                    )}

                    <button
                      type="button"
                      onClick={() => handleMoveSection(idx, 'up')}
                      disabled={idx === 0}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-amber-500/20 text-slate-300 disabled:opacity-30 cursor-pointer"
                      title="تحريك للأعلى"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveSection(idx, 'down')}
                      disabled={idx === form.sectionOrder.length - 1}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-amber-500/20 text-slate-300 disabled:opacity-30 cursor-pointer"
                      title="تحريك للأسفل"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. Displayed Categories & Product Curations */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Categories Showcase */}
          <div className="bg-[#151824] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
            <h3 className="text-xs font-bold text-white flex items-center gap-2">
              <LayoutGrid className="w-4 h-4 text-red-400" />
              <span>3. الأقسام المختصرة بالصفحة الرئيسية</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              اختر الأقسام التي تظهر في قسم "تصفح حسب القسم" (ترك الكل غير محدد يعرض كافة الأقسام النشطة).
            </p>
            <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto p-1">
              {activeCategoryNames.map((cat) => {
                const selected = form.displayedCategories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleIdInList('displayedCategories', cat)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      selected
                        ? 'bg-red-600/25 text-red-300 border-red-500/50'
                        : 'bg-[#0e1017] text-slate-300 border-white/10 hover:border-white/25'
                    }`}
                  >
                    {selected ? '✓ ' : ''}{cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* UC & Delivery Highlight Banner */}
          <div className="bg-[#151824] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
            <h3 className="text-xs font-bold text-amber-400 flex items-center gap-2">
              <Zap className="w-4 h-4" />
              <span>4. بانر شدات PUBG والتوصيل</span>
            </h3>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">عنوان البانر</label>
              <input
                type="text"
                value={form.ucBannerTitle}
                onChange={(e) => setForm({ ...form, ucBannerTitle: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">الوصف المختصر</label>
              <textarea
                rows={2}
                value={form.ucBannerSubtitle}
                onChange={(e) => setForm({ ...form, ucBannerSubtitle: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none focus:border-amber-500 resize-none"
              />
            </div>
          </div>
        </div>

        {/* 4. Featured / Latest / Best Selling Selectors */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Featured */}
          <div className="bg-[#151824] border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
              <Sparkles className="w-4 h-4" />
              <span>المنتجات المميزة</span>
            </div>
            <input
              type="text"
              value={form.featuredTitle}
              onChange={(e) => setForm({ ...form, featuredTitle: e.target.value })}
              placeholder="عنوان القسم"
              className="w-full px-3 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none"
            />
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {visibleProducts.map((p) => {
                const checked = form.featuredProductIds.includes(p.id);
                return (
                  <label
                    key={`feat-${p.id}`}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] cursor-pointer ${
                      checked
                        ? 'bg-amber-500/15 border-amber-500/40 text-white'
                        : 'bg-[#0e1017] border-white/5 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleIdInList('featuredProductIds', p.id)}
                        className="w-3.5 h-3.5 rounded text-amber-500"
                      />
                      <span className="truncate font-bold">{p.name}</span>
                    </div>
                    <span className="font-mono text-amber-400 flex-shrink-0">{p.price} د.ل</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Latest */}
          <div className="bg-[#151824] border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-red-400">
              <Flame className="w-4 h-4" />
              <span>أحدث المنتجات</span>
            </div>
            <input
              type="text"
              value={form.latestTitle}
              onChange={(e) => setForm({ ...form, latestTitle: e.target.value })}
              placeholder="عنوان القسم"
              className="w-full px-3 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none"
            />
            <select
              value={form.latestMode}
              onChange={(e) => setForm({ ...form, latestMode: e.target.value as 'auto' | 'manual' })}
              className="w-full px-3 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none"
            >
              <option value="auto">تلقائي (أحدث 4 منتجات)</option>
              <option value="manual">اختيار يدوي من القائمة</option>
            </select>
            {form.latestMode === 'manual' && (
              <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                {visibleProducts.map((p) => {
                  const checked = form.latestProductIds.includes(p.id);
                  return (
                    <label
                      key={`lat-${p.id}`}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] cursor-pointer ${
                        checked
                          ? 'bg-red-500/15 border-red-500/40 text-white'
                          : 'bg-[#0e1017] border-white/5 text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleIdInList('latestProductIds', p.id)}
                          className="w-3.5 h-3.5 rounded text-red-500"
                        />
                        <span className="truncate font-bold">{p.name}</span>
                      </div>
                      <span className="font-mono text-red-400 flex-shrink-0">{p.price} د.ل</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Best Selling */}
          <div className="bg-[#151824] border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
              <TrendingUp className="w-4 h-4" />
              <span>الأكثر مبيعاً</span>
            </div>
            <input
              type="text"
              value={form.bestSellingTitle}
              onChange={(e) => setForm({ ...form, bestSellingTitle: e.target.value })}
              placeholder="عنوان القسم"
              className="w-full px-3 py-2 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs outline-none"
            />
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {visibleProducts.map((p) => {
                const checked = form.bestSellingProductIds.includes(p.id);
                return (
                  <label
                    key={`best-${p.id}`}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] cursor-pointer ${
                      checked
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-white'
                        : 'bg-[#0e1017] border-white/5 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleIdInList('bestSellingProductIds', p.id)}
                        className="w-3.5 h-3.5 rounded text-emerald-500"
                      />
                      <span className="truncate font-bold">{p.name}</span>
                    </div>
                    <span className="font-mono text-emerald-400 flex-shrink-0">{p.price} د.ل</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Save CTA */}
        <div className="flex justify-end pt-3 border-t border-white/10">
          <button
            type="submit"
            disabled={isSaving}
            className="px-7 py-3 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg shadow-red-950/50 disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>{isSaving ? 'جارٍ حفظ التعديلات...' : 'حفظ ومزامنة الصفحة الرئيسية'}</span>
          </button>
        </div>
      </div>
    </form>
  );
};
