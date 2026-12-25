/**
 * Google Apps Script Web App Integration
 * Enables Google Sheets and Google Drive to act as a 100% free, real-time backend database for RTG Gear X
 */

import { Product, PubgAccount, UcPackage, Order, StoreSettings, PubgSellSubmission, DeliveryCityRate, CategoryItem, CategoryStatus, SimilarCategoryGroup, HomepageConfig } from '../types';
import { getAdminAuthHeaders, getAdminToken, generateIdempotencyKey } from '../utils/adminAuth';

export interface AppsScriptConfig {
  webAppUrl: string;
  autoFetchOnLoad: boolean;
  lastSyncedAt: string | null;
}

const APPS_SCRIPT_CONFIG_KEY = 'rtg_apps_script_config_v2';

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `/**
 * =========================================================================
 * RTG GEAR X - BACKEND CONTROLLER FOR GOOGLE SHEETS & GOOGLE DRIVE
 * سكريبت متجر RTG Gear X المتكامل لإدارة المنتجات وحسابات PUBG وشحن الشدات وصفحات التواصل
 * =========================================================================
 * طريقة التثبيت في دقيقة واحدة:
 * 1. في جدول Google Sheets الخاص بك، اضغط من القائمة العلوية على (ملحقات / Extensions) ثم (Apps Script).
 * 2. امسح أي كود موجود هناك، والصق هذا الكود بالكامل مكانه.
 * 3. اضغط على أيقونة الحفظ (💾).
 * 4. اضغط على الزر الأزرق (نشر / Deploy) ثم (نشر جديد / New deployment).
 * 5. اضغط على الترس ⚙️ واختر: تطبيق ويب (Web app).
 * 6. اضبط "من يملك حق الوصول" (Who has access) على: أي شخص (Anyone).
 * 7. اضغط (نشر / Deploy) وانسخ رابط تطبيق الويب (Web App URL) والصقه في خانة الربط في لوحة الإدارة بالموقع.
 * =========================================================================
 */

function doGet(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    setupSheetsIfMissing(ss);

    var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'get_all';
    var callback = (e && e.parameter && e.parameter.callback) ? e.parameter.callback : null;
    var reqSecret = (e && e.parameter && e.parameter.secret) ? String(e.parameter.secret) : '';
    var configuredSecret = '';
    try {
      configuredSecret = PropertiesService.getScriptProperties().getProperty('RTG_APPS_SCRIPT_SECRET') || '';
    } catch (secErr) {}
    var hasValidSecret = !configuredSecret || (reqSecret && reqSecret === configuredSecret);
    var sessionToken = (e && e.parameter && e.parameter.sessionToken) ? String(e.parameter.sessionToken) : '';
    var hasValidAdminSession = false;
    if (sessionToken) {
      try { hasValidAdminSession = Boolean(CacheService.getScriptCache().get('rtg_admin_session_' + sessionToken)); } catch (sessionErr) {}
    }

    if (action === 'get_all' || action === 'ping') {
      var includeOrders = (e && e.parameter && (e.parameter.includeOrders === '1' || e.parameter.includeOrders === 'true')) && (hasValidAdminSession || (configuredSecret && hasValidSecret));
      var data = getAllStoreData(ss, includeOrders);
      var responseObj = { status: 'success', data: data };
      var jsonStr = JSON.stringify(responseObj);

      if (callback) {
        return ContentService.createTextOutput(callback + '(' + jsonStr + ')')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }

      return ContentService.createTextOutput(jsonStr)
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'get_orders') {
      if (!hasValidAdminSession && !(configuredSecret && hasValidSecret)) {
        var deniedOrders = { status: 'error', message: 'غير مصرح: رمز حماية السكريبت مطلوب لعرض الطلبات' };
        if (callback) {
          return ContentService.createTextOutput(callback + '(' + JSON.stringify(deniedOrders) + ')')
            .setMimeType(ContentService.MimeType.JAVASCRIPT);
        }
        return createJsonResponse(deniedOrders);
      }
      var unifiedOrders = getAllUnifiedOrders(ss);
      var ordersResponse = {
        status: 'success',
        orders: unifiedOrders,
        count: unifiedOrders.length
      };
      if (callback) {
        return ContentService.createTextOutput(callback + '(' + JSON.stringify(ordersResponse) + ')')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }
      return createJsonResponse(ordersResponse);
    }

    if (action === 'get_admin_credentials') {
      if (!hasValidAdminSession) {
        var deniedAdminCredentials = { status: 'error', message: 'انتهت جلسة الأدمن أو لم يتم تسجيل الدخول. سجّل الدخول مجددًا.' };
        if (callback) {
          return ContentService.createTextOutput(callback + '(' + JSON.stringify(deniedAdminCredentials) + ')')
            .setMimeType(ContentService.MimeType.JAVASCRIPT);
        }
        return createJsonResponse(deniedAdminCredentials);
      }
      var activeAdminCredentials = getActiveAdminSecurityRow(ensureAdminSecuritySheet(ss));
      var adminCredentialsResponse = activeAdminCredentials
        ? { status: 'success', username: activeAdminCredentials.username, password: activeAdminCredentials.password }
        : { status: 'error', message: 'تعذر العثور على سجل الأدمن النشط في ورقة الأمان.' };
      if (callback) {
        return ContentService.createTextOutput(callback + '(' + JSON.stringify(adminCredentialsResponse) + ')')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }
      return createJsonResponse(adminCredentialsResponse);
    }

    if (action === 'get_categories') {
      var shouldSync = (e && e.parameter && (e.parameter.sync === '1' || e.parameter.sync === 'true'));
      var catResponseObj;
      if (shouldSync) {
        catResponseObj = syncCategoriesWithProducts(ss);
      } else {
        var catsList = getAllCategories(ss);
        var simGroups = detectSimilarCategories(catsList);
        catResponseObj = {
          status: 'success',
          categories: catsList,
          categoryItems: catsList,
          similarGroups: simGroups
        };
      }
      var catJsonStr = JSON.stringify(catResponseObj);

      if (callback) {
        return ContentService.createTextOutput(callback + '(' + catJsonStr + ')')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }

      return ContentService.createTextOutput(catJsonStr)
        .setMimeType(ContentService.MimeType.JSON);
    }

    var notFoundObj = { status: 'error', message: 'إجراء غير معروف' };
    if (callback) {
      return ContentService.createTextOutput(callback + '(' + JSON.stringify(notFoundObj) + ')')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return ContentService.createTextOutput(JSON.stringify(notFoundObj))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    var errObj = { status: 'error', message: err.toString() };
    if (e && e.parameter && e.parameter.callback) {
      return ContentService.createTextOutput(e.parameter.callback + '(' + JSON.stringify(errObj) + ')')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return ContentService.createTextOutput(JSON.stringify(errObj))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(12000);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    setupSheetsIfMissing(ss);

    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var payload = JSON.parse(raw);
    var action = String(payload.action || '').trim();
    var idemKey = String(payload.idempotencyKey || '').trim();

    // التحقق من عدم تكرار الطلبات (Idempotency) باستخدام CacheService
    var scriptCache = null;
    if (idemKey) {
      try {
        scriptCache = CacheService.getScriptCache();
        var cachedJson = scriptCache.get('rtg_idem_' + idemKey);
        if (cachedJson) {
          return ContentService.createTextOutput(cachedJson).setMimeType(ContentService.MimeType.JSON);
        }
      } catch (cacheReadErr) {}
    }

    // التحقق من رمز الحماية للعمليات الإدارية (مع السماح بإجراءات الزوار والتحقق من دخول الأدمن)
    var isPublicCustomerAction = (
      action === 'submit_order' ||
      action === 'submit_pubg_sell' ||
      action === 'submit_pubg_account' ||
      action === 'verify_admin_login' ||
      action === 'logout_admin_session'
    );
    var hasValidSecretHeader = false;
    var expectedSecret = '';
    try {
      expectedSecret = PropertiesService.getScriptProperties().getProperty('RTG_APPS_SCRIPT_SECRET') || '';
    } catch (secPropErr) {}
    if (expectedSecret && String(payload.scriptSecret || '') === expectedSecret) {
      hasValidSecretHeader = true;
    }
    if (!isPublicCustomerAction) {
      if (expectedSecret && !hasValidSecretHeader) {
        return createJsonResponse({ status: 'error', message: 'غير مصرح: رمز حماية Google Apps Script غير صحيح' });
      }
    }

    function finishPost(resObj) {
      var jsonStrOut = JSON.stringify(resObj);
      if (idemKey && scriptCache && resObj && resObj.status === 'success') {
        try {
          if (jsonStrOut.length < 95000) {
            scriptCache.put('rtg_idem_' + idemKey, jsonStrOut, 120);
          }
        } catch (cachePutErr) {}
      }
      return ContentService.createTextOutput(jsonStrOut).setMimeType(ContentService.MimeType.JSON);
    }

    // 1. إضافة أو تقديم حساب ببجي جديد
    if (action === 'submit_pubg_account' || action === 'submit_pubg_sell' || action === 'add_pubg_account') {
      var sub = payload.data || payload;
      var videoFinalUrl = sub.videoUrl || '';

      if (sub.videoFileBase64 && sub.videoFileBase64.length > 20) {
        try {
          var uploadRes = saveFileToGoogleDrive(
            sub.videoFileBase64,
            sub.videoFileName || ('pubg_video_' + (sub.accountName || 'acc') + '_' + new Date().getTime() + '.mp4'),
            sub.videoMimeType || 'video/mp4'
          );
          if (uploadRes && uploadRes.previewUrl) {
            videoFinalUrl = uploadRes.previewUrl;
          }
        } catch (vErr) {
          Logger.log('Video upload error: ' + vErr);
        }
      }

      var accSheet = findSheet(ss, ['حسابات ببجي', 'حسابات ببجى', 'حسابات PUBG', 'PUBG', 'pubg']) || ss.getSheetByName('حسابات ببجي');
      var newId = sub.id || 'acc-' + new Date().getTime();
      var displayFlag = sub.displayOnSite || (action === 'add_pubg_account' ? 'نعم' : 'لا');
      var saleFlag = (sub.isSold || sub.sold || sub.saleStatus === 'تم البيع') ? 'لا' : 'نعم'; // نعم = متاح للبيع / لا = تم بيع الحساب

      var pColsSubmit = getPubgColumnIndices(accSheet);
      var rowToInsert = [];
      rowToInsert[0] = newId;                                                      // 1. الطابع الزمني / المعرف
      rowToInsert[1] = sub.ownerName || sub.fullName || '';                        // 2. الاسم الثلاثي
      rowToInsert[2] = sub.accountName || sub.title || '';                         // 3. اسم الحساب
      rowToInsert[3] = sub.accountLevel || sub.level || '';                        // 4. مستوى الحساب
      rowToInsert[4] = sub.mythicsCount || '0';                                    // 5. عدد الميثيك
      rowToInsert[5] = sub.apartmentLevel || sub.powerLevel || '';                 // 6. مستوى السكنات
      rowToInsert[6] = sub.goldCount || sub.goldenMythicsCount || '';              // 7. عدد الميثيك الذهبي
      rowToInsert[7] = sub.upgradableWeapons || sub.upgradableWeaponsCount || '';  // 8. عدد الأسلحة
      rowToInsert[8] = sub.carsCount || '0';                                       // 9. عدد السيارات
      rowToInsert[9] = sub.hashtagsCount || '0';                                   // 10. عدد الهاشتاجات
      rowToInsert[10] = sub.linkedServices || sub.linkedAccounts || '';            // 11. الربط
      rowToInsert[11] = sub.salePrice || sub.price || '0';                         // 12. السعر
      rowToInsert[12] = sub.sellerPhone || sub.phone || '';                        // 13. رقم الهاتف
      rowToInsert[13] = sub.transferPhone || '';                                   // 14. رقم الهاتف المحول منه 5 دينار
      rowToInsert[14] = videoFinalUrl;                                             // 15. فيديو للحساب
      rowToInsert[15] = '5';                                                       // 16. تقييم للموقع بكل صدق
      if (pColsSubmit.dispCol >= 19) {
        rowToInsert[16] = '5';                                                     // 17. تقييم للموقع (متكررة)
        rowToInsert[17] = saleFlag;                                                // 18. متاح نعم أو لا
        rowToInsert[18] = displayFlag;                                             // 19. عرض الحساب في الموقع
      } else {
        rowToInsert[16] = saleFlag;                                                // 17. متاح نعم أو لا
        rowToInsert[17] = displayFlag;                                             // 18. عرض الحساب في الموقع
      }
      if (pColsSubmit.maxedWeapons >= 0) rowToInsert[pColsSubmit.maxedWeapons] = sub.maxedWeapons || '';

      accSheet.appendRow(rowToInsert);

      return createJsonResponse({ 
        status: 'success', 
        message: 'تم حفظ حساب ببجي في Google Sheets بنجاح', 
        id: newId,
        videoUrl: videoFinalUrl
      });
    }

    // 2. تغيير حالة عرض الحساب في الموقع (نعم / لا) بمرونة عبر العمود المخصص
    if (action === 'set_pubg_display' || action === 'toggle_pubg_display' || action === 'approve_pubg_submission' || action === 'reject_pubg_submission') {
      var sheetA = findSheet(ss, ['حسابات ببجي', 'حسابات ببجى', 'حسابات PUBG', 'PUBG', 'pubg']) || ss.getSheetByName('حسابات ببجي');
      if (!sheetA) return createJsonResponse({ status: 'error', message: 'ورقة حسابات ببجي غير موجودة' });

      var colsD = getPubgColumnIndices(sheetA);
      var aRowsD = sheetA.getDataRange().getValues();
      var targetRowD = findPubgRowIndex(sheetA, payload, aRowsD, colsD);

      var rawDisplay = payload.display || (action === 'approve_pubg_submission' ? 'نعم' : (action === 'reject_pubg_submission' ? 'لا' : 'نعم'));
      var newDisplay = (rawDisplay === 'نعم' || rawDisplay === true || rawDisplay === 'yes') ? 'نعم' : 'لا';

      if (targetRowD > 1) {
        sheetA.getRange(targetRowD, colsD.dispCol).setValue(newDisplay);
        return createJsonResponse({ 
          status: 'success', 
          message: 'تم تحديث حالة عرض الحساب بالصف ' + targetRowD + ' بالعمود ' + colsD.dispCol + ' إلى: ' + newDisplay,
          row: targetRowD,
          display: newDisplay
        });
      }
      return createJsonResponse({ status: 'error', message: 'لم يتم العثور على الحساب لتعديل حالة العرض' });
    }

    // 2.5. تغيير حالة توفر الحساب للبيع (نعم = متاح للبيع / لا = تم بيع الحساب)
    if (action === 'set_pubg_sold' || action === 'toggle_pubg_sold' || action === 'set_pubg_available') {
      var sheetASold = findSheet(ss, ['حسابات ببجي', 'حسابات ببجى', 'حسابات PUBG', 'PUBG', 'pubg']) || ss.getSheetByName('حسابات ببجي');
      if (!sheetASold) return createJsonResponse({ status: 'error', message: 'ورقة حسابات ببجي غير موجودة' });

      var colsS = getPubgColumnIndices(sheetASold);
      var aRowsSold = sheetASold.getDataRange().getValues();
      var targetRowS = findPubgRowIndex(sheetASold, payload, aRowsSold, colsS);

      var isSold = (payload.isSold === true || payload.sold === true || payload.saleStatus === 'تم البيع' || payload.available === false || payload.isAvailable === false);
      var saleFlagVal = isSold ? 'لا' : 'نعم'; // نعم = متاح للبيع / لا = تم بيع الحساب

      if (targetRowS > 1) {
        sheetASold.getRange(targetRowS, colsS.availCol).setValue(saleFlagVal);
        return createJsonResponse({ 
          status: 'success', 
          message: 'تم تحديث توفر الحساب بالصف ' + targetRowS + ' بالعمود ' + colsS.availCol + ' إلى: ' + saleFlagVal + ' (' + (isSold ? 'تم البيع' : 'متاح للبيع') + ')',
          row: targetRowS,
          isSold: isSold,
          available: !isSold
        });
      }
      return createJsonResponse({ status: 'error', message: 'لم يتم العثور على الحساب لتعديل حالة البيع' });
    }

    // 3. حذف حساب ببجي نهائياً من Google Sheets
    if (action === 'delete_pubg_account') {
      var sheetDelA = findSheet(ss, ['حسابات ببجي', 'حسابات ببجى', 'حسابات PUBG', 'PUBG', 'pubg']) || ss.getSheetByName('حسابات ببجي');
      if (sheetDelA) {
        var colsDel = getPubgColumnIndices(sheetDelA);
        var delRowsA = sheetDelA.getDataRange().getValues();
        var targetDelRow = findPubgRowIndex(sheetDelA, payload, delRowsA, colsDel);
        if (targetDelRow > 1) {
          sheetDelA.deleteRow(targetDelRow);
          return createJsonResponse({ status: 'success', message: 'تم حذف الحساب بنجاح نهائياً من Google Sheets بالصف ' + targetDelRow });
        }
      }
      return createJsonResponse({ status: 'success', message: 'تم تنفيذ أمر الحذف' });
    }

    // 3.5. تعديل حساب ببجي
    if (action === 'update_pubg_account') {
      var upAcc = payload.data || payload;
      var sheetAUp = findSheet(ss, ['حسابات ببجي', 'حسابات ببجى', 'حسابات PUBG', 'PUBG', 'pubg']) || ss.getSheetByName('حسابات ببجي');
      if (!sheetAUp) return createJsonResponse({ status: 'error', message: 'ورقة حسابات ببجي غير موجودة' });

      var colsUp = getPubgColumnIndices(sheetAUp);
      var aDataUp = sheetAUp.getDataRange().getValues();
      var aFoundRow = findPubgRowIndex(sheetAUp, payload, aDataUp, colsUp);

      var videoFinal = upAcc.videoUrl !== undefined ? upAcc.videoUrl : (aFoundRow > 0 ? aDataUp[aFoundRow - 1][14] : '');

      var qAvailVal = 'نعم';
      if (upAcc.isAvailable !== undefined) {
        qAvailVal = (upAcc.isAvailable === true || upAcc.isAvailable === 'نعم') ? 'نعم' : 'لا';
      } else if (upAcc.isSold !== undefined) {
        qAvailVal = (upAcc.isSold === true || upAcc.isSold === 'نعم') ? 'لا' : 'نعم';
      } else if (upAcc.saleStatus !== undefined) {
        qAvailVal = (upAcc.saleStatus === 'تم البيع') ? 'لا' : 'نعم';
      } else if (aFoundRow > 0) {
        qAvailVal = aDataUp[aFoundRow - 1][colsUp.availIdx] || 'نعم';
      }

      var rDispVal = 'نعم';
      if (upAcc.displayOnSite !== undefined) {
        rDispVal = (upAcc.displayOnSite === 'نعم' || upAcc.displayOnSite === true) ? 'نعم' : 'لا';
      } else if (upAcc.approved !== undefined) {
        rDispVal = upAcc.approved ? 'نعم' : 'لا';
      } else if (aFoundRow > 0) {
        rDispVal = aDataUp[aFoundRow - 1][colsUp.dispIdx] || 'لا';
      }

      if (aFoundRow > 1) {
        var existingRow = aDataUp[aFoundRow - 1].slice();
        while (existingRow.length < Math.max(sheetAUp.getLastColumn(), colsUp.dispCol)) {
          existingRow.push('');
        }

        if (upAcc.ownerName !== undefined) existingRow[colsUp.ownerName] = upAcc.ownerName;
        if (upAcc.accountName !== undefined || upAcc.title !== undefined) existingRow[colsUp.accountName] = upAcc.accountName || upAcc.title;
        if (upAcc.accountLevel !== undefined || upAcc.level !== undefined) existingRow[colsUp.level] = upAcc.accountLevel || upAcc.level;
        if (upAcc.mythicsCount !== undefined) existingRow[colsUp.mythics] = upAcc.mythicsCount;
        if (upAcc.apartmentLevel !== undefined || upAcc.powerLevel !== undefined) existingRow[colsUp.powerLevel] = upAcc.apartmentLevel || upAcc.powerLevel;
        if (upAcc.goldCount !== undefined || upAcc.goldenMythicsCount !== undefined) existingRow[colsUp.goldMythics] = upAcc.goldCount || upAcc.goldenMythicsCount;
        if (upAcc.upgradableWeaponsCount !== undefined || upAcc.upgradableWeapons !== undefined) existingRow[colsUp.weapons] = upAcc.upgradableWeaponsCount || upAcc.upgradableWeapons;
        if (colsUp.maxedWeapons >= 0 && upAcc.maxedWeapons !== undefined) existingRow[colsUp.maxedWeapons] = upAcc.maxedWeapons;
        if (upAcc.carsCount !== undefined) existingRow[colsUp.cars] = upAcc.carsCount;
        if (upAcc.hashtagsCount !== undefined) existingRow[colsUp.hashtags] = upAcc.hashtagsCount;
        if (upAcc.linkedServices !== undefined || upAcc.linkedAccounts !== undefined) existingRow[colsUp.linked] = upAcc.linkedServices || upAcc.linkedAccounts;
        if (upAcc.salePrice !== undefined || upAcc.price !== undefined) existingRow[colsUp.price] = upAcc.salePrice || upAcc.price;
        if (upAcc.sellerPhone !== undefined || upAcc.phone !== undefined) existingRow[colsUp.phone] = upAcc.sellerPhone || upAcc.phone;
        if (upAcc.transferPhone !== undefined) existingRow[colsUp.transferPhone] = upAcc.transferPhone;
        if (videoFinal) existingRow[colsUp.video] = videoFinal;
        existingRow[colsUp.availIdx] = qAvailVal;
        existingRow[colsUp.dispIdx] = rDispVal;

        sheetAUp.getRange(aFoundRow, 1, 1, existingRow.length).setValues([existingRow]);
        return createJsonResponse({ status: 'success', message: 'تم تحديث بيانات حساب PUBG بنجاح بالصف ' + aFoundRow });
      } else {
        var newAppendRow = [];
        newAppendRow[0] = upAcc.id || 'acc-' + new Date().getTime();
        newAppendRow[1] = upAcc.ownerName || '';
        newAppendRow[2] = upAcc.accountName || upAcc.title || '';
        newAppendRow[3] = upAcc.accountLevel || upAcc.level || '';
        newAppendRow[4] = upAcc.mythicsCount || '0';
        newAppendRow[5] = upAcc.apartmentLevel || upAcc.powerLevel || '';
        newAppendRow[6] = upAcc.goldCount || upAcc.goldenMythicsCount || '';
        newAppendRow[7] = upAcc.upgradableWeaponsCount || upAcc.upgradableWeapons || '';
        newAppendRow[8] = upAcc.carsCount || '0';
        newAppendRow[9] = upAcc.hashtagsCount || '0';
        newAppendRow[10] = upAcc.linkedServices || upAcc.linkedAccounts || '';
        newAppendRow[11] = upAcc.salePrice || upAcc.price || '0';
        newAppendRow[12] = upAcc.sellerPhone || upAcc.phone || '';
        newAppendRow[13] = upAcc.transferPhone || '';
        newAppendRow[14] = videoFinal;
        newAppendRow[15] = '5';
        if (colsUp.dispCol >= 19) {
          newAppendRow[16] = '5';
          newAppendRow[17] = qAvailVal;
          newAppendRow[18] = rDispVal;
        } else {
          newAppendRow[16] = qAvailVal;
          newAppendRow[17] = rDispVal;
        }
        if (colsUp.maxedWeapons >= 0) newAppendRow[colsUp.maxedWeapons] = upAcc.maxedWeapons || '';

        sheetAUp.appendRow(newAppendRow);
        return createJsonResponse({ status: 'success', message: 'تم حفظ حساب PUBG بنجاح' });
      }
    }

    // 4. إضافة منتج جديد
    if (action === 'add_product') {
      var p = payload.data || payload;
      var pSheet = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
      if (!pSheet) return createJsonResponse({ status: 'error', message: 'ورقة المنتجات غير موجودة' });
      var prodId = p.id || 'prod-' + new Date().getTime();
      var prodImage = p.image || '';

      if (p.imageBase64 && p.imageBase64.length > 20) {
        try {
          var imgMime = (p.imageBase64.indexOf('image/webp') > -1) ? 'image/webp' : 'image/jpeg';
          var imgExt = imgMime === 'image/webp' ? '.webp' : '.jpg';
          var imgRes = saveFileToGoogleDrive(p.imageBase64, 'prod_' + prodId + imgExt, imgMime);
          if (imgRes && imgRes.previewUrl) {
            prodImage = imgRes.previewUrl;
          }
        } catch (iErr) {
          Logger.log('Image upload err: ' + iErr);
        }
      }

      var colMap = ensureProductExtraColumns(pSheet);
      var lastCol = Math.max(pSheet.getLastColumn(), 12);
      var newRow = [];
      for (var rk = 0; rk < lastCol; rk++) newRow.push('');

      newRow[colMap.id] = prodId;
      newRow[colMap.name] = p.name || '';
      newRow[colMap.category] = p.category || 'الكل';
      newRow[colMap.price] = Number(p.price) || 0;
      newRow[colMap.oldPrice] = (p.oldPrice !== undefined && p.oldPrice !== '') ? Number(p.oldPrice) : '';
      newRow[colMap.image] = prodImage;
      if (colMap.tag !== -1) newRow[colMap.tag] = p.tag || '';
      newRow[colMap.description] = p.description || '';
      newRow[colMap.inStock] = p.inStock !== false ? 'نعم' : 'لا';
      newRow[colMap.featured] = p.featured ? 'نعم' : 'لا';
      if (colMap.visible !== -1) newRow[colMap.visible] = p.isVisible !== false ? 'نعم' : 'لا';
      if (colMap.sales !== -1) newRow[colMap.sales] = Number(p.salesCount) || 0;

      pSheet.appendRow(newRow);
      try { syncCategoriesWithProducts(ss); } catch (syncErr) {}

      return finishPost({ status: 'success', message: 'تمت إضافة المنتج بنجاح', id: prodId, image: prodImage });
    }

    // 5. تعديل منتج
    if (action === 'update_product') {
      var upProd = payload.data || payload;
      var upProdId = String(payload.id || upProd.id || '').trim();
      var sheetP = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
      if (!sheetP) return createJsonResponse({ status: 'error', message: 'ورقة المنتجات غير موجودة' });
      var pData = sheetP.getDataRange().getValues();
      var pFound = -1;

      for (var pi = 1; pi < pData.length; pi++) {
        if (String(pData[pi][0]).trim() === upProdId || String(pData[pi][1]).trim() === upProdId) {
          pFound = pi + 1;
          break;
        }
      }

      if (pFound > 0) {
        var colMap = ensureProductExtraColumns(sheetP);
        var existingRow = sheetP.getRange(pFound, 1, 1, Math.max(sheetP.getLastColumn(), 12)).getValues()[0];
        var rowImage = upProd.image || existingRow[colMap.image] || '';

        if (upProd.imageBase64 && upProd.imageBase64.length > 20) {
          try {
            var upMime = (upProd.imageBase64.indexOf('image/webp') > -1) ? 'image/webp' : 'image/jpeg';
            var upExt = upMime === 'image/webp' ? '.webp' : '.jpg';
            var newImg = saveFileToGoogleDrive(upProd.imageBase64, 'prod_' + upProdId + upExt, upMime);
            if (newImg && newImg.previewUrl) rowImage = newImg.previewUrl;
          } catch(e){}
        }

        var newPRow = existingRow.slice();
        while (newPRow.length < Math.max(sheetP.getLastColumn(), 12)) {
          newPRow.push('');
        }

        newPRow[colMap.id] = upProdId;
        if (upProd.name !== undefined) newPRow[colMap.name] = upProd.name;
        if (upProd.category !== undefined) newPRow[colMap.category] = upProd.category;
        if (upProd.price !== undefined) newPRow[colMap.price] = Number(upProd.price);
        if (upProd.oldPrice !== undefined) newPRow[colMap.oldPrice] = upProd.oldPrice ? Number(upProd.oldPrice) : '';
        newPRow[colMap.image] = rowImage;
        if (colMap.tag !== -1 && upProd.tag !== undefined) newPRow[colMap.tag] = upProd.tag;
        if (upProd.description !== undefined) newPRow[colMap.description] = upProd.description;
        if (upProd.inStock !== undefined) newPRow[colMap.inStock] = upProd.inStock ? 'نعم' : 'لا';
        if (upProd.featured !== undefined) newPRow[colMap.featured] = upProd.featured ? 'نعم' : 'لا';
        if (colMap.visible !== -1 && upProd.isVisible !== undefined) newPRow[colMap.visible] = upProd.isVisible ? 'نعم' : 'لا';
        if (colMap.sales !== -1 && upProd.salesCount !== undefined) newPRow[colMap.sales] = Number(upProd.salesCount) || 0;

        sheetP.getRange(pFound, 1, 1, newPRow.length).setValues([newPRow]);
        try { syncCategoriesWithProducts(ss); } catch (syncErr) {}
        return finishPost({ status: 'success', message: 'تم تحديث بيانات المنتج بنجاح' });
      }
      return createJsonResponse({ status: 'error', message: 'المنتج غير موجود' });
    }

    // 5.5 تغيير توفر المنتج في المخزون (نعم / لا) — الخلية I1 كما هي 100%
    if (action === 'set_product_stock' || action === 'toggle_product_stock') {
      var sProdId = String(payload.id || '').trim();
      var inStockVal = (payload.inStock !== false && payload.inStock !== 'لا' && payload.inStock !== 0) ? 'نعم' : 'لا';
      var sheetStkP = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
      if (sheetStkP) {
        var pDataStk = sheetStkP.getDataRange().getValues();
        var colMapStk = getProductColumnMap(sheetStkP);
        var foundStkRow = -1;
        for (var psi = 1; psi < pDataStk.length; psi++) {
          if (String(pDataStk[psi][colMapStk.id]).trim() === sProdId || (sProdId && String(pDataStk[psi][colMapStk.name]).trim() === sProdId)) {
            foundStkRow = psi + 1;
            break;
          }
        }
        if (foundStkRow > 0) {
          var targetCol = (colMapStk.inStock !== undefined && colMapStk.inStock >= 0) ? (colMapStk.inStock + 1) : 9;
          sheetStkP.getRange(foundStkRow, targetCol).setValue(inStockVal); // الخلية I1 (العمود 9)
          return finishPost({ status: 'success', message: 'تم تحديث توفر المنتج بالمخزون بالخلية I1 إلى: ' + inStockVal });
        }
      }
      return createJsonResponse({ status: 'error', message: 'المنتج غير موجود' });
    }

    // 5.6 تغيير إظهار/إخفاء المنتج عن الزوار (عمود مستقل دون المساس بالمخزون I1)
    if (action === 'set_product_visibility' || action === 'toggle_product_visibility') {
      var vProdId = String(payload.id || '').trim();
      var isVisVal = (payload.isVisible !== false && payload.isVisible !== 'لا' && payload.isVisible !== 0) ? 'نعم' : 'لا';
      var sheetVisP = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
      if (sheetVisP) {
        var colMapVis = ensureProductExtraColumns(sheetVisP);
        var pDataVis = sheetVisP.getDataRange().getValues();
        var foundVisRow = -1;
        for (var pvi = 1; pvi < pDataVis.length; pvi++) {
          if (String(pDataVis[pvi][colMapVis.id]).trim() === vProdId || (vProdId && String(pDataVis[pvi][colMapVis.name]).trim() === vProdId)) {
            foundVisRow = pvi + 1;
            break;
          }
        }
        if (foundVisRow > 0 && colMapVis.visible >= 0) {
          sheetVisP.getRange(foundVisRow, colMapVis.visible + 1).setValue(isVisVal);
          return finishPost({ status: 'success', message: 'تم تحديث حالة ظهور المنتج للزوار إلى: ' + isVisVal });
        }
      }
      return createJsonResponse({ status: 'error', message: 'المنتج غير موجود' });
    }

    // 6. حذف منتج نهائياً من Google Sheets
    if (action === 'delete_product') {
      var delPId = String(payload.id || '').trim();
      var sheetDelP = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
      if (sheetDelP) {
        var pRowsDel = sheetDelP.getDataRange().getValues();
        for (var pdi = 1; pdi < pRowsDel.length; pdi++) {
          var pid = String(pRowsDel[pdi][0] || '').trim();
          var pname = String(pRowsDel[pdi][1] || '').trim();
          if (pid === delPId || (delPId && pname === delPId)) {
            sheetDelP.deleteRow(pdi + 1);
            try { syncCategoriesWithProducts(ss); } catch (syncErr) {}
            return createJsonResponse({ status: 'success', message: 'تم حذف المنتج نهائياً من Google Sheets' });
          }
        }
      }
      return createJsonResponse({ status: 'success', message: 'تم تنفيذ حذف المنتج' });
    }

    // 7. إضافة باقة شدات UC
    if (action === 'add_uc_package') {
      var uc = payload.data || payload;
      var ucSheet = findSheet(ss, ['باقات الشدات', 'باقة شدات', 'شدات ببجي', 'باقة شدات والمنتجات', 'UC Packages', 'UC']) || ss.getSheetByName('باقات الشدات');
      var ucId = uc.id || 'uc-' + new Date().getTime();
      ucSheet.appendRow([
        ucId,                                            // A1 (1): المعرف
        Number(uc.ucAmount) || 0,                        // B1 (2): كمية الشدات
        Number(uc.bonusUc) || 0,                         // C1 (3): شدات إضافية
        Number(uc.price) || 0,                           // D1 (4): السعر
        uc.discountPrice ? Number(uc.discountPrice) : '',// E1 (5): السعر بعد الخصم
        uc.tag || '',                                    // F1 (6): الشارة
        uc.isPopular ? 'نعم' : 'لا',                     // G1 (7): الأكثر طلباً
        uc.isAvailable !== false ? 'نعم' : 'لا'          // H1 (8): متوفر للشحن؟ (العمود H1)
      ]);
      return createJsonResponse({ status: 'success', message: 'تمت إضافة باقة الشدات بنجاح', id: ucId });
    }

    // 8. تعديل باقة شدات UC
    if (action === 'update_uc_package') {
      var upUcId = String(payload.id || '').trim();
      var upUc = payload.data || payload;
      var sheetUc = findSheet(ss, ['باقات الشدات', 'باقة شدات', 'شدات ببجي', 'باقة شدات والمنتجات', 'UC Packages', 'UC']) || ss.getSheetByName('باقات الشدات');
      var ucRows = sheetUc.getDataRange().getValues();
      for (var uci = 1; uci < ucRows.length; uci++) {
        if (String(ucRows[uci][0]).trim() === upUcId) {
          var updatedUcRow = [
            upUcId,
            upUc.ucAmount !== undefined ? Number(upUc.ucAmount) : ucRows[uci][1],
            upUc.bonusUc !== undefined ? Number(upUc.bonusUc) : ucRows[uci][2],
            upUc.price !== undefined ? Number(upUc.price) : ucRows[uci][3],
            upUc.discountPrice !== undefined ? Number(upUc.discountPrice) : (ucRows[uci][4] || ''),
            upUc.tag !== undefined ? upUc.tag : (ucRows[uci][5] || ''),
            upUc.isPopular !== undefined ? (upUc.isPopular ? 'نعم' : 'لا') : (ucRows[uci][6] || 'لا'),
            upUc.isAvailable !== undefined ? (upUc.isAvailable ? 'نعم' : 'لا') : (ucRows[uci][7] || 'نعم')
          ];
          sheetUc.getRange(uci + 1, 1, 1, updatedUcRow.length).setValues([updatedUcRow]);
          return createJsonResponse({ status: 'success', message: 'تم تحديث باقة الشدات بنجاح' });
        }
      }
      return createJsonResponse({ status: 'error', message: 'باقة الشدات غير موجودة' });
    }

    // 8.5 تغيير توفر باقة الشدات للشحن (نعم / لا) بالعمود H1 (العمود 8)
    if (action === 'set_uc_package_stock' || action === 'toggle_uc_package_stock') {
      var sUcId = String(payload.id || '').trim();
      var isAvailUcVal = (payload.isAvailable !== false && payload.isAvailable !== 'لا' && payload.isAvailable !== 0 && payload.isAvailable !== 'غير متوفر') ? 'نعم' : 'لا';
      var sheetUcStk = findSheet(ss, ['باقات الشدات', 'باقة شدات', 'شدات ببجي', 'باقة شدات والمنتجات', 'UC Packages', 'UC']) || ss.getSheetByName('باقات الشدات');
      if (sheetUcStk) {
        var ucStkData = sheetUcStk.getDataRange().getValues();
        var foundUcRow = -1;
        for (var usi = 1; usi < ucStkData.length; usi++) {
          if (String(ucStkData[usi][0]).trim() === sUcId || (sUcId && String(ucStkData[usi][1]).trim() === sUcId)) {
            foundUcRow = usi + 1;
            break;
          }
        }
        if (foundUcRow > 0) {
          sheetUcStk.getRange(foundUcRow, 8).setValue(isAvailUcVal); // الخلية H1 (العمود 8)
          return createJsonResponse({ status: 'success', message: 'تم تحديث توفر باقة الشدات بالعمود H1 إلى: ' + isAvailUcVal });
        }
      }
      return createJsonResponse({ status: 'error', message: 'باقة الشدات غير موجودة' });
    }

    // 9. حذف باقة شدات UC نهائياً من Google Sheets
    if (action === 'delete_uc_package') {
      var delUcId = String(payload.id || '').trim();
      var sheetDelUc = findSheet(ss, ['باقات الشدات', 'باقة شدات والمنتجات', 'باقة شدات', 'شدات ببجي', 'UC Packages', 'UC']) || ss.getSheetByName('باقات الشدات');
      if (sheetDelUc) {
        var rowsDelUc = sheetDelUc.getDataRange().getValues();
        for (var duci = 1; duci < rowsDelUc.length; duci++) {
          var rUcId = String(rowsDelUc[duci][0] || '').trim();
          var rUcAmount = String(rowsDelUc[duci][1] || '').trim();
          if (rUcId === delUcId || (delUcId && rUcAmount === delUcId)) {
            sheetDelUc.deleteRow(duci + 1);
            return createJsonResponse({ status: 'success', message: 'تم حذف باقة الشدات نهائياً من Google Sheets' });
          }
        }
      }
      return createJsonResponse({ status: 'success', message: 'تم حذف باقة الشدات' });
    }

    // 10. حفظ صفحات التواصل وإعدادات المتجر (مع الحفاظ على الإعدادات الأخرى مثل الصفحة الرئيسية)
    if (action === 'save_settings' || action === 'save_social_links') {
      var setObj = payload.data || payload;

      // تحديث ورقة "صفحات التواصل"
      var socSheet = findSheet(ss, ['صفحات التواصل', 'روابط التواصل', 'التواصل', 'Social Links', 'Social']) || ss.getSheetByName('صفحات التواصل');
      if (socSheet) {
        socSheet.clearContents();
        var socHeader = ['المعرف', 'اسم المنصة', 'الرابط المباشر (URL)', 'اسم المعرف/الحساب (@Handle)', 'ملاحظات / رقم'];
        var socRows = [
          ['soc-tiktok', 'TikTok', setObj.tiktokUrl || 'https://www.tiktok.com/@rtg_gear_x', setObj.tiktokHandle || '@rtg_gear_x', 'حساب تيك توك الرسمي'],
          ['soc-facebook', 'Facebook', setObj.facebookUrl || 'https://www.facebook.com/share/18H2vFuhd9/', setObj.facebookHandle || 'RTG Gear X', 'صفحة فيسبوك الرسمية'],
          ['soc-instagram', 'Instagram', setObj.instagramUrl || 'https://www.instagram.com/rtg_gear_x', setObj.instagramHandle || '@rtg_gear_x', 'حساب انستقرام الرسمي'],
          ['soc-whatsapp', 'WhatsApp', 'https://wa.me/' + (setObj.whatsappNumber || '218934590635'), setObj.phoneDisplay || '+218 93 459 0635', setObj.whatsappNumber || '218934590635'],
          ['soc-phone', 'Phone (هاتف الدعم)', 'tel:' + (setObj.supportPhoneAlt || '0934590635'), setObj.supportPhoneAlt || '0934590635', 'رقم الاتصال المباشر'],
          ['soc-transfer', 'Transfer Phone (رقم تحويل 5 دينار)', 'tel:' + (setObj.transferFeePhone || '0943981577'), setObj.transferFeePhone || '0943981577', 'رقم استلام رسوم العرض']
        ];
        socSheet.getRange(1, 1, socRows.length + 1, socHeader.length).setValues([socHeader].concat(socRows));
        socSheet.getRange(1, 1, 1, socHeader.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
      }

      // تحديث ورقة "إعدادات المتجر" بطريقة تحفظ المفاتيح الإضافية دون مسحها
      var setSheet = findSheet(ss, ['Store Setting', 'Store Settings', 'إعدادات المتجر', 'اعدادات المتجر', 'Settings']) || ss.getSheetByName('إعدادات المتجر');
      if (setSheet) {
        var updatesMap = {
          whatsappNumber: setObj.whatsappNumber || '218934590635',
          phoneDisplay: setObj.phoneDisplay || '+218 93 459 0635',
          supportPhoneAlt: setObj.supportPhoneAlt || '0934590635',
          transferFeePhone: setObj.transferFeePhone || '0943981577',
          googleFormUrl: setObj.googleFormUrl || 'https://forms.gle/LCS6CgXUWciHH21k8',
          tiktokUrl: setObj.tiktokUrl || 'https://www.tiktok.com/@rtg_gear_x',
          tiktokHandle: setObj.tiktokHandle || '@rtg_gear_x',
          facebookUrl: setObj.facebookUrl || 'https://www.facebook.com/share/18H2vFuhd9/',
          facebookHandle: setObj.facebookHandle || 'RTG Gear X',
          instagramUrl: setObj.instagramUrl || 'https://www.instagram.com/rtg_gear_x',
          instagramHandle: setObj.instagramHandle || '@rtg_gear_x',
          aboutText: setObj.aboutText || 'متجرك الأول في ليبيا لمعدات الألعاب وشحن الشدات وشراء حسابات ببجي الموثقة.'
        };
        if (setObj.homepage && typeof setObj.homepage === 'object') {
          updatesMap.homepageConfig = JSON.stringify(setObj.homepage);
        } else if (typeof setObj.homepageConfig === 'string' && setObj.homepageConfig.trim()) {
          updatesMap.homepageConfig = setObj.homepageConfig.trim();
        }
        upsertStoreSettingsKeys(setSheet, updatesMap);
      }

      return finishPost({ status: 'success', message: 'تم حفظ وتحديث روابط التواصل وإعدادات المتجر في Google Sheets بنجاح' });
    }

    // 10.5 حفظ إعدادات وإدارة الصفحة الرئيسية (Homepage CMS)
    if (action === 'save_homepage_settings') {
      var hpObj = payload.data || payload.homepage || payload;
      var setSheetHp = findSheet(ss, ['Store Setting', 'Store Settings', 'إعدادات المتجر', 'اعدادات المتجر', 'Settings']) || ss.getSheetByName('إعدادات المتجر');
      if (!setSheetHp) {
        setSheetHp = ss.insertSheet('إعدادات المتجر');
        setSheetHp.appendRow(['اسم الإعداد', 'القيمة']);
      }
      var hpJson = typeof hpObj === 'string' ? hpObj : JSON.stringify(hpObj);
      upsertStoreSettingsKeys(setSheetHp, { homepageConfig: hpJson });
      return finishPost({ status: 'success', message: 'تم حفظ إعدادات الصفحة الرئيسية في Google Sheets بنجاح!' });
    }

    // 11. إضافة طلب شراء (مع منع التكرار وزيادة عداد المبيعات)
    if (action === 'submit_order') {
      var order = payload.data || payload;
      var ordSheet = findSheet(ss, ['الطلبات الواردة', 'طلبات الواردة', 'الطلبات العامة', 'الطلبات', 'طلبات الشراء', 'Orders']) || ss.getSheetByName('الطلبات الواردة');
      if (ordSheet) {
        var newOrdId = String(order.id || ('ORD-' + new Date().getTime())).trim();
        var existingOrdRows = ordSheet.getDataRange().getValues();
        for (var eoi = 1; eoi < existingOrdRows.length; eoi++) {
          if (String(existingOrdRows[eoi][0] || '').trim() === newOrdId) {
            return finishPost({ status: 'success', duplicate: true, message: 'الطلب مسجل مسبقاً في Google Sheets', id: newOrdId });
          }
        }

        var ordDetailsStr = '';
        if (Array.isArray(order.items) && order.items.length > 0) {
          ordDetailsStr = JSON.stringify(order.items);
        } else if (order.packageName || order.pubgId) {
          ordDetailsStr = JSON.stringify({
            packageName: order.packageName || '',
            pubgId: order.pubgId || '',
            deliveryFee: order.deliveryFee || '',
            notes: order.notes || ''
          });
        }

        ordSheet.appendRow([
          newOrdId,
          order.date || new Date().toLocaleString('ar-LY'),
          order.type || 'gear',
          order.customerName || '',
          order.phone || '',
          order.city || '',
          order.region || '',
          order.paymentMethod || 'نقدي',
          Number(order.total) || 0,
          order.status || 'قيد الانتظار',
          ordDetailsStr
        ]);

        // تحديث عداد المبيعات للمنتجات في ورقة المنتجات إن وجد
        if (Array.isArray(order.items) && order.items.length > 0) {
          try {
            incrementProductsSalesCount(ss, order.items);
          } catch (salesErr) {}
        }

        return finishPost({ status: 'success', message: 'تم تسجيل الطلب في Google Sheets', id: newOrdId });
      }
      return createJsonResponse({ status: 'error', message: 'ورقة الطلبات غير موجودة' });
    }

    // 11.5 تحديث حالة طلب من لوحة الأدمن
    if (action === 'update_order_status') {
      var targetOrdId = String(payload.id || (payload.data && payload.data.id) || '').trim();
      var nextOrdStatus = String(payload.status || (payload.data && payload.data.status) || 'pending').trim();
      if (!targetOrdId) {
        return createJsonResponse({ status: 'error', message: 'رقم الطلب مطلوب للتحديث' });
      }
      var statusLabel = orderStatusToArabic(nextOrdStatus);
      var ordSheets = findAllMatchingSheets(ss, ['الطلبات الواردة', 'طلبات الواردة', 'الطلبات العامة', 'الطلبات', 'طلبات الشراء', 'Orders']);
      var updatedAnyOrd = false;
      for (var osi = 0; osi < ordSheets.length; osi++) {
        var oSh = ordSheets[osi];
        var oRows = oSh.getDataRange().getValues();
        if (oRows.length <= 1) continue;
        var oHeaders = oRows[0];
        var statusColIdx = 9; // العمود 10 افتراضياً
        for (var oh = 0; oh < oHeaders.length; oh++) {
          var hTxt = String(oHeaders[oh] || '').trim().toLowerCase();
          if (hTxt.indexOf('حالة') > -1 || hTxt.indexOf('status') > -1) {
            statusColIdx = oh;
            break;
          }
        }
        for (var ori = 1; ori < oRows.length; ori++) {
          if (String(oRows[ori][0] || '').trim() === targetOrdId) {
            oSh.getRange(ori + 1, statusColIdx + 1).setValue(statusLabel);
            updatedAnyOrd = true;
          }
        }
      }
      return finishPost({
        status: 'success',
        message: updatedAnyOrd ? ('تم تحديث حالة الطلب ' + targetOrdId + ' إلى ' + statusLabel) : 'تم تحديث حالة الطلب محلياً',
        orders: getAllUnifiedOrders(ss)
      });
    }

    // 12. إضافة أو تعديل أو حذف أسعار التوصيل
    if (action === 'add_delivery_rate') {
      var dRate = payload.data || payload;
      var dSheet = findSheet(ss, ['أسعار التوصيل', 'اسعار التوصيل', 'التوصيل', 'Delivery', 'Delivery Rates']) || ss.getSheetByName('أسعار التوصيل');
      if (dSheet) {
        var dId = dRate.id || 'rate-' + new Date().getTime();
        dSheet.appendRow([
          dId,
          dRate.name || '',
          dRate.zoneName || dRate.zoneId || 'داخل طرابلس',
          dRate.price || '25',
          dRate.priceDisplay || ((dRate.price || '25') + ' د.ل'),
          dRate.estimatedTime || '24 - 48 ساعة',
          dRate.notes || ''
        ]);
        return createJsonResponse({ status: 'success', message: 'تمت إضافة تسعيرة التوصيل للمدينة بنجاح', id: dId });
      }
    }

    if (action === 'update_delivery_rate') {
      var upRate = payload.data || payload;
      var upRateId = String(payload.id || upRate.id || '').trim();
      var dSheetUp = findSheet(ss, ['أسعار التوصيل', 'اسعار التوصيل', 'التوصيل', 'Delivery', 'Delivery Rates']) || ss.getSheetByName('أسعار التوصيل');
      if (dSheetUp) {
        var dRows = dSheetUp.getDataRange().getValues();
        for (var dri = 1; dri < dRows.length; dri++) {
          var rId = String(dRows[dri][0] || '').trim();
          var rName = String(dRows[dri][1] || '').trim();
          if (rId === upRateId || (upRateId && rName === upRateId)) {
            var updatedRow = [
              upRateId || rId,
              upRate.name !== undefined ? upRate.name : dRows[dri][1],
              upRate.zoneName !== undefined ? upRate.zoneName : dRows[dri][2],
              upRate.price !== undefined ? upRate.price : dRows[dri][3],
              upRate.priceDisplay !== undefined ? upRate.priceDisplay : dRows[dri][4],
              upRate.estimatedTime !== undefined ? upRate.estimatedTime : dRows[dri][5],
              upRate.notes !== undefined ? upRate.notes : dRows[dri][6]
            ];
            dSheetUp.getRange(dri + 1, 1, 1, updatedRow.length).setValues([updatedRow]);
            return createJsonResponse({ status: 'success', message: 'تم تحديث سعر وبيانات التوصيل بنجاح' });
          }
        }
      }
      return createJsonResponse({ status: 'error', message: 'المدينة أو التسعيرة غير موجودة' });
    }

    if (action === 'delete_delivery_rate') {
      var delRateId = String(payload.id || '').trim();
      var dSheetDel = findSheet(ss, ['أسعار التوصيل', 'اسعار التوصيل', 'التوصيل', 'Delivery', 'Delivery Rates']) || ss.getSheetByName('أسعار التوصيل');
      if (dSheetDel) {
        var dRowsDel = dSheetDel.getDataRange().getValues();
        for (var drd = 1; drd < dRowsDel.length; drd++) {
          var rowRateId = String(dRowsDel[drd][0] || '').trim();
          var rowRateName = String(dRowsDel[drd][1] || '').trim();
          if (rowRateId === delRateId || (delRateId && rowRateName === delRateId)) {
            dSheetDel.deleteRow(drd + 1);
            return createJsonResponse({ status: 'success', message: 'تم حذف تسعيرة المدينة نهائياً من Google Sheets' });
          }
        }
      }
      return createJsonResponse({ status: 'success', message: 'تم تنفيذ الحذف بنجاح' });
    }

    if (action === 'save_delivery_rates' || action === 'sync_delivery_rates') {
      var ratesList = payload.data || payload.rates || [];
      var dSheetSave = findSheet(ss, ['أسعار التوصيل', 'اسعار التوصيل', 'التوصيل', 'Delivery', 'Delivery Rates']) || ss.getSheetByName('أسعار التوصيل');
      if (dSheetSave && Array.isArray(ratesList) && ratesList.length > 0) {
        dSheetSave.clearContents();
        var dHeader = ['المعرف (ID)', 'اسم المدينة / المنطقة', 'المنطقة الجغرافية (Zone)', 'سعر التوصيل (د.ل)', 'العرض النصي للسعر', 'الوقت المتوقع للتسليم', 'ملاحظات'];
        var dRowsToInsert = ratesList.map(function(item) {
          return [
            item.id || ('rate-' + new Date().getTime()),
            item.name || '',
            item.zoneName || item.zoneId || '',
            item.price || '',
            item.priceDisplay || (item.price ? (item.price + ' د.ل') : ''),
            item.estimatedTime || '24 - 48 ساعة',
            item.notes || ''
          ];
        });
        dSheetSave.getRange(1, 1, dRowsToInsert.length + 1, dHeader.length).setValues([dHeader].concat(dRowsToInsert));
        dSheetSave.getRange(1, 1, 1, dHeader.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
        return createJsonResponse({ status: 'success', message: 'تم حفظ ومزامنة كافة أسعار التوصيل في Google Sheets بنجاح!' });
      }
    }

    // 13. التحقق من بيانات تسجيل دخول الأدمن عبر ورقة "أمان الأدمن"
    if (action === 'verify_admin_login') {
      var loginData = payload.data || payload;
      var loginRes = verifyAdminSecurityRecord(
        ss,
        loginData.username || payload.username,
        loginData.password || payload.password
      );
      if (loginRes.status === 'success' && loginRes.verified) {
        var sessionToken = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
        CacheService.getScriptCache().put('rtg_admin_session_' + sessionToken, loginRes.username, 21600);
        loginRes.sessionToken = sessionToken;
      }
      return createJsonResponse(loginRes);
    }

    if (action === 'logout_admin_session') {
      var logoutToken = String(payload.sessionToken || '');
      if (logoutToken) CacheService.getScriptCache().remove('rtg_admin_session_' + logoutToken);
      return createJsonResponse({ status: 'success' });
    }

    // 13.5 حفظ وتحديث اسم المستخدم وكلمة المرور في ورقة "أمان الأدمن" بـ Google Sheets
    if (action === 'save_admin_credentials' || action === 'update_admin_credentials') {
      var adminUpdateRes = updateAdminSecurityRecord(ss, payload, hasValidSecretHeader);
      if (adminUpdateRes.status === 'success') {
        var updatedAdminSessionToken = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
        CacheService.getScriptCache().put('rtg_admin_session_' + updatedAdminSessionToken, adminUpdateRes.username, 21600);
        adminUpdateRes.sessionToken = updatedAdminSessionToken;
      }
      return finishPost(adminUpdateRes);
    }

    // 14. حفظ وتعديل تصنيفات وأقسام المنتجات في Google Sheets
    if (action === 'save_categories' || action === 'sync_categories') {
      var catList = payload.categories || payload.data || [];
      if (typeof catList === 'string') {
        try { catList = JSON.parse(catList); } catch(e) { catList = catList.split(',').map(function(s){return s.trim();}); }
      }

      var catSheet = findSheet(ss, ['تصنيفات المنتجات', 'التصنيفات', 'أقسام المنتجات', 'Categories', 'تصنيفات']) || ss.getSheetByName('تصنيفات المنتجات');
      if (!catSheet) {
        catSheet = ss.insertSheet('تصنيفات المنتجات');
      }

      catSheet.clearContents();
      var catHeader = ['المعرف (ID)', 'اسم التصنيف / القسم'];
      var catRowsToInsert = [];

      for (var ci = 0; ci < catList.length; ci++) {
        var cName = String(catList[ci] || '').trim();
        if (cName) {
          catRowsToInsert.push(['cat-' + (ci + 1), cName]);
        }
      }

      if (catRowsToInsert.length > 0) {
        catSheet.getRange(1, 1, catRowsToInsert.length + 1, catHeader.length).setValues([catHeader].concat(catRowsToInsert));
        catSheet.getRange(1, 1, 1, catHeader.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
      }

      // وأيضاً حفظها في ورقة إعدادات المتجر كنسخة احتياطية
      var setSheetC = findSheet(ss, ['Store Setting', 'Store Settings', 'إعدادات المتجر', 'اعدادات المتجر', 'Settings']);
      if (setSheetC) {
        upsertStoreSettingsKeys(setSheetC, { categories: JSON.stringify(catList) });
      }

      return createJsonResponse({ 
        status: 'success', 
        message: 'تم حفظ وتحديث تصنيفات المنتجات في Google Sheets بنجاح!',
        categories: catList
      });
    }

    // 15. إدارة ورقة "أقسام وتصنيفات المنتجات" الجديدة (مزامنة مع المنتجات / إضافة / تعديل / حذف آمن / حالة / ترتيب / دمج يدوي)
    if (action === 'init_categories') {
      var initSheet = ensureCategoriesSheet(ss);
      var syncInit = syncCategoriesWithProducts(ss);
      return createJsonResponse({
        status: 'success',
        message: 'تم التحقق من ورقة أقسام وتصنيفات المنتجات ومزامنة تصنيفات المنتجات وعددها بنجاح',
        categories: syncInit.categories,
        categoryItems: syncInit.categoryItems,
        similarGroups: syncInit.similarGroups,
        addedFromProducts: syncInit.addedFromProducts,
        sheetName: initSheet.getName()
      });
    }

    if (action === 'sync_categories_with_products') {
      return createJsonResponse(syncCategoriesWithProducts(ss));
    }

    if (action === 'merge_categories') {
      var mData = payload.data || payload;
      var srcId = String(mData.sourceId || payload.sourceId || '').trim();
      var tgtId = String(mData.targetId || payload.targetId || '').trim();
      return createJsonResponse(mergeCategoriesRecord(ss, srcId, tgtId));
    }

    if (action === 'add_category') {
      return createJsonResponse(addCategoryRecord(ss, payload.data || payload));
    }

    if (action === 'update_category') {
      var upCatData = payload.data || payload;
      var upCatId = String(payload.id || upCatData.id || '').trim();
      return createJsonResponse(updateCategoryRecord(ss, upCatId, upCatData));
    }

    if (action === 'delete_category') {
      var delCatId = String(payload.id || (payload.data && payload.data.id) || '').trim();
      return createJsonResponse(deleteCategoryRecord(ss, delCatId));
    }

    if (action === 'toggle_category_status') {
      var stCatData = payload.data || payload;
      var stCatId = String(payload.id || stCatData.id || '').trim();
      var stVal = stCatData.status || payload.status;
      return createJsonResponse(toggleCategoryStatusRecord(ss, stCatId, stVal));
    }

    if (action === 'reorder_categories') {
      var ordItems = payload.items || payload.data || [];
      return createJsonResponse(reorderCategoriesRecord(ss, ordItems));
    }

    return createJsonResponse({ status: 'error', message: 'Unknown action' });
  } catch (err) {
    return createJsonResponse({ status: 'error', message: err.toString() });
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (relErr) {}
    }
  }
}

// دالة حفظ الملفات في Google Drive وإنشاء روابط عامة
function saveFileToGoogleDrive(base64Data, fileName, mimeType) {
  var folderName = 'RTG_GEARX_UPLOADS';
  var folders = DriveApp.getFoldersByName(folderName);
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
  folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  var cleanBase64 = base64Data;
  if (cleanBase64.indexOf(',') > -1) {
    cleanBase64 = cleanBase64.split(',')[1];
  }

  var decoded = Utilities.base64Decode(cleanBase64);
  var blob = Utilities.newBlob(decoded, mimeType || 'application/octet-stream', fileName || ('file_' + new Date().getTime()));
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  var fileId = file.getId();
  var previewUrl = 'https://drive.google.com/file/d/' + fileId + '/preview';
  var downloadUrl = 'https://drive.google.com/uc?export=download&id=' + fileId;

  return {
    fileId: fileId,
    previewUrl: previewUrl,
    downloadUrl: downloadUrl
  };
}

// دالة تحديد وتعيين أعمدة ورقة المنتجات بذكاء وديناميكية لتفادي أي إزاحة في الأعمدة (مع الحفاظ التام على العمود I للمخزون)
function getProductColumnMap(pSheet) {
  var map = {
    id: 0,
    name: 1,
    category: 2,
    price: 3,
    oldPrice: 4,
    image: 5,
    tag: 6,
    description: 7,
    inStock: 8,
    featured: 9,
    visible: -1,
    sales: -1
  };

  if (!pSheet) return map;
  var lastCol = pSheet.getLastColumn();
  if (lastCol < 1) return map;

  var headers = pSheet.getRange(1, 1, 1, lastCol).getValues()[0];
  for (var c = 0; c < headers.length; c++) {
    var h = String(headers[c] || '').trim().toLowerCase();
    if (!h) continue;
    if (h.indexOf('معرف') > -1 || h.indexOf('id') > -1) map.id = c;
    else if (h.indexOf('اسم') > -1 || h.indexOf('name') > -1) map.name = c;
    else if (h.indexOf('تصنيف') > -1 || h.indexOf('فئة') > -1 || h.indexOf('category') > -1) map.category = c;
    else if (h.indexOf('قديم') > -1 || h.indexOf('old') > -1 || h.indexOf('مخفض') > -1) map.oldPrice = c;
    else if (h.indexOf('سعر') > -1 || h.indexOf('price') > -1) map.price = c;
    else if (h.indexOf('صورة') > -1 || h.indexOf('image') > -1) map.image = c;
    else if (h.indexOf('شارة') > -1 || h.indexOf('tag') > -1) map.tag = c;
    else if (h.indexOf('وصف') > -1 || h.indexOf('desc') > -1) map.description = c;
    else if (h.indexOf('متوفر') > -1 || h.indexOf('مخزن') > -1 || h.indexOf('مخزون') > -1 || h.indexOf('stock') > -1) map.inStock = c;
    else if (h.indexOf('مميز') > -1 || h.indexOf('featured') > -1) map.featured = c;
    else if (h.indexOf('ظاهر') > -1 || h.indexOf('إظهار') > -1 || h.indexOf('اخفاء') > -1 || h.indexOf('إخفاء') > -1 || h.indexOf('visible') > -1) map.visible = c;
    else if (h.indexOf('مبيعات') > -1 || h.indexOf('sales') > -1) map.sales = c;
  }
  return map;
}

// التأكد من وجود عمودي (ظاهر بالموقع؟) و(المبيعات) في نهاية ورقة المنتجات دون المساس بالأعمدة 1-10
function ensureProductExtraColumns(pSheet) {
  var map = getProductColumnMap(pSheet);
  if (!pSheet) return map;
  var nextCol = Math.max(pSheet.getLastColumn(), 10);
  if (map.visible === -1) {
    nextCol++;
    var vCell = pSheet.getRange(1, nextCol);
    vCell.setValue('ظاهر بالموقع؟ (نعم/لا)');
    vCell.setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    map.visible = nextCol - 1;
  }
  if (map.sales === -1) {
    nextCol++;
    var sCell = pSheet.getRange(1, nextCol);
    sCell.setValue('المبيعات (Sales)');
    sCell.setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    map.sales = nextCol - 1;
  }
  return map;
}

function incrementProductsSalesCount(ss, items) {
  if (!Array.isArray(items) || items.length === 0) return;
  var prodSheet = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
  if (!prodSheet || prodSheet.getLastRow() <= 1) return;
  var colMap = ensureProductExtraColumns(prodSheet);
  if (colMap.sales === -1) return;
  var pRows = prodSheet.getDataRange().getValues();
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var pid = String(it.productId || '').trim();
    var pname = String(it.productName || '').trim();
    var qty = Number(it.quantity) || 1;
    for (var r = 1; r < pRows.length; r++) {
      if ((pid && String(pRows[r][colMap.id] || '').trim() === pid) || (pname && String(pRows[r][colMap.name] || '').trim() === pname)) {
        var cur = Number(pRows[r][colMap.sales]) || 0;
        prodSheet.getRange(r + 1, colMap.sales + 1).setValue(cur + qty);
        break;
      }
    }
  }
}

function upsertStoreSettingsKeys(setSheet, keyValuesObj) {
  if (!setSheet || !keyValuesObj) return;
  if (setSheet.getLastRow() === 0) {
    setSheet.getRange(1, 1, 1, 2).setValues([['اسم الإعداد', 'القيمة']]);
    setSheet.getRange(1, 1, 1, 2).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
  }
  var sData = setSheet.getDataRange().getValues();
  var rowMap = {};
  for (var i = 1; i < sData.length; i++) {
    var k = String(sData[i][0] || '').trim();
    if (k) rowMap[k] = i + 1;
  }
  for (var key in keyValuesObj) {
    if (!keyValuesObj.hasOwnProperty(key)) continue;
    var val = keyValuesObj[key];
    if (val === undefined) continue;
    if (rowMap[key]) {
      setSheet.getRange(rowMap[key], 2).setValue(val);
    } else {
      setSheet.appendRow([key, val]);
      rowMap[key] = setSheet.getLastRow();
    }
  }
}

// دالة تحديد وتعيين أعمدة ورقة حسابات ببجي بدقة فائقة
function getPubgColumnIndices(sheetA) {
  var cols = {
    id: 0,
    ownerName: 1,
    accountName: 2,
    level: 3,
    mythics: 4,
    powerLevel: 5,
    goldMythics: 6,
    weapons: 7,
    maxedWeapons: -1,
    cars: 8,
    hashtags: 9,
    linked: 10,
    price: 11,
    phone: 12,
    transferPhone: 13,
    video: 14,
    availCol: 17, // 1-based default Q
    dispCol: 18,  // 1-based default R
    availIdx: 16, // 0-based default Q
    dispIdx: 17   // 0-based default R
  };

  if (!sheetA) return cols;

  var lastCol = sheetA.getLastColumn();
  if (lastCol >= 1) {
    var headers = sheetA.getRange(1, 1, 1, lastCol).getValues()[0];
    var foundAvail = -1;
    var foundDisp = -1;

    for (var c = 0; c < headers.length; c++) {
      var h = String(headers[c] || '').trim().toLowerCase();
      if (!h) continue;

      if (h.indexOf('طابع') > -1 || h.indexOf('معرف') > -1 || h.indexOf('timestamp') > -1 || h.indexOf('id') > -1) cols.id = c;
      else if (h.indexOf('اسم الثلاثي') > -1 || h.indexOf('الاسم') > -1 || h.indexOf('المالك') > -1) cols.ownerName = c;
      else if (h.indexOf('اسم الحساب') > -1) cols.accountName = c;
      else if (h.indexOf('مستوى الحساب') > -1 || h.indexOf('لفل') > -1) cols.level = c;
      else if (h.indexOf('عدد الميثيك') > -1 || h.indexOf('المثكات') > -1 || h.indexOf('mythic') > -1) {
        if (h.indexOf('ذهب') > -1) cols.goldMythics = c;
        else cols.mythics = c;
      }
      else if (h.indexOf('مستوى السكنات') > -1 || h.indexOf('الشقة') > -1 || h.indexOf('الروم') > -1) cols.powerLevel = c;
      else if (h.indexOf('ذهب') > -1 || h.indexOf('gold') > -1) cols.goldMythics = c;
      else if ((h.indexOf('max') > -1 || h.indexOf('ماكس') > -1 || h.indexOf('أقصى') > -1) && (h.indexOf('سلاح') > -1 || h.indexOf('أسلحة') > -1 || h.indexOf('weapon') > -1)) cols.maxedWeapons = c;
      else if (h.indexOf('أسلحة') > -1 || h.indexOf('اسلحة') > -1 || h.indexOf('weapons') > -1) cols.weapons = c;
      else if (h.indexOf('سيارات') > -1 || h.indexOf('cars') > -1) cols.cars = c;
      else if (h.indexOf('هاشتاج') > -1 || h.indexOf('هاش') > -1) cols.hashtags = c;
      else if (h.indexOf('ربط') > -1 || h.indexOf('خدمات') > -1) cols.linked = c;
      else if (h.indexOf('سعر') > -1 || h.indexOf('price') > -1) cols.price = c;
      else if (h.indexOf('هاتف') > -1 || h.indexOf('phone') > -1) {
        if (h.indexOf('محول') > -1 || h.indexOf('تحويل') > -1) cols.transferPhone = c;
        else cols.phone = c;
      }
      else if (h.indexOf('فيديو') > -1 || h.indexOf('video') > -1) cols.video = c;

      // كشف عمود العرض في الموقع (R1 أو العمود 18 / 19)
      if (h.indexOf('عرض') > -1 || h.indexOf('موقع') > -1 || h.indexOf('display') > -1 || h.indexOf('الموقع') > -1) {
        foundDisp = c;
      }
      // كشف عمود التوفر والبيع (Q1 أو العمود 17 / 18)
      else if (h.indexOf('متاح') > -1 || h.indexOf('بيع') > -1 || h.indexOf('متوفر') > -1 || h.indexOf('avail') > -1 || h.indexOf('sold') > -1) {
        foundAvail = c;
      }
    }

    if (foundAvail > -1) {
      cols.availIdx = foundAvail;
      cols.availCol = foundAvail + 1;
    } else if (lastCol >= 19) {
      cols.availCol = 18;
      cols.availIdx = 17;
    } else {
      cols.availCol = 17;
      cols.availIdx = 16;
    }

    if (foundDisp > -1) {
      cols.dispIdx = foundDisp;
      cols.dispCol = foundDisp + 1;
    } else if (lastCol >= 19) {
      cols.dispCol = 19;
      cols.dispIdx = 18;
    } else {
      cols.dispCol = 18;
      cols.dispIdx = 17;
    }
  }

  return cols;
}

// دالة البحث الذكي عن رقم صف حساب ببجي في ورقة جوجل شيت
function findPubgRowIndex(sheetA, payload, aRows, cols) {
  var accId = String(payload.id || payload.submissionId || '').trim().toLowerCase();
  var rowIdx = Number(payload.rowIndex || payload.rowNumber || 0);

  // 1. إذا كان رقم الصف مُرسلاً وصالحاً
  if (rowIdx > 1 && rowIdx <= aRows.length) {
    return rowIdx;
  }

  // 2. مطابقة بالمعرف أو الاسم أو التوقيت أو رقم الهاتف
  if (accId) {
    var m = accId.match(/row-(d+)/i);
    if (m && m[1]) {
      var extractedRow = parseInt(m[1], 10);
      if (extractedRow > 1 && extractedRow <= aRows.length) {
        return extractedRow;
      }
    }

    for (var i = 1; i < aRows.length; i++) {
      var rId = String(aRows[i][cols.id] || '').trim().toLowerCase();
      var rName = String(aRows[i][cols.accountName] || '').trim().toLowerCase();
      var rOwner = String(aRows[i][cols.ownerName] || '').trim().toLowerCase();
      var rPhone = String(aRows[i][cols.phone] || '').trim().toLowerCase();

      if (rId === accId || (accId && (rName === accId || rOwner === accId || rPhone === accId))) {
        return i + 1;
      }
    }
  }

  var accData = payload.data || payload;
  var targetName = String(accData.accountName || accData.title || '').trim().toLowerCase();
  var targetPhone = String(accData.sellerPhone || accData.phone || '').trim().toLowerCase();

  if (targetName || targetPhone) {
    for (var j = 1; j < aRows.length; j++) {
      var rName2 = String(aRows[j][cols.accountName] || '').trim().toLowerCase();
      var rPhone2 = String(aRows[j][cols.phone] || '').trim().toLowerCase();
      if ((targetName && rName2 === targetName) || (targetPhone && rPhone2 === targetPhone)) {
        return j + 1;
      }
    }
  }

  return -1;
}

// دالة جلب كافة بيانات المتجر وصفحات التواصل من Google Sheets (بدون أي بيانات سرية)
function getAllStoreData(ss, includeOrders) {
  // 1. المنتجات
  var prodSheet = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
  var prodData = prodSheet ? prodSheet.getDataRange().getValues() : [];
  var products = [];

  if (prodData.length > 1) {
    var colMap = getProductColumnMap(prodSheet);
    for (var i = 1; i < prodData.length; i++) {
      var r = prodData[i];
      var pid = r[colMap.id];
      var pname = r[colMap.name];
      if (pid && pname) {
        var inStockVal = String(r[colMap.inStock] !== undefined ? r[colMap.inStock] : 'نعم').trim();
        var featuredVal = String(r[colMap.featured] !== undefined ? r[colMap.featured] : 'لا').trim();
        var visibleVal = colMap.visible !== -1 ? String(r[colMap.visible] !== undefined ? r[colMap.visible] : 'نعم').trim() : 'نعم';
        var salesVal = colMap.sales !== -1 ? (Number(r[colMap.sales]) || 0) : 0;

        products.push({
          id: String(pid),
          name: String(pname),
          category: String(r[colMap.category] || 'الكل').trim() || 'الكل',
          price: Number(r[colMap.price]) || 0,
          oldPrice: r[colMap.oldPrice] ? Number(r[colMap.oldPrice]) : undefined,
          image: String(r[colMap.image] || ''),
          description: String(r[colMap.description] || ''),
          inStock: inStockVal === 'لا' ? false : true,
          featured: featuredVal === 'نعم' ? true : false,
          isVisible: visibleVal === 'لا' ? false : true,
          salesCount: salesVal,
          tag: colMap.tag !== -1 && r[colMap.tag] ? String(r[colMap.tag]) : undefined
        });
      }
    }
  }

  // 2. حسابات ببجي
  var accSheet = findSheet(ss, ['حسابات ببجي', 'حسابات ببجى', 'حسابات PUBG', 'PUBG', 'pubg']) || ss.getSheetByName('حسابات ببجي');
  var accData = accSheet ? accSheet.getDataRange().getValues() : [];
  var pubgAccounts = [];
  var allPubgAccounts = [];

  if (accData.length > 1) {
    var pCols = getPubgColumnIndices(accSheet);
    for (var j = 1; j < accData.length; j++) {
      var a = accData[j];
      if (a[0] || a[1] || a[2]) {
        // قراءة حالة التوفر والبيع بدقة ديناميكية (نعم = متاح للبيع / لا = تم بيع الحساب)
        var availVal = String(a[pCols.availIdx] !== undefined ? a[pCols.availIdx] : 'نعم').trim();
        var isSold = (availVal === 'لا' || availVal === 'تم البيع' || availVal === 'مباع' || availVal.toLowerCase() === 'sold' || availVal.toLowerCase() === 'no');
        var isAvailable = !isSold;
        var saleStatus = isSold ? 'تم البيع' : 'متوفر';

        // قراءة حالة العرض في الموقع بدقة ديناميكية (نعم = معروض / لا = مخفي)
        var displayFlag = String(a[pCols.dispIdx] !== undefined ? a[pCols.dispIdx] : 'لا').trim();
        var isApproved = (displayFlag === 'نعم' || displayFlag.toLowerCase() === 'yes' || displayFlag === 'true');
        
        // البحث بمرونة فائقة عن رابط الفيديو في أي عمود
        var foundVideo = String(a[14] || '').trim();
        if (!foundVideo || (foundVideo.indexOf('http') === -1 && foundVideo.indexOf('drive') === -1)) {
          for (var colIdx = 0; colIdx < a.length; colIdx++) {
            var cellVal = String(a[colIdx] || '').trim();
            if (cellVal.indexOf('http') > -1 && (cellVal.indexOf('drive.google.com') > -1 || cellVal.indexOf('youtu') > -1 || cellVal.indexOf('.mp4') > -1 || cellVal.indexOf('video') > -1)) {
              foundVideo = cellVal;
              break;
            }
          }
        }

        var accItem = {
          id: String(a[0] || ('acc-row-' + (j + 1))),
          rowIndex: j + 1,
          rowNumber: j + 1,
          ownerName: String(a[pCols.ownerName] || a[1] || ''),
          fullName: String(a[pCols.ownerName] || a[1] || ''),
          accountName: String(a[pCols.accountName] || a[2] || ''),
          title: String(a[pCols.accountName] || a[2] || ('حساب PUBG لفل ' + (a[pCols.level] || a[3]))),
          badge: isSold ? 'تم البيع' : 'حساب موثق',
          level: a[pCols.level] ? ('LVL ' + String(a[pCols.level]).replace(/LVL/i, '').trim()) : 'LVL --',
          accountLevel: String(a[pCols.level] || a[3] || ''),
          mythicsCount: String(a[pCols.mythics] || a[4] || '0'),
          apartmentLevel: String(a[pCols.powerLevel] || a[5] || ''),
          powerLevel: String(a[pCols.powerLevel] || a[5] || ''),
          goldCount: String(a[pCols.goldMythics] || a[6] || '0'),
          goldenMythicsCount: String(a[pCols.goldMythics] || a[6] || '0'),
          upgradableWeaponsCount: String(a[pCols.weapons] || a[7] || ''),
          upgradableWeapons: String(a[pCols.weapons] || a[7] || ''),
          maxedWeapons: pCols.maxedWeapons >= 0 ? String(a[pCols.maxedWeapons] || '') : '',
          carsCount: String(a[pCols.cars] || a[8] || '0'),
          hashtagsCount: String(a[pCols.hashtags] || a[9] || '0'),
          linkedServices: String(a[pCols.linked] || a[10] || ''),
          linkedAccounts: String(a[pCols.linked] || a[10] || ''),
          price: Number(a[pCols.price] || a[11]) || 0,
          salePrice: String(a[pCols.price] || a[11] || '0'),
          sellerPhone: String(a[pCols.phone] || a[12] || ''),
          sellerName: String(a[pCols.ownerName] || a[1] || ''),
          phone: String(a[pCols.phone] || a[12] || ''),
          transferPhone: String(a[pCols.transferPhone] || a[13] || ''),
          storeReceivePhone: '0943981577',
          image: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=800&q=80',
          videoUrl: foundVideo,
          siteRating: String(a[15] || a[16] || '5'),
          displayOnSite: isApproved ? 'نعم' : 'لا',
          approved: isApproved,
          isAvailable: isAvailable,
          isSold: isSold,
          sold: isSold,
          saleStatus: saleStatus,
          status: isApproved ? 'approved' : 'pending',
          features: [
            ((a[pCols.mythics] || a[4]) ? (a[pCols.mythics] || a[4]) + ' ميثيك' : 'حساب مميز'),
            ((a[pCols.weapons] || a[7]) ? String(a[pCols.weapons] || a[7]) : 'أسلحة مطورة'),
            (isSold ? 'تم بيع هذا الحساب' : 'تسليم آمن ومضمون')
          ]
        };

        allPubgAccounts.push(accItem);

        if (isApproved) {
          pubgAccounts.push(accItem);
        }
      }
    }
  }

  // 3. باقات الشدات
  var ucSheet = findSheet(ss, ['باقات الشدات', 'باقة شدات', 'شدات ببجي', 'باقة شدات والمنتجات', 'UC Packages', 'UC']) || ss.getSheetByName('باقات الشدات');
  var ucData = ucSheet ? ucSheet.getDataRange().getValues() : [];
  var ucPackages = [];
  for (var u = 1; u < ucData.length; u++) {
    var uc = ucData[u];
    if (uc[0] && uc[1]) {
      var isPopularVal = String(uc[6] || '').trim();
      // العمود رقم 8 (الخلية H1) لتوفر الباقة للشحن (نعم / لا)
      var isAvailVal = String(uc[7] !== undefined ? uc[7] : 'نعم').trim();
      var isUcAvailable = !(isAvailVal === 'لا' || isAvailVal === 'كلا' || isAvailVal === 'غير متوفر' || isAvailVal === 'false' || isAvailVal === 'no');

      ucPackages.push({
        id: String(uc[0]),
        ucAmount: Number(uc[1]) || 0,
        bonusUc: Number(uc[2]) || 0,
        price: Number(uc[3]) || 0,
        discountPrice: uc[4] ? Number(uc[4]) : undefined,
        tag: uc[5] ? String(uc[5]) : undefined,
        isPopular: isPopularVal === 'نعم' ? true : false,
        isAvailable: isUcAvailable
      });
    }
  }

  // 4. صفحات التواصل وإعدادات المتجر
  var settings = {
    tiktokUrl: 'https://www.tiktok.com/@rtg_gear_x',
    tiktokHandle: '@rtg_gear_x',
    facebookUrl: 'https://www.facebook.com/share/18H2vFuhd9/',
    facebookHandle: 'RTG Gear X',
    instagramUrl: 'https://www.instagram.com/rtg_gear_x',
    instagramHandle: '@rtg_gear_x',
    whatsappNumber: '218934590635',
    phoneDisplay: '+218 93 459 0635',
    supportPhoneAlt: '0934590635',
    transferFeePhone: '0943981577',
    googleFormUrl: 'https://forms.gle/LCS6CgXUWciHH21k8'
  };

  // قراءة ورقة صفحات التواصل إن وُجدت
  var socSheet = findSheet(ss, ['صفحات التواصل', 'روابط التواصل', 'التواصل', 'Social Links', 'Social']) || ss.getSheetByName('صفحات التواصل');
  if (socSheet) {
    var socData = socSheet.getDataRange().getValues();
    for (var sc = 1; sc < socData.length; sc++) {
      var rowP = String(socData[sc][1] || '').trim().toLowerCase();
      var rowUrl = String(socData[sc][2] || '').trim();
      var rowHandle = String(socData[sc][3] || '').trim();
      var rowNotes = String(socData[sc][4] || '').trim();

      if (rowP.indexOf('tiktok') > -1) {
        if (rowUrl) settings.tiktokUrl = rowUrl;
        if (rowHandle) settings.tiktokHandle = rowHandle;
      } else if (rowP.indexOf('facebook') > -1) {
        if (rowUrl) settings.facebookUrl = rowUrl;
        if (rowHandle) settings.facebookHandle = rowHandle;
      } else if (rowP.indexOf('instagram') > -1) {
        if (rowUrl) settings.instagramUrl = rowUrl;
        if (rowHandle) settings.instagramHandle = rowHandle;
      } else if (rowP.indexOf('whatsapp') > -1) {
        if (rowNotes) settings.whatsappNumber = rowNotes.replace(/[^0-9]/g, '');
        if (rowHandle) settings.phoneDisplay = rowHandle;
      } else if (rowP.indexOf('phone') > -1 || rowP.indexOf('هاتف') > -1) {
        if (rowHandle) settings.supportPhoneAlt = rowHandle;
      } else if (rowP.indexOf('transfer') > -1 || rowP.indexOf('تحويل') > -1) {
        if (rowHandle) settings.transferFeePhone = rowHandle;
      }
    }
  }

  // قراءة ورقة إعدادات المتجر العامة (دون قراءة أو تسريب أي كلمات مرور)
  var setSheet = findSheet(ss, ['Store Setting', 'Store Settings', 'إعدادات المتجر', 'اعدادات المتجر', 'Settings']) || ss.getSheetByName('إعدادات المتجر');
  if (setSheet) {
    var setData = setSheet.getDataRange().getValues();
    for (var s = 1; s < setData.length; s++) {
      if (setData[s][0]) {
        var key = String(setData[s][0]).trim();
        var val = String(setData[s][1] || '').trim();
        if (key === 'adminPassword' || key === 'adminPasswordHash' || key === 'adminSalt' || key === 'scriptSecret') {
          continue;
        }
        if (key === 'homepageConfig' && val) {
          try {
            settings.homepage = JSON.parse(val);
          } catch (hpErr) {}
          settings[key] = val;
        } else if (val) {
          settings[key] = val;
        }
      }
    }
  }

  // 5. أسعار التوصيل
  var rateSheet = findSheet(ss, ['أسعار التوصيل', 'اسعار التوصيل', 'التوصيل', 'Delivery', 'Delivery Rates']) || ss.getSheetByName('أسعار التوصيل');
  var deliveryRates = [];
  if (rateSheet) {
    var rateData = rateSheet.getDataRange().getValues();
    for (var rd = 1; rd < rateData.length; rd++) {
      var rowD = rateData[rd];
      if (rowD[0] && rowD[1]) {
        deliveryRates.push({
          id: String(rowD[0]),
          name: String(rowD[1]),
          zoneName: String(rowD[2] || ''),
          zoneId: String(rowD[2] || ''),
          price: rowD[3] ? (isNaN(Number(rowD[3])) ? String(rowD[3]) : Number(rowD[3])) : '25',
          priceDisplay: String(rowD[4] || (rowD[3] ? (rowD[3] + ' د.ل') : '25 د.ل')),
          estimatedTime: String(rowD[5] || '24 - 48 ساعة'),
          notes: String(rowD[6] || '')
        });
      }
    }
  }

  // 6. تصنيفات المنتجات (Categories) من ورقة "أقسام وتصنيفات المنتجات" كمرجع وحيد دون أي قوائم افتراضية قديمة
  var categoryItems = getAllCategories(ss);
  var similarCategoryGroups = detectSimilarCategories(categoryItems);
  var categories = ['الكل'];
  if (categoryItems && categoryItems.length > 0) {
    for (var ciIdx = 0; ciIdx < categoryItems.length; ciIdx++) {
      if (categoryItems[ciIdx].status === 'نشط' && categoryItems[ciIdx].name && categories.indexOf(categoryItems[ciIdx].name) === -1) {
        categories.push(categoryItems[ciIdx].name);
      }
    }
  }

  var resultPayload = {
    products: products,
    pubgAccounts: pubgAccounts,
    allPubgAccounts: allPubgAccounts,
    ucPackages: ucPackages,
    settings: settings,
    deliveryRates: deliveryRates,
    categories: categories,
    categoryItems: categoryItems,
    similarCategoryGroups: similarCategoryGroups
  };

  if (includeOrders) {
    resultPayload.orders = getAllUnifiedOrders(ss);
  }

  return resultPayload;
}

function findAllMatchingSheets(ss, candidates) {
  var result = [];
  var seen = {};
  if (!ss || !candidates) return result;
  var all = ss.getSheets();
  var normalize = function(str) {
    return String(str || '').trim().toLowerCase().replace(/[s_-]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  };
  for (var s = 0; s < all.length; s++) {
    var name = all[s].getName();
    var cleanS = normalize(name);
    for (var c = 0; c < candidates.length; c++) {
      var target = normalize(candidates[c]);
      if (cleanS === target || cleanS.indexOf(target) > -1) {
        if (!seen[name]) {
          seen[name] = true;
          result.push(all[s]);
        }
        break;
      }
    }
  }
  return result;
}

function normalizeOrderStatusFromSheet(val) {
  var s = String(val || '').trim().toLowerCase();
  if (s === 'completed' || s.indexOf('مكتمل') > -1 || s.indexOf('تم') > -1) return 'completed';
  if (s === 'processing' || s.indexOf('تجهيز') > -1 || s.indexOf('قيد التنفيذ') > -1) return 'processing';
  if (s === 'cancelled' || s.indexOf('ملغي') > -1 || s.indexOf('مرفوض') > -1) return 'cancelled';
  return 'pending';
}

function orderStatusToArabic(st) {
  var s = String(st || '').trim().toLowerCase();
  if (s === 'completed') return 'مكتمل';
  if (s === 'processing') return 'جاري التجهيز';
  if (s === 'cancelled') return 'ملغي';
  return 'قيد الانتظار';
}

function getAllUnifiedOrders(ss) {
  var orderSheets = findAllMatchingSheets(ss, ['الطلبات الواردة', 'طلبات الواردة', 'الطلبات العامة', 'الطلبات', 'طلبات الشراء', 'Orders']);
  var seenIds = {};
  var merged = [];

  for (var si = 0; si < orderSheets.length; si++) {
    var sh = orderSheets[si];
    var shName = sh.getName();
    var rows = sh.getDataRange().getValues();
    if (rows.length <= 1) continue;

    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      var ordId = String(row[0] || '').trim();
      var custName = String(row[3] || '').trim();
      var phone = String(row[4] || '').trim();
      if (!ordId && !custName && !phone) continue;

      var normalizedId = ordId || ('ROW-' + shName + '-' + (r + 1));
      if (seenIds[normalizedId]) continue;
      seenIds[normalizedId] = true;

      var parsedItems = [];
      var extraPackageName = '';
      var extraPubgId = '';
      var extraNotes = '';
      var extraDeliveryFee = '';
      var rawDetails = String(row[10] || '').trim();
      if (rawDetails) {
        try {
          var parsedJson = JSON.parse(rawDetails);
          if (Array.isArray(parsedJson)) {
            parsedItems = parsedJson;
          } else if (parsedJson && typeof parsedJson === 'object') {
            extraPackageName = parsedJson.packageName || '';
            extraPubgId = parsedJson.pubgId || '';
            extraNotes = parsedJson.notes || '';
            extraDeliveryFee = parsedJson.deliveryFee || '';
          }
        } catch (parseErr) {
          extraPackageName = rawDetails;
        }
      }

      var rawType = String(row[2] || '').trim().toLowerCase();
      var orderType = 'gear';
      if (rawType.indexOf('uc') > -1 || rawType.indexOf('شدات') > -1) orderType = 'pubg_uc';
      else if (rawType.indexOf('account') > -1 || rawType.indexOf('حساب') > -1) orderType = 'pubg_account';

      merged.push({
        id: normalizedId,
        date: String(row[1] || ''),
        type: orderType,
        customerName: custName,
        phone: phone,
        city: String(row[5] || ''),
        region: String(row[6] || ''),
        paymentMethod: String(row[7] || ''),
        total: Number(row[8]) || 0,
        status: normalizeOrderStatusFromSheet(row[9]),
        items: parsedItems.length > 0 ? parsedItems : undefined,
        packageName: extraPackageName || undefined,
        pubgId: extraPubgId || undefined,
        notes: extraNotes || undefined,
        deliveryFee: extraDeliveryFee || undefined,
        sheetSource: shName
      });
    }
  }

  return merged.reverse();
}

// دالة مساعدة شاملة للبحث الذكي والمرن عن الأوراق بجدول Google Sheets وتفادي أي اختلاف في التسمية
function findSheet(ss, candidates) {
  if (!ss || !candidates) return null;
  if (typeof candidates === 'string') candidates = [candidates];
  // 1. بحث مباشر بالأسماء
  for (var i = 0; i < candidates.length; i++) {
    var sh = ss.getSheetByName(candidates[i]);
    if (sh) return sh;
  }
  // 2. بحث مرن يتجاهل الهمزات والمسافات والحروف الكبيرة/الصغيرة والتاء المربوطة
  var all = ss.getSheets();
  var normalize = function(str) {
    return String(str || '')
      .trim()
      .toLowerCase()
      .replace(/[s_-]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي');
  };

  for (var c = 0; c < candidates.length; c++) {
    var target = normalize(candidates[c]);
    for (var s = 0; s < all.length; s++) {
      var sheetName = all[s].getName();
      var cleanS = normalize(sheetName);
      if (cleanS === target || cleanS.indexOf(target) > -1 || target.indexOf(cleanS) > -1) {
        return all[s];
      }
    }
  }
  return null;
}

// دالة تجهيز وإعداد الجداول إذا لم تكن موجودة
function setupSheetsIfMissing(ss) {
  var requiredSheets = [
    {
      name: 'المنتجات',
      aliases: ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products'],
      headers: ['المعرف (ID)', 'اسم المنتج', 'التصنيف', 'السعر (د.ل)', 'السعر القديم', 'رابط الصورة', 'الشارة (Tag)', 'الوصف', 'متوفر؟ (نعم/لا)', 'مميز؟ (نعم/لا)']
    },
    {
      name: 'حسابات ببجي',
      aliases: ['حسابات ببجي', 'حسابات ببجى', 'حسابات PUBG', 'PUBG', 'pubg'],
      headers: [
        'الطابع الزمني / المعرف (ID)', 
        'الاسم الثلاثي', 
        'اسم الحساب', 
        'مستوى الحساب', 
        'عدد الميثيك', 
        'مستوى السكنات (الشقة/الروم)', 
        'عدد الميثيك الذهبي', 
        'عدد الأسلحة المطورة', 
        'عدد السيارات', 
        'عدد الهاشتاجات', 
        'الربط / خدمات الربط', 
        'السعر (د.ل)', 
        'رقم الهاتف', 
        'رقم الهاتف المحول منه 5 دينار', 
        'فيديو للحساب', 
        'تقييم للموقع', 
        'متاح للبيع؟ (نعم/لا)',
        'هل يتم عرض هذا الحساب على الموقع؟ (نعم/لا)',
        'الأسلحة المطورة ماكس'
      ]
    },
    {
      name: 'باقات الشدات',
      aliases: ['باقات الشدات', 'باقة شدات والمنتجات', 'باقة شدات', 'شدات ببجي', 'UC Packages', 'UC'],
      headers: ['المعرف (ID)', 'كمية الشدات (UC)', 'شدات إضافية مجانية (Bonus)', 'السعر الأساسي (د.ل)', 'السعر بعد الخصم/الحسم (د.ل)', 'الشارة (Tag)', 'الأكثر طلباً؟ (نعم/لا)', 'متوفر للشحن؟ (نعم/لا)']
    },
    {
      name: 'أسعار التوصيل',
      aliases: ['أسعار التوصيل', 'اسعار التوصيل', 'التوصيل', 'Delivery', 'Delivery Rates'],
      headers: ['المعرف (ID)', 'اسم المدينة / المنطقة', 'المنطقة الجغرافية (Zone)', 'سعر التوصيل (د.ل)', 'العرض النصي للسعر', 'الوقت المتوقع للتسليم', 'ملاحظات'],
      defaultRows: [
        ['tripoli_central', 'داخل طرابلس (وسط البلد والأحياء الرئيسية)', 'داخل طرابلس', '15 - 20', '15 - 20 د.ل', '24 ساعة', 'سوق الجمعة، عين زارة، تاجوراء، جنزور، حي الأندلس'],
        ['karimiya', 'الكريمية / أنجيلة', 'ضواحي طرابلس', '20', '20 د.ل', '24 - 48 ساعة', 'ضواحي طرابلس القريبة'],
        ['swani', 'السواني / قصر بن غشير', 'ضواحي طرابلس', '25', '25 د.ل', '24 - 48 ساعة', 'النواحي الأربعة'],
        ['qarabolli', 'القره بوللي / الخمس / زليتن', 'شرق طرابلس', '25', '25 د.ل', '24 - 48 ساعة', 'الساحل الشرقي'],
        ['maya', 'الماية', 'غرب طرابلس', '25', '25 د.ل', '24 - 48 ساعة', 'غرب طرابلس'],
        ['zawiya', 'الزاوية', 'غرب طرابلس', '25', '25 د.ل', '24 - 48 ساعة', 'غرب طرابلس'],
        ['zwara', 'زوارة', 'غرب طرابلس', '25', '25 د.ل', '24 - 48 ساعة', 'غرب طرابلس'],
        ['matrad', 'المطرد', 'غرب طرابلس', '20', '20 د.ل', '24 - 48 ساعة', 'غرب طرابلس'],
        ['surman', 'صرمان / صبراتة / العجيلات', 'غرب طرابلس', '30', '30 د.ل', '24 - 48 ساعة', 'الساحل الغربي'],
        ['gharyan', 'غريان', 'الجبل الغربي (نفوسة)', '25', '25 د.ل', '24 - 48 ساعة', 'الجبل الغربي'],
        ['yafran', 'يفرن / ككلة / الزنتان / جادو', 'الجبل الغربي (نفوسة)', '35 - 40', '35 - 40 د.ل', '48 ساعة', 'مدن الجبل'],
        ['misrata', 'مصراتة', 'المنطقة الوسطى', '25', '25 د.ل', '24 - 48 ساعة', 'المنطقة الوسطى'],
        ['sirt', 'سرت / أجدابيا', 'المنطقة الوسطى', '30', '30 د.ل', '48 ساعة', 'المنطقة الوسطى'],
        ['benghazi', 'بنغازي', 'المنطقة الشرقية (برقة)', '30', '30 د.ل', '48 ساعة', 'كبرى مدن الشرق'],
        ['bayda', 'البيضاء / المرج / شحات / درنة', 'المنطقة الشرقية (برقة)', '35 - 40', '35 - 40 د.ل', '48 - 72 ساعة', 'الجبل الأخضر'],
        ['tobruk', 'طبرق', 'المنطقة الشرقية (برقة)', '40', '40 د.ل', '48 - 72 ساعة', 'أقصى الشرق'],
        ['sabha', 'سبها', 'المنطقة الجنوبية (فزان)', '35', '35 د.ل', '48 - 72 ساعة', 'عاصمة الجنوب'],
        ['ubari', 'أوباري / مرزق / غات', 'المنطقة الجنوبية (فزان)', '45 - 50', '45 - 50 د.ل', '72 - 96 ساعة', 'الجنوب الغربي'],
        ['kufra', 'جالو / أوجلة / الكفرة', 'الجنوب الشرقي (الواحات والكفرة)', '50', '50 د.ل', '72 - 96 ساعة', 'حوض الواحات']
      ]
    },
    {
      name: 'صفحات التواصل',
      aliases: ['صفحات التواصل', 'روابط التواصل', 'التواصل', 'Social Links', 'Social'],
      headers: ['المعرف', 'اسم المنصة', 'الرابط المباشر (URL)', 'اسم المعرف/الحساب (@Handle)', 'ملاحظات / رقم الهاتف'],
      defaultRows: [
        ['soc-tiktok', 'TikTok', 'https://www.tiktok.com/@rtg_gear_x', '@rtg_gear_x', 'حساب تيك توك الرسمي'],
        ['soc-facebook', 'Facebook', 'https://www.facebook.com/share/18H2vFuhd9/', 'RTG Gear X', 'صفحة فيسبوك الرسمية'],
        ['soc-instagram', 'Instagram', 'https://www.instagram.com/rtg_gear_x', '@rtg_gear_x', 'حساب انستقرام الرسمي'],
        ['soc-whatsapp', 'WhatsApp', 'https://wa.me/218934590635', '+218 93 459 0635', '218934590635'],
        ['soc-phone', 'Phone (هاتف الدعم)', 'tel:0934590635', '0934590635', 'رقم الاتصال المباشر'],
        ['soc-transfer', 'Transfer Phone (رقم تحويل 5 دينار)', 'tel:0943981577', '0943981577', 'رقم استلام رسوم العرض']
      ]
    },
    {
      name: 'إعدادات المتجر',
      aliases: ['Store Setting', 'Store Settings', 'إعدادات المتجر', 'اعدادات المتجر', 'Settings'],
      headers: ['اسم الإعداد', 'القيمة'],
      defaultRows: [
        ['whatsappNumber', '218934590635'],
        ['phoneDisplay', '+218 93 459 0635'],
        ['supportPhoneAlt', '0934590635'],
        ['transferFeePhone', '0943981577'],
        ['googleFormUrl', 'https://forms.gle/LCS6CgXUWciHH21k8'],
        ['tiktokUrl', 'https://www.tiktok.com/@rtg_gear_x'],
        ['tiktokHandle', '@rtg_gear_x'],
        ['facebookUrl', 'https://www.facebook.com/share/18H2vFuhd9/'],
        ['facebookHandle', 'RTG Gear X'],
        ['instagramUrl', 'https://www.instagram.com/rtg_gear_x'],
        ['instagramHandle', '@rtg_gear_x'],
        ['aboutText', 'متجرك الأول في ليبيا لمعدات الألعاب وشحن الشدات وشراء حسابات ببجي الموثقة.'],
        ['adminUsername', 'admin']
      ]
    },
    {
      name: 'الطلبات الواردة',
      aliases: ['طلبات الواردة', 'الطلبات الواردة', 'الطلبات', 'طلبات الشراء', 'Orders'],
      headers: ['رقم الطلب', 'التاريخ والوقت', 'نوع الطلب', 'اسم العميل', 'رقم الهاتف', 'المدينة', 'المنطقة', 'طريقة الدفع', 'الإجمالي (د.ل)', 'الحالة', 'تفاصيل العناصر']
    }
  ];

  requiredSheets.forEach(function(sInfo) {
    var sheet = findSheet(ss, sInfo.aliases || [sInfo.name]);
    if (!sheet) {
      sheet = ss.insertSheet(sInfo.name);
      sheet.appendRow(sInfo.headers);
      sheet.getRange(1, 1, 1, sInfo.headers.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
      if (sInfo.defaultRows && sInfo.defaultRows.length > 0) {
        sheet.getRange(2, 1, sInfo.defaultRows.length, sInfo.headers.length).setValues(sInfo.defaultRows);
      }
      sheet.setFrozenRows(1);
    }
  });

  ensurePubgMaxedWeaponsColumn(ss);

  // إنشاء وتجهيز ورقة "أقسام وتصنيفات المنتجات" وورقة "أمان الأدمن" عند عدم وجودهما
  ensureCategoriesSheet(ss);
  ensureAdminSecuritySheet(ss);
}

function ensurePubgMaxedWeaponsColumn(ss) {
  var sheetA = findSheet(ss, ['حسابات ببجي', 'حسابات ببجى', 'حسابات PUBG', 'PUBG', 'pubg']);
  if (!sheetA) return;
  var lastCol = Math.max(sheetA.getLastColumn(), 1);
  var headers = sheetA.getRange(1, 1, 1, lastCol).getValues()[0];
  var exists = headers.some(function(value) {
    var header = String(value || '').toLowerCase();
    return (header.indexOf('ماكس') > -1 || header.indexOf('max') > -1 || header.indexOf('أقصى') > -1) && (header.indexOf('سلاح') > -1 || header.indexOf('أسلحة') > -1 || header.indexOf('weapon') > -1);
  });
  if (!exists) {
    sheetA.getRange(1, lastCol + 1).setValue('الأسلحة المطورة ماكس');
    sheetA.getRange(1, lastCol + 1).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
  }
}

// =========================================================================
// دوال إدارة ورقة "أمان الأدمن" المستقلة (إنشاء / تحقق دخول / تحديث بالاتجاهين)
// =========================================================================

var ADMIN_SECURITY_SHEET_NAME = 'أمان الأدمن';
var ADMIN_SECURITY_HEADERS = ['المعرف (ID)', 'اسم المستخدم (Username)', 'كلمة المرور (Password)', 'الحالة (Status)', 'آخر تحديث (Updated At)', 'ملاحظات (Notes)'];

function ensureAdminSecuritySheet(ss) {
  var secSheet = ss.getSheetByName(ADMIN_SECURITY_SHEET_NAME) || findSheet(ss, ['أمان الأدمن', 'امان الادمن', 'الأمان', 'Admin Security', 'Admin Auth']);
  if (!secSheet) {
    secSheet = ss.insertSheet(ADMIN_SECURITY_SHEET_NAME);
  } else if (secSheet.getName() !== ADMIN_SECURITY_SHEET_NAME && !ss.getSheetByName(ADMIN_SECURITY_SHEET_NAME)) {
    secSheet.setName(ADMIN_SECURITY_SHEET_NAME);
  }

  try {
    secSheet.setRightToLeft(true);
  } catch (rtlErr) {}

  if (secSheet.getLastRow() === 0) {
    secSheet.getRange(1, 1, 1, ADMIN_SECURITY_HEADERS.length).setValues([ADMIN_SECURITY_HEADERS]);
    secSheet.getRange(1, 1, 1, ADMIN_SECURITY_HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#1e293b')
      .setFontColor('#ffffff');
    try { secSheet.setFrozenRows(1); } catch (frErr) {}
  } else {
    for (var hc = secSheet.getLastColumn() + 1; hc <= ADMIN_SECURITY_HEADERS.length; hc++) {
      var cell = secSheet.getRange(1, hc);
      cell.setValue(ADMIN_SECURITY_HEADERS[hc - 1]);
      cell.setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    }
  }

  // التحقق من وجود سجل أدمن واحد على الأقل، وإلا زرع الحساب المبدئي admin / mahmed2005
  var hasAdminRow = false;
  if (secSheet.getLastRow() > 1) {
    var existingRows = secSheet.getDataRange().getValues();
    for (var r = 1; r < existingRows.length; r++) {
      if (String(existingRows[r][1] || '').trim() && String(existingRows[r][2] || '') !== '') {
        hasAdminRow = true;
        break;
      }
    }
  }

  if (!hasAdminRow) {
    var nowStr = formatCategoryTimestamp(new Date());
    secSheet.getRange(2, 1, 1, ADMIN_SECURITY_HEADERS.length).setValues([[
      'adm-1',
      'admin',
      'mahmed2005',
      'نشط',
      nowStr,
      'بيانات الدخول المبدئية (قابلة للتعديل من صفحة أمان الأدمن بالموقع أو من هنا مباشرة)'
    ]]);
  }

  return secSheet;
}

function getActiveAdminSecurityRow(secSheet) {
  var rows = secSheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    var u = String(rows[i][1] || '').trim();
    var p = String(rows[i][2] || '');
    var st = String(rows[i][3] || 'نشط').trim();
    if (!u || !p) continue;
    if (st === 'غير نشط' || st === 'معطل' || st.toLowerCase() === 'inactive') continue;
    return {
      rowIndex: i + 1,
      id: String(rows[i][0] || 'adm-1').trim() || 'adm-1',
      username: u,
      password: p,
      status: st
    };
  }
  return null;
}

function verifyAdminSecurityRecord(ss, username, password) {
  var secSheet = ensureAdminSecuritySheet(ss);
  var inputUser = String(username || '').trim();
  var inputPass = String(password || '');
  if (!inputUser || !inputPass) {
    return { status: 'error', verified: false, message: 'يرجى إدخال اسم المستخدم وكلمة المرور.' };
  }

  var rows = secSheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    var rUser = String(rows[i][1] || '').trim();
    var rPass = String(rows[i][2] || '');
    var rStatus = String(rows[i][3] || 'نشط').trim();
    if (!rUser || !rPass) continue;
    if (rStatus === 'غير نشط' || rStatus === 'معطل' || rStatus.toLowerCase() === 'inactive') continue;
    if (rUser.toLowerCase() === inputUser.toLowerCase() && rPass === inputPass) {
      return {
        status: 'success',
        verified: true,
        username: rUser,
        message: 'تم التحقق من بيانات أمان الأدمن بنجاح'
      };
    }
  }

  return { status: 'error', verified: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة!' };
}

function updateAdminSecurityRecord(ss, payload, hasValidSecretHeader) {
  var secSheet = ensureAdminSecuritySheet(ss);
  var dataObj = payload.data || payload;
  var newUser = String(dataObj.newUsername || dataObj.username || payload.newUsername || payload.username || '').trim();
  var newPass = String(dataObj.newPassword || dataObj.password || payload.newPassword || payload.password || '');
  var currentPass = String(dataObj.currentPassword || payload.currentPassword || '');

  if (newUser.length < 3) {
    return { status: 'error', message: 'اسم المستخدم الجديد يجب أن يكون 3 أحرف على الأقل' };
  }
  if (newPass.length < 6) {
    return { status: 'error', message: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف أو أرقام على الأقل' };
  }

  var activeRow = getActiveAdminSecurityRow(secSheet);
  if (activeRow && activeRow.password) {
    var canBypassCurrentCheck = Boolean(hasValidSecretHeader && payload.trustedServerSync === true);
    if (!canBypassCurrentCheck && currentPass !== activeRow.password) {
      return { status: 'error', message: 'كلمة المرور الحالية في ورقة أمان الأدمن غير مطابقة!' };
    }
  }

  var targetRowIdx = activeRow ? activeRow.rowIndex : 2;
  var targetId = activeRow ? activeRow.id : 'adm-1';
  var nowStr = formatCategoryTimestamp(new Date());

  secSheet.getRange(targetRowIdx, 1, 1, ADMIN_SECURITY_HEADERS.length).setValues([[
    targetId,
    newUser,
    newPass,
    'نشط',
    nowStr,
    'تم التحديث من صفحة أمان الأدمن بالموقع'
  ]]);

  var setSheetA = findSheet(ss, ['Store Setting', 'Store Settings', 'إعدادات المتجر', 'اعدادات المتجر', 'Settings']) || ss.getSheetByName('إعدادات المتجر');
  if (setSheetA) {
    upsertStoreSettingsKeys(setSheetA, {
      adminUsername: newUser
    });
  }

  return {
    status: 'success',
    username: newUser,
    updatedAt: nowStr,
    message: 'تم حفظ بيانات أمان الأدمن في ورقة "أمان الأدمن" بـ Google Sheets بنجاح!'
  };
}

function syncCategoriesSettingsBackup(ss, categoriesList) {
  try {
    var setSheetC = findSheet(ss, ['Store Setting', 'Store Settings', 'إعدادات المتجر', 'اعدادات المتجر', 'Settings']);
    if (!setSheetC) return;
    var activeNames = ['الكل'];
    for (var i = 0; i < categoriesList.length; i++) {
      if (categoriesList[i].status === 'نشط' && categoriesList[i].name && activeNames.indexOf(categoriesList[i].name) === -1) {
        activeNames.push(categoriesList[i].name);
      }
    }
    upsertStoreSettingsKeys(setSheetC, { categories: JSON.stringify(activeNames) });
  } catch (e) {}
}

// =========================================================================
// دوال إدارة ورقة "أقسام وتصنيفات المنتجات" (مزامنة حقيقية + Product Count + تشابه ودمج يدوي)
// =========================================================================

var CATEGORIES_SHEET_NAME = 'أقسام وتصنيفات المنتجات';
var CATEGORIES_HEADERS = ['ID', 'Name', 'Slug', 'Status', 'Sort Order', 'Created At', 'Updated At', 'Product Count'];

function normalizeCategoryText(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .replace(/\\s+/g, ' ');
}

function generateCategorySlug(name, fallbackSuffix) {
  var clean = String(name || '').trim().toLowerCase()
    .replace(/[^\\u0600-\\u06FFa-z0-9\\s-]/g, '')
    .replace(/\\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!clean) {
    return 'category-' + (fallbackSuffix || new Date().getTime());
  }
  return clean;
}

function formatCategoryTimestamp(d) {
  var dt = d || new Date();
  return Utilities.formatDate(dt, Session.getScriptTimeZone() || 'Africa/Tripoli', 'yyyy-MM-dd HH:mm:ss');
}

function findExactCategoriesSheet(ss) {
  var exact = ss.getSheetByName(CATEGORIES_SHEET_NAME);
  if (exact) return exact;
  var sheets = ss.getSheets();
  var targetNorm = normalizeCategoryText(CATEGORIES_SHEET_NAME).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
  for (var i = 0; i < sheets.length; i++) {
    var sNorm = normalizeCategoryText(sheets[i].getName()).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
    if (sNorm === targetNorm) return sheets[i];
  }
  return null;
}

// التأكد من وجود العمود الثامن (Product Count) دون المساس بالأعمدة 1-7 أو الصفوف الحالية
function ensureCategoriesHeaders(catSheet) {
  if (!catSheet) return;
  if (catSheet.getLastRow() === 0) {
    catSheet.getRange(1, 1, 1, CATEGORIES_HEADERS.length).setValues([CATEGORIES_HEADERS]);
    catSheet.getRange(1, 1, 1, CATEGORIES_HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#1e293b')
      .setFontColor('#ffffff');
    catSheet.setFrozenRows(1);
    return;
  }

  var lastCol = catSheet.getLastColumn();
  if (lastCol < 8) {
    var hCell = catSheet.getRange(1, 8);
    hCell.setValue('Product Count');
    hCell.setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
  } else {
    var existingH8 = String(catSheet.getRange(1, 8).getValue() || '').trim();
    if (!existingH8) {
      var hCellEmpty = catSheet.getRange(1, 8);
      hCellEmpty.setValue('Product Count');
      hCellEmpty.setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    }
  }
}

// 1. دالة إنشاء ورقة التصنيفات وتهيئتها عند عدم وجودها
function ensureCategoriesSheet(ss) {
  var catSheet = findExactCategoriesSheet(ss);
  var isNewSheet = false;

  if (!catSheet) {
    catSheet = ss.insertSheet(CATEGORIES_SHEET_NAME);
    isNewSheet = true;
    ensureCategoriesHeaders(catSheet);
  } else {
    ensureCategoriesHeaders(catSheet);
  }

  // تهيئة التصنيفات الافتراضية عند أول إنشاء فقط
  if (isNewSheet) {
    initializeDefaultCategoriesIfEmpty(ss, catSheet);
  } else {
    var props = PropertiesService.getDocumentProperties();
    if (!props.getProperty('rtg_categories_sheet_initialized') && catSheet.getLastRow() <= 1) {
      initializeDefaultCategoriesIfEmpty(ss, catSheet);
    }
  }

  return catSheet;
}

// استخراج جميع التصنيفات الحقيقية وعدد المنتجات من العمود C في ورقة "المنتجات"
function extractProductCategoriesAndCounts(ss) {
  var countsByNorm = {};
  var displayByNorm = {};
  var orderedNorms = [];
  var totalProducts = 0;

  var prodSheet = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
  if (!prodSheet || prodSheet.getLastRow() <= 1) {
    return {
      countsByNorm: countsByNorm,
      displayByNorm: displayByNorm,
      uniqueCategories: [],
      totalProducts: 0
    };
  }

  var colMap = getProductColumnMap(prodSheet);
  var pRows = prodSheet.getDataRange().getValues();
  for (var p = 1; p < pRows.length; p++) {
    var row = pRows[p];
    var pid = String(row[colMap.id] !== undefined ? row[colMap.id] : '').trim();
    var pname = String(row[colMap.name] !== undefined ? row[colMap.name] : '').trim();
    if (!pid && !pname) continue;

    totalProducts++;
    var rawCat = String(row[colMap.category] !== undefined ? row[colMap.category] : '').trim().replace(/\\s+/g, ' ');
    if (!rawCat || rawCat === 'الكل') continue;

    var norm = normalizeCategoryText(rawCat);
    if (!countsByNorm[norm]) {
      countsByNorm[norm] = 0;
      displayByNorm[norm] = rawCat;
      orderedNorms.push(norm);
    }
    countsByNorm[norm] = countsByNorm[norm] + 1;
  }

  var uniqueCategories = [];
  for (var i = 0; i < orderedNorms.length; i++) {
    var key = orderedNorms[i];
    uniqueCategories.push({
      name: displayByNorm[key],
      norm: key,
      count: countsByNorm[key]
    });
  }

  return {
    countsByNorm: countsByNorm,
    displayByNorm: displayByNorm,
    uniqueCategories: uniqueCategories,
    totalProducts: totalProducts
  };
}

// 2. دالة تهيئة التصنيفات عند أول إنشاء فقط اعتماداً على التصنيفات الفعلية للمنتجات دون أي تصنيفات وهمية ثابتة
function initializeDefaultCategoriesIfEmpty(ss, catSheet) {
  if (!catSheet) catSheet = findExactCategoriesSheet(ss);
  if (!catSheet) return;

  var props = PropertiesService.getDocumentProperties();
  if (props.getProperty('rtg_categories_sheet_initialized') === 'true' || catSheet.getLastRow() > 1) {
    return;
  }

  ensureCategoriesHeaders(catSheet);

  var prodStats = extractProductCategoriesAndCounts(ss);
  var initialList = [];
  var seenNames = {};

  for (var p = 0; p < prodStats.uniqueCategories.length; p++) {
    var uCat = prodStats.uniqueCategories[p];
    if (!seenNames[uCat.norm]) {
      seenNames[uCat.norm] = true;
      initialList.push({
        name: uCat.name,
        slug: generateCategorySlug(uCat.name, initialList.length + 1)
      });
    }
  }

  var nowStr = formatCategoryTimestamp(new Date());
  var rowsToInsert = [];
  for (var idx = 0; idx < initialList.length; idx++) {
    var item = initialList[idx];
    var itemNorm = normalizeCategoryText(item.name);
    var pCount = prodStats.countsByNorm[itemNorm] || 0;
    rowsToInsert.push([
      'cat-' + (idx + 1),
      item.name,
      item.slug,
      'نشط',
      idx + 1,
      nowStr,
      nowStr,
      pCount
    ]);
  }

  if (rowsToInsert.length > 0) {
    catSheet.getRange(2, 1, rowsToInsert.length, 8).setValues(rowsToInsert);
  }
  props.setProperty('rtg_categories_sheet_initialized', 'true');
}

// حساب مسافة التشابه النصي (Levenshtein) لكشف التصنيفات المتقاربة دون دمج تلقائي
function computeCategoryLevenshtein(a, b) {
  var alen = a.length;
  var blen = b.length;
  if (alen === 0) return blen;
  if (blen === 0) return alen;
  var matrix = [];
  for (var i = 0; i <= alen; i++) {
    matrix[i] = [i];
  }
  for (var j = 0; j <= blen; j++) {
    matrix[0][j] = j;
  }
  for (var i = 1; i <= alen; i++) {
    for (var j = 1; j <= blen; j++) {
      var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[alen][blen];
}

function getCategorySimilarityKey(name) {
  var norm = normalizeCategoryText(name)
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\\s_\\-/]+/g, '');
  if (norm.indexOf('ال') === 0 && norm.length > 4) {
    norm = norm.substring(2);
  }
  norm = norm.replace(/مايك/g, 'ميك');
  if (norm.length > 4 && (norm.slice(-2) === 'ات' || norm.slice(-2) === 'ون' || norm.slice(-2) === 'ين')) {
    norm = norm.slice(0, -2);
  } else if (norm.length > 3 && norm.slice(-1) === 'ه') {
    norm = norm.slice(0, -1);
  }
  return norm;
}

// كشف التصنيفات المتشابهة (مثل: مبرد / مبردات، ماوس / ماوسات، ميكروفونات / مايكروفونات) للعرض الإداري فقط
function detectSimilarCategories(items) {
  if (!Array.isArray(items) || items.length < 2) return [];
  var parent = [];
  for (var i = 0; i < items.length; i++) parent.push(i);

  function findRoot(x) {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  }
  function unionIdx(a, b) {
    var ra = findRoot(a);
    var rb = findRoot(b);
    if (ra !== rb) parent[rb] = ra;
  }

  var keys = [];
  var reasons = {};
  for (var k = 0; k < items.length; k++) {
    keys.push(getCategorySimilarityKey(items[k].name));
  }

  for (var i = 0; i < items.length; i++) {
    for (var j = i + 1; j < items.length; j++) {
      var k1 = keys[i];
      var k2 = keys[j];
      if (!k1 || !k2) continue;

      var matchedReason = '';
      if (k1 === k2) {
        matchedReason = 'تشابه في الجذر أو صيغة المفرد والجمع / الهمزات';
      } else if (k1.length >= 4 && k2.length >= 4) {
        var dist = computeCategoryLevenshtein(k1, k2);
        if (dist <= 1) {
          matchedReason = 'اختلاف إملائي طفيف في الاسم';
        }
      }

      if (matchedReason) {
        unionIdx(i, j);
        reasons[findRoot(i)] = matchedReason;
      }
    }
  }

  var groupsMap = {};
  for (var idx = 0; idx < items.length; idx++) {
    var root = findRoot(idx);
    if (!groupsMap[root]) groupsMap[root] = [];
    groupsMap[root].push(items[idx]);
  }

  var similarGroups = [];
  for (var rKey in groupsMap) {
    if (groupsMap.hasOwnProperty(rKey) && groupsMap[rKey].length >= 2) {
      var grp = groupsMap[rKey];
      similarGroups.push({
        key: keys[Number(rKey)] || ('group-' + rKey),
        reason: reasons[rKey] || 'تصنيفات متقاربة قد تكون مكررة',
        categories: grp.map(function(c) {
          return {
            id: c.id,
            name: c.name,
            productCount: Number(c.productCount) || 0,
            status: c.status
          };
        })
      });
    }
  }

  return similarGroups;
}

// دالة المزامنة الشاملة بين عمود C في ورقة "المنتجات" وورقة "أقسام وتصنيفات المنتجات" وحساب Product Count
function syncCategoriesWithProducts(ss) {
  var catSheet = ensureCategoriesSheet(ss);
  ensureCategoriesHeaders(catSheet);

  var prodStats = extractProductCategoriesAndCounts(ss);
  var rows = catSheet.getDataRange().getValues();
  var nowStr = formatCategoryTimestamp(new Date());

  var existingNormMap = {};
  var maxOrder = 0;
  var updatedCountRows = 0;
  var addedFromProducts = [];

  for (var r = 1; r < rows.length; r++) {
    var rowVals = rows[r];
    var rName = String(rowVals[1] || '').trim().replace(/\\s+/g, ' ');
    if (!rName) continue;

    var rId = String(rowVals[0] || '').trim();
    var rSlug = String(rowVals[2] || '').trim();
    var rStatus = String(rowVals[3] || '').trim();
    var rOrder = Number(rowVals[4]);
    var rCreated = String(rowVals[5] || '').trim();
    var rUpdated = String(rowVals[6] || '').trim();
    var oldCountCell = rowVals.length >= 8 ? rowVals[7] : '';

    var needsRowFix = false;
    if (!rId) {
      rId = 'cat-' + new Date().getTime() + '-' + (r + 100);
      needsRowFix = true;
    }
    if (!rSlug) {
      rSlug = generateCategorySlug(rName, r);
      needsRowFix = true;
    }
    if (!rStatus) {
      rStatus = 'نشط';
      needsRowFix = true;
    }
    if (isNaN(rOrder) || rOrder <= 0) {
      rOrder = r;
      needsRowFix = true;
    }
    if (!rCreated) {
      rCreated = nowStr;
      needsRowFix = true;
    }
    if (!rUpdated) {
      rUpdated = nowStr;
      needsRowFix = true;
    }

    if (rOrder > maxOrder) maxOrder = rOrder;

    var norm = normalizeCategoryText(rName);
    existingNormMap[norm] = true;

    var realCount = prodStats.countsByNorm[norm] || 0;
    var oldCountNum = oldCountCell === '' || oldCountCell === undefined ? -1 : Number(oldCountCell);

    if (needsRowFix) {
      catSheet.getRange(r + 1, 1, 1, 8).setValues([[
        rId, rName, rSlug, rStatus, rOrder, rCreated, (oldCountNum !== realCount ? nowStr : rUpdated), realCount
      ]]);
      if (oldCountNum !== realCount) updatedCountRows++;
    } else if (oldCountNum !== realCount) {
      catSheet.getRange(r + 1, 7).setValue(nowStr);
      catSheet.getRange(r + 1, 8).setValue(realCount);
      updatedCountRows++;
    }
  }

  // إضافة أي تصنيف حقيقي موجود في عمود C من ورقة "المنتجات" وغير مسجل بعد في ورقة التصنيفات
  var baseTs = new Date().getTime();
  var newRowsToAppend = [];
  for (var u = 0; u < prodStats.uniqueCategories.length; u++) {
    var uCat = prodStats.uniqueCategories[u];
    if (!existingNormMap[uCat.norm]) {
      existingNormMap[uCat.norm] = true;
      maxOrder = maxOrder + 1;
      var newCatId = 'cat-' + baseTs + '-' + (100 + u);
      newRowsToAppend.push([
        newCatId,
        uCat.name,
        generateCategorySlug(uCat.name, maxOrder),
        'نشط',
        maxOrder,
        nowStr,
        nowStr,
        uCat.count
      ]);
      addedFromProducts.push(uCat.name);
    }
  }

  if (newRowsToAppend.length > 0) {
    var startRow = catSheet.getLastRow() + 1;
    catSheet.getRange(startRow, 1, newRowsToAppend.length, 8).setValues(newRowsToAppend);
  }

  if (catSheet.getLastRow() > 1) {
    PropertiesService.getDocumentProperties().setProperty('rtg_categories_sheet_initialized', 'true');
  }

  var updatedItems = getAllCategories(ss);
  var similarGroups = detectSimilarCategories(updatedItems);

  var summaryParts = ['تمت مزامنة ' + updatedItems.length + ' تصنيف من Google Sheets'];
  if (addedFromProducts.length > 0) {
    summaryParts.push('وإضافة ' + addedFromProducts.length + ' تصنيف جديد مكتشف من عمود المنتجات');
  }
  summaryParts.push('مع تحديث عدد المنتجات (فحص ' + prodStats.totalProducts + ' منتج).');

  return {
    status: 'success',
    message: summaryParts.join(' '),
    categories: updatedItems,
    categoryItems: updatedItems,
    addedFromProducts: addedFromProducts,
    updatedCounts: updatedCountRows,
    totalProductsScanned: prodStats.totalProducts,
    similarGroups: similarGroups
  };
}

// دالة الدمج اليدوي لتصنيفين متشابهين (لا تعمل تلقائياً أبداً، بل بطلب وموافقة صريحة من الأدمن)
function mergeCategoriesRecord(ss, sourceId, targetId) {
  var catSheet = ensureCategoriesSheet(ss);
  ensureCategoriesHeaders(catSheet);

  var sId = String(sourceId || '').trim();
  var tId = String(targetId || '').trim();
  if (!sId || !tId) {
    return { status: 'error', message: 'يجب تحديد التصنيف المصدر والتصنيف الهدف لإتمام الدمج' };
  }
  if (sId === tId) {
    return { status: 'error', message: 'لا يمكن دمج التصنيف مع نفسه' };
  }

  var rows = catSheet.getDataRange().getValues();
  var srcRowIdx = -1;
  var srcName = '';
  var tgtName = '';

  for (var i = 1; i < rows.length; i++) {
    var rId = String(rows[i][0] || '').trim();
    if (rId === sId) {
      srcRowIdx = i + 1;
      srcName = String(rows[i][1] || '').trim();
    } else if (rId === tId) {
      tgtName = String(rows[i][1] || '').trim();
    }
  }

  if (srcRowIdx === -1 || !srcName) {
    return { status: 'error', message: 'لم يتم العثور على التصنيف المراد دمجه وإزالته' };
  }
  if (!tgtName) {
    return { status: 'error', message: 'لم يتم العثور على التصنيف الهدف المراد الإبقاء عليه' };
  }

  // نقل جميع المنتجات في العمود C من الاسم القديم إلى الاسم الهدف
  var movedProductsCount = 0;
  var prodSheet = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
  if (prodSheet && prodSheet.getLastRow() > 1) {
    var colMap = getProductColumnMap(prodSheet);
    var pRows = prodSheet.getDataRange().getValues();
    var srcNorm = normalizeCategoryText(srcName);
    for (var p = 1; p < pRows.length; p++) {
      var pCatNorm = normalizeCategoryText(pRows[p][colMap.category]);
      if (pCatNorm && pCatNorm === srcNorm) {
        prodSheet.getRange(p + 1, colMap.category + 1).setValue(tgtName);
        movedProductsCount++;
      }
    }
  }

  // حذف التصنيف المكرر بعد نقل المنتجات بنجاح
  catSheet.deleteRow(srcRowIdx);

  // إعادة حساب الأعداد والتصنيفات المتشابهة
  var syncAfter = syncCategoriesWithProducts(ss);

  return {
    status: 'success',
    message: 'تم دمج التصنيف "' + srcName + '" في "' + tgtName + '" بنجاح (تم تحديث ' + movedProductsCount + ' منتج).',
    movedProductsCount: movedProductsCount,
    categories: syncAfter.categories,
    categoryItems: syncAfter.categoryItems,
    similarGroups: syncAfter.similarGroups
  };
}

// 3. دالة التحقق من عدم تكرار التصنيف
function isDuplicateCategoryName(catSheet, name, excludeId) {
  var targetNorm = normalizeCategoryText(name);
  if (!targetNorm) return true;
  var rows = catSheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    var rowId = String(rows[i][0] || '').trim();
    var rowName = normalizeCategoryText(rows[i][1]);
    if (rowName && rowName === targetNorm) {
      if (!excludeId || rowId !== String(excludeId).trim()) {
        return true;
      }
    }
  }
  return false;
}

// 4. دالة جلب جميع التصنيفات مع عدد المنتجات الحقيقي لكل تصنيف
function getAllCategories(ss) {
  var catSheet = ensureCategoriesSheet(ss);
  var rows = catSheet.getDataRange().getValues();
  var prodStats = extractProductCategoriesAndCounts(ss);
  var items = [];

  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    var name = String(r[1] || '').trim().replace(/\\s+/g, ' ');
    if (!name) continue;
    var id = String(r[0] || '').trim() || ('cat-row-' + (i + 1));

    var statusRaw = String(r[3] || 'نشط').trim();
    var statusVal = (statusRaw === 'غير نشط' || statusRaw.toLowerCase() === 'inactive') ? 'غير نشط' : 'نشط';
    var sortVal = Number(r[4]);
    if (isNaN(sortVal) || sortVal <= 0) sortVal = i;

    var norm = normalizeCategoryText(name);
    var liveCount = prodStats.countsByNorm[norm] !== undefined
      ? prodStats.countsByNorm[norm]
      : (Number(r[7]) || 0);

    items.push({
      id: id,
      name: name,
      slug: String(r[2] || '').trim() || generateCategorySlug(name, i),
      status: statusVal,
      sortOrder: sortVal,
      createdAt: String(r[5] || ''),
      updatedAt: String(r[6] || ''),
      productCount: liveCount
    });
  }

  items.sort(function(a, b) {
    return a.sortOrder - b.sortOrder;
  });

  return items;
}

// 5. دالة إضافة تصنيف جديد
function addCategoryRecord(ss, data) {
  var catSheet = ensureCategoriesSheet(ss);
  ensureCategoriesHeaders(catSheet);
  var name = String((data && data.name) || '').trim().replace(/\\s+/g, ' ');

  if (!name) {
    return { status: 'error', message: 'اسم التصنيف مطلوب ولا يمكن أن يكون فارغاً' };
  }
  if (name === 'الكل') {
    return { status: 'error', message: 'لا يمكن إنشاء تصنيف باسم "الكل" لأنه محجوز للعرض الشامل' };
  }
  if (isDuplicateCategoryName(catSheet, name, null)) {
    return { status: 'error', message: 'التصنيف "' + name + '" موجود بالفعل ولا يمكن تكراره' };
  }

  var existing = getAllCategories(ss);
  var maxOrder = 0;
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].sortOrder > maxOrder) maxOrder = existing[i].sortOrder;
  }

  var prodStats = extractProductCategoriesAndCounts(ss);
  var initialCount = prodStats.countsByNorm[normalizeCategoryText(name)] || 0;

  var newId = 'cat-' + new Date().getTime() + '-' + Math.floor(Math.random() * 900 + 100);
  var slug = String((data && data.slug) || '').trim() || generateCategorySlug(name, maxOrder + 1);
  var statusVal = (data && data.status === 'غير نشط') ? 'غير نشط' : 'نشط';
  var sortOrder = (data && Number(data.sortOrder) > 0) ? Number(data.sortOrder) : (maxOrder + 1);
  var nowStr = formatCategoryTimestamp(new Date());

  catSheet.appendRow([newId, name, slug, statusVal, sortOrder, nowStr, nowStr, initialCount]);

  var updatedList = getAllCategories(ss);
  var createdItem = null;
  for (var k = 0; k < updatedList.length; k++) {
    if (updatedList[k].id === newId) {
      createdItem = updatedList[k];
      break;
    }
  }

  return {
    status: 'success',
    message: 'تمت إضافة التصنيف "' + name + '" إلى Google Sheets بنجاح',
    category: createdItem,
    categories: updatedList,
    similarGroups: detectSimilarCategories(updatedList)
  };
}

// 6. دالة تعديل تصنيف موجود (مع تحديث المنتجات المرتبطة عند تغيير الاسم للحفاظ على الترابط)
function updateCategoryRecord(ss, id, data) {
  var catSheet = ensureCategoriesSheet(ss);
  ensureCategoriesHeaders(catSheet);
  var targetId = String(id || '').trim();
  if (!targetId) {
    return { status: 'error', message: 'معرف التصنيف مطلوب للتعديل' };
  }

  var rows = catSheet.getDataRange().getValues();
  var foundRow = -1;
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim() === targetId) {
      foundRow = i + 1;
      break;
    }
  }

  if (foundRow === -1) {
    return { status: 'error', message: 'لم يتم العثور على التصنيف المطلوب تعديله' };
  }

  var existingRow = rows[foundRow - 1];
  var oldName = String(existingRow[1] || '').trim();
  var newName = (data && data.name !== undefined) ? String(data.name).trim().replace(/\\s+/g, ' ') : oldName;
  if (!newName) {
    return { status: 'error', message: 'اسم التصنيف لا يمكن أن يكون فارغاً' };
  }
  if (newName === 'الكل') {
    return { status: 'error', message: 'لا يمكن استخدام الاسم المحجوز "الكل"' };
  }
  if (isDuplicateCategoryName(catSheet, newName, targetId)) {
    return { status: 'error', message: 'يوجد تصنيف آخر بنفس الاسم "' + newName + '"' };
  }

  // إذا تغير اسم التصنيف، حدّث عمود C للمنتجات المرتبطة بالاسم القديم تلقائياً
  if (oldName && oldName !== newName) {
    var prodSheet = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
    if (prodSheet && prodSheet.getLastRow() > 1) {
      var colMap = getProductColumnMap(prodSheet);
      var pRows = prodSheet.getDataRange().getValues();
      var oldNorm = normalizeCategoryText(oldName);
      for (var p = 1; p < pRows.length; p++) {
        if (normalizeCategoryText(pRows[p][colMap.category]) === oldNorm) {
          prodSheet.getRange(p + 1, colMap.category + 1).setValue(newName);
        }
      }
    }
  }

  var prodStats = extractProductCategoriesAndCounts(ss);
  var newCount = prodStats.countsByNorm[normalizeCategoryText(newName)] || 0;

  var newSlug = (data && data.slug !== undefined && String(data.slug).trim())
    ? String(data.slug).trim()
    : (String(existingRow[2] || '').trim() || generateCategorySlug(newName, foundRow));
  var newStatus = (data && data.status !== undefined)
    ? (data.status === 'غير نشط' ? 'غير نشط' : 'نشط')
    : (String(existingRow[3] || 'نشط').trim() === 'غير نشط' ? 'غير نشط' : 'نشط');
  var newSortOrder = (data && data.sortOrder !== undefined && Number(data.sortOrder) > 0)
    ? Number(data.sortOrder)
    : (Number(existingRow[4]) || (foundRow - 1));
  var createdAt = String(existingRow[5] || formatCategoryTimestamp(new Date()));
  var updatedAt = formatCategoryTimestamp(new Date());

  catSheet.getRange(foundRow, 1, 1, 8).setValues([[
    targetId,
    newName,
    newSlug,
    newStatus,
    newSortOrder,
    createdAt,
    updatedAt,
    newCount
  ]]);

  var updatedList = getAllCategories(ss);
  var updatedItem = null;
  for (var k = 0; k < updatedList.length; k++) {
    if (updatedList[k].id === targetId) {
      updatedItem = updatedList[k];
      break;
    }
  }

  return {
    status: 'success',
    message: 'تم تحديث بيانات التصنيف "' + newName + '" بنجاح',
    category: updatedItem,
    categories: updatedList,
    similarGroups: detectSimilarCategories(updatedList)
  };
}

// 7. دالة حذف تصنيف (مع الحماية ومنع الحذف إذا كانت هناك منتجات مرتبطة به)
function deleteCategoryRecord(ss, id) {
  var catSheet = ensureCategoriesSheet(ss);
  var targetId = String(id || '').trim();
  if (!targetId) {
    return { status: 'error', message: 'معرف التصنيف مطلوب للحذف' };
  }

  var rows = catSheet.getDataRange().getValues();
  var foundRow = -1;
  var catName = '';
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim() === targetId) {
      foundRow = i + 1;
      catName = String(rows[i][1] || '').trim();
      break;
    }
  }

  if (foundRow === -1) {
    return { status: 'error', message: 'التصنيف غير موجود أو تم حذفه مسبقاً' };
  }

  // فحص المنتجات المرتبطة بهذا التصنيف في ورقة المنتجات
  var prodSheet = findSheet(ss, ['المنتجات', 'منتجات', 'السلع', 'باقة شدات والمنتجات', 'Products']) || ss.getSheetByName('المنتجات');
  var linkedCount = 0;
  if (prodSheet && prodSheet.getLastRow() > 1) {
    var colMap = getProductColumnMap(prodSheet);
    var pRows = prodSheet.getDataRange().getValues();
    var targetCatNorm = normalizeCategoryText(catName);
    for (var p = 1; p < pRows.length; p++) {
      var pId = String(pRows[p][colMap.id] || '').trim();
      var pName = String(pRows[p][colMap.name] || '').trim();
      var pCatNorm = normalizeCategoryText(pRows[p][colMap.category]);
      if ((pId || pName) && pCatNorm === targetCatNorm) {
        linkedCount++;
      }
    }
  }

  if (linkedCount > 0) {
    return {
      status: 'error',
      code: 'CATEGORY_HAS_PRODUCTS',
      linkedProductsCount: linkedCount,
      message: 'لا يمكن حذف تصنيف "' + catName + '" لأنه مرتبط بعدد (' + linkedCount + ') منتج في المتجر. يرجى تعديل تصنيف تلك المنتجات أولاً قبل الحذف.'
    };
  }

  catSheet.deleteRow(foundRow);
  try {
    PropertiesService.getDocumentProperties().setProperty('rtg_categories_sheet_initialized', 'true');
  } catch (propErr) {}
  var updatedAfterDel = getAllCategories(ss);
  syncCategoriesSettingsBackup(ss, updatedAfterDel);

  return {
    status: 'success',
    message: 'تم حذف التصنيف "' + catName + '" بأمان من Google Sheets',
    categories: updatedAfterDel,
    similarGroups: detectSimilarCategories(updatedAfterDel)
  };
}

// 8. دالة تغيير حالة التصنيف (نشط / غير نشط)
function toggleCategoryStatusRecord(ss, id, newStatus) {
  var catSheet = ensureCategoriesSheet(ss);
  ensureCategoriesHeaders(catSheet);
  var targetId = String(id || '').trim();
  if (!targetId) {
    return { status: 'error', message: 'معرف التصنيف مطلوب لتغيير الحالة' };
  }

  var rows = catSheet.getDataRange().getValues();
  var foundRow = -1;
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim() === targetId) {
      foundRow = i + 1;
      break;
    }
  }

  if (foundRow === -1) {
    return { status: 'error', message: 'التصنيف غير موجود' };
  }

  var currentStatus = String(rows[foundRow - 1][3] || 'نشط').trim();
  var finalStatus = newStatus
    ? (newStatus === 'غير نشط' ? 'غير نشط' : 'نشط')
    : (currentStatus === 'نشط' ? 'غير نشط' : 'نشط');

  var updatedAt = formatCategoryTimestamp(new Date());
  catSheet.getRange(foundRow, 4).setValue(finalStatus);
  catSheet.getRange(foundRow, 7).setValue(updatedAt);

  var updatedList = getAllCategories(ss);
  var updatedItem = null;
  for (var k = 0; k < updatedList.length; k++) {
    if (updatedList[k].id === targetId) {
      updatedItem = updatedList[k];
      break;
    }
  }

  return {
    status: 'success',
    message: 'تم تغيير حالة التصنيف إلى "' + finalStatus + '" بنجاح',
    category: updatedItem,
    categories: updatedList,
    similarGroups: detectSimilarCategories(updatedList)
  };
}

// 9. دالة إعادة ترتيب التصنيفات
function reorderCategoriesRecord(ss, orderedItems) {
  var catSheet = ensureCategoriesSheet(ss);
  ensureCategoriesHeaders(catSheet);
  if (!Array.isArray(orderedItems) || orderedItems.length === 0) {
    return { status: 'error', message: 'قائمة الترتيب الجديدة فارغة' };
  }

  var rows = catSheet.getDataRange().getValues();
  var orderMap = {};
  for (var i = 0; i < orderedItems.length; i++) {
    var item = orderedItems[i];
    if (typeof item === 'string') {
      orderMap[String(item).trim()] = i + 1;
    } else if (item && item.id) {
      orderMap[String(item.id).trim()] = Number(item.sortOrder) > 0 ? Number(item.sortOrder) : (i + 1);
    }
  }

  var updatedAt = formatCategoryTimestamp(new Date());
  for (var r = 1; r < rows.length; r++) {
    var rowId = String(rows[r][0] || '').trim();
    if (orderMap[rowId] !== undefined) {
      catSheet.getRange(r + 1, 5).setValue(orderMap[rowId]);
      catSheet.getRange(r + 1, 7).setValue(updatedAt);
    }
  }

  var reorderedList = getAllCategories(ss);
  return {
    status: 'success',
    message: 'تم حفظ الترتيب الجديد للتصنيفات في Google Sheets بنجاح',
    categories: reorderedList,
    similarGroups: detectSimilarCategories(reorderedList)
  };
}

function createJsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

// =========================================================================
// قائمة Google Sheets والزر السريع لتنظيم الصفحات مع الحفاظ على جميع الأوراق والبيانات
// =========================================================================

function onOpen(e) {
  try {
    var ui = SpreadsheetApp.getUi();
    ui.createMenu('⚡ RTG Gear X')
      .addItem('🛠️ فتح نافذة الزر السريع لتنظيم الصفحات', 'showRtgOrganizerModal')
      .addItem('✨ تنظيم ومواءمة الصفحات مع حفظ البيانات', 'rtgQuickOrganizeFromMenu')
      .addSeparator()
      .addItem('📊 مزامنة تصنيفات المنتجات الآن', 'rtgSyncCategoriesFromMenu')
      .addToUi();
  } catch (err) {}
}

function showRtgOrganizerModal() {
  var htmlContent =
    '<!DOCTYPE html>' +
    '<html dir="rtl" lang="ar">' +
    '<head>' +
    '<meta charset="utf-8">' +
    '<style>' +
    '  * { box-sizing: border-box; font-family: Tahoma, Arial, sans-serif; }' +
    '  body { margin: 0; padding: 16px; background: #0b0c10; color: #f8fafc; direction: rtl; }' +
    '  .card { background: #12141e; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; padding: 18px; }' +
    '  .badge { display: inline-block; background: rgba(239,68,68,0.15); color: #fca5a5; border: 1px solid rgba(239,68,68,0.35); padding: 4px 10px; border-radius: 8px; font-size: 11px; font-weight: bold; margin-bottom: 10px; }' +
    '  h2 { margin: 0 0 8px 0; font-size: 17px; font-weight: 800; color: #ffffff; }' +
    '  p.desc { margin: 0 0 14px 0; font-size: 12px; color: #cbd5e1; line-height: 1.6; }' +
    '  ul.steps { margin: 0 0 16px 0; padding: 0 18px 0 0; font-size: 12px; color: #e2e8f0; line-height: 1.7; }' +
    '  ul.steps li { margin-bottom: 4px; }' +
    '  .btn-main { width: 100%; border: none; border-radius: 12px; padding: 13px 16px; font-size: 13px; font-weight: bold; color: #ffffff; cursor: pointer; background: linear-gradient(135deg, #dc2626, #ef4444); box-shadow: 0 8px 20px rgba(220,38,38,0.35); transition: opacity 0.2s; }' +
    '  .btn-main:hover { opacity: 0.92; }' +
    '  .btn-main:disabled { opacity: 0.6; cursor: wait; }' +
    '  .report { display: none; margin-top: 14px; padding: 12px; border-radius: 12px; font-size: 12px; line-height: 1.7; }' +
    '  .report.ok { display: block; background: rgba(16,185,129,0.12); border: 1px solid rgba(16,185,129,0.35); color: #a7f3d0; }' +
    '  .report.err { display: block; background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.35); color: #fecaca; }' +
    '  .stat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin-top: 8px; }' +
    '  .stat-box { background: rgba(0,0,0,0.28); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 6px 8px; font-size: 11px; color: #f8fafc; }' +
    '  .stat-box strong { color: #34d399; }' +
    '  .btn-close { margin-top: 10px; width: 100%; padding: 8px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.06); color: #e2e8f0; cursor: pointer; font-size: 12px; font-weight: bold; }' +
    '</style>' +
    '</head>' +
    '<body>' +
    '  <div class="card">' +
    '    <div class="badge">RTG GEAR X • مواءمة Google Sheets</div>' +
    '    <h2>تنظيم وهيكلة الصفحات مع لوحة الأدمن</h2>' +
    '    <p class="desc">بضغطة واحدة سيتم ضبط ملف الشيت بالكامل وحفظه ليتطابق مع متجر ولوحة تحكم RTG Gear X:</p>' +
    '    <ul class="steps">' +
    '      <li>إضافة الأوراق الرسمية والأعمدة الناقصة مع إبقاء الأوراق والبيانات الموجودة محفوظة.</li>' +
    '      <li>إضافة الأعمدة الناقصة (الظهور بالموقع والمبيعات) مع بقاء عمود المخزون (I) كما هو.</li>' +
    '      <li>الاحتفاظ بالأوراق الإضافية والمكررة والفارغة دون حذفها.</li>' +
    '      <li>توحيد العناوين الداكنة وتجميد الصف الأول وترتيب التبويبات الـ 9 الرسمية (شاملة أمان الأدمن) وحفظها.</li>' +
    '    </ul>' +
    '    <button id="runBtn" class="btn-main" onclick="runOrganizer()">⚡ تنظيم الصفحات مع حفظ البيانات</button>' +
    '    <div id="reportBox" class="report"></div>' +
    '    <button class="btn-close" onclick="google.script.host.close()">إغلاق النافذة</button>' +
    '  </div>' +
    '  <script>' +
    '    function runOrganizer() {' +
    '      var btn = document.getElementById("runBtn");' +
    '      var box = document.getElementById("reportBox");' +
    '      btn.disabled = true;' +
    '      btn.innerText = "⏳ جاري ترتيب الصفحات وحفظ البيانات...";' +
    '      box.className = "report";' +
    '      box.innerHTML = "";' +
    '      google.script.run' +
    '        .withSuccessHandler(function(res) {' +
    '          btn.disabled = false;' +
    '          btn.innerText = "✅ تم التنظيم مع حفظ البيانات — اضغط للتشغيل مجدداً";' +
    '          if (!res || res.status !== "success") {' +
    '            box.className = "report err";' +
    '            box.innerText = (res && res.message) ? res.message : "حدث خطأ غير متوقع";' +
    '            return;' +
    '          }' +
    '          var keptTxt = (res.keptExtraSheets && res.keptExtraSheets.length > 0) ? res.keptExtraSheets.join("، ") : "لا توجد أوراق إضافية";' +
    '          box.className = "report ok";' +
    '          box.innerHTML =' +
    '            "<strong>تمت مواءمة الملف وحفظه بالكامل!</strong>" +' +
    '            "<div class=\\'stat-grid\\'>" +' +
    '              "<div class=\\'stat-box\\'>أوراق رسمية جاهزة: <strong>" + (res.officialCount || 9) + "</strong></div>" +' +
    '              "<div class=\\'stat-box\\'>صفوف مدمجة: <strong>" + (res.mergedRows || 0) + "</strong></div>" +' +
    '              "<div class=\\'stat-box\\'>أعمدة مضافة: <strong>" + (res.upgradedColumns || 0) + "</strong></div>" +' +
    '              "<div class=\\'stat-box\\'>أوراق إضافية محفوظة: <strong>" + (res.keptExtraSheets ? res.keptExtraSheets.length : 0) + "</strong></div>" +' +
    '            "</div>" +' +
    '            "<div style=\\'margin-top:8px;font-size:11px;color:#cbd5e1;\\'>الأوراق الإضافية التي بقيت محفوظة: " + keptTxt + "</div>";' +
    '        })' +
    '        .withFailureHandler(function(err) {' +
    '          btn.disabled = false;' +
    '          btn.innerText = "⚡ تنظيم الصفحات مع حفظ البيانات";' +
    '          box.className = "report err";' +
    '          box.innerText = "تعذر التنفيذ: " + (err && err.message ? err.message : err);' +
    '        })' +
    '        .rtgOrganizeAndSyncSheetsFromUi();' +
    '    }' +
    '  </script>' +
    '</body>' +
    '</html>';

  var html = HtmlService.createHtmlOutput(htmlContent)
    .setWidth(470)
    .setHeight(435);
  SpreadsheetApp.getUi().showModalDialog(html, 'RTG GEAR X — تنظيم صفحات Google Sheets');
}

function rtgQuickOrganizeFromMenu() {
  var ui = SpreadsheetApp.getUi();
  var confirm = ui.alert(
    'تنظيم ومواءمة الصفحات مع لوحة الأدمن',
    'ستتم إضافة الأوراق والأعمدة الرسمية الناقصة وتنسيقها. ستبقى كل الأوراق والصفوف الموجودة محفوظة، ولن يحذف هذا التنظيم أي ورقة أو صف.\\n\\nهل تريد المتابعة؟',
    ui.ButtonSet.YES_NO
  );
  if (confirm !== ui.Button.YES) return;

  var res = rtgOrganizeAndSyncSheets();
  var lines = [
    '✅ تم تنظيم الصفحات ومواءمتها وحفظها بنجاح!',
    '• الأوراق الرسمية الجاهزة: ' + (res.officialCount || 9),
    '• أوراق جديدة أُنشئت: ' + (res.createdSheets.length > 0 ? res.createdSheets.join('، ') : 'لا يوجد'),
    '• أعمدة ناقصة تمت إضافتها: ' + res.upgradedColumns,
    '• صفوف مدمجة من أوراق بديلة: ' + res.mergedRows,
    '• أوراق إضافية بقيت محفوظة: ' + (res.keptExtraSheets.length > 0 ? res.keptExtraSheets.join('، ') : 'لا يوجد')
  ];
  if (res.keptExtraSheets && res.keptExtraSheets.length > 0) {
    lines.push('• أوراق إضافية غير فارغة تم الإبقاء عليها حفاظاً على بياناتها: ' + res.keptExtraSheets.join('، '));
  }
  ui.alert('اكتمل التنظيم بنجاح', lines.join('\\n'), ui.ButtonSet.OK);
}

function rtgSyncCategoriesFromMenu() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var res = syncCategoriesWithProducts(ss);
  SpreadsheetApp.flush();
  SpreadsheetApp.getUi().alert('مزامنة التصنيفات', res.message || 'تمت المزامنة بنجاح', SpreadsheetApp.getUi().ButtonSet.OK);
}

function rtgOrganizeAndSyncSheetsFromUi() {
  return rtgOrganizeAndSyncSheets();
}

function rtgNormalizeSheetNameKey(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\\s_\\-]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

function rtgIsSheetBlankPlaceholder(sheet) {
  if (!sheet) return false;
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) return true;
  if (lastRow > 5) return false;
  var vals = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  for (var r = 0; r < vals.length; r++) {
    for (var c = 0; c < vals[r].length; c++) {
      if (String(vals[r][c] || '').trim() !== '') return false;
    }
  }
  return true;
}

function rtgFindExactOrAliasSheet(ss, canonicalName, aliases, reservedNamesMap) {
  var exact = ss.getSheetByName(canonicalName);
  if (exact) return exact;

  var all = ss.getSheets();
  var normCanonical = rtgNormalizeSheetNameKey(canonicalName);
  for (var i = 0; i < all.length; i++) {
    var shName = all[i].getName();
    if (reservedNamesMap && reservedNamesMap[shName]) continue;
    if (rtgNormalizeSheetNameKey(shName) === normCanonical) {
      return all[i];
    }
  }

  for (var a = 0; a < aliases.length; a++) {
    var normAlias = rtgNormalizeSheetNameKey(aliases[a]);
    for (var s = 0; s < all.length; s++) {
      var candName = all[s].getName();
      if (reservedNamesMap && reservedNamesMap[candName]) continue;
      if (rtgNormalizeSheetNameKey(candName) === normAlias) {
        return all[s];
      }
    }
  }
  return null;
}

function rtgCollectMatchingAliasSheets(ss, canonicalName, aliases, canonicalSet) {
  var matches = [];
  var all = ss.getSheets();
  var targetKeys = {};
  targetKeys[rtgNormalizeSheetNameKey(canonicalName)] = true;
  for (var a = 0; a < aliases.length; a++) {
    targetKeys[rtgNormalizeSheetNameKey(aliases[a])] = true;
  }

  for (var i = 0; i < all.length; i++) {
    var sh = all[i];
    var shName = sh.getName();
    if (shName === canonicalName) continue;
    if (canonicalSet && canonicalSet[shName]) continue;
    var k = rtgNormalizeSheetNameKey(shName);
    if (targetKeys[k]) {
      matches.push(sh);
    }
  }
  return matches;
}

function rtgEnsureTrailingHeaders(sheet, expectedHeaders) {
  if (!sheet || !expectedHeaders || expectedHeaders.length === 0) return 0;
  var addedCount = 0;
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();

  if (lastRow === 0 || lastCol === 0) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
    return expectedHeaders.length;
  }

  if (lastCol < expectedHeaders.length) {
    for (var colIdx = lastCol + 1; colIdx <= expectedHeaders.length; colIdx++) {
      sheet.getRange(1, colIdx).setValue(expectedHeaders[colIdx - 1]);
      addedCount++;
    }
  }
  return addedCount;
}

function rtgMergeSimpleRowsByKey(sourceSheet, targetSheet, keyCols, minCols) {
  if (!sourceSheet || !targetSheet || sourceSheet.getName() === targetSheet.getName()) return 0;
  if (sourceSheet.getLastRow() <= 1) return 0;

  var srcData = sourceSheet.getDataRange().getValues();
  var tgtData = targetSheet.getLastRow() > 0 ? targetSheet.getDataRange().getValues() : [];
  var seen = {};

  var makeKey = function(row) {
    for (var k = 0; k < keyCols.length; k++) {
      var val = String(row[keyCols[k]] || '').trim().toLowerCase();
      if (val) return k + ':' + val;
    }
    return '';
  };

  for (var t = 1; t < tgtData.length; t++) {
    var tk = makeKey(tgtData[t]);
    if (tk) seen[tk] = true;
  }

  var toAppend = [];
  var colWidth = Math.max(minCols || 1, targetSheet.getLastColumn(), srcData[0].length);
  for (var r = 1; r < srcData.length; r++) {
    var row = srcData[r];
    var hasAny = false;
    for (var c = 0; c < row.length; c++) {
      if (String(row[c] || '').trim() !== '') {
        hasAny = true;
        break;
      }
    }
    if (!hasAny) continue;

    var key = makeKey(row);
    if (key && seen[key]) continue;
    if (key) seen[key] = true;

    var normalizedRow = [];
    for (var col = 0; col < colWidth; col++) {
      normalizedRow.push(col < row.length ? row[col] : '');
    }
    toAppend.push(normalizedRow);
  }

  if (toAppend.length > 0) {
    var startRow = Math.max(targetSheet.getLastRow() + 1, 2);
    targetSheet.getRange(startRow, 1, toAppend.length, colWidth).setValues(toAppend);
  }
  return toAppend.length;
}

function rtgMergeSettingsSheet(sourceSheet, targetSheet) {
  if (!sourceSheet || !targetSheet || sourceSheet.getName() === targetSheet.getName()) return 0;
  if (sourceSheet.getLastRow() <= 1) return 0;

  var srcData = sourceSheet.getDataRange().getValues();
  var tgtData = targetSheet.getLastRow() > 0 ? targetSheet.getDataRange().getValues() : [];
  var existingKeys = {};
  for (var t = 1; t < tgtData.length; t++) {
    var tk = String(tgtData[t][0] || '').trim();
    if (tk) existingKeys[tk] = true;
  }

  var addedObj = {};
  var mergedCount = 0;
  for (var r = 1; r < srcData.length; r++) {
    var k = String(srcData[r][0] || '').trim();
    var v = srcData[r][1];
    if (!k) continue;
    if (k === 'adminPassword' || k === 'adminPasswordHash' || k === 'adminSalt' || k === 'scriptSecret') continue;
    if (!existingKeys[k] && v !== '' && v !== undefined && v !== null) {
      addedObj[k] = v;
      existingKeys[k] = true;
      mergedCount++;
    }
  }
  if (mergedCount > 0) {
    upsertStoreSettingsKeys(targetSheet, addedObj);
  }
  return mergedCount;
}

function rtgMergeLegacyCategoriesToOfficial(sourceSheet, catSheet) {
  if (!sourceSheet || !catSheet || sourceSheet.getName() === catSheet.getName()) return 0;
  if (sourceSheet.getLastRow() <= 1) return 0;

  var srcRows = sourceSheet.getDataRange().getValues();
  var existingRows = catSheet.getDataRange().getValues();
  var existingNorm = {};
  var maxOrder = 0;
  for (var r = 1; r < existingRows.length; r++) {
    var cName = String(existingRows[r][1] || '').trim();
    if (cName) existingNorm[normalizeCategoryText(cName)] = true;
    var ord = Number(existingRows[r][4]) || 0;
    if (ord > maxOrder) maxOrder = ord;
  }

  var nowStr = formatCategoryTimestamp(new Date());
  var baseTs = new Date().getTime();
  var toAppend = [];
  for (var i = 1; i < srcRows.length; i++) {
    var rawName = String(srcRows[i][1] || srcRows[i][0] || '').trim().replace(/\\s+/g, ' ');
    if (!rawName || rawName === 'الكل') continue;
    var norm = normalizeCategoryText(rawName);
    if (!norm || existingNorm[norm]) continue;
    existingNorm[norm] = true;
    maxOrder++;
    toAppend.push([
      'cat-' + baseTs + '-' + (200 + i),
      rawName,
      generateCategorySlug(rawName, maxOrder),
      'نشط',
      maxOrder,
      nowStr,
      nowStr,
      0
    ]);
  }

  if (toAppend.length > 0) {
    var startRow = Math.max(catSheet.getLastRow() + 1, 2);
    catSheet.getRange(startRow, 1, toAppend.length, 8).setValues(toAppend);
  }
  return toAppend.length;
}

function rtgOrganizeAndSyncSheets(ssOpt) {
  var lock = null;
  try {
    lock = LockService.getDocumentLock();
    if (lock) lock.tryLock(25000);
  } catch (lErr) {}

  try {
    var ss = ssOpt || SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) throw new Error('لم يتم العثور على ملف Google Sheets النشط');

    var createdSheets = [];
    var upgradedColumns = 0;
    var mergedRows = 0;
    var keptExtraSheets = [];

    var specs = [
      {
        name: 'المنتجات',
        aliases: ['المنتجات', 'منتجات', 'السلع', 'Products'],
        headers: ['المعرف (ID)', 'اسم المنتج', 'التصنيف', 'السعر (د.ل)', 'السعر القديم', 'رابط الصورة', 'الشارة (Tag)', 'الوصف', 'متوفر؟ (نعم/لا)', 'مميز؟ (نعم/لا)', 'ظاهر بالموقع؟ (نعم/لا)', 'المبيعات (Sales)'],
        mergeType: 'simple',
        keyCols: [0, 1]
      },
      {
        name: 'حسابات ببجي',
        aliases: ['حسابات ببجي', 'حسابات ببجى', 'حسابات PUBG', 'PUBG', 'pubg', 'طلبات بيع الحسابات', 'طلبات بيع حسابات PUBG', 'طلبات بيع حسابات ببجي'],
        headers: [
          'الطابع الزمني / المعرف (ID)',
          'الاسم الثلاثي',
          'اسم الحساب',
          'مستوى الحساب',
          'عدد الميثيك',
          'مستوى السكنات (الشقة/الروم)',
          'عدد الميثيك الذهبي',
          'عدد الأسلحة المطورة',
          'عدد السيارات',
          'عدد الهاشتاجات',
          'الربط / خدمات الربط',
          'السعر (د.ل)',
          'رقم الهاتف',
          'رقم الهاتف المحول منه 5 دينار',
          'فيديو للحساب',
          'تقييم للموقع',
          'متاح للبيع؟ (نعم/لا)',
          'هل يتم عرض هذا الحساب على الموقع؟ (نعم/لا)',
          'الأسلحة المطورة ماكس'
        ],
        mergeType: 'simple',
        keyCols: [0, 2]
      },
      {
        name: 'باقات الشدات',
        aliases: ['باقات الشدات', 'باقة شدات', 'شدات ببجي', 'UC Packages', 'UC'],
        headers: ['المعرف (ID)', 'كمية الشدات (UC)', 'شدات إضافية مجانية (Bonus)', 'السعر الأساسي (د.ل)', 'السعر بعد الخصم/الحسم (د.ل)', 'الشارة (Tag)', 'الأكثر طلباً؟ (نعم/لا)', 'متوفر للشحن؟ (نعم/لا)'],
        mergeType: 'simple',
        keyCols: [0, 1]
      },
      {
        name: 'أسعار التوصيل',
        aliases: ['أسعار التوصيل', 'اسعار التوصيل', 'التوصيل', 'Delivery', 'Delivery Rates'],
        headers: ['المعرف (ID)', 'اسم المدينة / المنطقة', 'المنطقة الجغرافية (Zone)', 'سعر التوصيل (د.ل)', 'العرض النصي للسعر', 'الوقت المتوقع للتسليم', 'ملاحظات'],
        defaultRows: [
          ['tripoli_central', 'داخل طرابلس (وسط البلد والأحياء الرئيسية)', 'داخل طرابلس', '15 - 20', '15 - 20 د.ل', '24 ساعة', 'سوق الجمعة، عين زارة، تاجوراء، جنزور، حي الأندلس'],
          ['karimiya', 'الكريمية / أنجيلة', 'ضواحي طرابلس', '20', '20 د.ل', '24 - 48 ساعة', 'ضواحي طرابلس القريبة'],
          ['swani', 'السواني / قصر بن غشير', 'ضواحي طرابلس', '25', '25 د.ل', '24 - 48 ساعة', 'النواحي الأربعة'],
          ['qarabolli', 'القره بوللي / الخمس / زليتن', 'شرق طرابلس', '25', '25 د.ل', '24 - 48 ساعة', 'الساحل الشرقي'],
          ['maya', 'الماية', 'غرب طرابلس', '25', '25 د.ل', '24 - 48 ساعة', 'غرب طرابلس'],
          ['zawiya', 'الزاوية', 'غرب طرابلس', '25', '25 د.ل', '24 - 48 ساعة', 'غرب طرابلس'],
          ['zwara', 'زوارة', 'غرب طرابلس', '25', '25 د.ل', '24 - 48 ساعة', 'غرب طرابلس'],
          ['matrad', 'المطرد', 'غرب طرابلس', '20', '20 د.ل', '24 - 48 ساعة', 'غرب طرابلس'],
          ['surman', 'صرمان / صبراتة / العجيلات', 'غرب طرابلس', '30', '30 د.ل', '24 - 48 ساعة', 'الساحل الغربي'],
          ['gharyan', 'غريان', 'الجبل الغربي (نفوسة)', '25', '25 د.ل', '24 - 48 ساعة', 'الجبل الغربي'],
          ['yafran', 'يفرن / ككلة / الزنتان / جادو', 'الجبل الغربي (نفوسة)', '35 - 40', '35 - 40 د.ل', '48 ساعة', 'مدن الجبل'],
          ['misrata', 'مصراتة', 'المنطقة الوسطى', '25', '25 د.ل', '24 - 48 ساعة', 'المنطقة الوسطى'],
          ['sirt', 'سرت / أجدابيا', 'المنطقة الوسطى', '30', '30 د.ل', '48 ساعة', 'المنطقة الوسطى'],
          ['benghazi', 'بنغازي', 'المنطقة الشرقية (برقة)', '30', '30 د.ل', '48 ساعة', 'كبرى مدن الشرق'],
          ['bayda', 'البيضاء / المرج / شحات / درنة', 'المنطقة الشرقية (برقة)', '35 - 40', '35 - 40 د.ل', '48 - 72 ساعة', 'الجبل الأخضر'],
          ['tobruk', 'طبرق', 'المنطقة الشرقية (برقة)', '40', '40 د.ل', '48 - 72 ساعة', 'أقصى الشرق'],
          ['sabha', 'سبها', 'المنطقة الجنوبية (فزان)', '35', '35 د.ل', '48 - 72 ساعة', 'عاصمة الجنوب'],
          ['ubari', 'أوباري / مرزق / غات', 'المنطقة الجنوبية (فزان)', '45 - 50', '45 - 50 د.ل', '72 - 96 ساعة', 'الجنوب الغربي'],
          ['kufra', 'جالو / أوجلة / الكفرة', 'الجنوب الشرقي (الواحات والكفرة)', '50', '50 د.ل', '72 - 96 ساعة', 'حوض الواحات']
        ],
        mergeType: 'simple',
        keyCols: [0, 1]
      },
      {
        name: 'الطلبات الواردة',
        aliases: ['الطلبات الواردة', 'طلبات الواردة', 'الطلبات العامة', 'الطلبات', 'طلبات الشراء', 'Orders'],
        headers: ['رقم الطلب', 'التاريخ والوقت', 'نوع الطلب', 'اسم العميل', 'رقم الهاتف', 'المدينة', 'المنطقة', 'طريقة الدفع', 'الإجمالي (د.ل)', 'الحالة', 'تفاصيل العناصر'],
        mergeType: 'simple',
        keyCols: [0, 4]
      },
      {
        name: 'أقسام وتصنيفات المنتجات',
        aliases: ['أقسام وتصنيفات المنتجات', 'تصنيفات المنتجات', 'التصنيفات', 'أقسام المنتجات', 'Categories', 'تصنيفات'],
        headers: CATEGORIES_HEADERS,
        mergeType: 'categories'
      },
      {
        name: 'صفحات التواصل',
        aliases: ['صفحات التواصل', 'روابط التواصل', 'التواصل', 'Social Links', 'Social'],
        headers: ['المعرف', 'اسم المنصة', 'الرابط المباشر (URL)', 'اسم المعرف/الحساب (@Handle)', 'ملاحظات / رقم الهاتف'],
        defaultRows: [
          ['soc-tiktok', 'TikTok', 'https://www.tiktok.com/@rtg_gear_x', '@rtg_gear_x', 'حساب تيك توك الرسمي'],
          ['soc-facebook', 'Facebook', 'https://www.facebook.com/share/18H2vFuhd9/', 'RTG Gear X', 'صفحة فيسبوك الرسمية'],
          ['soc-instagram', 'Instagram', 'https://www.instagram.com/rtg_gear_x', '@rtg_gear_x', 'حساب انستقرام الرسمي'],
          ['soc-whatsapp', 'WhatsApp', 'https://wa.me/218934590635', '+218 93 459 0635', '218934590635'],
          ['soc-phone', 'Phone (هاتف الدعم)', 'tel:0934590635', '0934590635', 'رقم الاتصال المباشر'],
          ['soc-transfer', 'Transfer Phone (رقم تحويل 5 دينار)', 'tel:0943981577', '0943981577', 'رقم استلام رسوم العرض']
        ],
        mergeType: 'simple',
        keyCols: [0, 1]
      },
      {
        name: 'إعدادات المتجر',
        aliases: ['إعدادات المتجر', 'اعدادات المتجر', 'Store Setting', 'Store Settings', 'Settings'],
        headers: ['اسم الإعداد', 'القيمة'],
        defaultRows: [
          ['whatsappNumber', '218934590635'],
          ['phoneDisplay', '+218 93 459 0635'],
          ['supportPhoneAlt', '0934590635'],
          ['transferFeePhone', '0943981577'],
          ['googleFormUrl', 'https://forms.gle/LCS6CgXUWciHH21k8'],
          ['tiktokUrl', 'https://www.tiktok.com/@rtg_gear_x'],
          ['tiktokHandle', '@rtg_gear_x'],
          ['facebookUrl', 'https://www.facebook.com/share/18H2vFuhd9/'],
          ['facebookHandle', 'RTG Gear X'],
          ['instagramUrl', 'https://www.instagram.com/rtg_gear_x'],
          ['instagramHandle', '@rtg_gear_x'],
          ['aboutText', 'متجرك الأول في ليبيا لمعدات الألعاب وشحن الشدات وشراء حسابات ببجي الموثقة.'],
          ['adminUsername', 'admin']
        ],
        mergeType: 'settings'
      },
      {
        name: 'أمان الأدمن',
        aliases: ['أمان الأدمن', 'امان الادمن', 'الأمان', 'Admin Security', 'Admin Auth'],
        headers: ADMIN_SECURITY_HEADERS,
        defaultRows: [
          ['adm-1', 'admin', 'mahmed2005', 'نشط', formatCategoryTimestamp(new Date()), 'بيانات الدخول المبدئية (قابلة للتعديل من صفحة أمان الأدمن بالموقع أو من هنا مباشرة)']
        ],
        mergeType: 'simple',
        keyCols: [0, 1]
      }
    ];

    var canonicalMap = {};
    var canonicalSheets = [];

    // 1. ضمان وجود كل ورقة رسمية (أو إعادة تسمية النسخة البديلة الوحيدة لها للحفاظ على بياناتها)
    for (var s = 0; s < specs.length; s++) {
      var spec = specs[s];
      var primary = rtgFindExactOrAliasSheet(ss, spec.name, spec.aliases, canonicalMap);
      if (!primary) {
        primary = (spec.name === CATEGORIES_SHEET_NAME) ? ensureCategoriesSheet(ss) : ss.insertSheet(spec.name);
        createdSheets.push(spec.name);
      } else if (primary.getName() !== spec.name && !ss.getSheetByName(spec.name)) {
        primary.setName(spec.name);
      }
      canonicalMap[primary.getName()] = true;
      canonicalSheets.push({ spec: spec, sheet: primary });
    }

    // 2. ترقية الأعمدة الناقصة وحقن الافتراضات الآمنة فقط دون مسح البيانات الموجودة
    for (var u = 0; u < canonicalSheets.length; u++) {
      var entry = canonicalSheets[u];
      var sh = entry.sheet;
      var sp = entry.spec;

      if (sp.name === 'المنتجات') {
        upgradedColumns += rtgEnsureTrailingHeaders(sh, sp.headers.slice(0, 10));
        var beforeProdCols = sh.getLastColumn();
        var prodColMap = ensureProductExtraColumns(sh);
        var afterProdCols = sh.getLastColumn();
        if (afterProdCols > beforeProdCols) {
          upgradedColumns += (afterProdCols - beforeProdCols);
        }
        // ملء القيم الافتراضية الآمنة للصفوف الموجودة فقط إذا كانت خلية (ظاهر بالموقع؟) أو (المبيعات) فارغة تماماً
        if (sh.getLastRow() > 1) {
          var pVals = sh.getDataRange().getValues();
          for (var pr = 1; pr < pVals.length; pr++) {
            var hasRowId = String(pVals[pr][prodColMap.id] || '').trim() || String(pVals[pr][prodColMap.name] || '').trim();
            if (!hasRowId) continue;
            if (prodColMap.visible > -1 && String(pVals[pr][prodColMap.visible] || '').trim() === '') {
              sh.getRange(pr + 1, prodColMap.visible + 1).setValue('نعم');
            }
            if (prodColMap.sales > -1 && String(pVals[pr][prodColMap.sales] || '').trim() === '') {
              sh.getRange(pr + 1, prodColMap.sales + 1).setValue(0);
            }
          }
        }
      } else if (sp.name === CATEGORIES_SHEET_NAME) {
        var beforeCatCols = sh.getLastColumn();
        ensureCategoriesHeaders(sh);
        if (sh.getLastColumn() > beforeCatCols) {
          upgradedColumns += (sh.getLastColumn() - beforeCatCols);
        }
      } else {
        upgradedColumns += rtgEnsureTrailingHeaders(sh, sp.headers);
        if (sp.defaultRows && sp.defaultRows.length > 0 && sh.getLastRow() <= 1) {
          sh.getRange(2, 1, sp.defaultRows.length, sp.headers.length).setValues(sp.defaultRows);
        }
        if (sp.name === 'إعدادات المتجر' && sp.defaultRows) {
          var defaultsObj = {};
          var curSetRows = sh.getDataRange().getValues();
          var curSetMap = {};
          for (var sr = 1; sr < curSetRows.length; sr++) {
            var sk = String(curSetRows[sr][0] || '').trim();
            if (sk) curSetMap[sk] = true;
          }
          var missingSetCount = 0;
          for (var d = 0; d < sp.defaultRows.length; d++) {
            var dk = sp.defaultRows[d][0];
            if (!curSetMap[dk]) {
              defaultsObj[dk] = sp.defaultRows[d][1];
              missingSetCount++;
            }
          }
          if (missingSetCount > 0) upsertStoreSettingsKeys(sh, defaultsObj);
        }
      }
    }

    // 3. نسخ البيانات الناقصة من الأوراق البديلة مع الاحتفاظ بأوراق المصدر
    var duplicateSheetsToKeep = [];
    for (var m = 0; m < canonicalSheets.length; m++) {
      var cEntry = canonicalSheets[m];
      var aliasesList = rtgCollectMatchingAliasSheets(ss, cEntry.spec.name, cEntry.spec.aliases, canonicalMap);
      for (var al = 0; al < aliasesList.length; al++) {
        var dupSheet = aliasesList[al];
        if (cEntry.spec.mergeType === 'settings') {
          mergedRows += rtgMergeSettingsSheet(dupSheet, cEntry.sheet);
        } else if (cEntry.spec.mergeType === 'categories') {
          mergedRows += rtgMergeLegacyCategoriesToOfficial(dupSheet, cEntry.sheet);
        } else {
          mergedRows += rtgMergeSimpleRowsByKey(dupSheet, cEntry.sheet, cEntry.spec.keyCols || [0], cEntry.spec.headers.length);
        }
        duplicateSheetsToKeep.push(dupSheet);
      }
    }

    // مزامنة تصنيفات المنتجات الفعلية من عمود C وتحديث Product Count
    syncCategoriesWithProducts(ss);

    // 4. تسجيل الأوراق المكررة والإضافية للاطلاع فقط؛ لا تُحذف أي ورقة
    var keptNameMap = {};
    for (var di = 0; di < duplicateSheetsToKeep.length; di++) {
      var keptDuplicateName = duplicateSheetsToKeep[di].getName();
      if (!canonicalMap[keptDuplicateName] && !keptNameMap[keptDuplicateName]) {
        keptNameMap[keptDuplicateName] = true;
        keptExtraSheets.push(keptDuplicateName);
      }
    }
    var remainingSheets = ss.getSheets();
    for (var rs = 0; rs < remainingSheets.length; rs++) {
      var rem = remainingSheets[rs];
      var remName = rem.getName();
      if (canonicalMap[remName]) continue;
      if (!keptNameMap[remName]) {
        keptNameMap[remName] = true;
        keptExtraSheets.push(remName);
      }
    }

    // 5. توحيد التنسيق واتجاه RTL وتجميد الرأس وترتيب التبويبات الـ 8 الرسمية
    for (var f = 0; f < canonicalSheets.length; f++) {
      var fSheet = canonicalSheets[f].sheet;
      try {
        fSheet.setRightToLeft(true);
      } catch (rtlErr) {}

      var hCols = Math.max(fSheet.getLastColumn(), 1);
      var headerRange = fSheet.getRange(1, 1, 1, hCols);
      headerRange.setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
      try {
        headerRange.setHorizontalAlignment('center').setVerticalAlignment('middle');
        fSheet.setRowHeight(1, 32);
      } catch (fmtErr) {}

      try {
        fSheet.setFrozenRows(1);
      } catch (frErr) {}

      try {
        ss.setActiveSheet(fSheet);
        ss.moveActiveSheet(f + 1);
      } catch (mvErr) {}
    }

    try {
      ss.setActiveSheet(canonicalSheets[0].sheet);
    } catch (actErr) {}

    SpreadsheetApp.flush();

    return {
      status: 'success',
      officialCount: canonicalSheets.length,
      createdSheets: createdSheets,
      upgradedColumns: upgradedColumns,
      mergedRows: mergedRows,
      keptExtraSheets: keptExtraSheets,
      savedAt: new Date().toISOString()
    };
  } finally {
    if (lock) {
      try { lock.releaseLock(); } catch (relErr) {}
    }
  }
}`;

export const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyLT7CH_DtGvX63okgIsf-PqWLTgxJk9y2lwtxiv3WWhfT0PQwLB9n-647sg0d5SKSeOA/exec';
export const DEFAULT_DEV_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyLT7CH_DtGvX63okgIsf-PqWLTgxJk9y2lwtxiv3WWhfT0PQwLB9n-647sg0d5SKSeOA/exec';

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
          // If stored URL was the old default, upgrade to current default
          if (parsed.webAppUrl.includes('AKfycbwxO0mCyl7uJx1EhxtWUBfR86pSRGKL')) {
            parsed.webAppUrl = DEFAULT_APPS_SCRIPT_URL;
            localStorage.setItem(APPS_SCRIPT_CONFIG_KEY, JSON.stringify(parsed));
          }
          return parsed;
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
    const updated = { ...current, ...config };
    localStorage.setItem(APPS_SCRIPT_CONFIG_KEY, JSON.stringify(updated));
    return updated;
  }

  /**
   * Helper to send JSON payload via server proxy with idempotency & Bearer admin headers
   */
  private static async sendPost(webAppUrl: string, body: any): Promise<any> {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('preview') === '1') {
      return { status: 'error', message: 'وضع المعاينة المحلية مخصص للعرض ولا يرسل تغييرات إلى Google Sheets.' };
    }
    const targetUrl = webAppUrl && webAppUrl.trim() ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    const action = String(body?.action || '').trim();
    const idempotencyKey = body?.idempotencyKey || generateIdempotencyKey(action || 'post');
    const enrichedBody = { ...body, idempotencyKey };

    const isPublicAction = action === 'submit_order' || action === 'submit_pubg_sell' || action === 'submit_pubg_account';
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
  private static loadViaJsonp(baseUrl: string, timeoutMs: number = 7000, action: string = 'get_all', params: Record<string, string> = {}): Promise<any> {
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
    const inputUrl = (webAppUrl && webAppUrl.trim()) ? webAppUrl.trim() : DEFAULT_APPS_SCRIPT_URL;
    const isAdmin = Boolean(getAdminToken());

    // Prepare candidate URLs (support both /exec and /dev seamlessly)
    const urlsToTry: string[] = [];
    urlsToTry.push(inputUrl);

    if (inputUrl.endsWith('/dev')) {
      urlsToTry.push(inputUrl.replace(/\/dev$/, '/exec'));
    } else if (inputUrl.endsWith('/exec')) {
      urlsToTry.push(inputUrl.replace(/\/exec$/, '/dev'));
    }

    let lastError: any = null;

    for (const testUrl of urlsToTry) {
      // 1. Try server-side proxy FIRST (passes admin Bearer token so orders & secret apply when logged in)
      try {
        const fullUrl = testUrl.includes('?') ? `${testUrl}&action=get_all` : `${testUrl}?action=get_all`;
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
        const fullUrl = testUrl.includes('?') ? `${testUrl}&action=get_all` : `${testUrl}?action=get_all`;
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
        const result = await this.loadViaJsonp(testUrl);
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
  ): Promise<boolean> {
    if (!webAppUrl || !webAppUrl.trim()) return false;

    const result = await this.sendPost(webAppUrl, {
      action: 'submit_pubg_account',
      data: submission,
    });
    return result?.status === 'success';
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
