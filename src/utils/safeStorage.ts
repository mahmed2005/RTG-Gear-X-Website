const PRODUCT_CACHE_KEY = 'rtg_products_v4_unified';
const MAX_LOCAL_STORAGE_ITEM_CHARS = 2_500_000;
const warnedOversizedKeys = new Set<string>();

/**
 * Safe LocalStorage Utility
 * Protects against QuotaExceededError, SSR issues, disabled storage, and JSON errors.
 */

export const safeStorage = {
  getItem: <T>(key: string, defaultValue: T): T => {
    if (typeof window === 'undefined') return defaultValue;
    try {
      const item = window.localStorage.getItem(key);
      if (item === null || item === undefined || item === '') {
        return defaultValue;
      }
      return JSON.parse(item) as T;
    } catch (e) {
      console.warn(`[safeStorage] Error reading key "${key}":`, e);
      return defaultValue;
    }
  },

  setItem: <T>(key: string, value: T): boolean => {
    if (typeof window === 'undefined') return false;
    let stringified = '';
    try {
      stringified = JSON.stringify(value);
      if (stringified.length > MAX_LOCAL_STORAGE_ITEM_CHARS) {
        if (!warnedOversizedKeys.has(key)) {
          warnedOversizedKeys.add(key);
          console.warn(`[safeStorage] Skipped oversized local cache for key "${key}".`);
        }
        if (key === PRODUCT_CACHE_KEY) window.localStorage.removeItem(key);
        return false;
      }
      window.localStorage.setItem(key, stringified);
      return true;
    } catch (e: any) {
      // If QuotaExceededError, try clearing non-essential caches
      try {
        if (e && (e.name === 'QuotaExceededError' || e.code === 22)) {
          // Product data can contain base64 images. Drop its recoverable cache first
          // so small settings and session values can still be persisted.
          window.localStorage.removeItem(PRODUCT_CACHE_KEY);
          if (key === PRODUCT_CACHE_KEY) return false;
          window.localStorage.setItem(key, stringified || JSON.stringify(value));
          return true;
        }
      } catch {
        // Silently catch to never crash React tree
      }
      console.warn(`[safeStorage] Error writing key "${key}" to localStorage:`, e);
      return false;
    }
  },

  removeItem: (key: string): void => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(key);
    } catch {}
  },
};
