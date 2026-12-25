/**
 * Google Apps Script Web App Integration
 * Enables Google Sheets and Google Drive to act as a 100% free, real-time backend database for RTG Gear X
 */

import { Product, PubgAccount, UcPackage, Order, StoreSettings, PubgSellSubmission, DeliveryCityRate, CategoryItem, CategoryStatus, SimilarCategoryGroup, HomepageConfig, PromoCode, PromoCodeValidation } from '../types';
import { getAdminAuthHeaders, getAdminToken, generateIdempotencyKey } from '../utils/adminAuth';
import { safeStorage } from '../utils/safeStorage';

export interface AppsScriptConfig {
  webAppUrl: string;
  autoFetchOnLoad: boolean;
  lastSyncedAt: string | null;
}

export interface PubgAccountSubmitResult {
  success: boolean;
  videoUrl?: string;
  message?: string;
  code?: string;
}

const APPS_SCRIPT_CONFIG_KEY = 'rtg_apps_script_config_v2';



export const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyLT7CH_DtGvX63okgIsf-PqWLTgxJk9y2lwtxiv3WWhfT0PQwLB9n-647sg0d5SKSeOA/exec';
export const DEFAULT_DEV_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyLT7CH_DtGvX63okgIsf-PqWLTgxJk9y2lwtxiv3WWhfT0PQwLB9n-647sg0d5SKSeOA/exec';

function normalizeAppsScriptUrl(value?: string | null): string {
  const input = String(value || '').trim();
  if (!input) return DEFAULT_APPS_SCRIPT_URL;

  try {
    const url = new URL(input);
    if (url.hostname === 'script.google.com' && /\/dev\/?$/i.test(url.pathname)) {
      url.pathname = url.pathname.replace(/\/dev\/?$/i, '/exec');
    }
    return url.toString();
  } catch {
    return input.replace(/\/dev(?=\/?(?:[?#]|$))/i, '/exec');
  }
}

function deriveCategoryItemsFromProducts(products: Product[], categories?: string[]): CategoryItem[] {
  const counts = new Map<string, number>();
  for (const product of products || []) {
    const name = String(product.category || '').trim();
    if (!name || name === 'الكل') continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }

  const listedNames = (categories || [])
    .map((name) => String(name || '').trim())
    .filter((name) => name && name !== 'الكل');
  const names = listedNames.length > 0 ? listedNames : Array.from(counts.keys());
  const now = new Date().toISOString();
  return Array.from(new Set(names)).map((name, index) => ({
    id: `cat-${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}`,
    name,
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    status: 'نشط' as const,
    sortOrder: index + 1,
    createdAt: now,
    updatedAt: now,
    productCount: counts.get(name) || 0,
  }));
}

function getCategoriesFromStorePayload(data: any): { categories: string[]; categoryItems: CategoryItem[] } {
  const products = Array.isArray(data?.products) ? data.products as Product[] : [];
  const sourceItems = Array.isArray(data?.categoryItems) ? data.categoryItems as CategoryItem[] : [];
  const sourceNames = Array.isArray(data?.categories) ? data.categories as string[] : [];
  const categoryItems = sourceItems.length > 0
    ? sourceItems
    : deriveCategoryItemsFromProducts(products, sourceNames);
  const categories = sourceNames.some((name) => String(name || '').trim() && String(name).trim() !== 'الكل')
    ? sourceNames
    : ['الكل', ...categoryItems.filter((item) => item.status === 'نشط').map((item) => item.name)];
  return { categories, categoryItems };
}

function sanitizeAppsScriptSettings(value: any): Partial<StoreSettings> {
  const settings = value && typeof value === 'object' ? { ...value } : {};
  for (const key of ['adminPassword', 'adminPasswordHash', 'adminSalt', 'scriptSecret', 'adminCredentials']) {
    delete settings[key];
  }
  return settings;
}

export class AppsScriptService {
  public static getConfig(): AppsScriptConfig {
    try {
      const saved = localStorage.getItem(APPS_SCRIPT_CONFIG_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.webAppUrl && parsed.webAppUrl.trim()) {
          const normalizedUrl = parsed.webAppUrl.includes('AKfycbwxO0mCyl7uJx1EhxtWUBfR86pSRGKL')
            ? DEFAULT_APPS_SCRIPT_URL
            : normalizeAppsScriptUrl(parsed.webAppUrl);
          const normalized = { ...parsed, webAppUrl: normalizedUrl };
          if (normalizedUrl !== parsed.webAppUrl) {
            safeStorage.setItem(APPS_SCRIPT_CONFIG_KEY, normalized);
          }
          return normalized;
        }
      }
      return { 
        webAppUrl: DEFAULT_APPS_SCRIPT_URL, 
        autoFetchOnLoad: true, 
        lastSyncedAt: null 
      };
    } catch {
      return { 
        webAppUrl: DEFAULT_APPS_SCRIPT_URL, 
        autoFetchOnLoad: true, 
        lastSyncedAt: null 
      };
    }
  }

  public static saveConfig(config: Partial<AppsScriptConfig>): AppsScriptConfig {
    const current = this.getConfig();
    const updated = {
      ...current,
      ...config,
      ...(typeof config.webAppUrl === 'string' ? { webAppUrl: normalizeAppsScriptUrl(config.webAppUrl) } : {}),
    };
    safeStorage.setItem(APPS_SCRIPT_CONFIG_KEY, updated);
    return updated;
  }

  /**
   * Helper to send JSON payload via server proxy with idempotency & Bearer admin headers
   */
  private static async sendPost(webAppUrl: string, body: any): Promise<any> {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('preview') === '1') {
      return { status: 'error', message: 'وضع المعاينة المحلية مخصص للعرض ولا يرسل تغييرات إلى Google Sheets.' };
    }
    const targetUrl = normalizeAppsScriptUrl(webAppUrl);
    const action = String(body?.action || '').trim();
    const idempotencyKey = body?.idempotencyKey || generateIdempotencyKey(action || 'post');
    const enrichedBody = { ...body, idempotencyKey };

    const isPublicAction = action === 'submit_order' || action === 'submit_pubg_sell' || action === 'submit_pubg_account' || action === 'start_pubg_video_upload' || action === 'upload_pubg_video_chunk' || action === 'validate_promo_code';
    const isAuthBridgeAction = action === 'verify_admin_login' || action === 'save_admin_credentials' || action === 'update_admin_credentials';
    const token = getAdminToken();
    const isGasStaticAdmin = Boolean(token) && String(token).startsWith('gas_session_');
    const hasExpressToken = Boolean(token) && !isGasStaticAdmin;
    const proxyEndpoint = isPublicAction && !hasExpressToken
      ? '/api/public/apps-script-order'
      : '/api/apps-script-proxy';

    let shouldFallbackDirect = isPublicAction || isGasStaticAdmin;

    // On Express-backed deployments, route admin actions via Express proxy; on static hosts (GitHub Pages), fall back cleanly
    if (proxyEndpoint !== '/api/apps-script-proxy' || hasExpressToken) {
      try {
        const proxyRes = await fetch(proxyEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(proxyEndpoint === '/api/apps-script-proxy' ? getAdminAuthHeaders() : {}),
          },
          body: JSON.stringify({ url: targetUrl, payload: enrichedBody, idempotencyKey }),
        });

        const contentType = proxyRes.headers.get('content-type') || '';
        const proxyData = contentType.includes('application/json') ? await proxyRes.json().catch(() => null) : null;
        if (proxyRes.ok && proxyData) {
          return proxyData;
        }
        // If static hosting returned 404 or non-JSON HTML, allow direct Apps Script request for auth/public/static-admin actions
        if ((proxyRes.status === 404 || proxyRes.status === 405 || !proxyData) && (isPublicAction || isAuthBridgeAction || isGasStaticAdmin)) {
          shouldFallbackDirect = true;
        } else if (!proxyRes.ok) {
          return {
            status: 'error',
            message: proxyData?.message || `فشل الطلب (${proxyRes.status})`,
          };
        }
      } catch (proxyErr: any) {
        if (isPublicAction || isAuthBridgeAction || isGasStaticAdmin) {
          shouldFallbackDirect = true;
        } else {
          return { status: 'error', message: proxyErr?.message || 'تعذر الاتصال بالخادم لتنفيذ العملية' };
        }
      }
    } else if (isAuthBridgeAction || isGasStaticAdmin) {
      shouldFallbackDirect = true;
    }

    if (shouldFallbackDirect) {
      try {
        const res = await fetch(targetUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(enrichedBody),
        });
        const text = await res.text();
        try {
          return JSON.parse(text);
        } catch {
          const trimmed = text.trim();
          if (trimmed.startsWith('<')) {
            return {
              status: 'error',
              message: 'أرجع Google Apps Script صفحة HTML بدلاً من JSON — تأكد من نشر الكود المحدث كـ New version مع صلاحية Anyone.',
            };
          }
          return res.ok ? { status: 'success' } : { status: 'error', message: `فشل الطلب المباشر (${res.status})` };
        }
      } catch (err: any) {
        return { status: 'error', message: err?.message || 'تعذر الاتصال بـ Google Apps Script مباشرة' };
      }
    }

    return { status: 'error', message: 'غير مصرح أو تعذر تنفيذ العملية عبر الخادم' };
  }

  /**
   * Universal JSONP requester that completely bypasses CORS restrictions
   */
  private static loadViaJsonp(baseUrl: string, timeoutMs: number = 20000, action: string = 'get_all', params: Record<string, string> = {}): Promise<any> {
    return new Promise((resolve, reject) => {
      if (typeof window === 'undefined') {
        return reject(new Error('Window is undefined'));
      }

      const callbackName = 'rtg_gas_cb_' + Math.random().toString(36).substring(2, 10);
      let isDone = false;

      const timer = setTimeout(() => {
        if (!isDone) {
          isDone = true;
          cleanup();
          reject(new Error('JSONP timeout'));
        }
      }, timeoutMs);

      const cleanup = () => {
        clearTimeout(timer);
        try {
          delete (window as any)[callbackName];
        } catch {}
        const scriptEl = document.getElementById(callbackName);
        if (scriptEl && scriptEl.parentNode) {
          scriptEl.parentNode.removeChild(scriptEl);
        }
      };

      (window as any)[callbackName] = (data: any) => {
        if (!isDone) {
          isDone = true;
          cleanup();
          resolve(data);
        }
      };

      const script = document.createElement('script');
      script.id = callbackName;
      const sep = baseUrl.includes('?') ? '&' : '?';
      const extraParams = new URLSearchParams(params).toString();
      script.src = `${baseUrl}${sep}action=${encodeURIComponent(action)}&callback=${callbackName}&_t=${Date.now()}${extraParams ? `&${extraParams}` : ''}`;
      script.async = true;
      script.onerror = () => {
        if (!isDone) {
          isDone = true;
          cleanup();
          reject(new Error('JSONP load error'));
        }
      };

      document.head.appendChild(script);
    });
  }

  /**
   * Fetch all store items live from Google Apps Script Web App
   */
  public static async fetchStoreData(webAppUrl?: string): Promise<{
    products: Product[];
    pubgAccounts: PubgAccount[];
    allPubgAccounts?: PubgAccount[];
    pubgSubmissions?: PubgSellSubmission[];
    orders?: Order[];
    ucPackages: UcPackage[];
    settings?: Partial<StoreSettings>;
    deliveryRates?: DeliveryCityRate[];
    categories?: string[];
    categoryItems?: CategoryItem[];
    similarCategoryGroups?: SimilarCategoryGroup[];
  }> {
    const inputUrl = normalizeAppsScriptUrl(webAppUrl);
    const adminToken = getAdminToken();
    const isAdmin = Boolean(adminToken);
    const gasSessionToken = adminToken?.startsWith('gas_session_') ? adminToken.slice('gas_session_'.length) : '';
    const buildStoreDataUrl = (baseUrl: string) => {
      const url = new URL(baseUrl);
      url.searchParams.set('action', 'get_all');
      if (gasSessionToken) url.searchParams.set('sessionToken', gasSessionToken);
      return url.toString();
    };

    // Public storefronts must use the deployed web app. /dev is editor-only and can return stale code.
    const urlsToTry: string[] = [inputUrl];

    let lastError: any = null;

    for (const testUrl of urlsToTry) {
      // 1. Try server-side proxy FIRST (passes admin Bearer token so orders & secret apply when logged in)
      try {
        const fullUrl = buildStoreDataUrl(testUrl);
        const proxyRes = await fetch(`/api/apps-script-proxy?url=${encodeURIComponent(fullUrl)}`, {
          headers: isAdmin ? getAdminAuthHeaders() : undefined,
        });
        if (proxyRes.ok) {
          const result = await proxyRes.json();
          const data = result.data || result;

          if (result.status === 'success' || data.products || data.pubgAccounts || data.ucPackages) {
            this.saveConfig({
              webAppUrl: testUrl,
              lastSyncedAt: new Date().toLocaleString('ar-LY'),
            });
            const categoryData = getCategoriesFromStorePayload(data);

            return {
              products: Array.isArray(data.products) ? data.products : [],
              pubgAccounts: Array.isArray(data.pubgAccounts) ? data.pubgAccounts : [],
              allPubgAccounts: Array.isArray(data.allPubgAccounts) ? data.allPubgAccounts : data.pubgAccounts,
              pubgSubmissions: Array.isArray(data.pubgSubmissions) ? data.pubgSubmissions : [],
              orders: Array.isArray(data.orders) ? data.orders : undefined,
              ucPackages: Array.isArray(data.ucPackages) ? data.ucPackages : [],
              settings: sanitizeAppsScriptSettings(data.settings),
              deliveryRates: Array.isArray(data.deliveryRates) ? data.deliveryRates : undefined,
              categories: categoryData.categories,
              categoryItems: categoryData.categoryItems,
              similarCategoryGroups: Array.isArray(data.similarCategoryGroups) ? data.similarCategoryGroups : undefined,
            };
          }
        }
      } catch (proxyErr: any) {
        lastError = proxyErr;
      }

      // 2. Try standard GET fetch
      try {
        const fullUrl = buildStoreDataUrl(testUrl);
        const res = await fetch(fullUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });

        if (res.ok) {
          const result = await res.json();
          const data = result.data || result;

          if (result.status === 'success' || data.products || data.pubgAccounts || data.ucPackages) {
            this.saveConfig({
              webAppUrl: testUrl,
              lastSyncedAt: new Date().toLocaleString('ar-LY'),
            });
            const categoryData = getCategoriesFromStorePayload(data);

            return {
              products: Array.isArray(data.products) ? data.products : [],
              pubgAccounts: Array.isArray(data.pubgAccounts) ? data.pubgAccounts : [],
              allPubgAccounts: Array.isArray(data.allPubgAccounts) ? data.allPubgAccounts : data.pubgAccounts,
              pubgSubmissions: Array.isArray(data.pubgSubmissions) ? data.pubgSubmissions : [],
              orders: Array.isArray(data.orders) ? data.orders : undefined,
              ucPackages: Array.isArray(data.ucPackages) ? data.ucPackages : [],
              settings: sanitizeAppsScriptSettings(data.settings),
              deliveryRates: Array.isArray(data.deliveryRates) ? data.deliveryRates : undefined,
              categories: categoryData.categories,
              categoryItems: categoryData.categoryItems,
              similarCategoryGroups: Array.isArray(data.similarCategoryGroups) ? data.similarCategoryGroups : undefined,
            };
          }
        }
      } catch (err: any) {
        lastError = err;
      }

      // 3. Try JSONP fallback
      try {
        const result = await this.loadViaJsonp(testUrl, 20000, 'get_all', gasSessionToken ? { sessionToken: gasSessionToken } : {});
        const data = result.data || result;

        if (result.status === 'success' || data.products || data.pubgAccounts || data.ucPackages) {
          this.saveConfig({
            webAppUrl: testUrl,
            lastSyncedAt: new Date().toLocaleString('ar-LY'),
          });
          const categoryData = getCategoriesFromStorePayload(data);

          return {
            products: Array.isArray(data.products) ? data.products : [],
            pubgAccounts: Array.isArray(data.pubgAccounts) ? data.pubgAccounts : [],
            allPubgAccounts: Array.isArray(data.allPubgAccounts) ? data.allPubgAccounts : data.pubgAccounts,
            pubgSubmissions: Array.isArray(data.pubgSubmissions) ? data.pubgSubmissions : [],
            orders: Array.isArray(data.orders) ? data.orders : undefined,
            ucPackages: Array.isArray(data.ucPackages) ? data.ucPackages : [],
            settings: sanitizeAppsScriptSettings(data.settings),
            deliveryRates: Array.isArray(data.deliveryRates) ? data.deliveryRates : undefined,
            categories: categoryData.categories,
            categoryItems: categoryData.categoryItems,
            similarCategoryGroups: Array.isArray(data.similarCategoryGroups) ? data.similarCategoryGroups : undefined,
          };
        }
      } catch (jsonpErr: any) {
        lastError = jsonpErr;
      }
    }

    throw new Error(lastError?.message || 'فشل جلب البيانات من Google Sheets');
  }

  /**
   * Submit a new PUBG Sell Request or Add PUBG Account
   */
  public static async submitPubgSellAccount(
    webAppUrl: string,
    submission: any
  ): Promise<PubgAccountSubmitResult> {
    if (!webAppUrl || !webAppUrl.trim()) {
      return { success: false, message: 'تعذر الاتصال حالياً. حاول مرة أخرى بعد قليل.' };
    }

    const result = await this.sendPost(webAppUrl, {
      action: 'submit_pubg_account',
      data: submission,
    });
    return {
      success: result?.status === 'success',
      videoUrl: typeof result?.videoUrl === 'string' ? result.videoUrl : undefined,
      message: result?.status === 'success' ? undefined : (result?.message || 'تعذر إرسال الطلب. تحقق من الاتصال ثم حاول مرة أخرى.'),
      code: typeof result?.code === 'string' ? result.code : undefined,
    };
  }

  /** Upload a PUBG video in small sequential chunks to Google Drive. */
  public static async uploadPubgVideo(
    webAppUrl: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<{ success: boolean; videoUrl?: string; message?: string }> {
    const started = await this.sendPost(webAppUrl, {
      action: 'start_pubg_video_upload',
      data: { fileName: file.name, mimeType: file.type || 'video/mp4', size: file.size },
    });
    if (started?.status !== 'success' || !started.uploadId) {
      return { success: false, message: started?.message || 'تعذر تجهيز رفع الفيديو.' };
    }

    const chunkSize = Math.max(256 * 1024, Number(started.chunkSize) || 4 * 1024 * 1024);
    const toBase64 = async (blob: Blob): Promise<string> => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      const blockSize = 0x8000;
      for (let offset = 0; offset < bytes.length; offset += blockSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + blockSize, bytes.length)));
      }
      return btoa(binary);
    };

    for (let start = 0; start < file.size; start += chunkSize) {
      const end = Math.min(start + chunkSize, file.size);
      const chunkBase64 = await toBase64(file.slice(start, end));
      const response = await this.sendPost(webAppUrl, {
        action: 'upload_pubg_video_chunk',
        data: { uploadId: started.uploadId, start, total: file.size, chunkBase64 },
      });
      if (response?.status !== 'success') {
        return { success: false, message: response?.message || 'تعذر رفع الفيديو. أعد المحاولة.' };
      }
      onProgress?.(Math.round((end / file.size) * 100));
      if (response.complete) {
        return { success: true, videoUrl: response.videoUrl };
      }
    }

    return { success: false, message: 'انتهى رفع البيانات دون تأكيد حفظ الفيديو.' };
  }

  public static async validatePromoCode(webAppUrl: string, code: string, subtotal: number): Promise<PromoCodeValidation> {
    const response = await this.sendPost(webAppUrl, {
      action: 'validate_promo_code',
      data: { code: code.trim(), subtotal },
    });
    return {
      success: response?.status === 'success',
      code: response?.code,
      discountType: response?.discountType,
      value: Number(response?.value) || 0,
      discountAmount: Number(response?.discountAmount) || 0,
      minimumSubtotal: Number(response?.minimumSubtotal) || 0,
      message: response?.message,
    };
  }

  public static async fetchPromoCodes(webAppUrl?: string): Promise<PromoCode[]> {
    const inputUrl = (webAppUrl && webAppUrl.trim()) ? normalizeAppsScriptUrl(webAppUrl) : this.getConfig().webAppUrl;
    const token = getAdminToken();
    const gasSessionToken = token?.startsWith('gas_session_') ? token.slice('gas_session_'.length) : '';
    let response: any;
    if (gasSessionToken) {
      response = await this.loadViaJsonp(inputUrl, 15000, 'get_promo_codes', { sessionToken: gasSessionToken });
    } else if (token) {
      const targetUrl = `${inputUrl}${inputUrl.includes('?') ? '&' : '?'}action=get_promo_codes`;
      const proxyResponse = await fetch(`/api/apps-script-proxy?url=${encodeURIComponent(targetUrl)}`, { headers: getAdminAuthHeaders() });
      response = await proxyResponse.json().catch(() => null);
    } else {
      throw new Error('انتهت جلسة الإدارة. سجّل الدخول مجدداً.');
    }
    if (response?.status !== 'success' || !Array.isArray(response.promoCodes)) {
      throw new Error(response?.message || 'تعذر جلب أكواد الخصم.');
    }
    return response.promoCodes as PromoCode[];
  }

  public static async savePromoCode(webAppUrl: string, code: PromoCode): Promise<boolean> {
    const token = getAdminToken();
    const sessionToken = token?.startsWith('gas_session_') ? token.slice('gas_session_'.length) : '';
    const response = await this.sendPost(webAppUrl, { action: 'save_promo_code', sessionToken, data: code });
    return response?.status === 'success';
  }

  public static async deletePromoCode(webAppUrl: string, id: string): Promise<boolean> {
    const token = getAdminToken();
    const sessionToken = token?.startsWith('gas_session_') ? token.slice('gas_session_'.length) : '';
    const response = await this.sendPost(webAppUrl, { action: 'delete_promo_code', sessionToken, id });
    return response?.status === 'success';
  }

  /**
   * Toggle PUBG account display on website (نعم / لا)
   */
  public static async setPubgDisplay(
    webAppUrl: string,
    id: string,
    display: 'نعم' | 'لا' | 'كلا',
    extraData?: any
  ): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'set_pubg_display',
      id,
      display: display === 'نعم' ? 'نعم' : 'لا',
      ...(extraData || {}),
    });
    return true;
  }

  /**
   * Toggle PUBG account sold status (متوفر / تم البيع)
   */
  public static async setPubgSold(
    webAppUrl: string,
    id: string,
    isSold: boolean,
    extraData?: any
  ): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'set_pubg_sold',
      id,
      isSold,
      sold: isSold,
      saleStatus: isSold ? 'تم البيع' : 'متوفر',
      saleFlag: isSold ? 'لا' : 'نعم',
      ...(extraData || {}),
    });
    return true;
  }

  /**
   * Toggle Product In-Stock status (نعم / لا) - Column I
   */
  public static async setProductStock(
    webAppUrl: string,
    id: string,
    inStock: boolean
  ): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    const res = await this.sendPost(webAppUrl, {
      action: 'set_product_stock',
      id,
      inStock,
    });
    return res?.status !== 'error';
  }

  /**
   * Toggle Product Storefront Visibility (ظاهر للزوار / مخفي عن الزوار) without touching In-Stock Column I
   */
  public static async setProductVisibility(
    webAppUrl: string,
    id: string,
    isVisible: boolean
  ): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    const res = await this.sendPost(webAppUrl, {
      action: 'set_product_visibility',
      id,
      isVisible,
    });
    return res?.status !== 'error';
  }

  /**
   * Toggle UC Package In-Stock status (نعم / لا)
   */
  public static async setUcPackageStock(
    webAppUrl: string,
    id: string,
    isAvailable: boolean
  ): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'set_uc_package_stock',
      id,
      isAvailable,
    });
    return true;
  }

  /**
   * Delete PUBG Account from Google Sheet
   */
  public static async deletePubgAccount(webAppUrl: string, id: string): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'delete_pubg_account',
      id,
    });
    return true;
  }

  /**
   * Update PUBG Account in Google Sheets
   */
  public static async updatePubgAccount(webAppUrl: string, id: string, updated: Partial<PubgAccount>): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'update_pubg_account',
      id,
      data: updated,
    });
    return true;
  }

  /**
   * Approve PUBG Submission (set display to 'نعم')
   */
  public static async approvePubgSubmission(webAppUrl: string, id: string): Promise<boolean> {
    return this.setPubgDisplay(webAppUrl, id, 'نعم');
  }

  /**
   * Reject PUBG Submission (set display to 'لا')
   */
  public static async rejectPubgSubmission(webAppUrl: string, id: string): Promise<boolean> {
    return this.setPubgDisplay(webAppUrl, id, 'لا');
  }

  /**
   * Sync All Data
   */
  public static async syncAllData(webAppUrl: string, data: any): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'sync_all',
      data,
    });
    return true;
  }

  /**
   * Add a product to Google Sheets
   */
  public static async addProduct(webAppUrl: string, product: Product & { imageBase64?: string }): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'add_product',
      data: product,
    });
    return true;
  }

  /**
   * Update a product in Google Sheets
   */
  public static async updateProduct(webAppUrl: string, id: string, product: Partial<Product>): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'update_product',
      id,
      data: product,
    });
    return true;
  }

  /**
   * Delete a product from Google Sheets
   */
  public static async deleteProduct(webAppUrl: string, id: string): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'delete_product',
      id,
    });
    return true;
  }

  /**
   * Add a UC Package to Google Sheets
   */
  public static async addUcPackage(webAppUrl: string, ucPackage: UcPackage): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'add_uc_package',
      data: ucPackage,
    });
    return true;
  }

  /**
   * Update a UC Package in Google Sheets
   */
  public static async updateUcPackage(webAppUrl: string, id: string, ucPackage: Partial<UcPackage>): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'update_uc_package',
      id,
      data: ucPackage,
    });
    return true;
  }

  /**
   * Delete a UC Package from Google Sheets
   */
  public static async deleteUcPackage(webAppUrl: string, id: string): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'delete_uc_package',
      id,
    });
    return true;
  }

  /**
   * Save store settings in Google Sheets
   */
  public static async saveSettings(webAppUrl: string, settings: Partial<StoreSettings>): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    const res = await this.sendPost(webAppUrl, {
      action: 'save_settings',
      data: settings,
    });
    return res?.status !== 'error';
  }

  /**
   * Save Homepage CMS configuration in Google Sheets
   */
  public static async saveHomepageSettings(webAppUrl: string, homepage: HomepageConfig): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    const res = await this.sendPost(webAppUrl, {
      action: 'save_homepage_settings',
      homepage,
      data: homepage,
    });
    return res?.status !== 'error';
  }

  /**
   * Fetch unified Orders from Google Sheets (Admin-only via proxy)
   */
  public static async fetchOrders(webAppUrl?: string): Promise<Order[]> {
    const inputUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    if (!inputUrl) return [];
    const token = getAdminToken();
    const gasSessionToken = token?.startsWith('gas_session_') ? token.slice('gas_session_'.length) : '';
    const fullUrl = `${inputUrl}${inputUrl.includes('?') ? '&' : '?'}action=get_orders${gasSessionToken ? `&sessionToken=${encodeURIComponent(gasSessionToken)}` : ''}`;
    try {
      const res = await fetch(`/api/apps-script-proxy?url=${encodeURIComponent(fullUrl)}`, {
        headers: getAdminAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.status === 'success' && Array.isArray(data.orders)) return data.orders;
        if (data?.status === 'error') throw new Error(data.message || 'تعذر جلب الطلبات من Google Sheets');
      }
    } catch {
      // Static hosts such as GitHub Pages have no /api proxy.
    }

    if (!token || !token.startsWith('gas_session_')) {
      throw new Error('تعذر الوصول إلى الطلبات عبر الخادم. سجّل الدخول مجددًا ثم حاول التحديث.');
    }
    const data = await this.loadViaJsonp(inputUrl, 12000, 'get_orders', {
      sessionToken: token.slice('gas_session_'.length),
    });
    if (data?.status === 'success' && Array.isArray(data.orders)) return data.orders;
    throw new Error(data?.message || 'تعذر جلب الطلبات من Google Sheets. تحقق من صلاحية Web App ورمز الحماية.');
  }

  /** Fetch the live admin credentials from Sheets using an authenticated admin session. */
  public static async getAdminCredentials(webAppUrl?: string): Promise<{
    success: boolean;
    username?: string;
    password?: string;
    message?: string;
  }> {
    const inputUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    const token = getAdminToken();
    if (!inputUrl) return { success: false, message: 'رابط Google Apps Script غير مضبوط' };
    if (!token) return { success: false, message: 'سجّل الدخول إلى لوحة الأدمن أولاً.' };

    try {
      let data: any;
      if (token.startsWith('gas_session_')) {
        data = await this.loadViaJsonp(inputUrl, 10000, 'get_admin_credentials', {
          sessionToken: token.slice('gas_session_'.length),
        });
      } else {
        const targetUrl = `${inputUrl}${inputUrl.includes('?') ? '&' : '?'}action=get_admin_credentials`;
        const res = await fetch(`/api/apps-script-proxy?url=${encodeURIComponent(targetUrl)}`, {
          headers: getAdminAuthHeaders(),
        });
        if (!res.ok) return { success: false, message: 'تعذر جلب بيانات الأدمن من Google Sheets.' };
        data = await res.json();
      }

      if (data?.status === 'success' && typeof data.password === 'string') {
        return { success: true, username: data.username, password: data.password };
      }
      return { success: false, message: data?.message || 'تعذر جلب كلمة المرور الحالية من ورقة أمان الأدمن.' };
    } catch (err: any) {
      return { success: false, message: err?.message || 'تعذر الاتصال بورقة أمان الأدمن.' };
    }
  }

  /**
   * Update an Order Status in Google Sheets
   */
  public static async updateOrderStatus(
    webAppUrl: string,
    id: string,
    status: Order['status']
  ): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;
    const res = await this.sendPost(webAppUrl, {
      action: 'update_order_status',
      id,
      status,
    });
    return res?.status !== 'error';
  }

  /**
   * Submit Order to Google Sheets via Web App (with Idempotency protection)
   */
  public static async submitOrder(webAppUrl: string, order: Order, idempotencyKey?: string): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    const res = await this.sendPost(webAppUrl, {
      action: 'submit_order',
      data: order,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    return res?.status !== 'error';
  }

  /**
   * Add a delivery rate to Google Sheets
   */
  public static async addDeliveryRate(webAppUrl: string, rate: DeliveryCityRate): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'add_delivery_rate',
      data: rate,
    });
    return true;
  }

  /**
   * Update a delivery rate in Google Sheets
   */
  public static async updateDeliveryRate(webAppUrl: string, id: string, rate: Partial<DeliveryCityRate>): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'update_delivery_rate',
      id,
      data: rate,
    });
    return true;
  }

  /**
   * Delete a delivery rate from Google Sheets
   */
  public static async deleteDeliveryRate(webAppUrl: string, id: string): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'delete_delivery_rate',
      id,
    });
    return true;
  }

  /**
   * Save / Sync all delivery rates in Google Sheets
   */
  public static async saveDeliveryRates(webAppUrl: string, rates: DeliveryCityRate[]): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'save_delivery_rates',
      rates,
    });
    return true;
  }

  /**
   * Verify admin username & password directly against Google Sheets ("أمان الأدمن")
   */
  public static async verifyAdminLogin(
    webAppUrl: string,
    username: string,
    password: string
  ): Promise<{ success: boolean; username?: string; message?: string; token?: string }> {
    const targetUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    if (!targetUrl) {
      return { success: false, message: 'لم يتم إعداد رابط Google Apps Script' };
    }

    const res = await this.sendPost(targetUrl, {
      action: 'verify_admin_login',
      username: username.trim(),
      password,
    });

    if (res?.status === 'success' && res?.verified === true) {
      return {
        success: true,
        username: res.username || username.trim(),
        message: res.message,
        token: res.sessionToken,
      };
    }

    return {
      success: false,
      message: res?.message || 'اسم المستخدم أو كلمة المرور غير صحيحة!',
    };
  }

  public static async logoutAdminSession(webAppUrl: string, sessionToken: string): Promise<void> {
    if (!webAppUrl || !sessionToken) return;
    await this.sendPost(webAppUrl, {
      action: 'logout_admin_session',
      sessionToken,
    });
  }

  /**
   * Save / sync Admin credentials two-way with Google Sheets ("أمان الأدمن")
   */
  public static async saveAdminCredentials(
    webAppUrl: string,
    username: string,
    password?: string,
    currentPassword?: string,
    trustedServerSync: boolean = false
  ): Promise<{ success: boolean; username?: string; token?: string; message: string }> {
    if (!webAppUrl || !webAppUrl.trim()) {
      return { success: false, message: 'رابط Google Apps Script غير مضبوط' };
    }

    const res = await this.sendPost(webAppUrl, {
      action: 'save_admin_credentials',
      username: username.trim(),
      newUsername: username.trim(),
      ...(password !== undefined ? { password, newPassword: password } : {}),
      ...(currentPassword !== undefined ? { currentPassword } : {}),
      ...(trustedServerSync ? { trustedServerSync: true } : {}),
    });

    if (res?.status === 'success') {
      return {
        success: true,
        username: res.username || username.trim(),
        token: res.sessionToken || undefined,
        message: res.message || 'تم حفظ بيانات أمان الأدمن في Google Sheets بنجاح!',
      };
    }

    return {
      success: false,
      message: res?.message || 'تعذر حفظ بيانات أمان الأدمن في Google Sheets',
    };
  }

  /**
   * Save Product Categories in Google Sheets
   */
  public static async saveCategories(
    webAppUrl: string,
    categories: string[]
  ): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    await this.sendPost(webAppUrl, {
      action: 'save_categories',
      categories,
    });
    return true;
  }

  /**
   * Fetch structured CategoryItems live from Google Sheets ("أقسام وتصنيفات المنتجات")
   */
  public static async fetchCategories(webAppUrl?: string): Promise<CategoryItem[]> {
    const res = await this.fetchCategoriesWithMeta(webAppUrl, false);
    return res.categories;
  }

  /**
   * Fetch categories along with similarGroups and optional live sync with Column C of "المنتجات"
   */
  public static async fetchCategoriesWithMeta(
    webAppUrl?: string,
    syncWithProducts: boolean = false
  ): Promise<{
    categories: CategoryItem[];
    similarGroups: SimilarCategoryGroup[];
    addedFromProducts: string[];
    totalProductsScanned?: number;
    message?: string;
  }> {
    const inputUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    if (!inputUrl) {
      throw new Error('لم يتم ضبط رابط Google Apps Script Web App');
    }

    const buildOutdatedError = () =>
      new Error(
        'رابط Web App المنشور حالياً يعمل بإصدار قديم من Google Apps Script لا يدعم ميزة "أقسام وتصنيفات المنتجات". في محرر Apps Script: اضغط Deploy ← Manage deployments ← Edit ← اختر New version ← اضغط Deploy (أو ألصق رابط Web App الجديد في تبويب ربط الشيت).'
      );

    if (syncWithProducts) {
      const postRes = await this.sendPost(inputUrl, { action: 'sync_categories_with_products' });
      if (postRes?.status === 'success' && Array.isArray(postRes.categoryItems || postRes.categories)) {
        return {
          categories: (postRes.categoryItems || postRes.categories) as CategoryItem[],
          similarGroups: Array.isArray(postRes.similarGroups) ? postRes.similarGroups : [],
          addedFromProducts: Array.isArray(postRes.addedFromProducts) ? postRes.addedFromProducts : [],
          totalProductsScanned: typeof postRes.totalProductsScanned === 'number' ? postRes.totalProductsScanned : undefined,
          message: postRes.message,
        };
      }
      if (postRes?.status === 'error') {
        const msg = String(postRes.message || '');
        if (msg.includes('Unknown action') || msg.includes('إجراء غير معروف')) {
          // Try GET fallback in case script has get_categories&sync=1 or older get_categories
          throw buildOutdatedError();
        }
        throw new Error(msg || 'تعذر مزامنة التصنيفات مع Google Sheets');
      }
    }

    const syncParam = syncWithProducts ? '&sync=1' : '';
    const fullUrl = inputUrl.includes('?')
      ? `${inputUrl}&action=get_categories${syncParam}`
      : `${inputUrl}?action=get_categories${syncParam}`;
    let lastError: Error | null = null;

    // 1. Server-side proxy
    try {
      const proxyRes = await fetch(`/api/apps-script-proxy?url=${encodeURIComponent(fullUrl)}`);
      if (proxyRes.ok) {
        const result = await proxyRes.json();
        if (result?.status === 'success' && Array.isArray(result.categoryItems || result.categories)) {
          return {
            categories: (result.categoryItems || result.categories) as CategoryItem[],
            similarGroups: Array.isArray(result.similarGroups) ? result.similarGroups : [],
            addedFromProducts: Array.isArray(result.addedFromProducts) ? result.addedFromProducts : [],
            totalProductsScanned: typeof result.totalProductsScanned === 'number' ? result.totalProductsScanned : undefined,
            message: result.message,
          };
        }
        if (result?.status === 'error') {
          if (String(result.message || '').includes('إجراء غير معروف') || String(result.message || '').includes('Unknown action')) {
            throw buildOutdatedError();
          }
          throw new Error(result.message || 'تعذر جلب التصنيفات من Google Sheets');
        }
      }
    } catch (err: any) {
      lastError = err;
      if (syncWithProducts && (err?.message?.includes('إصدار قديم') || err?.message?.includes('كود Google Apps Script'))) {
        throw err;
      }
    }

    // 2. Direct GET fallback
    try {
      const res = await fetch(fullUrl, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
      });
      if (res.ok) {
        const result = await res.json();
        if (result?.status === 'success' && Array.isArray(result.categoryItems || result.categories)) {
          return {
            categories: (result.categoryItems || result.categories) as CategoryItem[],
            similarGroups: Array.isArray(result.similarGroups) ? result.similarGroups : [],
            addedFromProducts: Array.isArray(result.addedFromProducts) ? result.addedFromProducts : [],
            totalProductsScanned: typeof result.totalProductsScanned === 'number' ? result.totalProductsScanned : undefined,
            message: result.message,
          };
        }
        if (result?.status === 'error') {
          if (String(result.message || '').includes('إجراء غير معروف') || String(result.message || '').includes('Unknown action')) {
            throw buildOutdatedError();
          }
          throw new Error(result.message || 'تعذر جلب التصنيفات من Google Sheets');
        }
      }
    } catch (err: any) {
      lastError = err;
      if (syncWithProducts && err?.message?.includes('إصدار قديم')) throw err;
    }

    // 3. JSONP fallback
    try {
      const result = await this.loadViaJsonp(inputUrl, 8000, 'get_categories');
      if (result?.status === 'success' && Array.isArray(result.categoryItems || result.categories)) {
        return {
          categories: (result.categoryItems || result.categories) as CategoryItem[],
          similarGroups: Array.isArray(result.similarGroups) ? result.similarGroups : [],
          addedFromProducts: Array.isArray(result.addedFromProducts) ? result.addedFromProducts : [],
          totalProductsScanned: typeof result.totalProductsScanned === 'number' ? result.totalProductsScanned : undefined,
          message: result.message,
        };
      }
      if (result?.status === 'error') {
        if (String(result.message || '').includes('إجراء غير معروف')) {
          throw buildOutdatedError();
        }
        throw new Error(result.message || 'تعذر جلب التصنيفات من Google Sheets');
      }
    } catch (err: any) {
      lastError = err;
    }

    // Older published Apps Script versions may not implement get_categories yet.
    // Keep the public product filters usable by deriving the visible categories from
    // the live product rows returned by get_all. Administrative category edits still
    // require the updated Apps Script deployment.
    if (!syncWithProducts) {
      try {
        const storeData = await this.fetchStoreData(inputUrl);
        const categoryData = getCategoriesFromStorePayload(storeData);
        return {
          categories: categoryData.categoryItems,
          similarGroups: [],
          addedFromProducts: [],
          totalProductsScanned: storeData.products.length,
          message: 'تم جلب التصنيفات من بيانات المنتجات الحالية. لن تعمل إدارة التصنيفات الكاملة حتى نشر نسخة Apps Script المحدّثة.',
        };
      } catch (fallbackErr: any) {
        lastError = fallbackErr;
      }
    }

    throw new Error(lastError?.message || 'فشل الاتصال بقاعدة بيانات Google Sheets لجلب التصنيفات');
  }

  /**
   * Sync real product categories from Column C of "المنتجات" into "أقسام وتصنيفات المنتجات" and update Product Count
   */
  public static async syncCategoriesWithProducts(webAppUrl?: string): Promise<{
    categories: CategoryItem[];
    similarGroups: SimilarCategoryGroup[];
    addedFromProducts: string[];
    totalProductsScanned?: number;
    message: string;
  }> {
    const res = await this.fetchCategoriesWithMeta(webAppUrl, true);
    return {
      categories: res.categories,
      similarGroups: res.similarGroups,
      addedFromProducts: res.addedFromProducts,
      totalProductsScanned: res.totalProductsScanned,
      message: res.message || `تمت مزامنة ${res.categories.length} تصنيف مع المنتجات بنجاح`,
    };
  }

  /**
   * Manually merge a duplicate/similar category into a target category (only after explicit admin confirmation)
   */
  public static async mergeCategories(
    webAppUrl: string,
    sourceId: string,
    targetId: string
  ): Promise<{
    categories: CategoryItem[];
    similarGroups: SimilarCategoryGroup[];
    movedProductsCount: number;
    message: string;
  }> {
    const targetUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    const res = await this.sendPost(targetUrl, {
      action: 'merge_categories',
      sourceId,
      targetId,
    });
    if (res?.status === 'error') {
      if (String(res.message || '').includes('Unknown action') || String(res.message || '').includes('إجراء غير معروف')) {
        throw new Error('كود Google Apps Script المنشور حالياً قديم ولا يدعم الدمج اليدوي بعد. يرجى نشر إصدار جديد من السكريبت.');
      }
      throw new Error(res.message || 'تعذر دمج التصنيفين في Google Sheets');
    }
    if (!Array.isArray(res?.categories)) {
      throw new Error('لم يرد Google Apps Script بقائمة التصنيفات المحدثة بعد الدمج');
    }
    return {
      categories: res.categories,
      similarGroups: Array.isArray(res.similarGroups) ? res.similarGroups : [],
      movedProductsCount: Number(res.movedProductsCount) || 0,
      message: res.message || 'تم دمج التصنيفين بنجاح',
    };
  }

  /**
   * Add a new structured category to Google Sheets ("أقسام وتصنيفات المنتجات")
   */
  public static async addCategoryItem(
    webAppUrl: string,
    data: { name: string; slug?: string; status?: CategoryStatus; sortOrder?: number }
  ): Promise<{ category: CategoryItem; categories: CategoryItem[]; similarGroups?: SimilarCategoryGroup[]; message: string }> {
    const targetUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    const res = await this.sendPost(targetUrl, {
      action: 'add_category',
      data,
    });
    if (res?.status === 'error') {
      throw new Error(res.message || 'تعذر إضافة التصنيف في Google Sheets');
    }
    if (!Array.isArray(res?.categories)) {
      throw new Error('لم يرد Google Apps Script بقائمة التصنيفات المحدثة. تأكد من إعادة نشر الكود المحدث في Apps Script كـ New version.');
    }
    return {
      category: res.category,
      categories: res.categories,
      similarGroups: Array.isArray(res.similarGroups) ? res.similarGroups : undefined,
      message: res.message || 'تمت إضافة التصنيف بنجاح',
    };
  }

  /**
   * Update an existing structured category in Google Sheets
   */
  public static async updateCategoryItem(
    webAppUrl: string,
    id: string,
    data: Partial<CategoryItem>
  ): Promise<{ category: CategoryItem; categories: CategoryItem[]; similarGroups?: SimilarCategoryGroup[]; message: string }> {
    const targetUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    const res = await this.sendPost(targetUrl, {
      action: 'update_category',
      id,
      data,
    });
    if (res?.status === 'error') {
      throw new Error(res.message || 'تعذر تعديل التصنيف في Google Sheets');
    }
    if (!Array.isArray(res?.categories)) {
      throw new Error('لم يرد Google Apps Script بقائمة التصنيفات المحدثة');
    }
    return {
      category: res.category,
      categories: res.categories,
      similarGroups: Array.isArray(res.similarGroups) ? res.similarGroups : undefined,
      message: res.message || 'تم تعديل التصنيف بنجاح',
    };
  }

  /**
   * Safe delete category from Google Sheets (blocked if linked products exist)
   */
  public static async deleteCategoryItem(
    webAppUrl: string,
    id: string
  ): Promise<{ categories: CategoryItem[]; similarGroups?: SimilarCategoryGroup[]; message: string }> {
    const targetUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    const res = await this.sendPost(targetUrl, {
      action: 'delete_category',
      id,
    });
    if (res?.status === 'error') {
      throw new Error(res.message || 'تعذر حذف التصنيف من Google Sheets');
    }
    if (!Array.isArray(res?.categories)) {
      throw new Error('لم يرد Google Apps Script بقائمة التصنيفات المحدثة');
    }
    return {
      categories: res.categories,
      similarGroups: Array.isArray(res.similarGroups) ? res.similarGroups : undefined,
      message: res.message || 'تم حذف التصنيف بنجاح',
    };
  }

  /**
   * Toggle category status (نشط / غير نشط) in Google Sheets
   */
  public static async toggleCategoryItemStatus(
    webAppUrl: string,
    id: string,
    status?: CategoryStatus
  ): Promise<{ category: CategoryItem; categories: CategoryItem[]; similarGroups?: SimilarCategoryGroup[]; message: string }> {
    const targetUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    const res = await this.sendPost(targetUrl, {
      action: 'toggle_category_status',
      id,
      status,
    });
    if (res?.status === 'error') {
      throw new Error(res.message || 'تعذر تغيير حالة التصنيف في Google Sheets');
    }
    if (!Array.isArray(res?.categories)) {
      throw new Error('لم يرد Google Apps Script بقائمة التصنيفات المحدثة');
    }
    return {
      category: res.category,
      categories: res.categories,
      similarGroups: Array.isArray(res.similarGroups) ? res.similarGroups : undefined,
      message: res.message || 'تم تغيير حالة التصنيف بنجاح',
    };
  }

  /**
   * Reorder categories in Google Sheets
   */
  public static async reorderCategoryItems(
    webAppUrl: string,
    items: { id: string; sortOrder: number }[]
  ): Promise<{ categories: CategoryItem[]; similarGroups?: SimilarCategoryGroup[]; message: string }> {
    const targetUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    const res = await this.sendPost(targetUrl, {
      action: 'reorder_categories',
      items,
    });
    if (res?.status === 'error') {
      throw new Error(res.message || 'تعذر حفظ ترتيب التصنيفات في Google Sheets');
    }
    if (!Array.isArray(res?.categories)) {
      throw new Error('لم يرد Google Apps Script بقائمة التصنيفات المحدثة');
    }
    return {
      categories: res.categories,
      similarGroups: Array.isArray(res.similarGroups) ? res.similarGroups : undefined,
      message: res.message || 'تم حفظ الترتيب الجديد بنجاح',
    };
  }
}
