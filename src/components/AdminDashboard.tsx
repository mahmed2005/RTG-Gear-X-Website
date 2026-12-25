import React, { useState, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { Product, PubgAccount, UcPackage, Category, CategoryItem, CategoryStatus, SimilarCategoryGroup, PromoCode } from '../types';
import { AppsScriptService, AppsScriptConfig } from '../services/appsScript';
import { GOOGLE_APPS_SCRIPT_TEMPLATE } from '../services/appsScriptTemplate';
import { DeliveryRatesAdmin } from './DeliveryRatesAdmin';
import { AdminOrdersTab } from './AdminOrdersTab';
import { AdminHomepageCmsTab } from './AdminHomepageCmsTab';
import { compressImage } from '../utils/imageCompressor';
import { getAdminAuthHeaders } from '../utils/adminAuth';
import { DEFAULT_PUBG_FORM_LABELS } from '../data/initialData';
import { 
  Gamepad2, 
  UserCheck, 
  Zap, 
  ShoppingBag, 
  Plus, 
  Trash2, 
  Check, 
  X, 
  Phone, 
  ExternalLink, 
  RefreshCw, 
  Copy, 
  Link2, 
  AlertCircle, 
  CheckCircle2, 
  Eye, 
  EyeOff, 
  MessageCircle, 
  LogOut, 
  Upload, 
  Image as ImageIcon, 
  ShieldCheck, 
  Share2, 
  Globe, 
  AlertTriangle,
  Truck,
  Sparkles,
  Edit3,
  Save,
  Layers,
  KeyRound,
  Lock,
  FolderPlus,
  ArrowUp,
  ArrowDown,
  Power,
  Loader2,
  ClipboardList,
  LayoutTemplate,
  Tag
} from 'lucide-react';

type AdminTab = 'products' | 'pubg_accounts' | 'pubg_uc' | 'delivery_rates' | 'categories' | 'incoming_orders' | 'homepage_cms' | 'admin_security' | 'social_contact' | 'discount_codes' | 'sheets_sync';

interface DeleteItemState {
  type: 'product' | 'pubg_account' | 'pubg_uc' | 'category';
  id: string;
  name: string;
}

export const AdminDashboard: React.FC = () => {
  const {
    products,
    addProduct,
    deleteProduct,
    updateProduct,
    toggleProductStock,
    toggleProductVisibility,
    allPubgAccounts,
    pubgAccounts,
    togglePubgDisplay,
    togglePubgSold,
    deletePubgAccount,
    updatePubgAccount,
    ucPackages,
    addUcPackage,
    deleteUcPackage,
    updateUcPackage,
    toggleUcPackageStock,
    deliveryRates,
    orders,
    settings,
    updateSettings,
    setCurrentPage,
    refreshFromAppsScript,
    isAppsScriptSyncing,
    setPreviewVideoUrl,
    categories,
    categoryItems,
    similarCategoryGroups,
    isCategoriesLoading,
    categoriesError,
    fetchCategoriesFromSheets,
    syncCategoriesWithProductsFromSheets,
    mergeCategoryItems,
    addCategoryItem,
    updateCategoryItem,
    deleteCategoryItem,
    toggleCategoryItemStatus,
    reorderCategoryItems,
    addCategory,
    deleteCategory,
    saveCategoriesToSheets,
    adminAuthStatus,
    adminUsername,
    logoutAdmin,
    changeAdminCredentials,
  } = useStore();

  const [activeTab, setActiveTab] = useState<AdminTab>('products');
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Category Management State
  const [newCatInput, setNewCatInput] = useState('');
  const [newCatSlug, setNewCatSlug] = useState('');
  const [newCatStatus, setNewCatStatus] = useState<CategoryStatus>('نشط');
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);
  const [isUpdatingCategory, setIsUpdatingCategory] = useState(false);
  const [busyCategoryId, setBusyCategoryId] = useState<string | null>(null);
  const [draftOrder, setDraftOrder] = useState<Record<string, number>>({});
  const [isOrderDirty, setIsOrderDirty] = useState(false);
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [isSavingCategories, setIsSavingCategories] = useState(false);
  const [lastSyncNote, setLastSyncNote] = useState<string | null>(null);
  const [mergeModalGroup, setMergeModalGroup] = useState<SimilarCategoryGroup | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [mergeSourceId, setMergeSourceId] = useState<string>('');
  const [isMergingCategories, setIsMergingCategories] = useState(false);

  // Sync categories with Column C of "المنتجات" and update Product Count when opening the Categories tab
  useEffect(() => {
    if (activeTab === 'categories') {
      syncCategoriesWithProductsFromSheets().then((res) => {
        if (res.success && res.message) {
          setLastSyncNote(res.message);
        }
      });
    }
  }, [activeTab]);

  // Keep draft sort orders synchronized with loaded categoryItems
  useEffect(() => {
    const map: Record<string, number> = {};
    categoryItems.forEach((item, idx) => {
      map[item.id] = item.sortOrder || idx + 1;
    });
    setDraftOrder(map);
    setIsOrderDirty(false);
  }, [categoryItems]);

  // Active categories list for Add/Edit Product dropdowns (only active categories sorted by sortOrder)
  const activeProductCategories: string[] = categoryItems.length > 0
    ? categoryItems
        .filter((c) => c.status === 'نشط' && c.name !== 'الكل')
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
        .map((c) => c.name)
    : categories.filter((c) => c !== 'الكل');

  // Admin Security Management State
  const [currentAdminUser, setCurrentAdminUser] = useState(adminUsername || 'admin');
  const [currentAdminPass, setCurrentAdminPass] = useState('');
  const [newAdminUser, setNewAdminUser] = useState(adminUsername || 'admin');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [confirmAdminPass, setConfirmAdminPass] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [isLoadingCurrentPass, setIsLoadingCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [isSavingCredentials, setIsSavingCredentials] = useState(false);

  useEffect(() => {
    if (adminUsername) {
      setCurrentAdminUser(adminUsername);
      setNewAdminUser(adminUsername);
    }
  }, [adminUsername]);

  // Deletion Confirmation Modal State
  const [itemToDelete, setItemToDelete] = useState<DeleteItemState | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Apps Script Sync State
  const [appsScriptConfig, setAppsScriptConfig] = useState<AppsScriptConfig>(AppsScriptService.getConfig());
  const [webAppUrl, setWebAppUrl] = useState(appsScriptConfig.webAppUrl || '');
  const [isCopied, setIsCopied] = useState(false);
  const [isManualSyncing, setIsManualSyncing] = useState(false);

  // Products Tab State
  const [isAddingProduct, setIsAddingProduct] = useState(false);
  const [isSubmittingProduct, setIsSubmittingProduct] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isGeneratingAiDesc, setIsGeneratingAiDesc] = useState(false);
  const [productForm, setProductForm] = useState<Omit<Product, 'id'>>({
    name: '',
    category: '',
    price: 0,
    oldPrice: undefined,
    image: '',
    imageBase64: '',
    description: '',
    inStock: true,
    isVisible: true,
  });

  // PUBG Accounts Tab State
  const [isAddingAccount, setIsAddingAccount] = useState(false);
  const [editingAccount, setEditingAccount] = useState<PubgAccount | null>(null);
  const [accountForm, setAccountForm] = useState({
    ownerName: '',
    accountName: '',
    accountLevel: '70',
    mythicsCount: '30',
    apartmentLevel: 'مستوى 5',
    goldCount: '2',
    upgradableWeapons: 'M4 جوكر لفل 5',
    maxedWeapons: '',
    carsCount: '3',
    hashtagsCount: '4',
    linkedServices: 'جيميل متاح',
    salePrice: '500',
    sellerPhone: '0912345678',
    transferPhone: '0912345678',
    videoUrl: '',
  });
  const [pubgFormLabelsDraft, setPubgFormLabelsDraft] = useState<string[]>(() =>
    Array.isArray(settings.pubgFormLabels) && settings.pubgFormLabels.length === 14
      ? [...settings.pubgFormLabels]
      : [...DEFAULT_PUBG_FORM_LABELS]
  );
  const [isSavingPubgFormLabels, setIsSavingPubgFormLabels] = useState(false);
  const [isEditingPubgFormLabels, setIsEditingPubgFormLabels] = useState(false);
  const pubgFormLabels = Array.isArray(settings.pubgFormLabels) && settings.pubgFormLabels.length === 14
    ? settings.pubgFormLabels
    : DEFAULT_PUBG_FORM_LABELS;
  const [manualAccountVideo, setManualAccountVideo] = useState<File | null>(null);
  const [manualAccountVideoBase64, setManualAccountVideoBase64] = useState('');
  const [isManualAccountVideoProcessing, setIsManualAccountVideoProcessing] = useState(false);

  useEffect(() => {
    if (Array.isArray(settings.pubgFormLabels) && settings.pubgFormLabels.length === 14) {
      setPubgFormLabelsDraft([...settings.pubgFormLabels]);
    }
  }, [settings.pubgFormLabels]);

  // UC Packages Tab State
  const [isAddingUc, setIsAddingUc] = useState(false);
  const [editingUcPackage, setEditingUcPackage] = useState<UcPackage | null>(null);
  const [ucForm, setUcForm] = useState<Omit<UcPackage, 'id'>>({
    ucAmount: 660,
    bonusUc: 60,
    price: 35,
    isPopular: false,
  });

  // Social & Contact Links Form State
  const [socialForm, setSocialForm] = useState({
    tiktokUrl: settings.tiktokUrl || 'https://www.tiktok.com/@rtg_gear_x',
    tiktokHandle: settings.tiktokHandle || '@rtg_gear_x',
    facebookUrl: settings.facebookUrl || 'https://www.facebook.com/share/18H2vFuhd9/',
    facebookHandle: settings.facebookHandle || 'RTG Gear X',
    instagramUrl: settings.instagramUrl || 'https://www.instagram.com/rtg_gear_x',
    instagramHandle: settings.instagramHandle || '@rtg_gear_x',
    whatsappNumber: settings.whatsappNumber || '218934590635',
    phoneDisplay: settings.phoneDisplay || '+218 93 459 0635',
    supportPhoneAlt: settings.supportPhoneAlt || '0934590635',
    transferFeePhone: settings.transferFeePhone || '0943981577',
  });
  const [isSavingSocial, setIsSavingSocial] = useState(false);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [promoForm, setPromoForm] = useState({ code: '', discountType: 'percent' as 'percent' | 'fixed', value: '10', startDate: '', endDate: '', maxUses: '', minimumSubtotal: '', active: true });
  const [editingPromo, setEditingPromo] = useState<PromoCode | null>(null);
  const [isLoadingPromos, setIsLoadingPromos] = useState(false);
  const [isSavingPromo, setIsSavingPromo] = useState(false);

  const loadPromoCodes = async () => {
    setIsLoadingPromos(true);
    try {
      const loaded = await AppsScriptService.fetchPromoCodes();
      setPromoCodes(loaded);
    } catch (error: any) {
      showToast('error', error?.message || 'تعذر جلب أكواد الخصم.');
    } finally {
      setIsLoadingPromos(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'discount_codes') void loadPromoCodes();
  }, [activeTab]);

  const handleSavePromoCode = async (event: React.FormEvent) => {
    event.preventDefault();
    const config = AppsScriptService.getConfig();
    const value = Number(promoForm.value);
    if (!promoForm.code.trim() || value <= 0 || (promoForm.discountType === 'percent' && value > 100)) {
      showToast('error', 'أدخل كوداً وقيمة خصم صحيحة.');
      return;
    }
    const code: PromoCode = {
      id: editingPromo?.id || `promo-${Date.now()}`,
      code: promoForm.code.trim().toUpperCase().replace(/\s+/g, ''),
      discountType: promoForm.discountType,
      value,
      startDate: promoForm.startDate,
      endDate: promoForm.endDate,
      maxUses: Number(promoForm.maxUses) || 0,
      usedCount: editingPromo?.usedCount || 0,
      minimumSubtotal: Number(promoForm.minimumSubtotal) || 0,
      active: promoForm.active,
    };
    setIsSavingPromo(true);
    try {
      if (!config.webAppUrl || !await AppsScriptService.savePromoCode(config.webAppUrl, code)) throw new Error('تعذر حفظ الكود في Google Sheets.');
      setPromoCodes((previous) => [...previous.filter((item) => item.id !== code.id), code]);
      setEditingPromo(null);
      setPromoForm({ code: '', discountType: 'percent', value: '10', startDate: '', endDate: '', maxUses: '', minimumSubtotal: '', active: true });
      showToast('success', 'تم حفظ كود الخصم.');
    } catch (error: any) {
      showToast('error', error?.message || 'تعذر حفظ كود الخصم.');
    } finally {
      setIsSavingPromo(false);
    }
  };

  const handleEditPromo = (code: PromoCode) => {
    setEditingPromo(code);
    setPromoForm({ code: code.code, discountType: code.discountType, value: String(code.value), startDate: code.startDate || '', endDate: code.endDate || '', maxUses: code.maxUses ? String(code.maxUses) : '', minimumSubtotal: code.minimumSubtotal ? String(code.minimumSubtotal) : '', active: code.active });
  };

  const handleDeletePromo = async (code: PromoCode) => {
    const config = AppsScriptService.getConfig();
    try {
      if (!config.webAppUrl || !await AppsScriptService.deletePromoCode(config.webAppUrl, code.id)) throw new Error('تعذر حذف الكود.');
      setPromoCodes((previous) => previous.filter((item) => item.id !== code.id));
      if (editingPromo?.id === code.id) setEditingPromo(null);
      showToast('success', 'تم حذف كود الخصم.');
    } catch (error: any) {
      showToast('error', error?.message || 'تعذر حذف الكود.');
    }
  };

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMsg({ type, text });
    setTimeout(() => setToastMsg(null), 5000);
  };

  const handleSavePubgFormLabels = async () => {
    const labels = pubgFormLabelsDraft.map((label) => label.trim());
    if (labels.length !== 14 || labels.some((label) => !label)) {
      showToast('error', 'أكمل أسماء الحقول الأربعة عشر قبل الحفظ.');
      return;
    }
    setIsSavingPubgFormLabels(true);
    try {
      const saved = await updateSettings({ pubgFormLabels: labels });
      if (!saved) throw new Error('تعذر حفظ الإعدادات. تحقق من الاتصال ثم حاول مرة أخرى.');
      showToast('success', 'تم حفظ أسماء الحقول.');
    } catch (error: any) {
      showToast('error', error?.message || 'تعذر حفظ أسماء الحقول.');
    } finally {
      setIsSavingPubgFormLabels(false);
    }
  };

  // AI Description Generator Handler
  const handleGenerateAiDescription = async (target: 'add' | 'edit') => {
    const name = target === 'add' ? productForm.name : editingProduct?.name;
    const category = target === 'add' ? productForm.category : editingProduct?.category;

    if (!name || !name.trim()) {
      showToast('error', 'يرجى كتابة اسم المنتج أولاً لتوليد الوصف بالذكاء الاصطناعي');
      return;
    }

    setIsGeneratingAiDesc(true);
    try {
      const res = await fetch('/api/generate-description', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminAuthHeaders(),
        },
        body: JSON.stringify({ productName: name, category }),
      });
      const data = await res.json();
      if (data.description) {
        if (target === 'add') {
          setProductForm((prev) => ({ ...prev, description: data.description }));
        } else if (editingProduct) {
          setEditingProduct((prev) => prev ? ({ ...prev, description: data.description }) : null);
        }
        showToast('success', '✨ تم توليد وصف المنتج بالذكاء الاصطناعي بنجاح!');
      } else {
        showToast('error', data.error || 'تعذر توليد الوصف، يرجى المحاولة لاحقاً');
      }
    } catch (err: any) {
      showToast('error', 'حدث خطأ أثناء الاتصال بمحرك الذكاء الاصطناعي');
    } finally {
      setIsGeneratingAiDesc(false);
    }
  };

  // Save Edited Product
  const handleSaveEditedProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    updateProduct(editingProduct.id, editingProduct);
    setEditingProduct(null);
    showToast('success', `تم حفظ وتعديل المنتج "${editingProduct.name}" بنجاح!`);
  };

  // Save Edited PUBG Account
  const handleSaveEditedAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    updatePubgAccount(editingAccount.id, editingAccount);
    setEditingAccount(null);
    showToast('success', `تم حفظ وتعديل حساب PUBG "${editingAccount.accountName || editingAccount.title}" بنجاح!`);
  };

  // Save Edited UC Package
  const handleSaveEditedUcPackage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUcPackage) return;
    updateUcPackage(editingUcPackage.id, editingUcPackage);
    setEditingUcPackage(null);
    showToast('success', `تم حفظ وتعديل باقة الشدات "${editingUcPackage.ucAmount} UC" بنجاح!`);
  };

  const handleLogout = async () => {
    await logoutAdmin();
    setCurrentPage('home');
  };

  // Perform Item Deletion
  const handleConfirmDelete = async () => {
    if (!itemToDelete) return;
    setIsDeleting(true);
    try {
      if (itemToDelete.type === 'product') {
        deleteProduct(itemToDelete.id);
        showToast('success', `تم حذف المنتج "${itemToDelete.name}" نهائياً من الموقع وجدول Google Sheets`);
      } else if (itemToDelete.type === 'pubg_account') {
        deletePubgAccount(itemToDelete.id);
        showToast('success', `تم حذف حساب PUBG "${itemToDelete.name}" نهائياً من الموقع وجدول Google Sheets`);
      } else if (itemToDelete.type === 'pubg_uc') {
        deleteUcPackage(itemToDelete.id);
        showToast('success', `تم حذف باقة الشدات "${itemToDelete.name}" نهائياً من الموقع وجدول Google Sheets`);
      } else if (itemToDelete.type === 'category') {
        const res = await deleteCategoryItem(itemToDelete.id);
        if (res.success) {
          showToast('success', res.message);
        } else {
          showToast('error', res.message);
        }
      }
      setItemToDelete(null);
    } catch (err: any) {
      showToast('error', 'حدث خطأ أثناء الحذف: ' + (err.message || 'حاول مجدداً'));
    } finally {
      setIsDeleting(false);
    }
  };

  // Handle Save Social & Contact Links
  const handleSaveSocialLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSocial(true);
    try {
      updateSettings(socialForm);

      const cfg = AppsScriptService.getConfig();
      if (cfg.webAppUrl) {
        await AppsScriptService.saveSettings(cfg.webAppUrl, socialForm);
        showToast('success', 'تم حفظ وتحديث روابط تيك توك وفيسبوك وانستقرام وأرقام الهواتف في Google Sheets والموقع بنجاح!');
      } else {
        showToast('success', 'تم تحديث روابط التواصل في الموقع بنجاح! (قم بربط Google Apps Script لحفظها في الشيت تلقائياً)');
      }
    } catch (err: any) {
      showToast('error', 'تعذر حفظ الروابط: ' + (err.message || 'خطأ في الاتصال'));
    } finally {
      setIsSavingSocial(false);
    }
  };

  // Category Handlers (Connected to Google Sheets "أقسام وتصنيفات المنتجات")
  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newCatInput.trim();
    if (!cleanName) {
      showToast('error', 'يرجى كتابة اسم التصنيف أو القسم الجديد');
      return;
    }

    setIsAddingCategory(true);
    try {
      const res = await addCategoryItem({
        name: cleanName,
        slug: newCatSlug.trim() || undefined,
        status: newCatStatus,
      });
      if (res.success) {
        setNewCatInput('');
        setNewCatSlug('');
        setNewCatStatus('نشط');
        showToast('success', res.message || `تمت إضافة قسم "${cleanName}" بنجاح وحفظه في Google Sheets!`);
      } else {
        showToast('error', res.message || 'حدث خطأ أثناء إضافة التصنيف');
      }
    } finally {
      setIsAddingCategory(false);
    }
  };

  const handleSaveEditedCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory) return;
    const cleanName = editingCategory.name.trim();
    if (!cleanName) {
      showToast('error', 'اسم التصنيف لا يمكن أن يكون فارغاً');
      return;
    }

    setIsUpdatingCategory(true);
    try {
      const res = await updateCategoryItem(editingCategory.id, {
        name: cleanName,
        slug: editingCategory.slug.trim(),
        status: editingCategory.status,
        sortOrder: Number(editingCategory.sortOrder) > 0 ? Number(editingCategory.sortOrder) : 1,
      });
      if (res.success) {
        setEditingCategory(null);
        showToast('success', res.message);
      } else {
        showToast('error', res.message);
      }
    } finally {
      setIsUpdatingCategory(false);
    }
  };

  const handleToggleCategoryStatus = async (catItem: CategoryItem) => {
    const nextStatus: CategoryStatus = catItem.status === 'نشط' ? 'غير نشط' : 'نشط';
    setBusyCategoryId(catItem.id);
    try {
      const res = await toggleCategoryItemStatus(catItem.id, nextStatus);
      if (res.success) {
        showToast('success', res.message);
      } else {
        showToast('error', res.message);
      }
    } finally {
      setBusyCategoryId(null);
    }
  };

  const handleRequestDeleteCategory = (catItem: CategoryItem) => {
    if (catItem.name === 'الكل') {
      showToast('error', 'لا يمكن حذف قسم "الكل" الأساسي');
      return;
    }
    const localCount = products.filter(
      (p) => (p.category || '').trim().toLowerCase() === catItem.name.trim().toLowerCase()
    ).length;
    const prodCount = Math.max(localCount, typeof catItem.productCount === 'number' ? catItem.productCount : 0);
    if (prodCount > 0) {
      showToast(
        'error',
        `لا يمكن حذف تصنيف "${catItem.name}" لأنه مرتبط بعدد (${prodCount}) منتج في المتجر. يرجى تغيير تصنيف تلك المنتجات أولاً قبل الحذف.`
      );
      return;
    }

    setItemToDelete({
      type: 'category',
      id: catItem.id,
      name: catItem.name,
    });
  };

  const handleMoveCategory = async (index: number, direction: 'up' | 'down') => {
    const sorted = [...categoryItems].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= sorted.length) return;

    const swapped = [...sorted];
    const temp = swapped[index];
    swapped[index] = swapped[targetIdx];
    swapped[targetIdx] = temp;

    const reorderedPayload = swapped.map((item, idx) => ({
      id: item.id,
      sortOrder: idx + 1,
    }));

    setIsSavingOrder(true);
    try {
      const res = await reorderCategoryItems(reorderedPayload);
      if (res.success) {
        showToast('success', res.message);
      } else {
        showToast('error', res.message);
      }
    } finally {
      setIsSavingOrder(false);
    }
  };

  const handleSaveManualOrder = async () => {
    if (categoryItems.length === 0) return;
    const sortedByDraft = [...categoryItems]
      .map((item, idx) => ({
        id: item.id,
        sortOrder: Number(draftOrder[item.id]) > 0 ? Number(draftOrder[item.id]) : idx + 1,
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    setIsSavingOrder(true);
    try {
      const res = await reorderCategoryItems(sortedByDraft);
      if (res.success) {
        setIsOrderDirty(false);
        showToast('success', res.message);
      } else {
        showToast('error', res.message);
      }
    } finally {
      setIsSavingOrder(false);
    }
  };

  const handleManualRefreshCategories = async () => {
    setIsSavingCategories(true);
    try {
      const res = await syncCategoriesWithProductsFromSheets();
      if (res.success) {
        if (res.message) setLastSyncNote(res.message);
        showToast('success', res.message || 'تمت مزامنة التصنيفات مع المنتجات وحساب الأعداد في Google Sheets بنجاح!');
      } else {
        showToast('error', res.error || 'تعذر مزامنة التصنيفات من Google Sheets');
      }
    } finally {
      setIsSavingCategories(false);
    }
  };

  const handleOpenMergeModal = (group: SimilarCategoryGroup) => {
    if (!group.categories || group.categories.length < 2) return;
    // Suggest keeping the category with the highest productCount as default target, awaiting explicit user confirmation
    const sorted = [...group.categories].sort((a, b) => b.productCount - a.productCount);
    setMergeTargetId(sorted[0].id);
    setMergeSourceId(sorted[1].id);
    setMergeModalGroup(group);
  };

  const handleConfirmManualMerge = async () => {
    if (!mergeModalGroup || !mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) {
      showToast('error', 'يرجى اختيار التصنيف الذي تريد الإبقاء عليه والتصنيف الذي تريد دمجه');
      return;
    }
    setIsMergingCategories(true);
    try {
      const res = await mergeCategoryItems(mergeSourceId, mergeTargetId);
      if (res.success) {
        setMergeModalGroup(null);
        setLastSyncNote(res.message);
        showToast('success', res.message);
      } else {
        showToast('error', res.message);
      }
    } finally {
      setIsMergingCategories(false);
    }
  };

  // Admin Security Handlers (OK button + Google Sheets Save)
  const handleToggleCurrentPass = async () => {
    if (showCurrentPass) {
      setShowCurrentPass(false);
      return;
    }

    setIsLoadingCurrentPass(true);
    try {
      const liveCredentials = await AppsScriptService.getAdminCredentials(appsScriptConfig.webAppUrl);
      if (!liveCredentials.success || liveCredentials.password === undefined) {
        showToast('error', liveCredentials.message || 'تعذر جلب كلمة المرور الحالية من Google Sheets');
        return;
      }
      setCurrentAdminPass(liveCredentials.password);
      if (liveCredentials.username) setCurrentAdminUser(liveCredentials.username);
      setShowCurrentPass(true);
    } finally {
      setIsLoadingCurrentPass(false);
    }
  };

  const handleSaveAdminCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAdminPass) {
      showToast('error', 'يرجى إدخال كلمة المرور الحالية لتأكيد التغيير');
      return;
    }
    if (!newAdminUser.trim()) {
      showToast('error', 'يرجى إدخال اسم المستخدم الجديد');
      return;
    }
    if (!newAdminPass) {
      showToast('error', 'يرجى إدخال كلمة المرور الجديدة');
      return;
    }
    if (newAdminPass !== confirmAdminPass) {
      showToast('error', 'كلمة المرور الجديدة وتأكيدها غير متطابقين');
      return;
    }
    if (newAdminPass.length < 6) {
      showToast('error', 'يجب أن تتكون كلمة المرور من 6 أحرف/أرقام على الأقل');
      return;
    }

    setIsSavingCredentials(true);
    try {
      const res = await changeAdminCredentials(
        currentAdminPass,
        newAdminUser.trim(),
        newAdminPass
      );
      if (res.success) {
        setCurrentAdminPass('');
        setShowCurrentPass(false);
        setNewAdminPass('');
        setConfirmAdminPass('');
        setCurrentAdminUser(newAdminUser.trim());
        showToast('success', res.message || '✓ تم تغيير وحفظ بيانات دخول الأدمن المشفرة بالخادم بنجاح!');
      } else {
        showToast('error', res.message || 'كلمة المرور الحالية غير صحيحة، تعذر الحفظ');
      }
    } catch (err: any) {
      showToast('error', 'حدث خطأ أثناء حفظ بيانات الدخول: ' + (err.message || ''));
    } finally {
      setIsSavingCredentials(false);
    }
  };

  // 1. Handle Add Product
  const handleProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingProduct) return;
    if (!productForm.name || !productForm.price) {
      showToast('error', 'يرجى إدخال اسم المنتج وسعر المنتج');
      return;
    }

    const effectiveCategory = activeProductCategories.includes(productForm.category)
      ? productForm.category
      : (activeProductCategories[0] || '');

    if (!effectiveCategory) {
      showToast('error', 'لا يوجد تصنيف نشط حالياً. يرجى تفعيل أو إضافة تصنيف من صفحة التصنيفات أولاً.');
      return;
    }

    setIsSubmittingProduct(true);
    const finalImage = productForm.imageBase64 || productForm.image || 'https://images.unsplash.com/photo-1546435770-a3e426bf472b?auto=format&fit=crop&w=800&q=80';

    addProduct({
      ...productForm,
      category: effectiveCategory,
      image: finalImage,
      price: Number(productForm.price),
      oldPrice: productForm.oldPrice ? Number(productForm.oldPrice) : undefined,
      isVisible: productForm.isVisible !== false,
    });

    setProductForm({
      name: '',
      category: activeProductCategories[0] || '',
      price: 0,
      oldPrice: undefined,
      image: '',
      imageBase64: '',
      description: '',
      inStock: true,
      isVisible: true,
    });
    setIsAddingProduct(false);
    setTimeout(() => setIsSubmittingProduct(false), 600);
    showToast('success', 'تمت إضافة المنتج وحفظه في Google Sheet بنجاح!');
  };

  // Image Upload Handler for Products (Add)
  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const compressedBase64 = await compressImage(file, { maxWidth: 1000, maxHeight: 1000, quality: 0.82 });
        setProductForm((prev) => ({
          ...prev,
          imageBase64: compressedBase64,
          image: prev.image || compressedBase64,
        }));
      } catch (err) {
        console.error('Error compressing image:', err);
      }
    }
  };

  // Image Upload Handler for Products (Edit)
  const handleEditImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && editingProduct) {
      try {
        const compressedBase64 = await compressImage(file, { maxWidth: 1000, maxHeight: 1000, quality: 0.82 });
        setEditingProduct((prev) => prev ? ({
          ...prev,
          image: compressedBase64,
        }) : null);
      } catch (err) {
        console.error('Error compressing edit image:', err);
      }
    }
  };

  // 2. Handle PUBG Account Actions (Display in R1: نعم / لا, Available/Sold in Q1: نعم / لا)
  const handleToggleAccountDisplay = async (accId: string, currentStatus: 'نعم' | 'لا' | 'كلا' | undefined) => {
    const isCurrentlyShown = currentStatus === 'نعم';
    const newStatus: 'نعم' | 'لا' = isCurrentlyShown ? 'لا' : 'نعم';
    try {
      await togglePubgDisplay(accId, newStatus);
      showToast(
        'success',
        newStatus === 'نعم' 
          ? 'تم تسجيل (نعم) في الخلية R1 وعرض الحساب بالموقع فوراً!' 
          : 'تم تسجيل (لا) في الخلية R1 وإخفاء الحساب من الموقع بنجاح.'
      );
    } catch (err: any) {
      showToast('error', 'حدث خطأ أثناء تحديث حالة عرض الحساب');
    }
  };

  const handleToggleAccountSold = async (accId: string, currentlySold: boolean) => {
    const nextSold = !currentlySold;
    try {
      await togglePubgSold(accId, nextSold);
      showToast(
        'success',
        nextSold
          ? 'تم تسجيل (لا) في الخلية Q1 (الحساب مسجل كـ تم البيع وغير متاح للشراء)!'
          : 'تم تسجيل (نعم) في الخلية Q1 (عادت حالة الحساب متاحاً للشراء بالموقع)!'
      );
    } catch (err: any) {
      showToast('error', 'حدث خطأ أثناء تحديث حالة البيع');
    }
  };

  const handleManualAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountForm.accountName || !accountForm.sellerPhone) {
      showToast('error', 'يرجى إدخال اسم الحساب ورقم هاتف البائع');
      return;
    }

    const newAcc: PubgAccount = {
      id: `acc-${Date.now()}`,
      title: accountForm.accountName,
      accountName: accountForm.accountName,
      ownerName: accountForm.ownerName,
      level: `LVL ${accountForm.accountLevel}`,
      accountLevel: accountForm.accountLevel,
      badge: 'حساب موثق',
      price: Number(accountForm.salePrice) || 0,
      salePrice: accountForm.salePrice,
      sellerPhone: accountForm.sellerPhone,
      transferPhone: accountForm.transferPhone,
      mythicsCount: accountForm.mythicsCount,
      apartmentLevel: accountForm.apartmentLevel,
      goldCount: accountForm.goldCount,
      upgradableWeaponsCount: accountForm.upgradableWeapons,
      maxedWeapons: accountForm.maxedWeapons,
      carsCount: accountForm.carsCount,
      hashtagsCount: accountForm.hashtagsCount,
      linkedServices: accountForm.linkedServices,
      linkedAccounts: accountForm.linkedServices,
      videoUrl: accountForm.videoUrl,
      image: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=800&q=80',
      isAvailable: true,
      displayOnSite: 'نعم',
      approved: true,
      status: 'approved',
      features: [
        accountForm.mythicsCount ? `${accountForm.mythicsCount} ميثيك` : '',
        accountForm.upgradableWeapons || '',
        accountForm.carsCount ? `${accountForm.carsCount} سيارات` : '',
      ].filter(Boolean),
    };

    // Save to apps script
    const config = AppsScriptService.getConfig();
    if (!config.webAppUrl) {
      showToast('error', 'رابط Google Apps Script غير مضبوط.');
      return;
    }
    try {
      const saved = await AppsScriptService.submitPubgSellAccount(config.webAppUrl, {
        ...accountForm,
        id: newAcc.id,
        displayOnSite: 'نعم',
        videoFileBase64: manualAccountVideoBase64,
        videoFileName: manualAccountVideo?.name,
        videoMimeType: manualAccountVideo?.type,
      });
      if (!saved.success) throw new Error(saved.message || 'تعذر حفظ الحساب. تحقق من الاتصال ثم حاول مرة أخرى.');
      await refreshFromAppsScript();
      await togglePubgDisplay(newAcc.id, 'نعم');
      setIsAddingAccount(false);
      setManualAccountVideo(null);
      setManualAccountVideoBase64('');
      showToast('success', 'تمت إضافة الحساب واعتماده للعرض في الموقع بنجاح!');
    } catch (err: any) {
      showToast('error', err?.message || 'تعذر حفظ الحساب في Google Sheets.');
    }
  };

  // 3. Handle Add UC Package
  const handleUcSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ucForm.ucAmount || !ucForm.price) {
      showToast('error', 'يرجى إدخال كمية الشدات والسعر');
      return;
    }

    addUcPackage({
      ucAmount: Number(ucForm.ucAmount),
      bonusUc: Number(ucForm.bonusUc) || 0,
      price: Number(ucForm.price),
      isPopular: ucForm.isPopular,
    });

    setUcForm({
      ucAmount: 660,
      bonusUc: 60,
      price: 35,
      isPopular: false,
    });
    setIsAddingUc(false);
    showToast('success', 'تمت إضافة باقة الشدات إلى Google Sheet بنجاح!');
  };

  // 4. Handle Apps Script Save & Sync
  const handleSaveAndSync = async () => {
    if (!webAppUrl.trim()) {
      showToast('error', 'يرجى إدخال رابط تطبيق الويب Google Apps Script أولاً');
      return;
    }

    const cleanUrl = webAppUrl.trim();
    try {
      setIsManualSyncing(true);
      const updated = AppsScriptService.saveConfig({
        webAppUrl: cleanUrl,
      });
      setAppsScriptConfig(updated);

      // Sync Web App URL to backend server as well
      await fetch('/api/store/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminAuthHeaders(),
        },
        body: JSON.stringify({ appsScriptUrl: cleanUrl }),
      }).catch(() => {});

      await refreshFromAppsScript();
      showToast('success', 'تم حفظ الرابط ومزامنة كافة المنتجات والحسابات والتصنيفات وباقات الشدات من Google Sheet بنجاح!');
    } catch (err: any) {
      showToast('error', err.message || 'تعذر الاتصال بـ Google Sheets، تأكد من صحة الرابط ونشر السكريبت بحق وصول Anyone');
    } finally {
      setIsManualSyncing(false);
    }
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_TEMPLATE);
    setIsCopied(true);
    showToast('success', 'تم النسخ. بعد اللصق والحفظ شغّل authorizeDriveAccess مرة واحدة ووافق على صلاحيات Google.');
    setTimeout(() => setIsCopied(false), 3000);
  };

  // Determine list of accounts to display
  // Merge allPubgAccounts and pubgAccounts to ensure no account is missed
  const displayedPubgAccounts = allPubgAccounts.length > 0 ? allPubgAccounts : pubgAccounts;

  return (
    <div className="min-h-screen bg-[#0a0b10] py-8 px-4 sm:px-6 lg:px-8 text-right font-['Cairo',sans-serif]">
      <div className="max-w-6xl mx-auto">
        
        {/* Top Header */}
        <div className="bg-[#12141e] border border-white/10 rounded-3xl p-6 mb-8 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-red-600/20 border border-red-500/30 flex items-center justify-center text-red-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-white">
                لوحة تحكم الأدمن <span className="text-red-500 text-sm font-mono font-bold">RTG GEAR X</span>
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                إدارة سهلة ومباشرة مرتبطة مع Google Sheets بدون أي تعقيد
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentPage('home')}
              className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold transition-all flex items-center gap-2 border border-white/10"
            >
              <span>معاينة المتجر</span>
              <ExternalLink className="w-4 h-4" />
            </button>
            <button
              onClick={handleLogout}
              className="px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-bold transition-all flex items-center gap-2 border border-red-500/20"
            >
              <span>تسجيل خروج</span>
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Toast Alert */}
        {toastMsg && (
          <div
            className={`mb-6 p-4 rounded-2xl border flex items-center gap-3 text-xs sm:text-sm font-bold animate-fadeIn ${
              toastMsg.type === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/15 border-red-500/30 text-red-300'
            }`}
          >
            {toastMsg.type === 'success' ? <CheckCircle2 className="w-5 h-5 flex-shrink-0" /> : <AlertCircle className="w-5 h-5 flex-shrink-0" />}
            <span>{toastMsg.text}</span>
          </div>
        )}

        {/* 10 Main Tabs (8 Core + Unified Orders + Homepage CMS) */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-2.5 mb-8">
          <button
            onClick={() => setActiveTab('products')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'products'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">المنتجات ({products.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('incoming_orders')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'incoming_orders'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 flex-shrink-0 text-emerald-400" />
            <span className="truncate">الطلبات الواردة ({orders.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('homepage_cms')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'homepage_cms'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <LayoutTemplate className="w-3.5 h-3.5 flex-shrink-0 text-rose-400" />
            <span className="truncate">إدارة الرئيسية</span>
          </button>

          <button
            onClick={() => setActiveTab('pubg_accounts')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'pubg_accounts'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">حسابات ببجي ({displayedPubgAccounts.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('pubg_uc')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'pubg_uc'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <Zap className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">شدات UC ({ucPackages.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('delivery_rates')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'delivery_rates'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <Truck className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">التوصيل ({deliveryRates.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('categories')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'categories'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <Layers className="w-3.5 h-3.5 flex-shrink-0 text-amber-400" />
            <span className="truncate">التصنيفات ({categoryItems.length > 0 ? categoryItems.length : categories.filter(c => c !== 'الكل').length})</span>
          </button>

          <button
            onClick={() => setActiveTab('admin_security')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'admin_security'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 flex-shrink-0 text-emerald-400" />
            <span className="truncate">أمان الأدمن</span>
          </button>

          <button
            onClick={() => setActiveTab('social_contact')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'social_contact'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <Share2 className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">صفحات التواصل</span>
          </button>

          <button
            onClick={() => setActiveTab('discount_codes')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'discount_codes'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <Tag className="w-3.5 h-3.5 flex-shrink-0 text-amber-400" />
            <span className="truncate">أكواد الخصم ({promoCodes.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('sheets_sync')}
            className={`p-3 sm:p-3.5 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border cursor-pointer ${
              activeTab === 'sheets_sync'
                ? 'bg-red-600 text-white border-red-500 shadow-lg shadow-red-950/60'
                : 'bg-[#12141e] text-slate-300 border-white/10 hover:bg-white/5'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">ربط Google Sheets</span>
          </button>
        </div>

        {/* TAB 1: PRODUCTS */}
        {activeTab === 'products' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-red-500" />
                <span>إدارة المنتجات في المتجر وجوجل شيت</span>
              </h2>
              <button
                onClick={() => setIsAddingProduct(!isAddingProduct)}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md"
              >
                <Plus className="w-4 h-4" />
                <span>{isAddingProduct ? 'إلغاء' : 'إضافة منتج جديد'}</span>
              </button>
            </div>

            {/* Add Product Form */}
            {isAddingProduct && (
              <form onSubmit={handleProductSubmit} className="bg-[#151824] border border-white/10 rounded-3xl p-6 shadow-xl space-y-4 animate-fadeIn">
                <h3 className="text-sm font-bold text-white pb-3 border-b border-white/10">
                  إضافة منتج جديد إلى Google Sheet
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">اسم المنتج *</label>
                    <input
                      type="text"
                      required
                      value={productForm.name}
                      onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                      placeholder="مثال: سماعة HyperX Cloud II"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">فئة المنتج (التصنيفات النشطة فقط)</label>
                    <select
                      value={activeProductCategories.includes(productForm.category) ? productForm.category : (activeProductCategories[0] || '')}
                      onChange={(e) => setProductForm({ ...productForm, category: e.target.value as Category })}
                      required
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    >
                      {activeProductCategories.length === 0 ? (
                        <option value="" disabled>لا توجد تصنيفات نشطة متاحة</option>
                      ) : (
                        activeProductCategories.map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">السعر (دينار ليبي) *</label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={productForm.price || ''}
                      onChange={(e) => setProductForm({ ...productForm, price: Number(e.target.value) })}
                      placeholder="مثال: 180"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">السعر قبل الخصم (اختياري)</label>
                    <input
                      type="number"
                      min="0"
                      value={productForm.oldPrice || ''}
                      onChange={(e) => setProductForm({ ...productForm, oldPrice: e.target.value ? Number(e.target.value) : undefined })}
                      placeholder="مثال: 220"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">رابط صورة المنتج (URL)</label>
                    <input
                      type="url"
                      value={productForm.image}
                      onChange={(e) => setProductForm({ ...productForm, image: e.target.value })}
                      placeholder="https://images.unsplash.com/..."
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none mb-2"
                    />
                    
                    <div className="flex items-center gap-3">
                      <label className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-300 cursor-pointer flex items-center gap-2">
                        <Upload className="w-4 h-4 text-red-400" />
                        <span>أو ارفع صورة من جهازك</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleImageFileChange}
                          className="hidden"
                        />
                      </label>
                      {productForm.imageBase64 && (
                        <span className="text-[11px] text-emerald-400 font-bold">✓ تم اختيار صورة من الجهاز</span>
                      )}
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-slate-300">الوصف والمواصفات</label>
                      <button
                        type="button"
                        onClick={() => handleGenerateAiDescription('add')}
                        disabled={isGeneratingAiDesc}
                        className="px-3 py-1 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 shadow-md shadow-red-950/40 transition-all cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className={`w-3.5 h-3.5 ${isGeneratingAiDesc ? 'animate-spin' : 'text-amber-300'}`} />
                        <span>{isGeneratingAiDesc ? 'جاري توليد الوصف...' : '✨ توليد وصف بالذكاء الاصطناعي (AI)'}</span>
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={productForm.description}
                      onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                      placeholder="اكتب مواصفات ومميزات المنتج أو اضغط زر التوليد بالذكاء الاصطناعي بالأعلى لإنشائه فوراً..."
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none resize-none"
                    />
                  </div>
                  <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={productForm.isVisible !== false}
                        onChange={(e) => setProductForm({ ...productForm, isVisible: e.target.checked })}
                        className="w-4 h-4 rounded text-emerald-500 bg-[#0e1017] border-white/10"
                      />
                      <span>ظاهر للزوار بالموقع</span>
                    </label>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setIsAddingProduct(false)}
                    className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingProduct}
                    className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-bold shadow-lg transition-all"
                  >
                    {isSubmittingProduct ? 'جارٍ الإضافة...' : 'حفظ وإضافة للمتجر'}
                  </button>
                </div>
              </form>
            )}

            {/* Products List */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {products.map((prod) => (
                <div key={prod.id} className={`bg-[#12141e] border rounded-2xl p-4 flex flex-col justify-between gap-3 shadow-md group hover:border-red-500/30 transition-all ${prod.isVisible === false ? 'border-amber-500/30 opacity-85' : 'border-white/10'}`}>
                  <div className="flex items-start gap-3">
                    <img
                      src={prod.image || 'https://images.unsplash.com/photo-1546435770-a3e426bf472b?auto=format&fit=crop&w=800&q=80'}
                      alt={prod.name}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-xl object-cover border border-white/10 flex-shrink-0 bg-black/40"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-white/5 text-red-400 font-bold">
                          {prod.category}
                        </span>
                        {prod.isVisible === false && (
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold">
                            مخفي عن الزوار
                          </span>
                        )}
                      </div>
                      <h4 className="text-xs font-bold text-white truncate mt-1">{prod.name}</h4>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-sm font-black text-red-500 font-mono">{prod.price} د.ل</span>
                        {prod.oldPrice && (
                          <span className="text-[10px] text-slate-500 line-through font-mono">{prod.oldPrice} د.ل</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => toggleProductStock(prod.id, !prod.inStock)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          prod.inStock ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-red-500/15 text-red-300 border border-red-500/30'
                        }`}
                        title="تبديل حالة التوفر بالمخزون (يبقى المنتج ظاهراً للزبائن مع وسم نفذت الكمية)"
                      >
                        {prod.inStock ? 'متوفر بالمخزون' : 'غير متوفر'}
                      </button>

                      <button
                        onClick={() => toggleProductVisibility(prod.id, !(prod.isVisible !== false))}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 border transition-all cursor-pointer ${
                          prod.isVisible !== false
                            ? 'bg-white/5 hover:bg-white/10 text-slate-300 border-white/10'
                            : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30'
                        }`}
                        title="إظهار أو إخفاء المنتج عن زوار المتجر مع بقائه في لوحة الأدمن"
                      >
                        {prod.isVisible !== false ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        <span>{prod.isVisible !== false ? 'ظاهر' : 'مخفي'}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => setEditingProduct(prod)}
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white transition-colors"
                        title="تعديل بيانات المنتج"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => setItemToDelete({ type: 'product', id: prod.id, name: prod.name })}
                        className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 transition-colors"
                        title="حذف المنتج"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB: UNIFIED INCOMING ORDERS */}
        {activeTab === 'incoming_orders' && (
          <AdminOrdersTab showToast={showToast} />
        )}

        {/* TAB: HOMEPAGE CMS */}
        {activeTab === 'homepage_cms' && (
          <AdminHomepageCmsTab showToast={showToast} />
        )}

        {/* TAB 2: PUBG ACCOUNTS */}
        {activeTab === 'pubg_accounts' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[#12141e] border border-white/10 rounded-2xl p-4">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Gamepad2 className="w-5 h-5 text-red-500" />
                  <span>طلبات وحسابات PUBG Mobile</span>
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  تأكد من تحويل رسوم العرض (5 دينار) بالاتصال بالبائع ثم اضغط على زر العرض لتغييره إلى <strong className="text-emerald-400 font-bold">(نعم)</strong> ليظهر بالموقع.
                </p>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                <button
                  onClick={() => setIsEditingPubgFormLabels((open) => !open)}
                  className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-white/10"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{isEditingPubgFormLabels ? 'إغلاق إعدادات الحقول' : 'إعدادات حقول الحسابات'}</span>
                </button>
                <button
                  onClick={() => setIsAddingAccount(!isAddingAccount)}
                  className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAddingAccount ? 'إلغاء' : 'إضافة حساب يدوياً'}</span>
                </button>
              </div>
            </div>

            {isEditingPubgFormLabels && (
              <section className="bg-[#151824] border border-white/10 rounded-3xl p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-black text-white">تعديل أسماء حقول نموذج عرض الحساب</h3>
                  <p className="text-xs text-slate-400 mt-1">تظهر هذه الأسماء للزائر في نموذج البيع. اتركها قصيرة وواضحة.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {pubgFormLabelsDraft.map((label, index) => (
                    <label key={index} className="block text-xs font-bold text-slate-300">
                      الحقل {index + 1}
                      <input
                        value={label}
                        onChange={(event) => setPubgFormLabelsDraft((previous) => previous.map((value, i) => i === index ? event.target.value : value))}
                        className="mt-1.5 w-full px-3 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                      />
                    </label>
                  ))}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSavePubgFormLabels}
                    disabled={isSavingPubgFormLabels}
                    className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                  >
                    {isSavingPubgFormLabels ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    حفظ أسماء الحقول
                  </button>
                </div>
              </section>
            )}

            {/* Add Account Manually Form */}
            {isAddingAccount && (
              <form onSubmit={handleManualAddAccount} className="bg-[#151824] border border-white/10 rounded-3xl p-6 shadow-xl space-y-4 animate-fadeIn">
                <h3 className="text-sm font-bold text-white pb-3 border-b border-white/10">
                  إضافة حساب ببجي يدوياً وعرضه في الموقع
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[0]}</label>
                    <input
                      type="text"
                      value={accountForm.ownerName}
                      onChange={(e) => setAccountForm({ ...accountForm, ownerName: e.target.value })}
                      placeholder="اسم صاحب الحساب"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[1]} *</label>
                    <input
                      type="text"
                      required
                      value={accountForm.accountName}
                      onChange={(e) => setAccountForm({ ...accountForm, accountName: e.target.value })}
                      placeholder="مثال: 〆KING〆"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[2]}</label>
                    <input
                      type="text"
                      value={accountForm.accountLevel}
                      onChange={(e) => setAccountForm({ ...accountForm, accountLevel: e.target.value })}
                      placeholder="75"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[3]}</label>
                    <input
                      type="text"
                      value={accountForm.mythicsCount}
                      onChange={(e) => setAccountForm({ ...accountForm, mythicsCount: e.target.value })}
                      placeholder="35"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[6]}</label>
                    <input
                      type="text"
                      value={accountForm.upgradableWeapons}
                      onChange={(e) => setAccountForm({ ...accountForm, upgradableWeapons: e.target.value })}
                      placeholder="M4 جوكر لفل 5، AWM ماكس"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[7]}</label>
                    <input
                      type="text"
                      value={accountForm.maxedWeapons}
                      onChange={(e) => setAccountForm({ ...accountForm, maxedWeapons: e.target.value })}
                      placeholder="M4 جوكر ماكس"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[8]}</label>
                    <input
                      type="text"
                      value={accountForm.carsCount}
                      onChange={(e) => setAccountForm({ ...accountForm, carsCount: e.target.value })}
                      placeholder="3"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[10]}</label>
                    <input
                      type="text"
                      value={accountForm.linkedServices}
                      onChange={(e) => setAccountForm({ ...accountForm, linkedServices: e.target.value })}
                      placeholder="جيميل + رقم متاح"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[11]} *</label>
                    <input
                      type="text"
                      required
                      value={accountForm.salePrice}
                      onChange={(e) => setAccountForm({ ...accountForm, salePrice: e.target.value })}
                      placeholder="850"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[12]} *</label>
                    <input
                      type="text"
                      required
                      value={accountForm.sellerPhone}
                      onChange={(e) => setAccountForm({ ...accountForm, sellerPhone: e.target.value })}
                      placeholder="0912345678"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">{pubgFormLabels[13]}</label>
                    <input
                      type="text"
                      value={accountForm.transferPhone}
                      onChange={(e) => setAccountForm({ ...accountForm, transferPhone: e.target.value })}
                      placeholder="0923456789"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">رابط فيديو الحساب (اختياري)</label>
                    <input
                      type="url"
                      value={accountForm.videoUrl}
                      onChange={(e) => setAccountForm({ ...accountForm, videoUrl: e.target.value })}
                      placeholder="https://..."
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">أو ارفع فيديو الحساب (حد أقصى 35 MB و40 ثانية)</label>
                    <input
                      type="file"
                      accept="video/*"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        if (!file.type.startsWith('video/') || file.size > 35 * 1024 * 1024) {
                          showToast('error', 'اختر فيديو صالحاً لا يتجاوز 35 MB.');
                          event.target.value = '';
                          return;
                        }
                        setIsManualAccountVideoProcessing(true);
                        const preview = document.createElement('video');
                        preview.preload = 'metadata';
                        preview.onloadedmetadata = () => {
                          URL.revokeObjectURL(preview.src);
                          if (!Number.isFinite(preview.duration) || preview.duration > 40) {
                            setIsManualAccountVideoProcessing(false);
                            showToast('error', 'مدة الفيديو يجب ألا تتجاوز 40 ثانية.');
                            event.target.value = '';
                            return;
                          }
                          setManualAccountVideo(file);
                          const reader = new FileReader();
                          reader.onload = () => {
                            setManualAccountVideoBase64(String(reader.result || ''));
                            setIsManualAccountVideoProcessing(false);
                          };
                          reader.onerror = () => {
                            setIsManualAccountVideoProcessing(false);
                            showToast('error', 'تعذرت قراءة ملف الفيديو.');
                          };
                          reader.readAsDataURL(file);
                        };
                        preview.onerror = () => {
                          setIsManualAccountVideoProcessing(false);
                          URL.revokeObjectURL(preview.src);
                          showToast('error', 'تعذرت قراءة مدة الفيديو.');
                          event.target.value = '';
                        };
                        preview.src = URL.createObjectURL(file);
                      }}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-slate-300 text-xs"
                    />
                    {isManualAccountVideoProcessing && <p className="mt-1 text-[10px] text-amber-300">جارٍ تجهيز الفيديو...</p>}
                    {manualAccountVideo && !isManualAccountVideoProcessing && <p className="mt-1 text-[10px] text-emerald-400">تم اختيار: {manualAccountVideo.name}</p>}
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setIsAddingAccount(false)}
                    className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isManualAccountVideoProcessing}
                    className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-lg"
                  >
                    حفظ وعرض الحساب بالموقع
                  </button>
                </div>
              </form>
            )}

            {/* Accounts Cards List */}
            {displayedPubgAccounts.length === 0 ? (
              <div className="text-center py-12 bg-[#12141e] rounded-3xl border border-white/5 p-6">
                <Gamepad2 className="w-12 h-12 text-slate-500 mx-auto mb-3" />
                <h3 className="text-sm font-bold text-white mb-1">لا توجد حسابات مسجلة حالياً</h3>
                <p className="text-xs text-slate-400 mb-4">
                  عندما يرسل الزبائن نموذج عرض الحساب داخل الموقع أو تضيف حساباً يدوياً، ستظهر الطلبات هنا مباشرة.
                </p>
                <button
                  onClick={handleSaveAndSync}
                  className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold"
                >
                  تحديث البيانات من Google Sheet
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {displayedPubgAccounts.map((acc) => {
                  const isApproved = acc.displayOnSite === 'نعم' || acc.approved === true;
                  const isSold = acc.isSold === true || acc.sold === true || acc.saleStatus === 'تم البيع';
                  const sellerNumber = acc.sellerPhone || '';
                  const cleanSellerPhone = sellerNumber.replace(/[^0-9]/g, '');

                  return (
                    <div
                      key={acc.id}
                      className={`bg-[#12141e] border rounded-3xl p-5 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-5 transition-all ${
                        isApproved ? 'border-emerald-500/30 hover:border-emerald-500/50' : 'border-amber-500/30 hover:border-amber-500/50'
                      }`}
                    >
                      {/* Account Details */}
                      <div className="space-y-2 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-black text-white">
                            {acc.accountName || acc.title}
                          </span>
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-red-600/20 text-red-400 font-bold border border-red-500/30">
                            {acc.level || `LVL ${acc.accountLevel || '70'}`}
                          </span>
                          {isSold ? (
                            <span className="text-xs px-2.5 py-0.5 rounded-full bg-red-600/30 text-red-300 font-bold border border-red-500/40">
                              تم البيع
                            </span>
                          ) : (
                            <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-600/20 text-emerald-400 font-bold border border-emerald-500/30">
                              متوفر
                            </span>
                          )}
                          {acc.ownerName && (
                            <span className="text-xs text-slate-400">
                              (المالك: {acc.ownerName})
                            </span>
                          )}
                        </div>

                        {/* Specs row */}
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                          {acc.mythicsCount && (
                            <span className="px-2 py-0.5 rounded-lg bg-white/5 text-amber-300 font-mono">
                              ⭐ {acc.mythicsCount} ميثيك
                            </span>
                          )}
                          {acc.upgradableWeaponsCount && (
                            <span className="px-2 py-0.5 rounded-lg bg-white/5 text-red-300">
                              🔫 {acc.upgradableWeaponsCount}
                            </span>
                          )}
                          {acc.carsCount && (
                            <span className="px-2 py-0.5 rounded-lg bg-white/5 text-blue-300">
                              🏎️ {acc.carsCount} سيارات
                            </span>
                          )}
                          {acc.linkedServices && (
                            <span className="px-2 py-0.5 rounded-lg bg-white/5 text-slate-400">
                              🔗 {acc.linkedServices}
                            </span>
                          )}
                        </div>

                        {acc.notes?.trim() && (
                          <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-3 py-2 text-xs text-amber-100 whitespace-pre-wrap">
                            <span className="font-bold text-amber-300">ملاحظات البائع: </span>{acc.notes}
                          </div>
                        )}

                        {/* Verification info: Seller Phone & Transfer Phone */}
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                          {sellerNumber && (
                            <div className="flex items-center gap-1.5 text-slate-300 bg-white/5 px-2.5 py-1 rounded-xl">
                              <Phone className="w-3.5 h-3.5 text-emerald-400" />
                              <span>هاتف البائع: <strong className="text-white font-mono">{sellerNumber}</strong></span>
                              <a
                                href={`tel:${sellerNumber}`}
                                className="text-emerald-400 hover:underline mr-1 font-bold"
                              >
                                اتصال
                              </a>
                              <a
                                href={`https://wa.me/${cleanSellerPhone.startsWith('218') ? cleanSellerPhone : '218' + cleanSellerPhone.replace(/^0+/, '')}?text=${encodeURIComponent('السلام عليكم بخصوص حساب ببجي المعروض في متجر RTG Gear X')}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-emerald-400 hover:underline mr-1 font-bold flex items-center gap-0.5"
                              >
                                <MessageCircle className="w-3 h-3" />
                                واتساب
                              </a>
                            </div>
                          )}

                          {acc.transferPhone && (
                            <div className="flex items-center gap-1.5 text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-xl font-bold">
                              <span>الرقم المحول منه 5 د.ل: <strong className="font-mono">{acc.transferPhone}</strong></span>
                            </div>
                          )}

                          {acc.videoUrl && (
                            <button
                              type="button"
                              onClick={() => setPreviewVideoUrl(acc.videoUrl!)}
                              className="text-xs text-red-400 hover:text-red-300 flex items-center gap-1.5 bg-red-500/10 hover:bg-red-500/20 px-2.5 py-1 rounded-xl transition-colors font-bold"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>مشاهدة فيديو الحساب</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Price & Approval Toggle Controls */}
                      <div className="flex md:flex-col items-center md:items-end justify-between w-full md:w-auto gap-3 pt-3 md:pt-0 border-t md:border-t-0 border-white/5">
                        <div className="text-right">
                          <span className="text-lg font-black text-red-500 font-mono">
                            {acc.price || acc.salePrice} د.ل
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setEditingAccount(acc)}
                            className="p-2 rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white transition-colors"
                            title="تعديل بيانات الحساب"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>

                          {/* 1. Toggle Display Button (نعم / لا) - Column R1 */}
                          <button
                            onClick={() => handleToggleAccountDisplay(acc.id, acc.displayOnSite || (isApproved ? 'نعم' : 'لا'))}
                            className={`px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-md active:scale-95 ${
                              isApproved
                                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950/60'
                                : 'bg-slate-700 hover:bg-slate-600 text-slate-200 border border-white/10'
                            }`}
                            title={isApproved ? 'الحساب معروض بالموقع (الخلية R1 = نعم). اضغط لإخفائه' : 'الحساب مخفي (الخلية R1 = لا). اضغط لعرضه بالموقع'}
                          >
                            {isApproved ? (
                              <>
                                <Eye className="w-4 h-4" />
                                <span>معروض بالموقع (نعم)</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-4 h-4 text-slate-400" />
                                <span>مخفي (لا) - اضغط للعرض</span>
                              </>
                            )}
                          </button>

                          {/* 2. Toggle Sold Status Button (متوفر / تم البيع) - Column Q1 */}
                          <button
                            onClick={() => handleToggleAccountSold(acc.id, isSold)}
                            className={`px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-md active:scale-95 ${
                              isSold
                                ? 'bg-red-600/25 hover:bg-red-600/35 text-red-300 border border-red-500/40'
                                : 'bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30'
                            }`}
                            title={isSold ? 'الحساب مسجل كـ تم البيع (الخلية Q1 = لا). اضغط لإعادته متاحاً للبيع' : 'الحساب متاح للبيع (الخلية Q1 = نعم). اضغط لتسجيله كـ تم البيع'}
                          >
                            <CheckCircle2 className={`w-4 h-4 ${isSold ? 'text-red-400' : 'text-blue-400'}`} />
                            <span>{isSold ? 'تم البيع' : 'متوفر للبيع'}</span>
                          </button>

                          <button
                            onClick={() => setItemToDelete({ type: 'pubg_account', id: acc.id, name: acc.accountName || acc.title || 'حساب ببجي' })}
                            className="p-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 transition-colors"
                            title="حذف الحساب نهائياً"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: PUBG UC PACKAGES */}
        {activeTab === 'pubg_uc' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Zap className="w-5 h-5 text-amber-400" />
                <span>إدارة باقات شدات PUBG Mobile</span>
              </h2>

              <button
                onClick={() => setIsAddingUc(!isAddingUc)}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all"
              >
                <Plus className="w-4 h-4" />
                <span>{isAddingUc ? 'إلغاء' : 'إضافة باقة شدات جديدة'}</span>
              </button>
            </div>

            {/* Add UC Form */}
            {isAddingUc && (
              <form onSubmit={handleUcSubmit} className="bg-[#151824] border border-white/10 rounded-3xl p-6 shadow-xl space-y-4 animate-fadeIn">
                <h3 className="text-sm font-bold text-white pb-3 border-b border-white/10">
                  إضافة باقة شدات جديدة إلى Google Sheet
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">كمية الشدات الأساسية (UC) *</label>
                    <input
                      type="number"
                      required
                      min="1"
                      value={ucForm.ucAmount || ''}
                      onChange={(e) => setUcForm({ ...ucForm, ucAmount: Number(e.target.value) })}
                      placeholder="مثال: 660"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">شدات إضافية مجانية (Bonus)</label>
                    <input
                      type="number"
                      min="0"
                      value={ucForm.bonusUc || ''}
                      onChange={(e) => setUcForm({ ...ucForm, bonusUc: Number(e.target.value) })}
                      placeholder="مثال: 60"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">السعر (دينار ليبي) *</label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={ucForm.price || ''}
                      onChange={(e) => setUcForm({ ...ucForm, price: Number(e.target.value) })}
                      placeholder="مثال: 35"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-3 flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="uc-is-popular"
                      checked={ucForm.isPopular}
                      onChange={(e) => setUcForm({ ...ucForm, isPopular: e.target.checked })}
                      className="w-4 h-4 rounded text-red-600 focus:ring-0 bg-[#0e1017] border-white/10"
                    />
                    <label htmlFor="uc-is-popular" className="text-xs font-bold text-slate-300 cursor-pointer">
                      تمييز هذه الباقة كـ "الأكثر طلباً"
                    </label>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setIsAddingUc(false)}
                    className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-lg"
                  >
                    إضافة الباقة
                  </button>
                </div>
              </form>
            )}

            {/* UC Packages Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              {ucPackages.map((pkg) => (
                <div key={pkg.id} className="bg-[#12141e] border border-white/10 hover:border-amber-500/30 rounded-2xl p-4 flex flex-col justify-between gap-3 shadow-md relative overflow-hidden group">
                  {pkg.isPopular && (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] font-bold border border-amber-500/30">
                      الأكثر طلباً 🔥
                    </span>
                  )}

                  <div className="pt-2">
                    <div className="flex items-center gap-2 text-amber-400 font-mono font-black text-xl">
                      <Zap className="w-5 h-5 fill-amber-400" />
                      <span>{pkg.ucAmount} UC</span>
                    </div>
                    {pkg.bonusUc > 0 && (
                      <span className="text-[11px] text-emerald-400 font-bold block mt-1">
                        + {pkg.bonusUc} UC مجاناً
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-white/5">
                    <div>
                      <span className="text-base font-black text-white font-mono block">{pkg.price} د.ل</span>
                      <button
                        onClick={() => toggleUcPackageStock(pkg.id, !(pkg.isAvailable !== false))}
                        className={`mt-1 px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all border ${
                          pkg.isAvailable !== false
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                            : 'bg-red-500/15 text-red-300 border-red-500/30 hover:bg-red-500/25'
                        }`}
                        title="تغيير توفر الباقة للشحن في Google Sheets (العمود H1 - العمود رقم 8)"
                      >
                        {pkg.isAvailable !== false ? 'متوفر للشحن (نعم)' : 'غير متوفر (لا)'}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => setEditingUcPackage(pkg)}
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white transition-colors"
                        title="تعديل باقة الشدات"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => setItemToDelete({ type: 'pubg_uc', id: pkg.id, name: `${pkg.ucAmount} UC` })}
                        className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 transition-colors"
                        title="حذف الباقة"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB: DELIVERY RATES MANAGEMENT */}
        {activeTab === 'delivery_rates' && (
          <div className="animate-fadeIn">
            <DeliveryRatesAdmin />
          </div>
        )}

        {/* TAB 4: SOCIAL MEDIA & CONTACT LINKS */}
        {activeTab === 'social_contact' && (
          <div className="space-y-6 animate-fadeIn">
            <div className="bg-[#12141e] border border-white/10 rounded-3xl p-6 shadow-xl space-y-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                    <Share2 className="w-5 h-5 text-red-500" />
                    <span>صفحات التواصل الاجتماعي وأرقام الهواتف</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    قم بتحديث روابط صفحات تيك توك، فيسبوك، انستقرام وأرقام الهواتف ليتم حفظها في Google Sheet وتحديثها في جميع أزرار الموقع وصفحة "اتصل بنا" تلقائياً.
                  </p>
                </div>

                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-bold">
                  <Globe className="w-4 h-4" />
                  <span>تحديث مباشر لجميع الأجهزة</span>
                </div>
              </div>

              <form onSubmit={handleSaveSocialLinks} className="space-y-6">
                {/* Social Networks Group */}
                <div className="space-y-4">
                  <h3 className="text-xs font-bold text-red-400 uppercase tracking-wider flex items-center gap-2">
                    <span>1. روابط صفحات السوشيال ميديا الرسمية (TikTok - Facebook - Instagram)</span>
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* TikTok */}
                    <div className="bg-[#151824] border border-white/5 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-black border border-white/40 inline-block"></span>
                          صفحة تيك توك (TikTok)
                        </span>
                        {socialForm.tiktokUrl && (
                          <a href={socialForm.tiktokUrl} target="_blank" rel="noreferrer" className="text-[11px] text-red-400 hover:underline flex items-center gap-1">
                            <span>زيارة</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">رابط الحساب المباشر (URL)</label>
                        <input
                          type="url"
                          dir="ltr"
                          value={socialForm.tiktokUrl}
                          onChange={(e) => setSocialForm({ ...socialForm, tiktokUrl: e.target.value })}
                          placeholder="https://www.tiktok.com/@rtg_gear_x"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">اسم المعرف الظاهر (@Handle)</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={socialForm.tiktokHandle}
                          onChange={(e) => setSocialForm({ ...socialForm, tiktokHandle: e.target.value })}
                          placeholder="@rtg_gear_x"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Facebook */}
                    <div className="bg-[#151824] border border-white/5 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block"></span>
                          صفحة فيسبوك (Facebook)
                        </span>
                        {socialForm.facebookUrl && (
                          <a href={socialForm.facebookUrl} target="_blank" rel="noreferrer" className="text-[11px] text-blue-400 hover:underline flex items-center gap-1">
                            <span>زيارة</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">رابط الصفحة المباشر (URL)</label>
                        <input
                          type="url"
                          dir="ltr"
                          value={socialForm.facebookUrl}
                          onChange={(e) => setSocialForm({ ...socialForm, facebookUrl: e.target.value })}
                          placeholder="https://www.facebook.com/share/..."
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">اسم الصفحة الظاهر</label>
                        <input
                          type="text"
                          value={socialForm.facebookHandle}
                          onChange={(e) => setSocialForm({ ...socialForm, facebookHandle: e.target.value })}
                          placeholder="RTG Gear X"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Instagram */}
                    <div className="bg-[#151824] border border-white/5 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-pink-600 inline-block"></span>
                          حساب انستقرام (Instagram)
                        </span>
                        {socialForm.instagramUrl && (
                          <a href={socialForm.instagramUrl} target="_blank" rel="noreferrer" className="text-[11px] text-pink-400 hover:underline flex items-center gap-1">
                            <span>زيارة</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">رابط الحساب المباشر (URL)</label>
                        <input
                          type="url"
                          dir="ltr"
                          value={socialForm.instagramUrl}
                          onChange={(e) => setSocialForm({ ...socialForm, instagramUrl: e.target.value })}
                          placeholder="https://www.instagram.com/rtg_gear_x"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">اسم المعرف الظاهر (@Handle)</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={socialForm.instagramHandle}
                          onChange={(e) => setSocialForm({ ...socialForm, instagramHandle: e.target.value })}
                          placeholder="@rtg_gear_x"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                        />
                      </div>
                    </div>

                  </div>
                </div>

                {/* Phone Numbers Group */}
                <div className="space-y-4 pt-4 border-t border-white/10">
                  <h3 className="text-xs font-bold text-red-400 uppercase tracking-wider flex items-center gap-2">
                    <span>2. أرقام الهواتف والدعم والتحويل</span>
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1.5">رقم الواتساب (بدون +)</label>
                      <input
                        type="text"
                        dir="ltr"
                        value={socialForm.whatsappNumber}
                        onChange={(e) => setSocialForm({ ...socialForm, whatsappNumber: e.target.value })}
                        placeholder="218934590635"
                        className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1.5">رقم الاتصال المباشر (للاتصال)</label>
                      <input
                        type="text"
                        dir="ltr"
                        value={socialForm.supportPhoneAlt}
                        onChange={(e) => setSocialForm({ ...socialForm, supportPhoneAlt: e.target.value })}
                        placeholder="0934590635"
                        className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1.5">رقم استقبال تحويل 5 دينار لعرض الحساب</label>
                      <input
                        type="text"
                        dir="ltr"
                        value={socialForm.transferFeePhone}
                        onChange={(e) => setSocialForm({ ...socialForm, transferFeePhone: e.target.value })}
                        placeholder="0943981577"
                        className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-4 border-t border-white/10">
                  <button
                    type="submit"
                    disabled={isSavingSocial}
                    className="px-8 py-3 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 active:scale-95 text-white font-bold text-xs rounded-xl shadow-lg shadow-red-950/60 transition-all flex items-center gap-2 disabled:opacity-50"
                  >
                    {isSavingSocial ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>جارٍ الحفظ في Google Sheets...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>حفظ وتحديث صفحات التواصل في Google Sheets والموقع</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {activeTab === 'discount_codes' && (
          <div className="space-y-6 animate-fadeIn">
            <div className="bg-[#12141e] border border-white/10 rounded-3xl p-5 sm:p-6 shadow-xl space-y-5">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <h2 className="text-lg font-black text-white flex items-center gap-2"><Tag className="w-5 h-5 text-amber-400" />إدارة أكواد الخصم</h2>
                  <p className="text-xs text-slate-400 mt-1">حدد قيمة الكود ومدته وعدد مرات استخدامه. تُحفظ الأكواد في Google Sheets ويعاد التحقق منها عند الطلب.</p>
                </div>
                <button type="button" onClick={() => void loadPromoCodes()} disabled={isLoadingPromos} className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300" aria-label="تحديث الأكواد"><RefreshCw className={`w-4 h-4 ${isLoadingPromos ? 'animate-spin' : ''}`} /></button>
              </div>

              <form onSubmit={handleSavePromoCode} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">كود الخصم</label>
                  <input required value={promoForm.code} onChange={(e) => setPromoForm({ ...promoForm, code: e.target.value.toUpperCase() })} placeholder="RTG10" className="w-full rounded-xl bg-[#0e1017] border border-white/10 focus:border-red-500 px-3 py-3 text-sm text-white outline-none font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">نوع الخصم</label>
                  <select value={promoForm.discountType} onChange={(e) => setPromoForm({ ...promoForm, discountType: e.target.value as 'percent' | 'fixed' })} className="w-full rounded-xl bg-[#0e1017] border border-white/10 px-3 py-3 text-sm text-white outline-none"><option value="percent">نسبة مئوية (%)</option><option value="fixed">قيمة ثابتة (د.ل)</option></select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">قيمة الخصم</label>
                  <input required type="number" min="0.01" max={promoForm.discountType === 'percent' ? 100 : undefined} step="0.01" value={promoForm.value} onChange={(e) => setPromoForm({ ...promoForm, value: e.target.value })} className="w-full rounded-xl bg-[#0e1017] border border-white/10 px-3 py-3 text-sm text-white outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">يبدأ من (اختياري)</label>
                  <input type="date" value={promoForm.startDate} onChange={(e) => setPromoForm({ ...promoForm, startDate: e.target.value })} className="w-full rounded-xl bg-[#0e1017] border border-white/10 px-3 py-3 text-sm text-white outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">ينتهي في (اختياري)</label>
                  <input type="date" value={promoForm.endDate} onChange={(e) => setPromoForm({ ...promoForm, endDate: e.target.value })} className="w-full rounded-xl bg-[#0e1017] border border-white/10 px-3 py-3 text-sm text-white outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">أقصى عدد استخدام (0 بلا حد)</label>
                  <input type="number" min="0" value={promoForm.maxUses} onChange={(e) => setPromoForm({ ...promoForm, maxUses: e.target.value })} placeholder="مثال: 50" className="w-full rounded-xl bg-[#0e1017] border border-white/10 px-3 py-3 text-sm text-white outline-none" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">الحد الأدنى للسلة (د.ل)</label>
                  <input type="number" min="0" step="0.01" value={promoForm.minimumSubtotal} onChange={(e) => setPromoForm({ ...promoForm, minimumSubtotal: e.target.value })} placeholder="0" className="w-full rounded-xl bg-[#0e1017] border border-white/10 px-3 py-3 text-sm text-white outline-none" />
                </div>
                <label className="flex items-center gap-2 rounded-xl bg-[#0e1017] border border-white/10 px-3 py-3 text-xs font-bold text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={promoForm.active} onChange={(e) => setPromoForm({ ...promoForm, active: e.target.checked })} className="accent-red-500" />
                  الكود مفعّل
                </label>
                <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-2 justify-end pt-2">
                  {editingPromo && <button type="button" onClick={() => { setEditingPromo(null); setPromoForm({ code: '', discountType: 'percent', value: '10', startDate: '', endDate: '', maxUses: '', minimumSubtotal: '', active: true }); }} className="px-5 py-3 rounded-xl bg-white/10 text-slate-200 text-xs font-bold">إلغاء التعديل</button>}
                  <button type="submit" disabled={isSavingPromo} className="px-6 py-3 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 text-white text-xs font-bold disabled:opacity-60 flex items-center gap-2">{isSavingPromo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{editingPromo ? 'حفظ التعديل' : 'إضافة الكود'}</button>
                </div>
              </form>
            </div>

            <div className="bg-[#12141e] border border-white/10 rounded-3xl p-5 sm:p-6 shadow-xl">
              <h3 className="text-sm font-black text-white mb-4">الأكواد الحالية</h3>
              {isLoadingPromos ? <div className="py-10 flex justify-center text-red-400"><Loader2 className="w-7 h-7 animate-spin" /></div> : promoCodes.length === 0 ? <p className="py-8 text-center text-sm text-slate-400">لا توجد أكواد خصم حتى الآن.</p> : (
                <div className="space-y-2.5">
                  {promoCodes.map((code) => <div key={code.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-[#171a26] border border-white/5 p-4">
                    <div className="text-right">
                      <div className="flex items-center gap-2"><span className="font-mono text-sm font-black text-amber-300">{code.code}</span><span className={`text-[10px] px-2 py-1 rounded-lg ${code.active ? 'bg-emerald-500/10 text-emerald-300' : 'bg-slate-500/10 text-slate-400'}`}>{code.active ? 'مفعّل' : 'متوقف'}</span></div>
                      <p className="text-xs text-slate-400 mt-1">{code.discountType === 'percent' ? `${code.value}%` : `${code.value} د.ل`} · استُخدم {code.usedCount}{code.maxUses ? ` من ${code.maxUses}` : ''}{code.endDate ? ` · حتى ${code.endDate}` : ''}</p>
                    </div>
                    <div className="flex gap-2"><button type="button" onClick={() => handleEditPromo(code)} className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-bold">تعديل</button><button type="button" onClick={() => void handleDeletePromo(code)} className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-bold">حذف</button></div>
                  </div>)}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: PRODUCT CATEGORIES */}
        {activeTab === 'categories' && (
          <div className="space-y-6 animate-fadeIn">
            <div className="bg-[#12141e] border border-white/10 rounded-3xl p-6 shadow-xl space-y-6">
              {/* Header */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-white/10">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                    <Layers className="w-5 h-5 text-amber-400" />
                    <span>إدارة الأقسام والتصنيفات (أقسام وتصنيفات المنتجات)</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    إدارة حقيقية مرتبطة مباشرة بورقة <strong className="text-amber-300">«أقسام وتصنيفات المنتجات»</strong> في Google Sheets — إضافة، تعديل، تفعيل/تعطيل، إعادة ترتيب، وحذف آمن محمي.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                  {isOrderDirty && (
                    <button
                      type="button"
                      onClick={handleSaveManualOrder}
                      disabled={isSavingOrder}
                      className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-lg shadow-emerald-950/40 disabled:opacity-50 cursor-pointer"
                    >
                      {isSavingOrder ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>{isSavingOrder ? 'جارٍ حفظ الترتيب...' : 'حفظ الترتيب الجديد'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleManualRefreshCategories}
                    disabled={isCategoriesLoading || isSavingCategories}
                    className="px-5 py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 active:scale-95 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-lg shadow-amber-950/40 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${(isCategoriesLoading || isSavingCategories) ? 'animate-spin' : ''}`} />
                    <span>{(isCategoriesLoading || isSavingCategories) ? 'جارٍ مزامنة المنتجات والتصنيفات...' : 'مزامنة وتحديث من المنتجات والشيت'}</span>
                  </button>
                </div>
              </div>

              {/* Sync Summary Banner */}
              {!isCategoriesLoading && !categoriesError && lastSyncNote && (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-300">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    <span>{lastSyncNote}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLastSyncNote(null)}
                    className="text-emerald-300/70 hover:text-emerald-200 p-1"
                    title="إخفاء"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Add New Category Form */}
              <form onSubmit={handleAddCategory} className="bg-[#151824] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
                <h3 className="text-xs font-bold text-white flex items-center gap-2">
                  <FolderPlus className="w-4 h-4 text-amber-400" />
                  <span>إضافة قسم / تصنيف منتجات جديد</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-bold text-slate-300 mb-1.5">اسم التصنيف *</label>
                    <input
                      type="text"
                      value={newCatInput}
                      onChange={(e) => setNewCatInput(e.target.value)}
                      placeholder="مثال: شاشات ألعاب، كراسي قيمنق..."
                      disabled={isAddingCategory}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-amber-500 focus:outline-none placeholder:text-slate-500"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-300 mb-1.5">المعرف النصي (Slug - اختياري)</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={newCatSlug}
                      onChange={(e) => setNewCatSlug(e.target.value)}
                      placeholder="gaming-monitors (تلقائي إذا تُرك فارغاً)"
                      disabled={isAddingCategory}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs font-mono focus:border-amber-500 focus:outline-none placeholder:text-slate-500"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-bold text-slate-300 mb-1.5">الحالة الأولية</label>
                    <select
                      value={newCatStatus}
                      onChange={(e) => setNewCatStatus(e.target.value as CategoryStatus)}
                      disabled={isAddingCategory}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-amber-500 focus:outline-none"
                    >
                      <option value="نشط">نشط (يظهر في المتجر)</option>
                      <option value="غير نشط">غير نشط (مخفي مؤقتاً)</option>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isAddingCategory || isCategoriesLoading}
                    className="px-6 py-2.5 bg-red-600 hover:bg-red-500 active:scale-95 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-md disabled:opacity-50 cursor-pointer"
                  >
                    {isAddingCategory ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    <span>{isAddingCategory ? 'جارٍ الحفظ في الشيت...' : 'إضافة وحفظ في Google Sheets'}</span>
                  </button>
                </div>
              </form>

              {/* Similar Categories Detection Banner (Admin Confirmation Required Before Any Merge) */}
              {!isCategoriesLoading && !categoriesError && similarCategoryGroups.length > 0 && (
                <div className="bg-amber-500/10 border border-amber-500/35 rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1">
                      <h4 className="text-xs sm:text-sm font-bold text-amber-300">
                        تنبيه: تم اكتشاف تصنيفات متشابهة ({similarCategoryGroups.length})
                      </h4>
                      <p className="text-[11px] text-amber-200/80 leading-relaxed">
                        لم يتم دمج أي تصنيف تلقائياً حفاظاً على بياناتك. يمكنك مراجعة المجموعات المتقاربة أدناه واختيار «دمج يدوي» بعد موافقتك فقط:
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {similarCategoryGroups.map((group) => (
                      <div
                        key={group.key}
                        className="bg-[#0e1017]/80 border border-amber-500/20 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {group.categories.map((c, cIdx) => (
                              <React.Fragment key={c.id}>
                                <span className="text-xs font-bold text-white bg-white/5 border border-white/10 px-2.5 py-1 rounded-lg">
                                  {c.name}{' '}
                                  <span className="text-amber-400 font-mono text-[11px]">({c.productCount} منتج)</span>
                                </span>
                                {cIdx < group.categories.length - 1 && (
                                  <span className="text-[11px] text-amber-400 font-bold">≈</span>
                                )}
                              </React.Fragment>
                            ))}
                          </div>
                          <p className="text-[11px] text-slate-400">{group.reason}</p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenMergeModal(group)}
                          className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 flex-shrink-0 cursor-pointer transition-all"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>دمج يدوي (بموافقتي)</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Loading State */}
              {isCategoriesLoading && (
                <div className="py-12 flex flex-col items-center justify-center gap-3 bg-[#151824] border border-white/10 rounded-2xl">
                  <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />
                  <p className="text-xs font-bold text-slate-300">جارٍ قراءة المنتجات ومزامنة التصنيفات مباشرة مع Google Sheets...</p>
                </div>
              )}

              {/* Connection / Script Error State (No fake data shown) */}
              {!isCategoriesLoading && categoriesError && (
                <div className="bg-red-500/10 border border-red-500/40 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h4 className="text-xs sm:text-sm font-bold text-red-300">تعذر جلب أو مزامنة التصنيفات من Google Sheets</h4>
                      <p className="text-xs text-red-200/90 leading-relaxed">{categoriesError}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab('sheets_sync')}
                      className="px-4 py-2 bg-white/10 hover:bg-white/15 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-white/10"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>فحص الرابط وكود Apps Script</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleManualRefreshCategories}
                      className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>إعادة المحاولة</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Categories List from Google Sheets */}
              {!isCategoriesLoading && !categoriesError && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-slate-300">
                      التصنيفات المسجلة في Google Sheets ({categoryItems.length}) — النشطة: <span className="text-emerald-400">{categoryItems.filter(c => c.status === 'نشط').length}</span> | غير النشطة: <span className="text-slate-400">{categoryItems.filter(c => c.status === 'غير نشط').length}</span>
                    </h3>
                    <span className="text-[11px] text-slate-400">
                      (الأرقام محسوبة مباشرة من العمود C في ورقة المنتجات ومزامنة مع العمود H Product Count)
                    </span>
                  </div>

                  {categoryItems.length === 0 ? (
                    <div className="text-center py-10 bg-[#151824] border border-white/5 rounded-2xl">
                      <Layers className="w-10 h-10 text-slate-600 mx-auto mb-2" />
                      <p className="text-xs font-bold text-slate-300">لا توجد تصنيفات مسجلة حالياً في ورقة «أقسام وتصنيفات المنتجات»</p>
                      <p className="text-[11px] text-slate-500 mt-1">أضف تصنيفاً جديداً أو اضغط «مزامنة وتحديث من المنتجات والشيت» لاستخراجها من المنتجات.</p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {categoryItems.map((catItem, idx) => {
                        const localCount = products.filter(
                          (p) => (p.category || '').trim().toLowerCase() === catItem.name.trim().toLowerCase()
                        ).length;
                        const prodCount = typeof catItem.productCount === 'number' ? catItem.productCount : localCount;
                        const isActive = catItem.status === 'نشط';
                        const isBusy = busyCategoryId === catItem.id;

                        return (
                          <div
                            key={catItem.id}
                            className={`bg-[#151824] border rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-all ${
                              isActive ? 'border-white/10 hover:border-amber-500/30' : 'border-white/5 opacity-75'
                            }`}
                          >
                            {/* Right side: Order controls + Info */}
                            <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                              {/* Up / Down + Sort Order Number */}
                              <div className="flex items-center gap-1.5 flex-shrink-0 bg-[#0e1017] border border-white/10 rounded-xl p-1.5">
                                <div className="flex flex-col gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleMoveCategory(idx, 'up')}
                                    disabled={idx === 0 || isSavingOrder}
                                    className="p-1 rounded bg-white/5 hover:bg-amber-500/20 text-slate-300 hover:text-amber-300 disabled:opacity-30 cursor-pointer"
                                    title="تحريك للأعلى"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveCategory(idx, 'down')}
                                    disabled={idx === categoryItems.length - 1 || isSavingOrder}
                                    className="p-1 rounded bg-white/5 hover:bg-amber-500/20 text-slate-300 hover:text-amber-300 disabled:opacity-30 cursor-pointer"
                                    title="تحريك للأسفل"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </div>
                                <input
                                  type="number"
                                  min={1}
                                  value={draftOrder[catItem.id] ?? catItem.sortOrder}
                                  onChange={(e) => {
                                    const val = parseInt(e.target.value, 10);
                                    setDraftOrder((prev) => ({ ...prev, [catItem.id]: isNaN(val) ? 1 : val }));
                                    setIsOrderDirty(true);
                                  }}
                                  className="w-12 text-center bg-transparent text-white font-mono text-xs font-bold focus:outline-none"
                                  title="رقم الترتيب"
                                />
                              </div>

                              {/* Details */}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h4 className="text-sm font-bold text-white">{catItem.name}</h4>
                                  <span
                                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                                      isActive
                                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                        : 'bg-slate-500/15 text-slate-400 border-slate-500/30'
                                    }`}
                                  >
                                    {catItem.status}
                                  </span>
                                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20 font-mono">
                                    {prodCount} منتج مرتبط
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400 font-mono">
                                  <span>ID: {catItem.id}</span>
                                  <span dir="ltr">Slug: {catItem.slug}</span>
                                  {catItem.createdAt && <span>الإنشاء: {catItem.createdAt}</span>}
                                  {catItem.updatedAt && <span>آخر تعديل: {catItem.updatedAt}</span>}
                                </div>
                              </div>
                            </div>

                            {/* Left side: Actions */}
                            <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                              <button
                                type="button"
                                onClick={() => handleToggleCategoryStatus(catItem)}
                                disabled={isBusy}
                                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-all cursor-pointer disabled:opacity-50 ${
                                  isActive
                                    ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30'
                                    : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30'
                                }`}
                                title={isActive ? 'تعطيل التصنيف' : 'تفعيل التصنيف'}
                              >
                                {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Power className="w-3.5 h-3.5" />}
                                <span>{isActive ? 'تعطيل' : 'تفعيل'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setEditingCategory({ ...catItem })}
                                disabled={isBusy}
                                className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                                <span>تعديل</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleRequestDeleteCategory(catItem)}
                                disabled={isBusy}
                                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-all cursor-pointer ${
                                  prodCount > 0
                                    ? 'bg-slate-800/70 text-slate-400 border-white/10 hover:border-red-500/40'
                                    : 'bg-red-500/10 hover:bg-red-500/20 text-red-400 border-red-500/25'
                                }`}
                                title={
                                  prodCount > 0
                                    ? `محمي: يوجد ${prodCount} منتج مرتبط بهذا التصنيف`
                                    : `حذف تصنيف "${catItem.name}"`
                                }
                              >
                                {prodCount > 0 ? <Lock className="w-3.5 h-3.5 text-amber-400" /> : <Trash2 className="w-3.5 h-3.5" />}
                                <span>حذف</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Edit Category Modal */}
            {editingCategory && (
              <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                <form
                  onSubmit={handleSaveEditedCategory}
                  className="bg-[#12141e] border border-white/15 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl animate-fadeIn"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-white/10">
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <Edit3 className="w-4 h-4 text-amber-400" />
                      <span>تعديل بيانات التصنيف</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEditingCategory(null)}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1.5">اسم التصنيف *</label>
                      <input
                        type="text"
                        required
                        value={editingCategory.name}
                        onChange={(e) => setEditingCategory({ ...editingCategory, name: e.target.value })}
                        className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-amber-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1.5">المعرف النصي (Slug)</label>
                      <input
                        type="text"
                        dir="ltr"
                        value={editingCategory.slug}
                        onChange={(e) => setEditingCategory({ ...editingCategory, slug: e.target.value })}
                        className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs font-mono focus:border-amber-500 focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-300 mb-1.5">الحالة</label>
                        <select
                          value={editingCategory.status}
                          onChange={(e) => setEditingCategory({ ...editingCategory, status: e.target.value as CategoryStatus })}
                          className="w-full px-3 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-amber-500 focus:outline-none"
                        >
                          <option value="نشط">نشط</option>
                          <option value="غير نشط">غير نشط</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-300 mb-1.5">الترتيب</label>
                        <input
                          type="number"
                          min={1}
                          value={editingCategory.sortOrder}
                          onChange={(e) => setEditingCategory({ ...editingCategory, sortOrder: Number(e.target.value) || 1 })}
                          className="w-full px-3 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs font-mono focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingCategory(null)}
                      className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={isUpdatingCategory}
                      className="px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isUpdatingCategory ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>{isUpdatingCategory ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Manual Merge Confirmation Modal (Only triggered by explicit admin confirmation) */}
            {mergeModalGroup && (
              <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="bg-[#12141e] border border-amber-500/40 rounded-3xl p-6 max-w-lg w-full space-y-5 shadow-2xl animate-fadeIn">
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
                        <AlertTriangle className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-white">تأكيد الدمج اليدوي للتصنيفات المتشابهة</h3>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          لن يتم الدمج إلا بعد موافقتك وتأكيدك أدناه
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMergeModalGroup(null)}
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-bold text-emerald-300 mb-1.5">
                        1. التصنيف الأساسي الذي سيتم الإبقاء عليه (الهدف):
                      </label>
                      <select
                        value={mergeTargetId}
                        onChange={(e) => {
                          const newTgt = e.target.value;
                          setMergeTargetId(newTgt);
                          if (newTgt === mergeSourceId) {
                            const alt = mergeModalGroup.categories.find((c) => c.id !== newTgt);
                            if (alt) setMergeSourceId(alt.id);
                          }
                        }}
                        className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-emerald-500/30 text-white text-xs focus:border-emerald-500 focus:outline-none"
                      >
                        {mergeModalGroup.categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.productCount} منتج)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-red-300 mb-1.5">
                        2. التصنيف المكرر الذي سيتم نقل منتجاته ثم حذفه (المصدر):
                      </label>
                      <select
                        value={mergeSourceId}
                        onChange={(e) => {
                          const newSrc = e.target.value;
                          setMergeSourceId(newSrc);
                          if (newSrc === mergeTargetId) {
                            const alt = mergeModalGroup.categories.find((c) => c.id !== newSrc);
                            if (alt) setMergeTargetId(alt.id);
                          }
                        }}
                        className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-red-500/30 text-white text-xs focus:border-red-500 focus:outline-none"
                      >
                        {mergeModalGroup.categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.productCount} منتج)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-3.5 text-xs text-amber-200 leading-relaxed">
                      عند التأكيد، سيتم تحديث العمود <strong className="text-white">C</strong> في ورقة «المنتجات» لنقل كل منتجات التصنيف المكرر إلى التصنيف الأساسي، ثم حذف الصف المكرر وإعادة حساب عمود <strong className="text-white">Product Count</strong>.
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setMergeModalGroup(null)}
                      disabled={isMergingCategories}
                      className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmManualMerge}
                      disabled={isMergingCategories || !mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId}
                      className="px-5 py-2.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {isMergingCategories ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>{isMergingCategories ? 'جارٍ الدمج في الشيت...' : 'موافق — تنفيذ الدمج اليدوي'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 6: ADMIN SECURITY & CREDENTIALS */}
        {activeTab === 'admin_security' && (
          <div dir="rtl" className="space-y-6 animate-fadeIn text-right">
            <div className="bg-[#12141e] border border-white/10 rounded-3xl p-6 shadow-xl space-y-6">
              {/* Header */}
              <div className="pb-4 border-b border-white/10">
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-emerald-400" />
                  <span>التحكم في بيانات وتسجيل دخول الأدمن (ورقة أمان الأدمن)</span>
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  يمكنك تعديل اسم المستخدم وكلمة المرور الخاصة بلوحة التحكم وحفظها مباشرة في ورقة «أمان الأدمن» بجدول Google Sheets مع المزامنة بالاتجاهين.
                </p>
              </div>

              {/* Status Badge */}
              <div className="bg-[#151824] border border-emerald-500/30 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 flex-shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-white">جلسة الأدمن المحمية بالخادم (Server Auth)</h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      اسم المستخدم النشط: <strong className="text-emerald-400 font-mono">{adminUsername || 'admin'}</strong>
                    </p>
                  </div>
                </div>
                <span className="text-[10px] px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-bold">
                  {adminAuthStatus?.configured ? 'مُشفّر عبر الخادم (Scrypt + Bearer)' : 'مُفعل عبر الخادم'}
                </span>
              </div>

              {/* Apps Script Secret Hardening Info */}
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 space-y-2 text-xs text-amber-200 leading-relaxed">
                <div className="flex items-center gap-2 font-bold text-amber-300">
                  <Lock className="w-4 h-4 flex-shrink-0" />
                  <span>حماية عمليات Google Apps Script الإدارية (RTG_APPS_SCRIPT_SECRET)</span>
                </div>
                <p>
                  تُرسل جميع أوامر الإدارة إلى Google Apps Script عبر الخادم (<code dir="ltr" className="font-mono text-white">/api/apps-script-proxy</code>) ويتم حقن رمز الحماية <code dir="ltr" className="font-mono text-white">APPS_SCRIPT_SECRET</code> من الخادم دون كشفه نهائياً في المتصفح.
                </p>
                <p className="text-[11px] text-amber-200/80">
                  لتفعيل التحقق داخل Google Apps Script: أضف <code dir="ltr" className="font-mono text-white">APPS_SCRIPT_SECRET</code> في ملف البيئة بالخادم، وأضف نفس القيمة باسم <code dir="ltr" className="font-mono text-white">RTG_APPS_SCRIPT_SECRET</code> داخل Script Properties في مشروع Apps Script.
                </p>
              </div>

              {/* Edit Credentials Form */}
              <form onSubmit={handleSaveAdminCredentials} className="bg-[#151824] border border-white/10 rounded-3xl p-5 sm:p-6 space-y-5">
                <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider flex items-center gap-2">
                  <Lock className="w-4 h-4 text-red-500" />
                  <span>تعديل اسم المستخدم وكلمة المرور الجديدة</span>
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Current Admin Username */}
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">
                      اسم المستخدم الحالي للتأكيد
                    </label>
                    <input
                      type="text"
                      value={currentAdminUser}
                      onChange={(e) => setCurrentAdminUser(e.target.value)}
                      placeholder="admin"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  {/* Current Admin Password */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-slate-300">
                        كلمة المرور الحالية للتأكيد *
                      </label>
                      <button
                        type="button"
                        onClick={handleToggleCurrentPass}
                        disabled={isLoadingCurrentPass}
                        className="text-[11px] text-slate-400 hover:text-white disabled:opacity-60 flex items-center gap-1 cursor-pointer"
                      >
                        {showCurrentPass ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        <span>{isLoadingCurrentPass ? 'جاري التحديث' : showCurrentPass ? 'إخفاء' : 'إظهار من الشيت'}</span>
                      </button>
                    </div>
                    <input
                      type={showCurrentPass ? 'text' : 'password'}
                      required
                      value={currentAdminPass}
                      onChange={(e) => setCurrentAdminPass(e.target.value)}
                      placeholder="أدخل كلمة المرور الحالية"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none font-mono"
                    />
                    <p className="mt-1 text-[10px] text-slate-500">زر «إظهار من الشيت» يجلب أحدث كلمة مرور بعد التحقق من جلسة الأدمن.</p>
                  </div>

                  {/* New Admin Username */}
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">
                      اسم المستخدم الجديد (New Username) *
                    </label>
                    <input
                      type="text"
                      required
                      value={newAdminUser}
                      onChange={(e) => setNewAdminUser(e.target.value)}
                      placeholder="اسم المستخدم الجديد"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  {/* New Admin Password */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-slate-300">
                        كلمة المرور الجديدة (New Password) *
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowNewPass(!showNewPass)}
                        className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
                      >
                        {showNewPass ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        <span>{showNewPass ? 'إخفاء' : 'إظهار'}</span>
                      </button>
                    </div>
                    <input
                      type={showNewPass ? 'text' : 'password'}
                      required
                      value={newAdminPass}
                      onChange={(e) => setNewAdminPass(e.target.value)}
                      placeholder="كلمة مرور جديدة قوية"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-emerald-500 focus:outline-none font-mono"
                    />
                  </div>

                  {/* Confirm New Password */}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">
                      تأكيد كلمة المرور الجديدة *
                    </label>
                    <input
                      type={showNewPass ? 'text' : 'password'}
                      required
                      value={confirmAdminPass}
                      onChange={(e) => setConfirmAdminPass(e.target.value)}
                      placeholder="أعد كتابة كلمة المرور الجديدة للتأكيد"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-emerald-500 focus:outline-none font-mono"
                    />
                  </div>
                </div>

                {/* Form Buttons with OK Button explicitly */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-white/10">
                  <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                    <span>يتم حفظ البيانات ومزامنتها مباشرة في ورقة «أمان الأدمن» بـ Google Sheets والخادم.</span>
                  </div>

                  <button
                    type="submit"
                    disabled={isSavingCredentials}
                    className="w-full sm:w-auto px-8 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-95 text-white font-black text-xs sm:text-sm rounded-xl shadow-lg shadow-emerald-950/60 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {isSavingCredentials ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>جارٍ الحفظ في Google Sheets...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>OK - تأكيد وحفظ في Google Sheets</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* TAB 7: GOOGLE SHEETS APPS SCRIPT SYNC */}
        {activeTab === 'sheets_sync' && (
          <div className="space-y-6">
            <div className="bg-[#12141e] border border-white/10 rounded-3xl p-6 shadow-xl space-y-6">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Link2 className="w-5 h-5 text-red-500" />
                  <span>ربط وجلب بيانات المتجر من Google Sheet</span>
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  ضع رابط تطبيق الويب (Google Apps Script Web App URL) واضغط على جلب البيانات لربط الموقع تلقائياً بجدول البيانات الخاص بك.
                </p>
              </div>

              {/* Input Box for Apps Script Web App URL */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-300">
                  رابط تطبيق الويب (Google Apps Script Web App URL) *
                </label>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <input
                    type="url"
                    value={webAppUrl}
                    onChange={(e) => setWebAppUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    dir="ltr"
                    className="flex-1 px-4 py-3 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs font-mono focus:border-red-500 focus:outline-none"
                  />
                  <button
                    onClick={handleSaveAndSync}
                    disabled={isManualSyncing || isAppsScriptSyncing}
                    className="px-6 py-3 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 active:scale-95 text-white rounded-xl font-bold text-xs shadow-lg shadow-red-950/60 transition-all flex items-center justify-center gap-2 flex-shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${isManualSyncing || isAppsScriptSyncing ? 'animate-spin' : ''}`} />
                    <span>حفظ وجلب البيانات من Google Sheet</span>
                  </button>
                </div>

                {appsScriptConfig.lastSyncedAt && (
                  <p className="text-[11px] text-emerald-400 font-mono mt-1">
                    ✓ آخر مزامنة ناجحة: {appsScriptConfig.lastSyncedAt}
                  </p>
                )}
              </div>

              {/* 3 Step Setup Guide */}
              <div className="bg-[#151824] border border-white/10 rounded-2xl p-5 space-y-3">
                <h3 className="text-xs font-bold text-white flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>طريقة الربط وتفعيل رفع الفيديو:</span>
                </h3>
                <ol className="text-xs text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
                  <li>افتح جدول Google Sheet واضغط من القائمة العلوية على (<strong>الإضافات / Extensions</strong>) ثم (<strong>Apps Script</strong>).</li>
                  <li>امسح الكود القديم والصق الكود الموجود أدناه، ثم اضغط حفظ (Save).</li>
                  <li>من قائمة الدوال اختر <code dir="ltr" className="font-mono text-white">authorizeDriveAccess</code> واضغط تشغيل (Run)، ثم وافق على نافذة صلاحيات Google Drive.</li>
                  <li>من <strong>Deploy / نشر</strong> حدّث النشر الحالي إلى إصدار جديد حتى يبقى الرابط نفسه، أو أنشئ نشر Web app جديداً إذا لم يكن عندك رابط سابق. اجعل الوصول <strong>Anyone (أي شخص)</strong>، ثم استخدم الرابط في الخانة بالأعلى.</li>
                </ol>
              </div>

              {/* Copy Script Box */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-300">
                    كود Apps Script الكامل والمعدل لجدول بياناتك (شامل الحذف وصفحات التواصل):
                  </label>
                  <button
                    onClick={handleCopyCode}
                    className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200 flex items-center gap-1.5 transition-colors"
                  >
                    {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{isCopied ? 'تم النسخ!' : 'نسخ الكود بالكامل'}</span>
                  </button>
                </div>

                <div className="relative">
                  <textarea
                    readOnly
                    rows={12}
                    dir="ltr"
                    value={GOOGLE_APPS_SCRIPT_TEMPLATE}
                    className="w-full p-4 rounded-2xl bg-[#090a0f] border border-white/10 text-slate-300 font-mono text-[11px] leading-relaxed focus:outline-none resize-none select-all"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* MODAL: ITEM DELETION CONFIRMATION DIALOG                  */}
        {/* ========================================================= */}
        {itemToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
            <div className="bg-[#12141e] border border-red-500/40 rounded-3xl p-6 max-w-md w-full shadow-2xl shadow-red-950/50 space-y-5 text-right font-['Cairo',sans-serif]">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-red-600/20 border border-red-500/30 flex items-center justify-center text-red-400 flex-shrink-0">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-black text-white">
                    تأكيد حذف نهائي
                  </h3>
                  <p className="text-xs text-slate-300 mt-1">
                    هل أنت متأكد من رغبتك في حذف هذا العنصر؟
                  </p>
                </div>
                <button
                  onClick={() => setItemToDelete(null)}
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Target Details Card */}
              <div className="bg-[#0e1017] border border-white/10 rounded-2xl p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between text-slate-400">
                  <span>نوع العنصر:</span>
                  <span className="text-red-400 font-bold">
                    {itemToDelete.type === 'product' && '📦 منتج متجر'}
                    {itemToDelete.type === 'pubg_account' && '🎮 حساب PUBG Mobile'}
                    {itemToDelete.type === 'pubg_uc' && '⚡ باقة شدات UC'}
                    {itemToDelete.type === 'category' && '🏷️ قسم / تصنيف منتجات'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span>الاسم / الوصف:</span>
                  <strong className="text-white truncate max-w-[200px]">{itemToDelete.name}</strong>
                </div>
                <div className="pt-2 border-t border-white/5 text-[11px] text-amber-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>سيتم إزالته فوراً من الموقع وحذفه نهائياً من جدول Google Sheets.</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setItemToDelete(null)}
                  disabled={isDeleting}
                  className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold transition-colors"
                >
                  إلغاء التراجع
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                  className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 active:scale-95 text-white text-xs font-bold shadow-lg shadow-red-950/60 transition-all flex items-center gap-2 disabled:opacity-50"
                >
                  {isDeleting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>جارٍ الحذف...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      <span>نعم، حذف نهائي</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* MODAL: EDIT PRODUCT DIALOG                                */}
        {/* ========================================================= */}
        {editingProduct && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
            <div className="bg-[#12141e] border border-white/10 rounded-3xl p-6 max-w-xl w-full shadow-2xl space-y-4 text-right font-['Cairo',sans-serif] max-h-[90vh] overflow-y-auto custom-scrollbar">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Edit3 className="w-5 h-5 text-red-500" />
                  <span>تعديل بيانات المنتج</span>
                </h3>
                <button
                  onClick={() => setEditingProduct(null)}
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveEditedProduct} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">اسم المنتج *</label>
                    <input
                      type="text"
                      required
                      value={editingProduct.name}
                      onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">فئة المنتج (التصنيفات النشطة فقط)</label>
                    <select
                      value={editingProduct.category}
                      onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value as Category })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    >
                      {activeProductCategories.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                      {editingProduct.category && !activeProductCategories.includes(editingProduct.category) && (
                        <option value={editingProduct.category}>
                          {editingProduct.category} (تصنيف غير نشط حالياً)
                        </option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">السعر (د.ل) *</label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={editingProduct.price}
                      onChange={(e) => setEditingProduct({ ...editingProduct, price: Number(e.target.value) })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">السعر قبل الخصم (اختياري)</label>
                    <input
                      type="number"
                      min="0"
                      value={editingProduct.oldPrice || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, oldPrice: e.target.value ? Number(e.target.value) : undefined })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">صورة المنتج</label>
                    <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                      {editingProduct.image && (
                        <div className="w-16 h-16 rounded-xl bg-black/40 border border-white/10 overflow-hidden flex-shrink-0">
                          <img src={editingProduct.image} alt="معاينة" className="w-full h-full object-cover" />
                        </div>
                      )}
                      <div className="flex-1 w-full space-y-2">
                        <input
                          type="url"
                          placeholder="رابط صورة مباشر (URL)"
                          value={editingProduct.image}
                          onChange={(e) => setEditingProduct({ ...editingProduct, image: e.target.value })}
                          className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                        />
                        <div className="flex items-center gap-2">
                          <label className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium rounded-xl border border-white/10 cursor-pointer flex items-center gap-2 transition-all">
                            <Upload className="w-3.5 h-3.5 text-red-500" />
                            <span>رفع صورة جديدة من جهازك</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleEditImageFileChange}
                              className="hidden"
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-slate-300">الوصف والمواصفات</label>
                      <button
                        type="button"
                        onClick={() => handleGenerateAiDescription('edit')}
                        disabled={isGeneratingAiDesc}
                        className="px-3 py-1 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 shadow-md shadow-red-950/40 transition-all cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className={`w-3.5 h-3.5 ${isGeneratingAiDesc ? 'animate-spin' : 'text-amber-300'}`} />
                        <span>{isGeneratingAiDesc ? 'جاري توليد الوصف...' : '✨ توليد وصف بالذكاء الاصطناعي (AI)'}</span>
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={editingProduct.description}
                      onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none resize-none"
                    />
                  </div>

                  <div className="sm:col-span-2 flex flex-wrap items-center gap-5">
                    <label htmlFor="edit-prod-instock" className="flex items-center gap-2 text-xs font-bold text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        id="edit-prod-instock"
                        checked={editingProduct.inStock}
                        onChange={(e) => setEditingProduct({ ...editingProduct, inStock: e.target.checked })}
                        className="w-4 h-4 rounded text-red-600 focus:ring-0 bg-[#0e1017] border-white/10"
                      />
                      <span>متوفر في المخزون</span>
                    </label>

                    <label htmlFor="edit-prod-visible" className="flex items-center gap-2 text-xs font-bold text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        id="edit-prod-visible"
                        checked={editingProduct.isVisible !== false}
                        onChange={(e) => setEditingProduct({ ...editingProduct, isVisible: e.target.checked })}
                        className="w-4 h-4 rounded text-emerald-500 focus:ring-0 bg-[#0e1017] border-white/10"
                      />
                      <span>ظاهر للزوار بالموقع</span>
                    </label>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setEditingProduct(null)}
                    className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-lg flex items-center gap-2"
                  >
                    <Save className="w-4 h-4" />
                    <span>حفظ التعديلات</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* MODAL: EDIT PUBG ACCOUNT DIALOG                           */}
        {/* ========================================================= */}
        {editingAccount && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
            <div className="bg-[#12141e] border border-white/10 rounded-3xl p-6 max-w-2xl w-full shadow-2xl space-y-4 text-right font-['Cairo',sans-serif] max-h-[90vh] overflow-y-auto custom-scrollbar">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Gamepad2 className="w-5 h-5 text-red-500" />
                  <span>تعديل بيانات حساب PUBG Mobile</span>
                </h3>
                <button
                  onClick={() => setEditingAccount(null)}
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveEditedAccount} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">اسم الحساب في اللعبة *</label>
                    <input
                      type="text"
                      required
                      value={editingAccount.accountName || editingAccount.title}
                      onChange={(e) => setEditingAccount({ ...editingAccount, accountName: e.target.value, title: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">اسم المالك</label>
                    <input
                      type="text"
                      value={editingAccount.ownerName || ''}
                      onChange={(e) => setEditingAccount({ ...editingAccount, ownerName: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">المستوى (Level)</label>
                    <input
                      type="text"
                      value={editingAccount.level || editingAccount.accountLevel || ''}
                      onChange={(e) => setEditingAccount({ ...editingAccount, level: e.target.value, accountLevel: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">عدد الميثيك</label>
                    <input
                      type="text"
                      value={editingAccount.mythicsCount || ''}
                      onChange={(e) => setEditingAccount({ ...editingAccount, mythicsCount: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">الأسلحة المطورة</label>
                    <input
                      type="text"
                      value={editingAccount.upgradableWeaponsCount || ''}
                      onChange={(e) => setEditingAccount({ ...editingAccount, upgradableWeaponsCount: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">سكنات السيارات</label>
                    <input
                      type="text"
                      value={editingAccount.carsCount || ''}
                      onChange={(e) => setEditingAccount({ ...editingAccount, carsCount: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">السعر المطلوب (د.ل) *</label>
                    <input
                      type="number"
                      required
                      value={editingAccount.price || editingAccount.salePrice || ''}
                      onChange={(e) => setEditingAccount({ ...editingAccount, price: Number(e.target.value), salePrice: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">هاتف البائع</label>
                    <input
                      type="text"
                      value={editingAccount.sellerPhone || ''}
                      onChange={(e) => setEditingAccount({ ...editingAccount, sellerPhone: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">شارة الحساب (Badge)</label>
                    <input
                      type="text"
                      value={editingAccount.badge || 'حساب موثق'}
                      onChange={(e) => setEditingAccount({ ...editingAccount, badge: e.target.value })}
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2 md:col-span-3">
                    <label className="block text-xs font-bold text-slate-300 mb-1.5">رابط فيديو الحساب (Google Drive أو YouTube أو فيديو مباشر)</label>
                    <input
                      type="url"
                      value={editingAccount.videoUrl || ''}
                      onChange={(e) => setEditingAccount({ ...editingAccount, videoUrl: e.target.value })}
                      placeholder="https://drive.google.com/..."
                      className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setEditingAccount(null)}
                    className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-lg flex items-center gap-2"
                  >
                    <Save className="w-4 h-4" />
                    <span>حفظ التعديلات</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* MODAL: EDIT UC PACKAGE DIALOG                             */}
        {/* ========================================================= */}
        {editingUcPackage && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
            <div className="bg-[#12141e] border border-white/10 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 text-right font-['Cairo',sans-serif]">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Zap className="w-5 h-5 text-amber-400" />
                  <span>تعديل باقة شدات UC</span>
                </h3>
                <button
                  onClick={() => setEditingUcPackage(null)}
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveEditedUcPackage} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">كمية الشدات (UC) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={editingUcPackage.ucAmount}
                    onChange={(e) => setEditingUcPackage({ ...editingUcPackage, ucAmount: Number(e.target.value) })}
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">شدات إضافية مجانية (Bonus)</label>
                  <input
                    type="number"
                    min="0"
                    value={editingUcPackage.bonusUc || 0}
                    onChange={(e) => setEditingUcPackage({ ...editingUcPackage, bonusUc: Number(e.target.value) })}
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">السعر (د.ل) *</label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={editingUcPackage.price}
                    onChange={(e) => setEditingUcPackage({ ...editingUcPackage, price: Number(e.target.value) })}
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0e1017] border border-white/10 text-white text-xs focus:border-red-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="edit-uc-popular"
                    checked={editingUcPackage.isPopular || false}
                    onChange={(e) => setEditingUcPackage({ ...editingUcPackage, isPopular: e.target.checked })}
                    className="w-4 h-4 rounded text-red-600 focus:ring-0 bg-[#0e1017] border-white/10"
                  />
                  <label htmlFor="edit-uc-popular" className="text-xs font-bold text-slate-300 cursor-pointer">
                    تمييز هذه الباقة كـ "الأكثر طلباً"
                  </label>
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setEditingUcPackage(null)}
                    className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-lg flex items-center gap-2"
                  >
                    <Save className="w-4 h-4" />
                    <span>حفظ التعديلات</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
