import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import compression from 'compression';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import {
  INITIAL_UC_PACKAGES,
  INITIAL_STORE_SETTINGS,
  DEFAULT_HOMEPAGE_CONFIG,
} from './src/data/initialData';
import { ALL_DELIVERY_RATES } from './src/data/deliveryData';

const PORT = 3000;
const DATA_FILE = path.join(process.cwd(), 'store-db.json');
const DEFAULT_APPS_SCRIPT_FALLBACK =
  'https://script.google.com/macros/s/AKfycbyLT7CH_DtGvX63okgIsf-PqWLTgxJk9y2lwtxiv3WWhfT0PQwLB9n-647sg0d5SKSeOA/exec';

// Session signing secret (uses env or ephemeral random 32-byte key)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const revokedTokens = new Set<string>();
const idempotencyCache = new Map<string, { expiresAt: number; statusCode: number; body: any }>();

// Clean expired idempotency entries periodically
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of idempotencyCache.entries()) {
    if (entry.expiresAt <= now) {
      idempotencyCache.delete(key);
    }
  }
}, 60 * 1000);

// Initialize Google GenAI lazily
let genAiClient: GoogleGenAI | null = null;
function getGenAi(): GoogleGenAI {
  if (!genAiClient) {
    const apiKey = process.env.GEMINI_API_KEY || process.env.FIREBASE_API_KEY;
    genAiClient = new GoogleGenAI(apiKey ? { apiKey } : undefined);
  }
  return genAiClient;
}

interface AdminAuthRecord {
  username: string;
  passwordHash: string;
  salt: string;
  updatedAt: string;
}

interface StoreDatabase {
  products: any[];
  pubgAccounts: any[];
  allPubgAccounts: any[];
  pubgSubmissions: any[];
  ucPackages: any[];
  deliveryRates: any[];
  categories?: string[];
  categoryItems?: any[];
  similarCategoryGroups?: any[];
  settings: any;
  orders: any[];
  appsScriptUrl?: string;
  adminAuth?: AdminAuthRecord;
  lastUpdated: string;
}

function hashPasswordScrypt(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyPasswordScrypt(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  const derived = hashPasswordScrypt(password, salt);
  return safeCompareStrings(derived, expectedHash);
}

function createSignedAdminToken(username: string): string {
  const payloadObj = {
    username,
    iat: Date.now(),
    exp: Date.now() + TOKEN_TTL_MS,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyAdminToken(token: string): { valid: boolean; username?: string } {
  if (!token || revokedTokens.has(token)) return { valid: false };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payloadB64, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  if (!safeCompareStrings(sig, expectedSig)) return { valid: false };
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || !parsed.username || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return { valid: false };
    }
    return { valid: true, username: String(parsed.username) };
  } catch {
    return { valid: false };
  }
}

function extractBearerToken(req: Request): string {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

interface AuthedRequest extends Request {
  adminUser?: string;
  adminToken?: string;
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const verified = verifyAdminToken(token);
  if (!verified.valid || !verified.username) {
    return res.status(401).json({
      status: 'error',
      message: 'غير مصرح: يرجى تسجيل الدخول كمسؤول للمتابعة',
    });
  }
  req.adminUser = verified.username;
  req.adminToken = token;
  next();
}

function isSafeAppsScriptUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'script.google.com' ||
      host === 'script.googleusercontent.com' ||
      host.endsWith('.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

function sanitizePublicSettings(settings: any): any {
  const clean = { ...(settings || INITIAL_STORE_SETTINGS) };
  delete clean.adminPassword;
  delete clean.adminPasswordHash;
  delete clean.adminSalt;
  delete clean.scriptSecret;
  if (!clean.homepage || typeof clean.homepage !== 'object') {
    clean.homepage = { ...DEFAULT_HOMEPAGE_CONFIG };
  } else {
    clean.homepage = { ...DEFAULT_HOMEPAGE_CONFIG, ...clean.homepage };
  }
  return clean;
}

function mergeOrdersDeduplicated(existing: any[], incoming: any[]): any[] {
  const map = new Map<string, any>();
  const addItem = (item: any) => {
    if (!item || typeof item !== 'object') return;
    const id = String(item.id || '').trim() || `ord-${item.type || 'gear'}-${item.phone || ''}-${item.total || 0}-${item.date || ''}`;
    const prev = map.get(id);
    if (!prev) {
      map.set(id, { ...item, id });
    } else {
      map.set(id, {
        ...prev,
        ...item,
        id,
        status: item.status || prev.status || 'pending',
        items: Array.isArray(item.items) && item.items.length > 0 ? item.items : prev.items,
      });
    }
  };
  (existing || []).forEach(addItem);
  (incoming || []).forEach(addItem);
  return Array.from(map.values());
}

function loadDatabase(): StoreDatabase {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const cleanSettings = sanitizePublicSettings({ ...INITIAL_STORE_SETTINGS, ...(parsed.settings || {}) });
        return {
          products: Array.isArray(parsed.products) ? parsed.products : [],
          pubgAccounts: Array.isArray(parsed.pubgAccounts) ? parsed.pubgAccounts : [],
          allPubgAccounts: Array.isArray(parsed.allPubgAccounts)
            ? parsed.allPubgAccounts
            : Array.isArray(parsed.pubgAccounts)
              ? parsed.pubgAccounts
              : [],
          pubgSubmissions: Array.isArray(parsed.pubgSubmissions) ? parsed.pubgSubmissions : [],
          ucPackages: Array.isArray(parsed.ucPackages) ? parsed.ucPackages : INITIAL_UC_PACKAGES,
          deliveryRates: Array.isArray(parsed.deliveryRates) ? parsed.deliveryRates : ALL_DELIVERY_RATES,
          categories: Array.isArray(parsed.categories) ? parsed.categories : undefined,
          categoryItems: Array.isArray(parsed.categoryItems) ? parsed.categoryItems : undefined,
          similarCategoryGroups: Array.isArray(parsed.similarCategoryGroups) ? parsed.similarCategoryGroups : undefined,
          settings: cleanSettings,
          orders: Array.isArray(parsed.orders) ? parsed.orders : [],
          appsScriptUrl: parsed.appsScriptUrl || cleanSettings.appsScriptUrl || '',
          adminAuth: parsed.adminAuth && parsed.adminAuth.passwordHash ? parsed.adminAuth : undefined,
          lastUpdated: parsed.lastUpdated || new Date().toISOString(),
        };
      }
    }
  } catch (e) {
    console.warn('Could not read store-db.json, using defaults:', e);
  }

  return {
    products: [],
    pubgAccounts: [],
    allPubgAccounts: [],
    pubgSubmissions: [],
    ucPackages: INITIAL_UC_PACKAGES,
    deliveryRates: ALL_DELIVERY_RATES,
    settings: sanitizePublicSettings(INITIAL_STORE_SETTINGS),
    orders: [],
    lastUpdated: new Date().toISOString(),
  };
}

function saveDatabase(database: StoreDatabase) {
  try {
    database.lastUpdated = new Date().toISOString();
    fs.writeFileSync(DATA_FILE, JSON.stringify(database, null, 2), 'utf8');
  } catch (e) {
    console.error('Error saving store-db.json:', e);
  }
}

let db = loadDatabase();

function ensureDefaultAdminAuthSeeded() {
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPass || db.adminAuth?.passwordHash) return;
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPasswordScrypt('mahmed2005', salt);
  db.adminAuth = {
    username: 'admin',
    passwordHash,
    salt,
    updatedAt: new Date().toISOString(),
  };
  db.settings = sanitizePublicSettings({ ...db.settings, adminUsername: 'admin' });
  saveDatabase(db);
}

ensureDefaultAdminAuthSeeded();

// Background Google Apps Script synchronizer (Server-Side)
async function syncFromAppsScript() {
  const targetUrl = db.appsScriptUrl || (db.settings && db.settings.appsScriptUrl) || DEFAULT_APPS_SCRIPT_FALLBACK;
  if (!targetUrl || !isSafeAppsScriptUrl(targetUrl)) return;

  try {
    const scriptSecret = (process.env.APPS_SCRIPT_SECRET || '').trim();
    const secretParam = scriptSecret ? `&secret=${encodeURIComponent(scriptSecret)}` : '';
    const fullUrl = targetUrl.includes('?')
      ? `${targetUrl}&action=get_all&includeOrders=1${secretParam}`
      : `${targetUrl}?action=get_all&includeOrders=1${secretParam}`;
    const response = await fetch(fullUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      },
    });

    if (response.ok) {
      const text = await response.text();
      let data: any = null;
      try {
        const json = JSON.parse(text);
        data = json.data || json;
      } catch {
        const jsonpMatch = text.match(/^[a-zA-Z0-9_]+\s*\(\s*([\s\S]*)\s*\)\s*;?$/);
        if (jsonpMatch && jsonpMatch[1]) {
          try {
            const parsed = JSON.parse(jsonpMatch[1]);
            data = parsed.data || parsed;
          } catch {}
        }
      }

      if (data && (Array.isArray(data.products) || Array.isArray(data.ucPackages) || Array.isArray(data.pubgAccounts))) {
        if (Array.isArray(data.products) && data.products.length > 0) {
          db.products = data.products;
        }
        if (Array.isArray(data.pubgAccounts)) {
          db.pubgAccounts = data.pubgAccounts;
        }
        if (Array.isArray(data.allPubgAccounts)) {
          db.allPubgAccounts = data.allPubgAccounts;
        }
        if (Array.isArray(data.pubgSubmissions)) {
          db.pubgSubmissions = data.pubgSubmissions;
        }
        if (Array.isArray(data.ucPackages)) {
          db.ucPackages = data.ucPackages;
        }
        if (Array.isArray(data.deliveryRates) && data.deliveryRates.length > 0) {
          db.deliveryRates = data.deliveryRates;
        }
        if (Array.isArray(data.categoryItems)) {
          db.categoryItems = data.categoryItems;
          const activeCatNames = ['الكل'];
          for (const item of data.categoryItems) {
            if (item?.status === 'نشط' && item?.name && !activeCatNames.includes(item.name)) {
              activeCatNames.push(item.name);
            }
          }
          db.categories = activeCatNames;
        } else if (Array.isArray(data.categories)) {
          db.categories = data.categories;
        }
        if (Array.isArray(data.similarCategoryGroups)) {
          db.similarCategoryGroups = data.similarCategoryGroups;
        }
        if (Array.isArray(data.orders)) {
          db.orders = mergeOrdersDeduplicated(db.orders, data.orders);
        }
        if (data.settings && typeof data.settings === 'object') {
          let mergedHomepage = db.settings.homepage || { ...DEFAULT_HOMEPAGE_CONFIG };
          if (typeof data.settings.homepageConfig === 'string') {
            try {
              mergedHomepage = { ...mergedHomepage, ...JSON.parse(data.settings.homepageConfig) };
            } catch {}
          } else if (data.settings.homepage && typeof data.settings.homepage === 'object') {
            mergedHomepage = { ...mergedHomepage, ...data.settings.homepage };
          }
          if (Array.isArray(db.categories) && Array.isArray(mergedHomepage.displayedCategories) && mergedHomepage.displayedCategories.length > 0) {
            const activeSet = new Set(db.categories);
            mergedHomepage = {
              ...mergedHomepage,
              displayedCategories: mergedHomepage.displayedCategories.filter((c: string) => activeSet.has(c)),
            };
          }
          db.settings = sanitizePublicSettings({
            ...db.settings,
            ...data.settings,
            homepage: mergedHomepage,
          });
        }
        saveDatabase(db);
        console.log(`[Server AppsScript Sync] Success! Products: ${db.products.length}, UC Packages: ${db.ucPackages.length}, Orders: ${db.orders.length}`);
      }
    }
  } catch (err: any) {
    console.warn('[Server AppsScript Sync] Background sync warning:', err.message);
  }
}

async function startServer() {
  const app = express();

  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: '20mb' }));
  app.use(express.urlencoded({ extended: true, limit: '20mb' }));

  setTimeout(() => {
    syncFromAppsScript();
  }, 2000);

  setInterval(() => {
    syncFromAppsScript();
  }, 45000);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString(), productsCount: db.products.length });
  });

  // =========================================================================
  // SERVER-SIDE ADMIN AUTHENTICATION ROUTES (No plaintext secrets in client)
  // =========================================================================
  app.get('/api/admin/auth/status', (_req, res) => {
    const envPass = (process.env.ADMIN_PASSCODE || '').trim();
    const hasEnvPasscode = Boolean(envPass);
    const configured = hasEnvPasscode || Boolean(db.adminAuth?.passwordHash);
    const usernameHint = hasEnvPasscode
      ? (process.env.ADMIN_USERNAME || 'admin').trim()
      : db.adminAuth?.username || db.settings?.adminUsername || 'admin';
    res.json({
      status: 'success',
      configured,
      hasEnvPasscode,
      usernameHint,
    });
  });

  // One-time first-run admin setup when no env passcode or hashed credential exists yet
  app.post('/api/admin/auth/claim', (req, res) => {
    const envPass = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPass || db.adminAuth?.passwordHash) {
      return res.status(409).json({
        status: 'error',
        message: 'تم إعداد حساب الأدمن مسبقاً. استخدم نموذج تسجيل الدخول.',
      });
    }
    const username = String(req.body?.username || 'admin').trim();
    const password = String(req.body?.password || '');
    if (username.length < 3 || password.length < 6) {
      return res.status(400).json({
        status: 'error',
        message: 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل وكلمة المرور 6 أحرف على الأقل.',
      });
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPasswordScrypt(password, salt);
    db.adminAuth = {
      username,
      passwordHash,
      salt,
      updatedAt: new Date().toISOString(),
    };
    db.settings = sanitizePublicSettings({ ...db.settings, adminUsername: username });
    saveDatabase(db);

    const token = createSignedAdminToken(username);
    res.json({
      status: 'success',
      token,
      username,
      message: 'تم تأمين وتفعيل حساب الأدمن بنجاح!',
    });
  });

  app.post('/api/admin/auth/login', async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!username || !password) {
      return res.status(400).json({
        status: 'error',
        message: 'يرجى إدخال اسم المستخدم وكلمة المرور.',
      });
    }

    const envPass = (process.env.ADMIN_PASSCODE || '').trim();
    const envUser = (process.env.ADMIN_USERNAME || 'admin').trim();

    if (envPass) {
      if (safeCompareStrings(username, envUser) && safeCompareStrings(password, envPass)) {
        const token = createSignedAdminToken(envUser);
        return res.json({ status: 'success', token, username: envUser });
      }
      return res.status(401).json({
        status: 'error',
        message: 'اسم المستخدم أو كلمة المرور غير صحيحة!',
      });
    }

    ensureDefaultAdminAuthSeeded();

    if (db.adminAuth?.passwordHash) {
      const validUser = db.adminAuth.username.toLowerCase() === username.toLowerCase();
      const validPass = verifyPasswordScrypt(password, db.adminAuth.salt, db.adminAuth.passwordHash);
      if (validUser && validPass) {
        const token = createSignedAdminToken(db.adminAuth.username);
        return res.json({ status: 'success', token, username: db.adminAuth.username });
      }
    }

    // Two-way sync fallback: check Google Sheets ("أمان الأدمن") in case credentials were updated in the sheet or from a static host
    const targetUrl = (db.appsScriptUrl || db.settings?.appsScriptUrl || DEFAULT_APPS_SCRIPT_FALLBACK).trim();
    if (targetUrl && isSafeAppsScriptUrl(targetUrl)) {
      try {
        const scriptSecret = (process.env.APPS_SCRIPT_SECRET || '').trim();
        const verifyRes = await fetch(targetUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'verify_admin_login',
            username,
            password,
            ...(scriptSecret ? { scriptSecret } : {}),
          }),
        });
        const verifyText = await verifyRes.text();
        let verifyJson: any = null;
        try {
          verifyJson = JSON.parse(verifyText);
        } catch {}

        if (verifyJson?.status === 'success' && verifyJson?.verified === true) {
          const verifiedUser = String(verifyJson.username || username).trim() || 'admin';
          const newSalt = crypto.randomBytes(16).toString('hex');
          db.adminAuth = {
            username: verifiedUser,
            passwordHash: hashPasswordScrypt(password, newSalt),
            salt: newSalt,
            updatedAt: new Date().toISOString(),
          };
          db.settings = sanitizePublicSettings({ ...db.settings, adminUsername: verifiedUser });
          saveDatabase(db);
          const token = createSignedAdminToken(verifiedUser);
          return res.json({ status: 'success', token, username: verifiedUser });
        }
      } catch (verifyErr) {
        console.warn('[Admin Login] Apps Script fallback verify warning:', verifyErr);
      }
    }

    return res.status(401).json({
      status: 'error',
      message: 'اسم المستخدم أو كلمة المرور غير صحيحة!',
    });
  });

  app.get('/api/admin/auth/verify', requireAdmin, (req: AuthedRequest, res) => {
    res.json({ status: 'success', username: req.adminUser });
  });

  app.post('/api/admin/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokedTokens.add(token);
    res.json({ status: 'success' });
  });

  app.post('/api/admin/auth/change-password', requireAdmin, (req: AuthedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newUsername = String(req.body?.newUsername || req.adminUser || 'admin').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (newUsername.length < 3) {
      return res.status(400).json({ status: 'error', message: 'اسم المستخدم الجديد قصير جداً (3 أحرف على الأقل).' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ status: 'error', message: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.' });
    }

    const envPass = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPass) {
      if (!safeCompareStrings(currentPassword, envPass)) {
        return res.status(403).json({ status: 'error', message: 'كلمة المرور الحالية غير صحيحة.' });
      }
      return res.status(400).json({
        status: 'error',
        message: 'كلمة المرور مضبوطة حالياً عبر متغير البيئة ADMIN_PASSCODE في إعدادات الخادم (Secrets) ويجب تعديلها من هناك.',
      });
    }

    if (!db.adminAuth?.passwordHash || !verifyPasswordScrypt(currentPassword, db.adminAuth.salt, db.adminAuth.passwordHash)) {
      return res.status(403).json({ status: 'error', message: 'كلمة المرور الحالية غير صحيحة!' });
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPasswordScrypt(newPassword, salt);
    db.adminAuth = {
      username: newUsername,
      passwordHash,
      salt,
      updatedAt: new Date().toISOString(),
    };
    db.settings = sanitizePublicSettings({ ...db.settings, adminUsername: newUsername });
    saveDatabase(db);

    if (req.adminToken) revokedTokens.add(req.adminToken);
    const nextToken = createSignedAdminToken(newUsername);
    res.json({
      status: 'success',
      token: nextToken,
      username: newUsername,
      message: 'تم تحديث بيانات دخول الأدمن وتشفيرها على الخادم بنجاح!',
    });
  });

  // =========================================================================
  // PUBLIC STOREFRONT READ & ORDER SUBMISSION ROUTES (Zero secrets / Zero PII)
  // =========================================================================
  app.get('/api/store', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
    const publicPubgAccounts = db.pubgAccounts.map((account) => {
      const publicAccount = { ...account };
      delete publicAccount.notes;
      return publicAccount;
    });
    res.json({
      status: 'success',
      products: db.products,
      pubgAccounts: publicPubgAccounts,
      ucPackages: db.ucPackages,
      deliveryRates: db.deliveryRates,
      categories: db.categories,
      categoryItems: db.categoryItems,
      similarCategoryGroups: db.similarCategoryGroups,
      settings: sanitizePublicSettings(db.settings),
      lastUpdated: db.lastUpdated,
    });
  });

  // Public Order Submit (Cart checkout, UC, or PUBG buy) with Idempotency protection
  app.post('/api/store/order', (req, res) => {
    try {
      const idempotencyKey = String(req.body?.idempotencyKey || req.headers['x-idempotency-key'] || '').trim();
      if (idempotencyKey && idempotencyCache.has(`order:${idempotencyKey}`)) {
        const cached = idempotencyCache.get(`order:${idempotencyKey}`)!;
        return res.status(cached.statusCode).json(cached.body);
      }

      const order = req.body?.order || req.body;
      if (!order || !order.customerName || !order.phone) {
        return res.status(400).json({ status: 'error', message: 'بيانات الطلب غير مكتملة' });
      }

      const cleanOrder = {
        ...order,
        id: String(order.id || `ORD-${Date.now()}`).trim(),
        date: order.date || new Date().toISOString().split('T')[0],
        status: order.status || 'pending',
      };
      db.orders = mergeOrdersDeduplicated(db.orders, [cleanOrder]);
      saveDatabase(db);

      const responseBody = { status: 'success', order: cleanOrder };
      if (idempotencyKey) {
        idempotencyCache.set(`order:${idempotencyKey}`, {
          expiresAt: Date.now() + 60000,
          statusCode: 200,
          body: responseBody,
        });
      }
      res.json(responseBody);
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  // Public-safe customer actions and sequential Drive video upload relay.
  app.post('/api/public/apps-script-order', async (req, res) => {
    try {
      const { url, payload, idempotencyKey } = req.body || {};
      const targetUrl = String(url || db.appsScriptUrl || DEFAULT_APPS_SCRIPT_FALLBACK).trim();
      if (!targetUrl || !isSafeAppsScriptUrl(targetUrl)) {
        return res.status(400).json({ status: 'error', message: 'رابط Google Apps Script غير صالح' });
      }

      const action = String(payload?.action || '').trim();
      if (action !== 'submit_order' && action !== 'submit_pubg_sell' && action !== 'submit_pubg_account' && action !== 'start_pubg_video_upload' && action !== 'upload_pubg_video_chunk' && action !== 'validate_promo_code') {
        return res.status(403).json({ status: 'error', message: 'غير مصرح بتنفيذ هذا الإجراء عبر المسار العام' });
      }

      const idemKey = String(idempotencyKey || payload?.idempotencyKey || '').trim();
      if (idemKey && idempotencyCache.has(`pubproxy:${idemKey}`)) {
        const cached = idempotencyCache.get(`pubproxy:${idemKey}`)!;
        return res.status(cached.statusCode).json(cached.body);
      }

      // Public PUBG sell submissions must never self-approve onto the storefront
      const sanitizedPayload =
        action === 'submit_pubg_sell' || action === 'submit_pubg_account'
          ? {
              ...payload,
              action: 'submit_pubg_account',
              data: {
                ...(payload?.data || {}),
                displayOnSite: 'لا',
                approved: false,
              },
            }
          : payload;

      const enrichedPayload = {
        ...sanitizedPayload,
        idempotencyKey: idemKey || undefined,
      };

      const response = await fetch(targetUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(enrichedPayload),
      });

      const text = await response.text();
      let result: any;
      try {
        result = JSON.parse(text);
      } catch {
        const trimmed = text.trim();
        result = trimmed.startsWith('<')
          ? { status: 'error', message: 'استجابة غير صالحة من Google Apps Script' }
          : { status: 'success', raw: text };
      }

      if (idemKey && result?.status === 'success') {
        idempotencyCache.set(`pubproxy:${idemKey}`, {
          expiresAt: Date.now() + 60000,
          statusCode: 200,
          body: result,
        });
      }
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  // =========================================================================
  // PROTECTED ADMIN DATA & MUTATION ROUTES (Require Bearer Admin Token)
  // =========================================================================
  app.get('/api/admin/store', requireAdmin, (req: AuthedRequest, res) => {
    res.json({
      status: 'success',
      username: req.adminUser,
      allPubgAccounts: db.allPubgAccounts,
      pubgSubmissions: db.pubgSubmissions,
      orders: db.orders,
      appsScriptUrl: db.appsScriptUrl,
      scriptSecretConfigured: Boolean((process.env.APPS_SCRIPT_SECRET || '').trim()),
      settings: sanitizePublicSettings(db.settings),
      lastUpdated: db.lastUpdated,
    });
  });

  app.post('/api/store/refresh-from-sheet', requireAdmin, async (_req, res) => {
    await syncFromAppsScript().catch(() => {});
    res.json({ status: 'success', message: 'تمت مزامنة البيانات مع Google Sheets' });
  });

  app.post('/api/store/sync', requireAdmin, (req, res) => {
    try {
      const {
        products,
        pubgAccounts,
        allPubgAccounts,
        ucPackages,
        deliveryRates,
        categories,
        categoryItems,
        similarCategoryGroups,
        settings,
        pubgSubmissions,
        orders,
        appsScriptUrl,
      } = req.body;
      if (Array.isArray(products)) db.products = products;
      if (Array.isArray(pubgAccounts)) db.pubgAccounts = pubgAccounts;
      if (Array.isArray(allPubgAccounts)) db.allPubgAccounts = allPubgAccounts;
      if (Array.isArray(ucPackages)) db.ucPackages = ucPackages;
      if (Array.isArray(deliveryRates)) db.deliveryRates = deliveryRates;
      if (Array.isArray(categories)) db.categories = categories;
      if (Array.isArray(categoryItems)) db.categoryItems = categoryItems;
      if (Array.isArray(similarCategoryGroups)) db.similarCategoryGroups = similarCategoryGroups;
      if (Array.isArray(pubgSubmissions)) db.pubgSubmissions = pubgSubmissions;
      if (Array.isArray(orders)) db.orders = mergeOrdersDeduplicated(db.orders, orders);
      if (typeof appsScriptUrl === 'string' && appsScriptUrl.trim() && isSafeAppsScriptUrl(appsScriptUrl.trim())) {
        db.appsScriptUrl = appsScriptUrl.trim();
      }
      if (settings && typeof settings === 'object') {
        db.settings = sanitizePublicSettings({ ...db.settings, ...settings });
        if (typeof settings.appsScriptUrl === 'string' && settings.appsScriptUrl.trim() && isSafeAppsScriptUrl(settings.appsScriptUrl.trim())) {
          db.appsScriptUrl = settings.appsScriptUrl.trim();
        }
      }
      saveDatabase(db);
      res.json({ status: 'success', message: 'تمت مزامنة بيانات المتجر بنجاح' });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.put('/api/store/order/:id', requireAdmin, (req, res) => {
    try {
      const { id } = req.params;
      const { status, notes } = req.body || {};
      db.orders = db.orders.map((o) =>
        o.id === id
          ? {
              ...o,
              ...(status ? { status } : {}),
              ...(notes !== undefined ? { notes } : {}),
            }
          : o
      );
      saveDatabase(db);
      res.json({ status: 'success', orders: db.orders });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.put('/api/store/product/:id', requireAdmin, (req, res) => {
    try {
      const { id } = req.params;
      const updated = req.body;
      db.products = db.products.map((p) => (p.id === id ? { ...p, ...updated } : p));
      saveDatabase(db);
      res.json({ status: 'success', message: 'Product updated' });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.post('/api/store/product', requireAdmin, (req, res) => {
    try {
      const newProduct = req.body;
      if (!newProduct.id) newProduct.id = 'p_' + Date.now();
      const exists = db.products.some((p) => p.id === newProduct.id);
      if (!exists) {
        db.products = [newProduct, ...db.products];
        saveDatabase(db);
      }
      res.json({ status: 'success', product: newProduct });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.delete('/api/store/product/:id', requireAdmin, (req, res) => {
    try {
      const { id } = req.params;
      db.products = db.products.filter((p) => p.id !== id);
      saveDatabase(db);
      res.json({ status: 'success', message: 'Product deleted' });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.post('/api/store/pubg-account', requireAdmin, (req, res) => {
    try {
      const newAcc = req.body;
      if (!newAcc.id) newAcc.id = 'pubg_' + Date.now();
      db.allPubgAccounts = [newAcc, ...db.allPubgAccounts.filter((a) => a.id !== newAcc.id)];
      if (newAcc.displayOnSite === 'نعم' || newAcc.approved) {
        db.pubgAccounts = [newAcc, ...db.pubgAccounts.filter((a) => a.id !== newAcc.id)];
      }
      saveDatabase(db);
      res.json({ status: 'success', account: newAcc });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.delete('/api/store/pubg-account/:id', requireAdmin, (req, res) => {
    try {
      const { id } = req.params;
      db.allPubgAccounts = db.allPubgAccounts.filter((a) => a.id !== id);
      db.pubgAccounts = db.pubgAccounts.filter((a) => a.id !== id);
      saveDatabase(db);
      res.json({ status: 'success', message: 'PUBG account deleted' });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.post('/api/store/uc-package', requireAdmin, (req, res) => {
    try {
      const newPkg = req.body;
      if (!newPkg.id) newPkg.id = 'uc_' + Date.now();
      if (!db.ucPackages.some((u) => u.id === newPkg.id)) {
        db.ucPackages = [...db.ucPackages, newPkg];
        saveDatabase(db);
      }
      res.json({ status: 'success', package: newPkg });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.delete('/api/store/uc-package/:id', requireAdmin, (req, res) => {
    try {
      const { id } = req.params;
      db.ucPackages = db.ucPackages.filter((u) => u.id !== id);
      saveDatabase(db);
      res.json({ status: 'success', message: 'UC Package deleted' });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.post('/api/store/delivery-rate', requireAdmin, (req, res) => {
    try {
      const newRate = req.body;
      if (!newRate.id) newRate.id = 'rate_' + Date.now();
      if (!db.deliveryRates.some((r) => r.id === newRate.id)) {
        db.deliveryRates = [newRate, ...db.deliveryRates];
        saveDatabase(db);
      }
      res.json({ status: 'success', rate: newRate });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.put('/api/store/delivery-rate/:id', requireAdmin, (req, res) => {
    try {
      const { id } = req.params;
      db.deliveryRates = db.deliveryRates.map((r) => (r.id === id ? { ...r, ...req.body } : r));
      saveDatabase(db);
      res.json({ status: 'success', message: 'Delivery rate updated' });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.delete('/api/store/delivery-rate/:id', requireAdmin, (req, res) => {
    try {
      const { id } = req.params;
      db.deliveryRates = db.deliveryRates.filter((r) => r.id !== id);
      saveDatabase(db);
      res.json({ status: 'success', message: 'Delivery rate deleted' });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  app.post('/api/store/settings', requireAdmin, (req, res) => {
    try {
      db.settings = sanitizePublicSettings({ ...db.settings, ...req.body });
      if (typeof req.body?.appsScriptUrl === 'string' && req.body.appsScriptUrl.trim()) {
        const candidateUrl = req.body.appsScriptUrl.trim();
        if (!isSafeAppsScriptUrl(candidateUrl)) {
          return res.status(400).json({ status: 'error', message: 'رابط Google Apps Script غير صالح — يجب أن يبدأ بـ https://script.google.com' });
        }
        db.appsScriptUrl = candidateUrl;
        syncFromAppsScript().catch(() => {});
      }
      saveDatabase(db);
      res.json({ status: 'success', settings: db.settings, appsScriptUrl: db.appsScriptUrl });
    } catch (e: any) {
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  // AI Description & Specs Generator (Admin-only, Powered by Gemini)
  app.post('/api/generate-description', requireAdmin, async (req, res) => {
    try {
      const { productName, category } = req.body;
      if (!productName) {
        return res.status(400).json({ status: 'error', message: 'اسم المنتج مطلوب' });
      }

      const prompt = `أنت خبير في كتابة أوصاف المنتجات لمتاجر الألعاب والإلكترونيات (Gaming & Tech Store).
اكتب وصفاً تسويقياً موجزاً واحترافياً باللغة العربية ومواصفات نقطية واضحة للمنتج التالي:
- اسم المنتج: ${productName}
- فئة المنتج: ${category || 'إلكترونيات / جيمنج'}

الشروط:
1. أن يكون النص باللغة العربية الفصحى الواضحة والشيقة.
2. يتضمن فقرة تقديمية قصيرة من سطرين، تليها 3 إلى 5 نقاط لأهم المميزات والمواصفات الفنية.
3. مناسب لمتجر RTG GEAR X المتخصص في ليبيا.
4. أرجع النص مباشرة بدون مقدمات أو ملاحظات إضافية.`;

      const ai = getGenAi();
      const response = await ai.models.generateContent({
        model: 'gemini-3.7-flash',
        contents: prompt,
      });

      const description = response.text || '';
      res.json({ status: 'success', description: description.trim() });
    } catch (e: any) {
      console.error('Gemini generation error:', e);
      res.status(500).json({
        status: 'error',
        message: e.message || 'تعذر توليد الوصف بالذكاء الاصطناعي حالياً',
      });
    }
  });

  // Server-Side Apps Script GET Proxy (SSRF-validated, redacts private/admin fields)
  app.get('/api/apps-script-proxy', async (req, res) => {
    try {
      const targetUrl = String(req.query.url || '').trim();
      if (!targetUrl) {
        return res.status(400).json({ status: 'error', message: 'Missing URL' });
      }
      if (!isSafeAppsScriptUrl(targetUrl)) {
        return res.status(400).json({ status: 'error', message: 'عنوان Google Apps Script غير مصرح به' });
      }

      // Check if requesting protected admin actions like get_orders
      const urlObj = new URL(targetUrl);
      const requestedAction = urlObj.searchParams.get('action') || 'get_all';
      const token = extractBearerToken(req);
      const isAuthedAdmin = token ? verifyAdminToken(token).valid : false;

      if (requestedAction === 'get_orders' && !isAuthedAdmin) {
        return res.status(401).json({ status: 'error', message: 'مطلوب تسجيل دخول الأدمن لعرض الطلبات' });
      }

      const baseFetchUrl = targetUrl.includes('action=')
        ? targetUrl
        : targetUrl.includes('?')
          ? `${targetUrl}&action=get_all`
          : `${targetUrl}?action=get_all`;

      const withOrders = isAuthedAdmin && requestedAction === 'get_all' && !baseFetchUrl.includes('includeOrders=')
        ? `${baseFetchUrl}&includeOrders=1`
        : baseFetchUrl;

      const fetchUrl = isAuthedAdmin && process.env.APPS_SCRIPT_SECRET
        ? `${withOrders}&secret=${encodeURIComponent(process.env.APPS_SCRIPT_SECRET)}`
        : withOrders;

      const response = await fetch(fetchUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
      });

      const text = await response.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        const jsonpMatch = text.match(/^[a-zA-Z0-9_]+\s*\(\s*([\s\S]*)\s*\)\s*;?$/);
        if (jsonpMatch && jsonpMatch[1]) {
          try {
            json = JSON.parse(jsonpMatch[1]);
          } catch {}
        }
      }

      if (json) {
        // Strip any credentials or PII if non-admin
        if (json.data) {
          delete json.data.adminCredentials;
          if (json.data.settings) {
            json.data.settings = sanitizePublicSettings(json.data.settings);
          }
          if (!isAuthedAdmin) {
            delete json.data.orders;
            delete json.data.pubgSubmissions;
          }
        }
        return res.json(json);
      }
      res.send(text);
    } catch (e: any) {
      console.error('Apps Script GET proxy error:', e);
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  // Protected Admin Apps Script POST Proxy (Injects server-held APPS_SCRIPT_SECRET & checks Idempotency)
  app.post('/api/apps-script-proxy', requireAdmin, async (req, res) => {
    try {
      const { url, payload, idempotencyKey } = req.body || {};
      const targetUrl = String(url || db.appsScriptUrl || DEFAULT_APPS_SCRIPT_FALLBACK).trim();
      if (!targetUrl) {
        return res.status(400).json({ status: 'error', message: 'Missing URL' });
      }
      if (!isSafeAppsScriptUrl(targetUrl)) {
        return res.status(400).json({ status: 'error', message: 'عنوان Google Apps Script غير مصرح به' });
      }

      const idemKey = String(idempotencyKey || payload?.idempotencyKey || '').trim();
      if (idemKey && idempotencyCache.has(`adminproxy:${idemKey}`)) {
        const cached = idempotencyCache.get(`adminproxy:${idemKey}`)!;
        return res.status(cached.statusCode).json(cached.body);
      }

      const scriptSecret = (process.env.APPS_SCRIPT_SECRET || '').trim();
      const securedPayload = {
        ...(payload || {}),
        ...(scriptSecret ? { scriptSecret } : {}),
        ...(idemKey ? { idempotencyKey: idemKey } : {}),
      };

      const response = await fetch(targetUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(securedPayload),
      });

      const text = await response.text();
      let result: any;
      try {
        result = JSON.parse(text);
      } catch {
        const trimmed = text.trim();
        if (trimmed.startsWith('<')) {
          result = {
            status: 'error',
            message: 'أرجع Google Apps Script صفحة HTML بدلاً من JSON — تأكد من صلاحية الوصول: Anyone وإعادة النشر كـ New version.',
            raw: trimmed.slice(0, 300),
          };
        } else {
          result = { status: 'success', raw: text };
        }
      }

      if (idemKey && result?.status === 'success') {
        idempotencyCache.set(`adminproxy:${idemKey}`, {
          expiresAt: Date.now() + 60000,
          statusCode: 200,
          body: result,
        });
      }
      res.json(result);
    } catch (e: any) {
      console.error('Apps Script POST proxy error:', e);
      res.status(500).json({ status: 'error', message: e.message });
    }
  });

  // Vite middleware for development vs static build for production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RTG Gear X Server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
