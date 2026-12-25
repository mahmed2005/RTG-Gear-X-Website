import React, { useState, useRef } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  X, 
  Sparkles, 
  Upload, 
  Video, 
  ShieldCheck, 
  CheckCircle2, 
  Trash2,
  Loader2,
  Star,
  PhoneCall,
  AlertCircle
} from 'lucide-react';
import { PubgSellSubmission } from '../types';
import { DEFAULT_PUBG_FORM_LABELS } from '../data/initialData';
import { getEmbeddableVideoUrl } from '../utils/videoEmbeds';

export const SellAccountModal: React.FC = () => {
  const { isSellAccountOpen, setIsSellAccountOpen, submitSellAccount, settings } = useStore();
  const formLabels = Array.isArray(settings.pubgFormLabels) && settings.pubgFormLabels.length === 14
    ? settings.pubgFormLabels
    : DEFAULT_PUBG_FORM_LABELS;

  // 17 Form Fields
  const [ownerName, setOwnerName] = useState(''); // 1
  const [accountName, setAccountName] = useState(''); // 2
  const [accountLevel, setAccountLevel] = useState(''); // 3
  const [mythicsCount, setMythicsCount] = useState(''); // 4
  const [apartmentLevel, setApartmentLevel] = useState(''); // 5
  const [goldCount, setGoldCount] = useState(''); // 6
  const [upgradableWeapons, setUpgradableWeapons] = useState(''); // 7
  const [maxedWeapons, setMaxedWeapons] = useState(''); // 8
  const [carsCount, setCarsCount] = useState(''); // 8
  const [hashtagsCount, setHashtagsCount] = useState(''); // 9
  const [linkedServices, setLinkedServices] = useState(''); // 10
  const [salePrice, setSalePrice] = useState(''); // 11
  const [sellerPhone, setSellerPhone] = useState(''); // 12
  const [transferPhone, setTransferPhone] = useState(''); // 13
  const [accountNotes, setAccountNotes] = useState('');
  const storeReceivePhone = settings.transferFeePhone || '0943981577'; // 14
  const [siteRating, setSiteRating] = useState('5'); // 16
  const [isAgreed, setIsAgreed] = useState(false); // 17

  // Video File Upload / URL (Field 15)
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string>('');
  const [fallbackVideoUrl, setFallbackVideoUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [confirmReviewOpen, setConfirmReviewOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [isComplete, setIsComplete] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isSellAccountOpen) return null;

  const handleVideoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('video/')) {
      setFormError('اختر ملف فيديو صالحاً بصيغة MP4 أو WebM أو MOV.');
      e.target.value = '';
      return;
    }

    if (file.size > 100 * 1024 * 1024) {
      setFormError('حجم الفيديو أكبر من الحد المسموح. الحد الأقصى 100 ميجابايت.');
      e.target.value = '';
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.src = objectUrl;
    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('تعذر قراءة مدة الفيديو'));
      });
      if (!Number.isFinite(video.duration) || video.duration > 60) {
        URL.revokeObjectURL(objectUrl);
        setFormError('مدة الفيديو يجب ألا تتجاوز دقيقة واحدة.');
        e.target.value = '';
        return;
      }
    } catch {
      URL.revokeObjectURL(objectUrl);
      setFormError('تعذر قراءة الفيديو. جرّب ملف MP4 أو WebM صالحاً.');
      e.target.value = '';
      return;
    } finally {
      video.removeAttribute('src');
      video.load();
    }

    setVideoFile(file);
    setVideoPreviewUrl(objectUrl);
    setFallbackVideoUrl('');
    setFormError('');
  };

  const removeSelectedVideo = () => {
    setVideoFile(null);
    if (videoPreviewUrl) {
      URL.revokeObjectURL(videoPreviewUrl);
    }
    setVideoPreviewUrl('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const resetForm = () => {
    setOwnerName(''); setAccountName(''); setAccountLevel(''); setMythicsCount('');
    setApartmentLevel(''); setGoldCount(''); setUpgradableWeapons(''); setMaxedWeapons('');
    setCarsCount(''); setHashtagsCount(''); setLinkedServices(''); setSalePrice('');
    setSellerPhone(''); setTransferPhone(''); setSiteRating('5'); setIsAgreed(false);
    setAccountNotes('');
    setFallbackVideoUrl(''); setVideoFile(null); setIsComplete(false); setUploadProgress(0);
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    setVideoPreviewUrl('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const requiredDetails = [
      ownerName, accountName, accountLevel, mythicsCount, apartmentLevel,
      goldCount, upgradableWeapons, maxedWeapons, carsCount, hashtagsCount,
      linkedServices, salePrice, sellerPhone, transferPhone,
    ];
    if (requiredDetails.some((value) => !value.trim())) {
      setFormError('يرجى ملء بيانات الحساب المطلوبة. إذا لم توجد ميزة، اكتب «لا يوجد».');
      return;
    }

    if (!videoFile && !fallbackVideoUrl.trim()) {
      setFormError('أرفق فيديو لا يتجاوز دقيقة و100 ميجابايت، أو ضع رابط فيديو صالحاً.');
      return;
    }

    if (!videoFile && getEmbeddableVideoUrl(fallbackVideoUrl).type === 'none') {
      setFormError('رابط الفيديو غير صالح. استخدم رابط TikTok أو YouTube أو Google Drive أو رابط فيديو مباشر.');
      return;
    }

    if (!isAgreed) {
      setFormError('يرجى الموافقة على الشروط وتأكيد تحويل رسوم العرض (5 دينار).');
      return;
    }
    setFormError('');
    setConfirmReviewOpen(true);
  };

  const confirmAndSubmit = async () => {
    setConfirmReviewOpen(false);
    setIsSubmitting(true);
    setUploadProgress(0);
    try {
      const submission: Omit<PubgSellSubmission, 'id' | 'date' | 'status'> = {
        ownerName: ownerName.trim(),
        accountName: accountName.trim(),
        accountLevel: accountLevel.trim() || '60',
        mythicsCount: mythicsCount.trim() || '0',
        apartmentLevel: apartmentLevel.trim() || '',
        goldCount: goldCount.trim() || '0',
        upgradableWeapons: upgradableWeapons.trim() || '',
        maxedWeapons: maxedWeapons.trim() || '',
        carsCount: carsCount.trim() || '0',
        hashtagsCount: hashtagsCount.trim() || '0',
        linkedServices: linkedServices.trim() || 'جيميل / رقم هاتف',
        salePrice: salePrice.trim(),
        sellerPhone: sellerPhone.trim(),
        transferPhone: transferPhone.trim(),
        storeReceivePhone: storeReceivePhone,
        videoUrl: fallbackVideoUrl.trim(),
        notes: accountNotes.trim(),
        siteRating: siteRating,
        displayOnSite: 'لا', // Default to 'لا' in sheet until admin verifies 5 LYD and clicks approve
      };

      const saved = await submitSellAccount(submission, videoFile || undefined, setUploadProgress);
      if (!saved.success) {
        setFormError(saved.message || 'تعذر إرسال الطلب. تأكد من الاتصال ثم حاول مرة أخرى.');
      } else {
        resetForm();
        setIsComplete(true);
      }
    } catch {
      setFormError('تعذر إرسال الطلب الآن. بقيت بياناتك محفوظة؛ حاول مرة أخرى بعد قليل.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-3 sm:p-4">
      {/* Backdrop */}
      <div
        id="sell-modal-backdrop"
        onClick={() => !isSubmitting && setIsSellAccountOpen(false)}
        className="fixed inset-0 bg-black/85 backdrop-blur-md transition-opacity"
      />

      {/* Dialog Box */}
      <div className="relative w-full max-w-2xl bg-[#12141e] border border-white/10 rounded-3xl shadow-2xl overflow-hidden z-10 my-6 text-right">
        {isSubmitting && (
          <div className="absolute inset-0 z-40 bg-[#090a10]/90 backdrop-blur-sm flex flex-col items-center justify-center gap-4 text-center p-8">
            <Loader2 className="w-10 h-10 text-red-500 animate-spin" />
            <div>
              <p className="text-base font-black text-white">جارٍ تسجيل الحساب...</p>
            <p className="text-xs text-slate-300 mt-2">{videoFile ? `جارٍ رفع الفيديو إلى ${uploadProgress}%، يرجى إبقاء الصفحة مفتوحة.` : 'جارٍ حفظ الطلب، يرجى الانتظار.'}</p>
            {videoFile && <div className="w-56 h-2 bg-white/10 rounded-full overflow-hidden mt-3"><div className="h-full bg-gradient-to-r from-red-500 to-rose-400 transition-all" style={{ width: `${uploadProgress}%` }} /></div>}
            </div>
          </div>
        )}
        {/* Header */}
        <div className="relative p-5 sm:p-6 bg-gradient-to-b from-red-600/20 via-transparent to-transparent border-b border-white/5 flex items-center justify-between">
          <button
            id="close-sell-modal-btn"
            onClick={() => setIsSellAccountOpen(false)}
            disabled={isSubmitting}
            className="w-10 h-10 rounded-2xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3">
            <div>
              <h2 className="text-lg sm:text-xl font-black text-white flex items-center gap-2 justify-end">
                <span>عرض حساب PUBG للبيع</span>
                <Sparkles className="w-5 h-5 text-red-500" />
              </h2>
              <p className="text-slate-400 text-xs mt-0.5">
                أكمل البيانات بدقة، ثم تراجع الإدارة الطلب قبل عرضه للبيع
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-red-600/20 border border-red-500/30 flex items-center justify-center text-red-500 flex-shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
          </div>
        </div>

        {isComplete ? (
          <div className="p-7 sm:p-10 text-center space-y-5">
            <div className="mx-auto w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center"><CheckCircle2 className="w-9 h-9" /></div>
            <div className="space-y-2">
              <h3 className="text-xl font-black text-white">تم حفظ طلب عرض الحساب</h3>
              <p className="text-sm text-slate-300 leading-7">أرسلنا تفاصيل الحساب إلى واتساب. أرفق إثبات تحويل رسوم العرض البالغة 5 د.ل. سيبقى الحساب مخفياً حتى تراجعه الإدارة.</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button type="button" onClick={() => setIsSellAccountOpen(false)} className="px-5 py-3 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-bold">العودة إلى الحسابات</button>
              <button type="button" onClick={() => { setIsComplete(false); resetForm(); }} className="px-5 py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-bold">إضافة حساب آخر</button>
            </div>
          </div>
        ) : <>
        {/* 5 LYD Fee Notice Banner */}
        <div className="mx-5 sm:mx-6 mt-3 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3 text-xs text-amber-200">
          <AlertCircle className="w-5 h-5 text-amber-400 flex-shrink-0" />
          <div className="text-right flex-1">
            <span className="font-bold block">رسوم عرض الحساب: 5 دينار ليبي فقط</span>
            <span>يتم تحويل الـ 5 دينار إلى الرقم <strong className="text-white font-mono px-1 bg-black/40 rounded">{storeReceivePhone}</strong> ثم كتابة رقمك المحول منه بالأسفل.</span>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 max-h-[68vh] overflow-y-auto custom-scrollbar">
          {formError && <div role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs leading-6">{formError}</div>}
          {/* Section 1: Basic Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                1. {formLabels[0]} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="مثال: محمد أحمد علي"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                2. {formLabels[1]} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="مثال: 〆KING〆 أو NOOB_KILLER"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>
          </div>

          {/* Section 2: Levels & Mythics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                3. {formLabels[2]} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={accountLevel}
                onChange={(e) => setAccountLevel(e.target.value)}
                placeholder="مثال: 78"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                4. {formLabels[3]} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={mythicsCount}
                onChange={(e) => setMythicsCount(e.target.value)}
                placeholder="مثال: 55"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                5. {formLabels[4]}
              </label>
              <input
                type="text"
                required
                value={apartmentLevel}
                onChange={(e) => setApartmentLevel(e.target.value)}
                placeholder="مثال: لفل 15 أو لا يوجد"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                6. {formLabels[5]}
              </label>
              <input
                type="text"
                required
                value={goldCount}
                onChange={(e) => setGoldCount(e.target.value)}
                placeholder="مثال: 3 قطع"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>
          </div>

          {/* Section 3: Weapons, Cars, Hashtags */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                7. {formLabels[6]}
              </label>
              <input
                type="text"
                required
                value={upgradableWeapons}
                onChange={(e) => setUpgradableWeapons(e.target.value)}
                placeholder="مثال: M4 جوكر ماكس، اوم لفل 4"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                8. {formLabels[7]}
              </label>
              <input
                type="text"
                required
                value={maxedWeapons}
                onChange={(e) => setMaxedWeapons(e.target.value)}
                placeholder="مثال: M4 جوكر ماكس، اوم ماكس"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                9. {formLabels[8]}
              </label>
              <input
                type="text"
                required
                value={carsCount}
                onChange={(e) => setCarsCount(e.target.value)}
                placeholder="مثال: لمبرجيني، جيب، بوجاتي"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                10. {formLabels[9]}
              </label>
              <input
                type="text"
                required
                value={hashtagsCount}
                onChange={(e) => setHashtagsCount(e.target.value)}
                placeholder="مثال: مصير مميز، كونكيرور"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>
          </div>

          {/* Section 4: Links & Pricing */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                11. {formLabels[10]} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={linkedServices}
                onChange={(e) => setLinkedServices(e.target.value)}
                placeholder="مثال: جيميل متاح، فيسبوك ملغي، هاتف متاح"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                12. {formLabels[11]} <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                required
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                placeholder="مثال: 1250"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right font-mono"
              />
            </div>
          </div>

          {/* Section 5: Phones & Transfer verification */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                13. {formLabels[12]} <span className="text-red-500">*</span>
              </label>
              <input
                type="tel"
                required
                value={sellerPhone}
                onChange={(e) => setSellerPhone(e.target.value)}
                placeholder="091XXXXXXX"
                className="w-full bg-[#171a26] border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-amber-300 mb-1">
                14. {formLabels[13]} <span className="text-red-500">*</span>
              </label>
              <input
                type="tel"
                required
                value={transferPhone}
                onChange={(e) => setTransferPhone(e.target.value)}
                placeholder="رقم هاتفك الذي حولت منه"
                className="w-full bg-[#171a26] border border-amber-500/40 focus:border-amber-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-400 mb-1">
                15. رقم تحويل الـ 5 دينار إليه
              </label>
              <input
                type="text"
                disabled
                value={storeReceivePhone}
                className="w-full bg-[#0d0f17] border border-white/5 rounded-xl p-3 text-xs sm:text-sm text-amber-400 outline-none text-right font-mono cursor-not-allowed font-bold"
              />
            </div>
          </div>

          {/* Section 6: Video Upload (Field 15) */}
          <div className="p-4 rounded-2xl bg-[#171a26] border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-400">MP4, WebM (حتى دقيقة واحدة و100 MB)</span>
              <label className="text-xs font-bold text-white flex items-center gap-1.5">
                <span>16. فيديو الحساب (حتى دقيقة واحدة)</span>
                <Video className="w-4 h-4 text-red-500" />
              </label>
            </div>

            {/* Direct File Upload area */}
            <div className="relative">
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                onChange={handleVideoFileChange}
                className="hidden"
                id="pubg-video-upload-input"
              />

              {!videoFile ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full p-4 rounded-2xl border-2 border-dashed border-white/15 hover:border-red-500/50 bg-black/30 hover:bg-black/40 flex flex-col items-center justify-center gap-2 transition-all group cursor-pointer"
                >
                  <Upload className="w-7 h-7 text-slate-400 group-hover:text-red-500 group-hover:scale-110 transition-transform" />
                  <span className="text-xs font-bold text-slate-300">
                    اضغط لاختيار فيديو الحساب من جهازك مباشرة
                  </span>
                  <span className="text-[10px] text-slate-500">
                    سيُرفع الفيديو على دفعات بطلبك ليتمكن الفريق من مراجعته
                  </span>
                </button>
              ) : (
                <div className="flex items-center justify-between p-3 rounded-xl bg-black/40 border border-emerald-500/30">
                  <button
                    type="button"
                    onClick={removeSelectedVideo}
                    className="p-1.5 rounded-lg bg-red-600/20 text-red-400 hover:bg-red-600 hover:text-white transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>

                  <div className="flex items-center gap-3 text-right">
                    <div>
                      <p className="text-xs font-bold text-emerald-400 truncate max-w-[200px]">
                        {videoFile.name}
                      </p>
                      <p className="text-[10px] text-slate-400 font-mono">
                        {(videoFile.size / (1024 * 1024)).toFixed(2)} MB
                      </p>
                    </div>
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                  </div>
                </div>
              )}
            </div>

            {/* Fallback URL for an externally hosted video */}
            <div className="pt-2 border-t border-white/5">
              <label className="block text-[11px] text-slate-400 mb-1">
                أو ضع رابط الفيديو من TikTok أو YouTube أو Google Drive:
              </label>
              <input
                type="url"
                value={fallbackVideoUrl}
                onChange={(e) => setFallbackVideoUrl(e.target.value)}
                placeholder="https://www.tiktok.com/@.../video/..."
                className="w-full bg-black/30 border border-white/10 rounded-xl p-2.5 text-xs text-white outline-none text-right font-mono"
              />
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#171a26] border border-white/10">
            <label htmlFor="pubg-account-notes" className="block text-xs font-bold text-slate-200 mb-2">
              ملاحظات إضافية عن الحساب <span className="text-slate-500 font-normal">(اختياري، للإدارة فقط)</span>
            </label>
            <textarea
              id="pubg-account-notes"
              value={accountNotes}
              onChange={(e) => setAccountNotes(e.target.value.slice(0, 600))}
              maxLength={600}
              rows={3}
              placeholder="اكتب أي تفاصيل تساعد الإدارة في مراجعة الحساب أو طريقة تسليمه."
              className="w-full resize-y bg-black/30 border border-white/10 focus:border-red-500 rounded-xl p-3 text-xs sm:text-sm text-white outline-none text-right"
            />
            <p className="text-[10px] text-slate-500 mt-1">{accountNotes.length}/600 حرف</p>
          </div>

          {/* Section 7: Site Rating (Field 17) */}
          <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#171a26] border border-white/10">
            <div className="flex items-center gap-2">
              {[5, 4, 3, 2, 1].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setSiteRating(String(star))}
                  className={`p-1.5 rounded-lg transition-colors ${
                    Number(siteRating) >= star ? 'text-amber-400' : 'text-slate-600'
                  }`}
                >
                  <Star className={`w-5 h-5 ${Number(siteRating) >= star ? 'fill-amber-400' : ''}`} />
                </button>
              ))}
            </div>
            <label className="text-xs font-bold text-slate-300">
              17. تقييمك لمتجرنا والخدمة:
            </label>
          </div>

          {/* Section 8: Agreement & Status notice (Field 18) */}
          <div className="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-3 text-xs text-slate-300">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                required
                checked={isAgreed}
                onChange={(e) => setIsAgreed(e.target.checked)}
                className="mt-1 w-4 h-4 rounded accent-red-600"
              />
              <span className="leading-relaxed">
                <strong>18. التعهد والموافقة:</strong> أتعهد بصحة بيانات الحساب وتحويل رسوم العرض (5 دينار)، وأعلم أن الحساب سيبقى مخفياً حتى تراجعه الإدارة وتوافق على عرضه.
              </span>
            </label>
          </div>

          {/* Submit Button */}
          <div className="pt-2">
            <button
              type="submit"
              id="submit-sell-account-final-btn"
              disabled={isSubmitting}
              className="w-full py-4 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 active:scale-98 text-white rounded-2xl font-black text-sm shadow-xl shadow-red-950/80 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>جارٍ تسجيل الحساب...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-5 h-5" />
                  <span>إرسال وتأكيد عرض الحساب الآن</span>
                </>
              )}
            </button>
          </div>
        </form>
        {confirmReviewOpen && (
          <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div role="dialog" aria-modal="true" aria-labelledby="sell-review-title" className="w-full max-w-md rounded-3xl border border-red-500/30 bg-[#151824] shadow-2xl p-5 sm:p-6 text-right">
              <div className="flex items-center gap-3 mb-4"><div className="w-10 h-10 rounded-xl bg-red-500/15 text-red-400 flex items-center justify-center"><ShieldCheck className="w-5 h-5" /></div><h3 id="sell-review-title" className="text-lg font-black text-white">راجع البيانات قبل الإرسال</h3></div>
              <div className="rounded-2xl bg-black/25 border border-white/5 p-4 space-y-2 text-sm text-slate-300">
                <p><span className="text-slate-500">المالك:</span> {ownerName}</p>
                <p><span className="text-slate-500">اسم الحساب:</span> {accountName}</p>
                <p><span className="text-slate-500">المستوى / الميثيك:</span> {accountLevel} / {mythicsCount}</p>
                <p><span className="text-slate-500">السكنات / الميثيك الذهبي:</span> {apartmentLevel} / {goldCount}</p>
                <p><span className="text-slate-500">الأسلحة المتطورة / المكتملة:</span> {upgradableWeapons} / {maxedWeapons}</p>
                <p><span className="text-slate-500">السيارات / الألقاب / الربط:</span> {carsCount} / {hashtagsCount} / {linkedServices}</p>
                <p><span className="text-slate-500">السعر:</span> {salePrice} د.ل</p>
                <p><span className="text-slate-500">هاتف البائع / رقم التحويل:</span> {sellerPhone} / {transferPhone}</p>
                <p><span className="text-slate-500">الفيديو:</span> {videoFile ? `${videoFile.name} (${(videoFile.size / (1024 * 1024)).toFixed(1)} MB)` : 'رابط فيديو'}</p>
                {accountNotes.trim() && <p className="whitespace-pre-wrap"><span className="text-slate-500">ملاحظات الحساب:</span> {accountNotes.trim()}</p>}
              </div>
              <p className="text-xs text-amber-200 leading-6 mt-4">سيُرسل الطلب بعد موافقتك، وسيبقى مخفياً حتى مراجعة الإدارة. حوّل 5 د.ل إلى {storeReceivePhone}.</p>
              <div className="grid grid-cols-2 gap-3 mt-5">
                <button type="button" onClick={() => setConfirmReviewOpen(false)} className="py-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-sm font-bold">رجوع للتعديل</button>
                <button type="button" onClick={confirmAndSubmit} className="py-3 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 text-white text-sm font-bold">تأكيد الإرسال</button>
              </div>
            </div>
          </div>
        )}
        </>}
      </div>
    </div>
  );
};
