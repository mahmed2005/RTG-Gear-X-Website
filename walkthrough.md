# Security Summary

This security audit and hardening pass over **RTG GEAR X** resolved client/server authentication flaws, secret exposure, public endpoint authorization gaps, SSRF vectors, order replay/duplication, and Google Apps Script mutation risks while preserving all 58 products, 7 UC packages, and 111 delivery rates intact.

## Key Hardening Changes
1. **Server-Side Admin Authentication & Ephemeral Session Revocation (`server.ts`, `src/utils/adminAuth.ts`, `src/components/AdminLogin.tsx`, `src/components/AdminDashboard.tsx`)**:
   - Eliminated hardcoded default admin credentials and removed plaintext `adminPassword` from public `GET /api/store` responses, `AdminLogin`, `AdminDashboard`, `localStorage`, and `sessionStorage`.
   - Added salted `crypto.scryptSync` password hashing (`db.adminAuth`) or server-side `ADMIN_PASSCODE` env verification with timing-safe comparisons (`crypto.timingSafeEqual`).
   - Added HMAC-SHA256 signed Bearer tokens (`SESSION_SECRET` / runtime CSPRNG fallback) with server-side revocation (`POST /api/admin/auth/logout`) and in-memory session storage in `src/utils/adminAuth.ts`.
2. **Public vs. Admin API Separation (`server.ts`)**:
   - `GET /api/store` strips `adminAuth`, `adminPassword`, `orders`, and `pubgSubmissions` (no customer PII or credentials exposed publicly).
   - Protected admin read/write routes (`GET /api/admin/store`, `POST /api/store/product`, `POST /api/store/settings`, `POST /api/apps-script-proxy`, `POST /api/generate-description`, etc.) enforce `requireAdmin` Bearer authentication.
   - Public Apps Script relay (`POST /api/public/apps-script-order`) allows order/account submissions, resumable PUBG video upload chunks, and coupon validation. Public PUBG sell submissions still force `displayOnSite: 'لا'` / `approved: false`.
3. **SSRF & Apps Script Shared Secret Protection (`server.ts`, `src/services/appsScript.ts`)**:
   - Enforced HTTPS Google Apps Script host allowlist (`script.google.com` / `script.googleusercontent.com`) on server-side sync and proxy endpoints (`isSafeAppsScriptUrl`), blocking private/metadata targets.
   - Express injects `APPS_SCRIPT_SECRET` server-side into `doGet` (`&secret=`) and `doPost` (`scriptSecret`) requests when configured; `GOOGLE_APPS_SCRIPT_TEMPLATE` enforces `RTG_APPS_SCRIPT_SECRET` via `PropertiesService.getScriptProperties()` once deployed by the site owner.
4. **Order Idempotency & Inventory Separation (`server.ts`, `src/services/appsScript.ts`, checkout modals)**:
   - Added `idempotencyKey` tracking across checkout/UC/PUBG order submissions (1200ms UI submit lock, Express `idempotencyCache`, and Apps Script `CacheService` + sheet order-ID deduplication).
   - Separated product visibility (`isVisible` / Column J) from stock availability (`inStock` / Column I) so existing out-of-stock UX (`"نفذت الكمية"`) remains intact.
5. **Dependency Audit Status (`bun audit`)**:
   - Transitive advisories reported by `bun audit` on existing dependencies (`express@4.22.3` -> `body-parser`, `proxy-addr`, `qs`; `@google/genai` -> `ws`; `@tailwindcss/vite`/`vite` -> `source-map-js`, `semver`). Note that `server.ts` does not enable Express `trust proxy`, mitigating `proxy-addr` IP-spoofing exposure, and request payloads are bounded via `express.json({ limit: '20mb' })`.

---

## PoC Verification

### 1. Live Express HTTP Security PoC (`http://127.0.0.1:3000`)
Executed via `npx tsx -e ...` against the running server on port 3000, followed by clean restoration of `store-db.json` from `store-db.backup.json`:

```text
1_PUBLIC_STORE: {"status":200,"counts":{"products":58,"ucPackages":7,"deliveryRates":111},"leaks":false}
2_UNAUTH_ADMIN_ROUTES: [401,401,401,401,401]
3_PUBLIC_ACTION_WHITELIST: 403
4_AUTH_LIFECYCLE: {"claim":200,"verify":200,"login":200}
5_SSRF_BLOCK: {"status":400,"message":"عنوان Google Apps Script غير مصرح به"}
6_ORDER_IDEMPOTENCY_AND_ADMIN_STORE: {"firstStatus":200,"secondStatus":200,"sameOrderId":true,"matchingOrdersInDb":1,"adminStoreStatus":200}
7_LOGOUT_REVOCATION: {"logout":200,"verifyAfterLogout":401}
RESTORED_CLEAN_DB: true
```

### 2. Google Apps Script Template VM Verification (`src/services/appsScript.ts`)
Executed in a Node `vm` sandbox with mocked `SpreadsheetApp`, `PropertiesService`, `CacheService`, `LockService`, `Session`, and `ContentService`:
- `secretProtection`: `PASS` (blocks unauthenticated `doGet`/`doPost` when `RTG_APPS_SCRIPT_SECRET` is configured)
- `visibilitySeparateFromInStock`: `PASS` (toggling `isVisible` preserves Column I stock status)
- `orderIdempotencyAndSalesCount`: `PASS` (duplicate `idempotencyKey` / `orderId` prevented duplicate rows and double-counting `salesCount`)
- `unifiedOrdersMergeAndStatusUpdate`: `PASS` (merges legacy + incoming order sheets cleanly and updates order status by `id`)
- `homepageSettingsPersistence`: `PASS` (`save_homepage_settings` persists `homepageConfig`)
- `noPasswordLeak`: `PASS` (`doGet` omits `adminPassword`)

### 3. Dependency Vulnerability Scan (`bun audit`)
Executed `bun audit` in `/app/applet`:
- Direct packages: `express@4.22.3`, `vite@6.4.6`, `compression@1.8.2`, `dotenv@17.4.2`, `@google/genai@2.20.0`, `react@19.2.8`.
- Reported 8 transitive advisories (`body-parser@1.20.6`, `proxy-addr@2.0.7`, `qs@6.16.3`/`6.15.3`, `semver@6.3.1`, `source-map-js@1.2.1`, `ws@8.21.3`).
