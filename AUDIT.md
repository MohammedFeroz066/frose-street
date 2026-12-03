# FROSE STREET — COMPREHENSIVE SECURITY, ARCHITECTURE & UX AUDIT (PHASE 0)

> **Audit Date:** 2026-11-25  
> **Auditors:** Senior Security Engineer, Full-Stack Architect & UX Lead  
> **Repository:** `frose-street` (Fastify 5, TypeScript 5, Vanilla JS PWA, PostgreSQL 16)  
> **Branch:** `audit/security-architecture-ux-phase0`  
> **Rule Enforcement:** Zero code changes before Phase 0 approval. Integer paise only.

---

## 1. CODEBASE VS. MANUAL GAP ANALYSIS & REALITY CHECK

A forensic comparison between the claimed manual specification and the real repository revealed critical operational, architectural, and security mismatches:

| Component | Manual Specification Claim | Codebase Reality | Severity |
| :--- | :--- | :--- | :--- |
| **Database & RLS** | "PostgreSQL 16 with 74 active tables and mandatory Row-Level Security (`004_rls_policies.sql`)." | **No RLS exists.** Only 10 tables exist (`001_create_vendors` to `010_update_expenses_table`). Zero tables have `ENABLE ROW LEVEL SECURITY` or `FORCE ROW LEVEL SECURITY`. Default dev mode runs in-memory DB (`USE_MEMORY_DB=true`). | **CRITICAL** |
| **Authentication Flow** | "4-digit quick PIN authentication (Argon2id/Scrypt hashed)." | Quick PIN is an insecure bypass: `AuthService.registerVendor` falls back to `frose-pin-${quickPin}` or literal string `'frose-street-default-2026'` (`server/src/modules/auth/auth.service.ts:49`). PIN is usable for initial authentication rather than purely local terminal lock. | **CRITICAL** |
| **Super Admin Privilege** | "Strict RBAC permissions, tenant/branch isolation." | Hardcoded backdoor: Any login with phone `<redacted-admin-phone>` is automatically granted `superadmin` role (`server/src/modules/auth/auth.routes.ts:167`). Super admin default password `<redacted-default-password>` is hardcoded in memory DB (`server/src/db/memory-db.ts:20`). | **CRITICAL** |
| **JWT Storage** | "Session validation, cryptographic hardening." | JWTs are returned in plaintext response bodies and saved to browser `localStorage` under `frose_auth_token`, exposed to all 59 DOM XSS injection points. | **CRITICAL** |
| **Security Headers** | "Formal enterprise POS security controls." | Fastify Helmet is **not installed or registered**. No Content Security Policy (CSP), no `X-Content-Type-Options: nosniff`, no `X-Frame-Options: DENY`. | **HIGH** |
| **CORS Policy** | "Strict tenant and origin isolation." | Broken regex/substring check: `origin.includes('street.frostech.com') || origin.includes('localhost')` allows attacker domains like `https://street.frostech.com.attacker.com` or `https://attackerlocalhost.com`. | **HIGH** |
| **WebSocket Security** | "Bidirectional real-time sync with 25s heartbeat." | WebSocket accepts JWT in URL query parameter (`?token=...`), leaking tokens in logs/browser history. No `Origin` verification on HTTP upgrade (vulnerable to CSWSH). Sockets without auth remain open indefinitely. | **HIGH** |
| **DOM Rendering & XSS** | "Zero-framework overhead, 120fps fluid responsiveness." | 59 raw `innerHTML` sinks interpolate unescaped dish names, category names, vendor names, and custom base64 URLs directly into DOM. | **HIGH** |
| **Input Validation** | "Input validation on Fastify monolith." | Zero Fastify JSON Schema or Zod schemas on route handlers. Route bodies are cast directly via `request.body as any`. | **HIGH** |
| **Offline Hotspot Mesh** | "100% zero-internet SoftAP mesh over `http://192.168.43.1:3100`." | Modern browsers restrict Service Workers and Web Bluetooth to **Secure Contexts (`https://` or `localhost`)**. Running plain HTTP over `192.168.43.1` causes PWA and Bluetooth thermal printing to fail on standard mobile Chrome/Safari without HTTPS/wrapper. | **HIGH** |
| **Payment Wording** | "Received on FROSE Pay" voice confirmation. | Creates false impression that FROSE is an authorized payment aggregator/processor, introducing regulatory exposure under RBI/NPCI guidelines. | **MEDIUM** |

---

## 2. COMPREHENSIVE CODEBASE GREP INVENTORY

### Section A: Storage Audit (`localStorage`, `sessionStorage`, `IndexedDB`)
*Total Storage Invocations: 195 calls across 19 files.*

| Key Name | Storage Type | Data Stored | Contains PII? | Reference Locations |
| :--- | :--- | :--- | :--- | :--- |
| `frose_auth_token` | `localStorage` | Raw JWT bearer token | **YES (Session Hijack)** | `client/billing.html:11`, `client/login.html:335`, `client/admin.html:29`, `client/js/billing.js:82` |
| `frose_current_vendor` | `localStorage` | Full vendor profile (ID, phone, business name, owner name, UPI VPA) | **YES (PII)** | `client/js/billing.js:18`, `client/js/settings-component.js:24`, `client/admin.html:3182` |
| `frose_stall_phone` | `localStorage` | 10-digit registered counter phone number | **YES (PII)** | `client/js/billing.js:19, 763`, `client/js/register.js:368` |
| `frose_stall_name` | `localStorage` | Registered business trade name | **YES (PII)** | `client/js/billing.js:761`, `client/js/kitchen.js:579`, `client/js/packaging.js:574` |
| `frose_vendor_vpa` | `localStorage` | UPI VPA payment handle (e.g. `<redacted-upi-vpa>`) | **YES (Financial PII)** | `client/login.html:278` |
| `frose_custom_upi_id` | `localStorage` | Active checkout payment VPA ID | **YES (Financial PII)** | `client/js/billing.js:488`, `client/js/settings-component.js:302` |
| `frose_custom_payee_name`| `localStorage` | Bank account display name for UPI | **YES (PII)** | `client/js/settings-component.js:303` |
| `frose_custom_scanner_qr`| `localStorage` | Uncompressed/compressed Base64 image data URI of stall QR | **YES (Exhausts quota)** | `client/js/billing.js:486`, `client/js/settings-component.js:73, 352` |
| `frose_live_orders_queue`| `localStorage` | JSON array of active orders, items, customer names, notes | **YES (Customer PII)** | `client/js/billing.js:583`, `client/js/kitchen.js:387`, `client/js/packaging.js:370` |
| `frose_vendors_directory`| `localStorage` | Array of all onboarded restaurant stalls (cached in admin) | **YES (Multi-Tenant PII)**| `client/admin.html:1918, 2038` |
| `frose_dishes_<vendorId>`| `localStorage` | Full menu catalog for stall | No | `client/js/billing.js:67, 95, 137, 214`, `client/js/settings-component.js:123` |
| `frose_cats_<vendorId>`  | `localStorage` | List of category names | No | `client/js/billing.js:70, 87, 655` |
| `frose_current_token`    | `localStorage` | Incremental daily token number | No | `client/js/billing.js:545` |
| `frose_license_token`    | `localStorage` | Offline license validation string | No | `client/js/storage-adapter.js:550` |
| `frose_network_mode`     | `localStorage` | User connection mode preference (`cloud`, `local`, `auto`) | No | `client/js/storage-adapter.js:458` |
| `frose_counter_preferences`| `localStorage` | Tax rate, thermal printer width, audio volume settings | No | `client/js/settings-component.js:195, 393` |
| `frose_clean_slate_2026_v99_permanent_empty` | `localStorage` | Migration sentinel string | No | `client/billing.html:17`, `client/js/billing.js:28` |

---

### Section B: DOM Injection Sinks (`innerHTML`, `outerHTML`, etc.)
*Total Sinks: 59 instances. Representative High-Risk Sinks:*

1. **`client/js/billing.js:268`**:
   ```javascript
   grid.innerHTML = filtered.map(item => `
     <div class="pos-dish-card" data-id="${item.id}">
       <img class="dish-photo-img" src="${item.image}" alt="${item.name}">
       <div class="dish-title">${item.name}</div>
   `).join('');
   ```
   *Risk:* `item.name` and `item.image` are rendered directly into HTML without escaping. An attacker creating a dish titled `<img src=x onerror=alert(document.cookie)>` achieves persistent stored XSS across all counter staff.

2. **`client/js/kitchen.js:228` & `client/js/packaging.js:200`**:
   ```javascript
   queueContainer.innerHTML = kitchenOrders.map((order) => `
     <div class="kot-card">...<span>${order.customerName || 'Walk-in'}</span>...</div>
   `).join('');
   ```
   *Risk:* `order.customerName` and item notes injected directly. An order placed via customer portal or external API with script payloads executes in the kitchen display.

3. **`client/admin.html:2206` & `client/js/admin.js:222`**:
   ```javascript
   tbody.innerHTML = filtered.map(v => `
     <tr><td>${v.business_name}</td><td>${v.owner_name}</td><td>${v.phone}</td></tr>
   `).join('');
   ```
   *Risk:* Super Admin console renders unescaped vendor business names and owner names. A malicious vendor registering a stall name with XSS payloads can compromise the Super Admin session.

4. **`client/js/settings-component.js:83`**:
   ```javascript
   previewEl.innerHTML = `<img src="${customQr}" alt="Custom UPI QR" ... />`;
   ```
   *Risk:* `customQr` is an unverified data/javascript URI loaded directly from `localStorage`.

---

### Section C: Network Calls & WebSocket Connections
*Total Network / WS Invocations: 154.*

- **Client Fetch Endpoints:**
  - `POST /api/v1/auth/login` (`client/login.html:329`)
  - `POST /api/v1/auth/register-stall` (`client/js/register.js:347`)
  - `GET /api/v1/menu` (`client/js/billing.js:124`)
  - `POST /api/v1/orders` (`client/js/billing.js:589`)
  - `GET /api/v1/orders/live` (`client/js/kitchen.js:336`, `client/js/packaging.js:329`)
  - `PATCH /api/v1/orders/:id/status` (`client/js/kitchen.js:358`, `client/js/packaging.js:349`)
  - `GET /api/v1/admin/overview` (`client/js/admin.js:106`)
  - `GET /api/v1/admin/vendors` (`client/js/admin.js:180`)
  - `POST /api/v1/admin/vendors` (`client/js/admin.js:560`)
  - `PATCH /api/v1/admin/vendors/:id` (`client/js/admin.js:812`)
- **WebSocket Calls:**
  - `new WebSocket(wsUrl)` (`client/js/kitchen.js:421`, `client/js/packaging.js:421`)
  - `wsUrl = (proto === 'https:' ? 'wss://' : 'ws://') + host + '/ws?token=' + encodeURIComponent(token);` -> Leaks bearer token in request query string.
  - Periodic ping: `socket.send(JSON.stringify({ event: 'ping' }))` every 25s.

---

### Section D: Sensitive Data Exposure & Logging Audit
- **`server/src/db/memory-db.ts:20`**:
  `// Seed Super Admin master account (Phone: <redacted-admin-phone> / Password: <redacted-default-password>)`
  Cleartext credential in source code.
- **`server/src/modules/auth/auth.routes.ts:167`**:
  `const isSuperadmin = ... || vendor.phone === '<redacted-admin-phone>';`
  Hardcoded privilege assignment based purely on a phone string.
- **`client/billing.html:1244` / `client/js/settings-component.js:29`**:
  `phone: '<redacted-phone>', upiId: '<redacted-upi-vpa>'`
  Personal phone number and UPI ID embedded directly in default client state.
- **`server/src/modules/websocket/websocket.routes.ts:13`**:
  Extracts JWT from `req.query.token`. Query parameters are routinely recorded in HTTP reverse-proxy logs (Caddy, Nginx, Cloudflare), leaking active user sessions to disk.

---

## 3. ARCHITECTURAL & SUBSYSTEM SECURITY AUDIT

### 3.1 Authentication & Credential Storage
- **Password Hashing:** Uses `scrypt` via Node `crypto.scrypt` with salt (`server/src/utils/crypto.ts`). While Scrypt is acceptable, Argon2id is the modern industry standard for password hashing.
- **Quick PIN Hazard:** 4-digit PIN is hashed using scrypt, but `AuthService.registerVendor` treats the PIN as an authentication credential rather than a local terminal unlock, creating a default password `frose-pin-${quickPin}`.
- **Lockout Mechanism:** `LoginSecurityService` (`server/src/modules/auth/login-security.service.ts`) tracks failed attempts purely in an in-memory `Map`. When running in multi-process/cluster or serverless mode, or upon server restart, all lockout state is wiped. There is zero IP-based rate limiting on login routes.

### 3.2 JWT Token Lifecycle & Storage
- **Generation:** Uses `@fastify/jwt` (which depends on vulnerable `fast-jwt <= 6.1.0` affected by GHSA-mvf2-f6gm-w987 algorithm confusion and GHSA-rp9m-7r4c-75qg cache collision).
- **Storage:** Frontend code actively reads `localStorage.getItem('frose_auth_token')`. Although `setAuthCookie` sets `frose_street_token` as HttpOnly, the client ignores the cookie and sends the bearer token in headers and query params.
- **Revocation:** There is no token blacklist, database jti tracking, or refresh token rotation mechanism. A stolen JWT remains valid for 30 full days (`JWT_EXPIRES_IN=30d`).

### 3.3 CORS, Security Headers & Network Hygiene
- **CORS:** Implemented via loose substring matching:
  ```typescript
  origin.includes('street.frostech.com') || origin.includes('localhost')
  ```
  An attacker hosting `evil-street.frostech.com.attack.io` passes the CORS check and can perform authenticated cross-origin requests.
- **Security Headers:** `@fastify/helmet` is completely missing. Browsers receive no CSP header, allowing inline scripts, arbitrary external fonts/images, and open WebSocket connections.

### 3.4 Multi-Tenant Isolation & PostgreSQL Row-Level Security (RLS)
- **RLS Status: MISSING.** None of the 10 migrations execute `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`.
- **Query Scoping:** Isolation depends entirely on the developer appending `.where('vendor_id', '=', vendorId)` in Kysely query builders.
- **Table Ownership:** The database user configured in `DATABASE_URL` is `postgres` (superuser), which bypasses RLS by default unless `FORCE ROW LEVEL SECURITY` is explicitly declared.

### 3.5 WebSocket Upgrade & Cross-Site WebSocket Hijacking (CSWSH)
- The WebSocket upgrade handler (`server/src/modules/websocket/websocket.routes.ts`) does not inspect the `Origin` header.
- A malicious website open in the cashier's browser can connect to `ws://localhost:3100/ws` or `wss://street.frostech.com/ws`, extract live KOT orders, and inject rogue state updates.

### 3.6 File & Image Uploads
- Stall scanner images and dish photos are handled entirely on the client side via `FileReader.readAsDataURL` and stored directly into `localStorage`.
- There is no server-side validation of magic bytes, no image re-encoding on a secure backend, and no EXIF data scrubbing (exposing vendor GPS coordinates if taken with smartphone cameras).

### 3.7 Dependency Vulnerabilities (`pnpm audit`)
- Audit identified **37 vulnerabilities** (6 Critical, 14 High, 15 Moderate, 2 Low).
- **Critical CVEs:**
  - `fast-jwt <= 6.1.0` (GHSA-mvf2-f6gm-w987, GHSA-rp9m-7r4c-75qg): Algorithm confusion via whitespace-prefixed keys; cache collision returning claims from different tokens.
  - `vite <= 6.4.3`: Cross-origin script execution.
  - `fastify <= 5.7.2`: Unbounded memory allocation DoS.

---

## 4. VULNERABILITY RANKING MATRIX

| ID | Finding Title | Severity | File & Line | Proposed Remediation |
| :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | **Hardcoded Super Admin Backdoor** | **CRITICAL** | `server/src/modules/auth/auth.routes.ts:167` | Remove phone check `vendor.phone === '9999999999'`. Require explicit database flag `is_superadmin = true` and dedicated admin auth. |
| **SEC-02** | **Critical CVEs in `fast-jwt` Dependency** | **CRITICAL** | `package.json:21` (`@fastify/jwt`) | Upgrade `@fastify/jwt` to `>=9.0.0` or replace with Node native `crypto.createHmac` / `jose` with strict algorithm verification. |
| **SEC-03** | **Default Fallback Passwords on PIN Registration** | **CRITICAL** | `server/src/modules/auth/auth.service.ts:49` | Disallow empty password on stall registration. PIN must be strictly a local device lock, not an account credential. |
| **SEC-04** | **Database Row-Level Security (RLS) Missing** | **CRITICAL** | `server/src/db/migrations/*` | Add migration enabling `FORCE ROW LEVEL SECURITY` on all tenant tables; set `app_user` non-owner role; execute `SET LOCAL app.current_tenant_id` per transaction. |
| **SEC-05** | **JWT Bearer Token Exposed in LocalStorage** | **HIGH** | `client/login.html:335`, `client/billing.html:11` | Migrate to `HttpOnly`, `Secure`, `SameSite=Strict` cookies with short-lived in-memory access tokens and server-rotated refresh tokens. |
| **SEC-06** | **Permissive CORS via Substring Matching** | **HIGH** | `server/src/app.ts:56-62` | Replace `.includes(...)` with exact origin whitelist (`config.CORS_ORIGIN.split(',')`) and strict hostname checks. |
| **SEC-07** | **Cross-Site WebSocket Hijacking (CSWSH) & Token Leak** | **HIGH** | `server/src/modules/websocket/websocket.routes.ts:13-22` | Authenticate WebSocket on upgrade using HttpOnly cookies; strictly validate `Origin` header; reject unauthenticated sockets immediately. |
| **SEC-08** | **59 Stored/DOM XSS Injections via `innerHTML`** | **HIGH** | `client/js/billing.js:268`, `client/js/kitchen.js:228`, `client/admin.html:2206` | Replace all `innerHTML` assignments with safe DOM construction (`document.createElement`, `textContent`) or sanitize with DOMPurify. |
| **SEC-09** | **Missing Helmet, CSP and Security Headers** | **HIGH** | `server/src/app.ts:32` | Register `@fastify/helmet` with strict Content Security Policy (`default-src 'self'`, no `'unsafe-inline'`, restricted `connect-src`). |
| **SEC-10** | **Unvalidated Route Payloads (No Schema Enforcement)**| **HIGH** | `server/src/modules/*/*.routes.ts` | Enforce Zod or Fastify JSON Schema validation on every route body, query, and parameter. |
| **SEC-11** | **Exhaustion of LocalStorage via Base64 Image Uploads** | **MEDIUM** | `client/js/settings-component.js:352` | Migrate images to IndexedDB (Dexie) or backend storage; validate image headers and strip EXIF metadata. |
| **SEC-12** | **Insecure Hotspot Mesh over Plain HTTP** | **MEDIUM** | `client/js/storage-adapter.js:480` | Document and implement secure context strategy: PWA/Bluetooth requires HTTPS or an installed Capacitor/Cordova wrapper on `192.168.43.1`. |
| **SEC-13** | **Regulatory Payment Wording ("FROSE Pay")** | **MEDIUM** | `client/js/billing.js:341`, soundbox announcements | Rename "Received on FROSE Pay" to "Marked paid (UPI)" to comply with RBI/NPCI intermediary guidelines. |
| **SEC-14** | **Hardcoded Personal Phone Numbers & Cleartext Secrets** | **LOW** | `server/src/db/memory-db.ts:20`, `client/js/settings-component.js:29` | Purge personal phone numbers and cleartext passwords; load test credentials strictly from environment variables. |

---

## 5. PHASE-BY-PHASE ACTION PLAN

### Phase 1: Security Fixes (Immediate Hardening)
1. **Auth & Credentials:**
   - Enforce mandatory strong password on registration.
   - Restrict 4-digit PIN exclusively to local terminal screen unlocking.
   - Remove the `9999999999` superadmin backdoor; implement dedicated admin credentials and audit logging.
   - Implement per-IP and per-account progressive rate limiting and lockout.
2. **Session & Tokens:**
   - Upgrade JWT dependencies to patch critical CVEs.
   - Move JWT out of `localStorage` into `HttpOnly`, `Secure`, `SameSite=Strict` cookies.
   - Implement refresh token rotation and server-side revocation ledger.
3. **HTTP & Headers:**
   - Register `@fastify/helmet` with strict CSP (no `'unsafe-inline'`).
   - Fix CORS with exact origin validation.
   - Add Zod schemas to all Fastify routes.
4. **WebSocket:**
   - Enforce strict `Origin` validation on upgrade.
   - Extract auth from HttpOnly cookie (terminate token in URL query parameter).
   - Terminate unauthenticated connections immediately.
5. **DOM Sanitization:**
   - Refactor all 59 `innerHTML` sinks to `textContent` / DOM creation helpers.

### Phase 2: Data + Offline Reliability
1. Migrate dishes, active orders, and scanner QR from `localStorage` to IndexedDB via Dexie.
2. Build an offline sync outbox with UUID v4 order IDs, idempotency keys, and exponential retry backoff.
3. Replace the sentinel purge key with versioned schema migrations.
4. Enforce integer `Number` paise on client and `BIGINT` in PostgreSQL.
5. Implement IST-synchronized daily token counter authority.
6. Address SoftAP secure context: provide Capacitor/Cordova architecture or local self-signed HTTPS guidance for PWA & Web Bluetooth support.

### Phase 3: Payments Compliance & Billing Correctness
1. Rename all soundbox and UI strings from "Received on FROSE Pay" to "Marked paid (UPI)".
2. Implement tax/rounding unit test suite for integer paise (GST inclusive/exclusive, discount allocation).
3. Add GSTIN, HSN/SAC, CGST/SGST split, sequential invoice numbers, and FSSAI number configuration.

### Phase 4: UX & Mobile POS Polish
1. Enforce minimum 44px touch targets on all stepper buttons and controls.
2. Standardize UI controls to 14px minimum font size with high-contrast sunlight visibility.
3. Add order cancel/void/refund states, item variants/notes, and Z-report daily closeouts.
4. Add multi-language i18n support (English, Hindi, Telugu, Tamil).

### Phase 5: Quality, Tests & Compliance
1. Implement Playwright E2E tests for offline billing, reconnect sync, token deduplication, and cross-tenant isolation.
2. Add automated cross-tenant RLS leak tests.
3. Add Privacy Policy, Terms of Service, and DPDP Act 2023 compliant data deletion endpoints.
4. Update `FROSE_STREET_MANUAL.md` to reflect real, hardened architecture.

---

## 6. VERIFICATION STATUS & CONCLUSION
- **Phase 0 Baseline:** Initial audit captured on `audit/security-architecture-ux-phase0` (zero app edits during Phase 0).
- **Active Branch:** `phase1/security-hardening`

### Step 1B Hardening Status (COMPLETE — Awaiting Step 1C Sign-Off)
All Step 1B server and client auth/session/crypto remediation commits are complete and verified cleanly (all credentials, phone numbers, and UPI VPAs redacted):

#### Patch 1B-1 (Server Auth, Cookie Hardening, CSRF, `jose` HS256 & Ed25519)
- `5bd7b4c` — `SEC-14-CLEANUP`: Purged remaining hardcoded VPA, password, and license secret fallbacks.
- `0d5596a` — `SEC-05-CSRF-FIX`: Enforced exact hostname `localhost` / `127.0.0.1` origin validation and rejected wildcard `*` CORS in production.
- `7b6b827` — `SEC-05-COOKIE-HARDEN`: Enforced `__Host-` prefixed HttpOnly `SameSite=Strict` cookies in production, dropped legacy cookies, and stopped leaking access/refresh tokens in JSON payloads.
- `da69fcf` — `SEC-02-WIRE-JOSE`: Wired Ed25519 (`EdDSA`) offline subscription licenses, retired legacy `@fastify/jwt` / `jwt.ts` from auth and devices, and enforced strict auth Zod schemas (`is_superadmin` stripped/rejected).
- `98d7647` — `SEC-05-COOKIE-HARDEN`: Updated login-security and superadmin unit tests for cookie-only sessions.

#### Patch 1B-2 (Client Cookie/CSRF Consolidation & Browser Ed25519 Verification)
- `3161994` — `SEC-14-CF-DELETE`: Deleted Cloudflare Pages mock catch-all auth handlers (`functions/api/[[path]].js`, `client/functions/api/[[path]].js`) and client fallback auth code in `login.html`.
- `05540e6` — `SEC-05-CLIENT-AUTH`: Added classic-script-safe `client/js/api-client.js` with `credentials: 'same-origin'`, `X-FROSE-CSRF: 1` on mutating requests, single-flight `401 -> POST /api/v1/auth/refresh -> retry` coalescing, `/login.html` redirect + session clear on refresh failure; wired across `admin.html`, `admin.js`, `menu-setup.html`, `app.js`, `billing.js`, `register.js`, `storage-adapter.js`, `login.html`, `kitchen.js`, `packaging.js`, and `index.html`; removed client HTTP `Authorization: Bearer` headers, hardcoded admin form default credentials, and disabled `/api/v1/auth/pin-login` calls.
- `52e7585` — `SEC-02-BROWSER-ED25519`: Upgraded `LicenseManager` in `client/js/storage-adapter.js` to verify Ed25519 (`EdDSA`) offline license JWTs using WebCrypto `crypto.subtle` (`importKey('spki', ...)` + `verify('Ed25519', ...)`) with `GET /api/v1/subscriptions/public-key`, failing closed on tampered/unsigned/`alg !== 'EdDSA'`/expired tokens or unavailable `crypto.subtle`.

- **Next Permitted Step:** Step 1B Closed & Approved (`12d18c4`).

### Step 1C Hardening Status (COMPLETE — Awaiting Step 1D Sign-Off)
All Step 1C HTTP, CORS, route validation, error sanitization, WebSocket cookie auth, and cross-tenant IDOR remediation commits are complete and verified cleanly (all secrets/PII redacted):

- `5ba8a87` — `SEC-09`: Registered `@fastify/helmet` (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, production `HSTS`) with strict `Content-Security-Policy-Report-Only` (`script-src 'self'`, `script-src-attr 'none'`, `object-src 'none'`, `frame-ancestors 'none'`). Updated `@fastify/rate-limit` `allowList` so static assets and HTML portal navigations are excluded from the 100 req/min API limit while all `/api/*` routes remain protected.
- `efc0005` — `SEC-06`: Replaced prefix/substring CORS checks with strict `URL`-parsed exact-origin allowlist (`isOriginAllowed`) using `CORS_ORIGIN`, permitting exact `http://localhost` / `http://127.0.0.1` only when `NODE_ENV !== 'production'`.
- `a3c60f6` — `SEC-10`: Enforced strict `.strict()` Zod validation (`body`, `query`, `params`) across `admin.routes.ts`, `menu.routes.ts`, `order.routes.ts`, `galla.routes.ts`, `payment.routes.ts`, `subscription.routes.ts`, and `device.routes.ts` (with `.passthrough()` + structural checks on Razorpay/Cashfree webhook stubs); removed route `as any` input casts; hardened `error-handler.ts` so `NODE_ENV === 'production'` sanitizes unexpected 500s (no stack traces, SQL errors, or file paths) and handles malformed JSON payloads cleanly with 400.
- `9a2bd31` — `SEC-07`: Rewrote `websocket.routes.ts` to authenticate strictly from HttpOnly session cookies via `session-cookies.ts` + `jwt-jose.ts` (zero production imports of legacy `jwt.ts`), reject `?token=` query authentication, validate exact `Origin` on upgrade, enforce `<= 5s` handshake timeout, and isolate connections strictly by verified `vendorId`. Removed `?token=` from `client/js/kitchen.js` and `client/js/packaging.js`.
- `916f091` — `SEC-IDOR`: Closed unauthenticated DB fallback and missing `superadmin` guard on `/api/v1/subscriptions/status`, `/api/v1/subscriptions/renew`, and `/api/v1/subscriptions/admin/vendors`; added defensive `vendor_id` filter on post-update `MenuService.updateMenuItem` re-fetch; added cross-tenant & role-enforcement regression suite (`tests/unit/sec-idor.test.ts`).

- **Public/Offline Routes Audited & Retained (Rate-Limited + Validated):** `GET /health`, `POST /api/v1/auth/register`, `POST /api/v1/auth/register-stall`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `POST /api/v1/auth/pin-login` (403 disabled), `POST /api/v1/auth/verify-pin` (flagged for optional future `requireAuth`/screen-lock tightening), `POST /api/v1/auth/biometric/verify`, `GET /api/v1/menu/presets`, `POST /api/v1/payments/vpa-validate`, `POST /api/v1/payments/webhook/razorpay`, `POST /api/v1/payments/webhook/cashfree`, `GET /api/v1/subscriptions/public-key`, `POST /api/v1/subscriptions/verify-token`, `POST /api/v1/devices/pair`.
- **Next Permitted Step:** Step 1C Closed & Approved (`fb137da`).

### Step 1D Hardening Status (COMPLETE — Awaiting Step 1E Sign-Off)
All Step 1D XSS remediation, event delegation, inline script/handler extraction, and enforced strict CSP commits are complete and verified cleanly (all secrets/PII redacted):

- `086ebb3` — `SEC-06-VERIFY-PIN`: Required `requireAuth` on `POST /api/v1/auth/verify-pin` using `request.user!.sub` strictly (removed untrusted `body.vendorId`), and wired progressive lockout via `LoginSecurityService` (`429 ACCOUNT_LOCKED` on repeated failures).
- `7f5d674` — `SEC-08-XSS`: Created `client/js/safe-dom.js` (`el`, `svgEl`, `clear`, `safeImageUrl`) + `client/js/safe-dom.d.ts`, enforced `safeImageUrl` (rejecting `javascript:`, `data:text/html`, protocol-relative `//`, and untrusted schemes), and eliminated all `innerHTML`, `outerHTML`, `insertAdjacentHTML`, and `document.write` sinks across `client/` (`app.js`, `billing.js`, `kitchen.js`, `packaging.js`, `register.js`, `settings-component.js`, `admin.js`, `admin.html`, `menu-setup.html`), verified by `tests/unit/sec-08-xss.test.ts`.
- `ac4fc0d` — `SEC-09-CSP-EXTRACT`: Extracted all inline `<script>` blocks into external scripts (`session-guard.js`, `login-page.js`, `index-page.js`, `billing-page.js`, `menu-setup.js`, `admin-page.js`) and replaced all 131 inline `on*=` attributes with `addEventListener` and delegated `dom-events.js` listeners across `admin.html`, `billing.html`, `index.html`, `kitchen.html`, `login.html`, `menu-setup.html`, `packaging.html`, and `register.html`, verified by `tests/unit/sec-09-csp-extract.test.ts`.
- `753b15b` — `SEC-09-CSP-ENFORCE`: Flipped `@fastify/helmet` CSP in `server/src/app.ts` from `reportOnly: true` to enforced (`reportOnly: false`, `script-src 'self'`, `script-src-attr 'none'`, no `'unsafe-inline'` or `'unsafe-eval'`), verified by `tests/unit/sec-09-helmet-csp-ratelimit.test.ts` and live Playwright Chromium click-through under enforced CSP (0 CSP violations, 0 HTTP >=400 errors, `window.__xss === undefined` across all views).

- **Next Permitted Step:** Stopped for Project Head sign-off before starting **Step 1E**.

---

### Step 1E Hardening Status (COMPLETE — Phase 1 Security Hardening Complete)
All Step 1E PostgreSQL 16 Row-Level Security (RLS), least-privilege `app_user` isolation, transaction-local `SET LOCAL` tenant context, and admin PII cache removal commits are complete and verified cleanly against live PostgreSQL 16 (`USE_MEMORY_DB=false`, all secrets/PII redacted):

- `8308ee2` — `SEC-04-ADMIN-PII`: Removed `frose_vendors_directory`, `getDynamicVendors`, `saveVendorToDirectory`, and `CLOUD_BASELINE_VENDORS` from `client/js/admin-page.js`; `/admin.html` loads vendor data strictly in memory from `/api/v1/admin/*` and wipes any leftover `frose_vendors_directory` key on load and logout (`admin-page.js`, `api-client.js`, `billing.js`), verified by `tests/unit/sec-04-admin-pii.test.ts`.
- `2e7c25d` — `SEC-04-RLS-ROLES`: Registered `011_add_is_superadmin_to_vendors` and `012_create_auth_security_tables` in `server/src/db/migrator.ts`, added `013_align_runtime_schema.ts` and `014_rls_roles_and_policies.ts` creating non-superuser `app_user` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`, zero table ownership, no access to `kysely_migration*`), enabling `ENABLE` + `FORCE ROW LEVEL SECURITY` on all 11 tenant-scoped tables, and adding 3 minimal `SECURITY DEFINER` auth-bootstrap lookup functions (`auth_lookup_vendor_by_phone`, `auth_lookup_refresh_token`, `auth_lookup_biometric_by_credential_id`); separated `DATABASE_URL` (`app_user`) and `DATABASE_MIGRATION_URL` (owner) in `.env.example` and `server/src/db/cli.ts`.
- `9f8ef74` — `SEC-04-RLS-TXN`: Added `server/src/db/rls-context.ts` (`withTenantContext`, `withSuperadminContext`, and auth-bootstrap lookup helpers) using transaction-local `set_config(..., true)` (equivalent to `SET LOCAL`), wired all tenant and superadmin routes/services (`menu`, `orders`, `galla`, `subscriptions`, `devices`, `auth`, `admin`, `scripts/create-admin.ts`), and added `verifyRuntimeDatabaseRole()` startup guard in `server/src/db/database.ts` / `index.ts` / `app.ts` rejecting `postgres`, `rolsuper = true`, or `rolbypassrls = true` in production.
- `bffcc6e` — `SEC-04-RLS-TESTS`: Added real PostgreSQL 16 integration test suite (`tests/integration/sec-04-rls-pg.test.ts`) running migrations `001`–`014` from scratch on `frose_street_test` and verifying as `app_user`: `rolsuper = false`, `rolbypassrls = false`, 0 owned tenant tables, `relrowsecurity = true` & `relforcerowsecurity = true`, 0 rows returned with unset tenant context, cross-tenant `SELECT`/`UPDATE`/`DELETE`/`INSERT` rejection, single-connection pool isolation, startup guard enforcement, and full HTTP API isolation.
- `6c57b4f` — `SEC-04-RLS-CLIENT-SYNC`: Wired `client/js/billing.js` catalog loading & order submission to `/api/v1/menu` and `/api/v1/orders` and cleared active session caches on registration/login/logout across `register.js`, `login-page.js`, and `dom-events.js`.

#### PostgreSQL 16 Table Classification & RLS Policy Matrix
| Table | Classification | `ENABLE RLS` | `FORCE RLS` | Policy / Auth-Bootstrap Mechanism |
| :--- | :--- | :---: | :---: | :--- |
| `vendors` | Tenant-scoped (`id uuid`) | Yes | Yes | `id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid OR current_setting('app.is_superadmin', true) = 'true'`. Pre-auth phone lookup via `SECURITY DEFINER` `auth_lookup_vendor_by_phone(text)`. Registration generates UUID first and runs inside `withTenantContext(newVendorId)`. |
| `staff` | Tenant-scoped (`vendor_id uuid`) | Yes | Yes | `vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid OR current_setting('app.is_superadmin', true) = 'true'`. |
| `menu_items` | Tenant-scoped (`vendor_id uuid`) | Yes | Yes | `vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid OR current_setting('app.is_superadmin', true) = 'true'`. |
| `orders` | Tenant-scoped (`vendor_id uuid`) | Yes | Yes | `vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid OR current_setting('app.is_superadmin', true) = 'true'`. |
| `order_items` | Tenant-scoped (via `orders.id`) | Yes | Yes | `EXISTS (SELECT 1 FROM orders o WHERE o.id = order_items.order_id AND o.vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) OR current_setting('app.is_superadmin', true) = 'true'`. |
| `daily_summaries` | Tenant-scoped (`vendor_id uuid`) | Yes | Yes | `vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid OR current_setting('app.is_superadmin', true) = 'true'`. |
| `expenses` | Tenant-scoped (`vendor_id uuid`) | Yes | Yes | `vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid OR current_setting('app.is_superadmin', true) = 'true'`. |
| `subscriptions` | Tenant-scoped (`vendor_id uuid`) | Yes | Yes | `vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid OR current_setting('app.is_superadmin', true) = 'true'`. |
| `devices` | Tenant-scoped (`vendor_id uuid`) | Yes | Yes | `vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid OR current_setting('app.is_superadmin', true) = 'true'`. `POST /devices/pair` verifies HMAC token first, then enters `withTenantContext(payload.v)`. |
| `biometric_credentials` | Tenant-scoped (`vendor_id uuid`) | Yes | Yes | `vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid OR current_setting('app.is_superadmin', true) = 'true'`. Pre-auth lookup via `SECURITY DEFINER` `auth_lookup_biometric_by_credential_id(text)`. |
| `refresh_tokens` | Tenant-scoped (`vendor_id varchar(64)`) | Yes | Yes | `vendor_id = NULLIF(current_setting('app.current_tenant_id', true), '') OR current_setting('app.is_superadmin', true) = 'true'`. Pre-auth hash lookup via `SECURITY DEFINER` `auth_lookup_refresh_token(text)`, then rotation/revocation inside `withTenantContext(record.vendor_id)`. |
| `login_lockouts` | Global / Auth-bootstrap | No | No | Pre-auth account/IP brute-force lockout counters (`id`, `key_type`, `key_value`). No tenant business data or PII; `app_user` granted `SELECT, INSERT, UPDATE, DELETE`. |
| `kysely_migration` / `_lock` | Internal DDL metadata | No | No | Owned by migration owner role; zero grants to `app_user`. |

- **Phase 1 Status:** **COMPLETE** (Steps 1A–1E complete).
- **Pre-Pilot Hard Gate — Fastify 5 Upgrade (COMPLETE):**
  - Upgraded `fastify` (`4.29.1` -> `5.12.8`), `@fastify/cookie` (`9.4.0` -> `11.1.5`), `@fastify/cors` (`9.0.1` -> `11.4.3`), `@fastify/helmet` (`11.1.1` -> `13.2.0`), `@fastify/jwt` (`8.0.1` -> `10.2.9`), `@fastify/rate-limit` (`9.1.0` -> `11.3.0`), `@fastify/static` (`6.12.0` -> `10.1.12`), and `@fastify/websocket` (`8.3.1` -> `11.3.7`).
  - Updated `server/src/modules/websocket/websocket.routes.ts` (`handleWsConnection` signature `(socket: WebSocket, req: FastifyRequest)` removing `connection.socket`), `server/src/app.ts` (`@fastify/static` `setHeaders` using `res.header(...)`, and removed deprecated `disableRequestLogging`).
  - `pnpm audit --prod`: **0** advisories on `fastify` or any `@fastify/*` packages (3 pre-existing high advisories on `kysely` 0.27.3 noted).
  - Verified: `pnpm exec tsc --noEmit` (exit 0), `pnpm vitest run tests/unit` (47 files / 366 tests passed), `pnpm vitest run tests/integration/sec-04-rls-pg.test.ts` (1 file / 7 tests passed against PG16 `frose_street_test` as `app_user`), and live Playwright Chromium smoke test against PG16 `frose_street` (`app_user`, port `55433`): register -> `/menu-setup.html` -> `/billing.html` order -> `/kitchen.html` live WebSocket update -> `/admin.html` superadmin load (0 CSP violations, 0 HTTP >=400 errors, 0 server log errors).
- **Phase 2: Offline Safety (COMPLETE on `phase2/offline-safety` from `bd51640`):**
  - SoftAP LAN mode (`http://192.168.x.x`) deferred to v2; implementation covers Cloud + Offline-First PWA reliability with strict CSP compliance, integer paise only, and PostgreSQL 16 `app_user` RLS.
  - **`CHORE-DEPS-CLEANUP` (`a369030`):** Removed unused `@fastify/jwt`, upgraded `kysely` (`0.27.6` -> `0.28.20`), and removed raw `token` JSON return / `frose_device_token` `localStorage` persistence from `device.routes.ts`, `client/js/kitchen.js`, and `client/js/packaging.js` (HttpOnly cookie only). `pnpm audit --prod`: **0** advisories (`No known vulnerabilities found`).
  - **`OFF-01` (`eb44607`):** Added zero-dependency vendor-scoped IndexedDB module `client/js/idb-store.js` (+ `.d.ts`) with stores `menu_items`, `orders`, `sync_outbox`, `meta`, strict integer-paise checks, and atomic `recordOfflineOrderAtomic`; migrated `storage-adapter.js`, `billing.js`, `menu-setup.js`, `settings-component.js`, and all 8 HTML shells off `localStorage` data arrays.
  - **`OFF-02` (`336181b`):** Added Migration `015_add_client_order_id_to_orders.ts` (`client_order_id VARCHAR(64)`, `created_at_client TIMESTAMPTZ`, partial unique index `uq_orders_vendor_client_order_id ON orders (vendor_id, client_order_id) WHERE client_order_id IS NOT NULL`), strict Zod + `FOR UPDATE` row lock idempotency in `OrderService.createOrder`, `SyncEngine` FIFO outbox auto-flush with Ed25519 offline license gating (`LicenseManager`), and CSP-safe `#pos-sync-status-badge` in `billing.html`.
  - **`OFF-03` (`a83513e`, `1140633`):** Added `server/src/utils/ist-date.ts` (`getIstDateString`, `normalizeDateColumnString`) for `Asia/Kolkata` (`UTC+05:30`) midnight boundaries across orders, Galla, auth, admin, and subscriptions; atomic PG16 daily token counter (`CASE WHEN token_reset_date = $today::date THEN daily_token_counter + 1 ELSE 1 END`), offline `OFF-01`/`OFF-02` temporary tokens, and PG16 `DATE`/`BIGINT` string normalization in `SubscriptionService`.
  - **`OFF-04` (`c86a2ff`, `66ec239`):** Hardened `client/sw.js` (`frose-street-v9-production-v52-offline-safety`) with full static shell/JS/CSS/icon/manifest precaching, `/api/*` network-only (`503 OFFLINE`), 3s `AbortController` navigation/static network-first timeout, clean offline fallbacks for external stylesheets and `/favicon.ico`, and removal of abort-prone `@view-transition`.
  - **`OFF-05` (`fce2766`):** Added multi-tenant logout wipe (`clearSessionStorageKeys`, `getUnsyncedOutboxCount`, `safeLogout`) clearing all 4 IndexedDB stores and session keys while prompting before discarding unsynced offline orders (`billing.js`, `index-page.js`, `dom-events.js`, `api-client.js`, `admin-page.js`, `login-page.js`, `register.js`).
  - **Verification (`0db596a` + live run):**
    - `pnpm audit --prod`: `No known vulnerabilities found`.
    - `pnpm exec tsc --noEmit`: exit `0`.
    - `pnpm vitest run tests/unit`: **53 files / 383 tests passed**.
    - `pnpm vitest run --no-file-parallelism tests/integration/sec-04-rls-pg.test.ts tests/integration/off-02-idempotency-pg.test.ts`: **2 files / 9 tests passed** against PostgreSQL 16 as non-superuser `app_user` (`NOBYPASSRLS`).
    - Live Playwright Chromium (`390x844`) end-to-end against fastify dev server + PG16 `frose_street` (`app_user`, port `55433`): Vendor A (`972****731`) register -> `/menu-setup.html` dish creation -> `/billing.html` active SW + verified Ed25519 license (`active`, `15` days remaining, `9` cached items) -> `offline` reload + 2 offline Cash orders (`OFF-01`, `OFF-02`, badge `Offline — 2 pending`) + 2nd offline reload -> `online` auto-flush (`0` pending, `2` synced, badge `Online`) -> `/kitchen.html` (`2` live orders) -> duplicate `clientOrderId` POST idempotency (`2` history rows) -> logout wipe (`menu_items: 0, orders: 0, sync_outbox: 0, meta: 0`). Browser console errors: `0`, page errors: `0`, CSP violations: `0`, unexpected HTTP errors: `0`, server log errors (`level>=40`): `0`.
- **Phase 3: PWA Polish, India GST/FSSAI Compliance & Honest Billing (COMPLETE on `phase3/billing-india-basics` from `e0c5100` — Pilot Launch Gate Complete):**
  - **`PWA-HARDEN` (`bb6be3b`):** Added silent `navigator.storage?.persist?.()` (`requestPersistentStorage`) and monotonic `lastSeenAt` clock-rollback detection (`recordLastSeenAt`, `checkClockRollback`, failing closed with `CLOCK_ROLLBACK_DETECTED` if `Date.now() < lastSeenAt - 60000`) across `client/js/idb-store.js` and `client/js/storage-adapter.js` (`LicenseManager.verifyLicense`, `SyncEngine.verifyOfflineLicense`); updated `client/sw.js` (`frose-street-v9-production-v53-phase3-billing`, `SKIP_WAITING` message listener) and `client/js/billing.js` with CSP-safe **"New update ready — Tap to reload"** banner (`updatefound` / waiting worker).
  - **`IND-01` (`4e37f27`):** Added Migration `016_add_vendor_compliance_fields.ts` (`tax_mode` CHECK in `('unregistered', 'composition', 'regular')`, `gstin`, `fssai_number`, `gst_rate_bps`, `stall_address`) preserving `app_user` RLS policies and grants; added strict `.strict()` Zod validation (`UpdateVendorProfileSchema`) on `PATCH /api/v1/auth/profile` (uppercase-normalized 15-char GSTIN required for `'composition'`/`'regular'`, exact 14-digit FSSAI, integer slabs `0|500|1200|1800` forced to `0` when `taxMode !== 'regular'`); added compliance controls in Settings (`client/billing.html`, `client/index.html`, `client/js/settings-component.js`).
  - **`IND-02` (`a872314`):** Added Migration `017_add_order_tax_and_receipt_fields.ts` (`receipt_number` with unique partial index `uq_orders_vendor_receipt_number`, `subtotal_paise`, `cgst_paise`, `sgst_paise`, `tax_mode_snapshot`, `cancel_reason`); added pure integer-paise `calculateOrderTax` (`server/src/utils/tax-calculator.ts`, zero floats / zero 1-paise drift), atomic IST Financial Year receipt numbering (`getIndianFinancialYearCode` / `formatReceiptNumber` in `server/src/utils/ist-date.ts`), and mandatory `reason` (`min 3 chars`) when cancelling/voiding via `PATCH /api/v1/orders/:id/status`.
  - **`IND-03` (`62d4d89`):** Audited all `client/` text and enforced honest manual UPI confirmation (**"Customer Paid via UPI (Confirm on Soundbox/App)"** + explicit confirmation checkbox on `#upi-qr-modal` and `"Marked paid (UPI)"` labels); built CSP-safe `client/js/receipt-view.js` (`FroseReceiptView` via `FroseSafeDom`) + `#receipt-modal`, `#order-history-modal`, `#void-order-modal`, and `@media print` 58mm/80mm thermal layout in `client/billing.html` & `client/js/billing.js` with statutory headers (`CASH MEMO` / `BILL OF SUPPLY` + Composition declaration / `TAX INVOICE` + CGST & SGST), GSTIN, 14-digit FSSAI, FY Receipt No, IST timestamp, **Print Receipt**, and **Copy Bill Text (WhatsApp)**.
  - **Verification:**
    - `pnpm exec tsc --noEmit`: exit `0`.
    - `pnpm vitest run tests/unit`: **57 files / 397 tests passed**.
    - `pnpm vitest run --no-file-parallelism tests/integration/sec-04-rls-pg.test.ts tests/integration/off-02-idempotency-pg.test.ts tests/integration/ind-phase3-pg.test.ts`: **3 files / 10 tests passed** against PostgreSQL 16 as non-superuser `app_user` (`NOBYPASSRLS`).
    - Live Playwright Chromium (`390x844`) on Fastify 5 + PG16 `frose_street` (`app_user`, port `55433`): Register stall (`97****49`) -> Settings Regular GST (`36AABCU9603R1ZM`, `5%`, FSSAI `23626001000123`, stall address) + reload persistence -> Cash order (`FS-2627-0001`, `6000 + 150 CGST + 150 SGST = 6300` paise) & `TAX INVOICE` receipt -> switch to `composition` + UPI order with manual Soundbox/App confirmation (`FS-2627-0002`, `6000` paise, `0` tax) & `BILL OF SUPPLY` receipt -> void order `#2` (`"Customer changed mind"`) persisted in PG16. Console errors: `0`, page errors: `0`, CSP violations: `0`, unexpected HTTP >=400 errors: `0`, horizontal overflow: `0px`, server log errors (`level>=40`): `0`.
- **Next Permitted Step:** Phase 3 Closed & Merged to `master` (`2bcfc27`).
- **Phase 4: Production SaaS UI/UX Overhaul, Themes & Complete Daily Operations (COMPLETE on `phase4/saas-ui-ux-overhaul`):**
  - **Step 0 (`master` Sync & Gate Rule):** Fast-forward merged verified `2bcfc27` into `master` and pushed `origin/master` (`2bcfc279346549b6f163b991269ae9233c582d18`); recorded permanent `master` branch merge/push gate in `AGENTS.md` (`1208580`).
  - **`UX-01` (`036b8e5`):** Added idempotent Migration `018_phase4_orders_menu_enhancements.ts` (`orders.cash_paise`, `orders.upi_paise`, `orders.edited_at`, `orders.edit_note`, `'split'` payment method constraint, `menu_items.is_veg`, `menu_items.variants_json`) preserving `app_user` grants and `FORCE ROW LEVEL SECURITY`. Added `PUT /api/v1/orders/:id` (atomic item/note/payment edit, tax recalculation, `order:updated` WS broadcast), enhanced split Cash+UPI accounting in `OrderService` and `GallaService`, added IST filtered `GET /api/v1/orders/history` + filtered summary totals, and extended menu Zod `.strict()` schemas for `isVeg` and `variants`. Verified by `ux-01-orders-menu-enhancements.test.ts` and `ux-01-pg.test.ts`.
  - **`UX-02` (`26f4bb5`):** Created semantic design tokens & 3 instant themes (`light`, `dark`, `sunlight`) in `client/css/tokens.css`, responsive line-free SaaS component system in `client/css/ui-kit.css` (`48px` tap targets, `tabular-nums`, mobile 5-tab bottom bar + `>=1024px` sidebar rail, Dynamic Island cart, sheets, drawers, KPIs, switches, skeletons, toasts), zero-flash `client/js/theme.js`, and 100% CSP-safe `client/js/ui-components.js` (`FroseUI` using `FroseSafeDom`). Verified by `ux-02-design-system.test.ts`, `sec-08-xss.test.ts`, and `sec-09-csp-extract.test.ts`.
  - **`UX-03` (`9bcb507`):** Rebuilt `client/billing.html`, `client/css/workspace.css`, `client/js/billing.js`, and `client/js/billing-page.js` into a unified 5-tab Vendor SaaS Workspace (`Bill`, `Orders`, `Menu`, `Payments`, `Settings`), desktop split-pane live Cart, mobile Dynamic Island cart pill, Half/Full/Custom variant picker sheet, Dine-In/Parcel toggle, Cash quick-tender (`Exact`/`₹50`/`₹100`/`₹200`/`₹500` + Change Due), honest UPI QR (`"Customer Paid via UPI (Confirm on Soundbox/App)"` / `"Marked paid (UPI)"`), Split (Cash + UPI) calculator, and statutory receipt + WhatsApp bill copy, while preserving 100% of Phase 2 offline billing (`idb-store.js`, `SyncEngine`, Ed25519 + clock-rollback guard) and Phase 3 SW update banner (`client/sw.js`).
  - **`UX-04` (`4ce51c2`):** Built `client/js/orders-panel.js` (Active vs History IST presets & date range, payment/status filters, search, summary totals, Order Detail Drawer, Live Edit Order sheet calling `PUT /api/v1/orders/:id` + `order:updated` sync, statutory receipt & void flow) and `client/js/payments-panel.js` (4 Galla KPIs, Cash vs UPI split bar, filterable ledger, `+ Add Expense` sheet, `Close Day / Z-Report` cash variance drawer).
  - **`UX-05` (`55f08e2`):** Built `client/js/menu-panel.js` (instant search, category filter chips, `+ Category`, `+ Add Item` with `Veg/Non-Veg`, `Variants`, and safe-URL live image preview, optimistic Available/Sold-Out toggles) and grouped 6-card Settings Hub in `client/js/settings-component.js` (Stall Profile + GST/FSSAI compliance, UPI QR upload/preview, 3-card Theme switcher, Kitchen/Packaging QR Pairing modal + Revoke devices, 4-digit PIN setup, Offline/Sync health & Safe Logout), synced onto `/menu-setup.html`.
  - **`UX-06` (`1fc355b`):** Added `client/css/portals-saas.css` and upgraded `kitchen.html`/`kitchen.js` (default Obsidian Dark, `<5m`/`5-10m`/`>10m` SLA timer pills, `Start Cooking`, `PARCEL`/`EDITED` badges, live `order:updated`), `packaging.html`/`packaging.js` (`PARCEL`/`EDITED` badges, live `order:updated`), `login.html`, `register.html`, `admin.html`/`admin-page.js` (theme toggle, slide-over Vendor Inspector Drawer with `+30d` license renewal, zero `localStorage` vendor PII caching), `theme.d.ts`, `ui-components.d.ts`, and `client/sw.js` precache (`frose-street-v9-production-v54-phase4-ux`).
  - **Verification:**
    - `pnpm exec tsc --noEmit`: exit `0`.
    - `pnpm vitest run tests/unit`: **59 files / 405 tests passed**.
    - `pnpm vitest run --no-file-parallelism tests/integration/sec-04-rls-pg.test.ts tests/integration/off-02-idempotency-pg.test.ts tests/integration/ind-phase3-pg.test.ts tests/integration/ux-01-pg.test.ts`: **4 files / 11 tests passed** against PostgreSQL 16 as non-superuser `app_user` (`NOBYPASSRLS`).
    - Live Playwright Chromium verification on Fastify 5 + PG16 (`app_user`, port `55433`) across `390x844` mobile & `1280x800` desktop and all 3 themes (`light`, `dark`, `sunlight`): Vendor onboarding (`911****333`) -> theme cycling & persistence (`0px` overflow across all 3 themes on mobile & desktop) -> Menu Veg + Half/Full variants + optimistic Sold Out toggle -> Bill Full variant + Dynamic Island + Split Cash ₹50 + UPI ₹60 + Statutory Receipt modal -> Kitchen KDS (`/kitchen`) live ticket + Orders Tab Live Edit (`PUT /api/v1/orders/:id`) -> KDS live `order:updated` (`3x`, `EDITED` badge, `0px` overflow) -> Payments Tab KPIs (`₹390` Net Sales, `₹280` UPI, `₹200` Expense added live) -> Settings Profile/Composition/FSSAI & Kitchen QR Pairing modal -> Offline reload (`Offline — 0 pending`) & `OFF-01` Cash bill syncing back online -> Packaging (`/packaging`, `2` orders, `0px` overflow) -> Super Admin (`998****655`, `/admin` `1280x800`: KPI cards, search, slide-over Vendor Inspector Drawer, +30d license renewal, `frose_vendors_directory === null`). Console errors: `0`, page errors: `0`, CSP violations: `0`, unexpected HTTP >=400 responses: `0`, server log errors (`level>=40`): `0`.
  - **Phase 4 Visual & UX Polish Patch (`acad1e2`, `8a55eb6`, `b941b4d`, `20bb55d`):**
    - **`UX-FIX-01` (`acad1e2`, `20bb55d`):** Fixed KDS & Packaging dark/light/sunlight contrast via explicit semantic tokens in `client/css/portals-saas.css`; fixed `PARCEL` vs. `DINE-IN` end-to-end with Migration `019_add_order_type_to_orders.ts` (`orders.order_type`), `normalizeOrderType` in `order.service.ts`, strict Zod `orderType` in `order.routes.ts`, and `billing.js`/`storage-adapter.js`/`kitchen.js`/`packaging.js` sync (regression tested in `tests/unit/ux-fix-01-parcel-qr.test.ts`); replaced all `api.qrserver.com` calls with 100% local offline CSP-safe QR generator `client/js/qr-local.js` precached in `client/sw.js` (`frose-street-v9-production-v55-phase4-ux-polish`).
    - **`UX-FIX-02` (`8a55eb6`):** Styled `.saas-drawer-panel` with solid opaque `var(--bg-elevated)` surface & `44x44px` close button, normalized Postgres `DATE`/`TIMESTAMPTZ` expiry strings (`"No active expiry"` fallback) and non-zero plan pricing in `admin-page.js` & `admin.service.ts`, added row-click to open Vendor Inspector Drawer, and included `split` orders in `Platform Gross Volume` Cash/UPI breakdown.
    - **`UX-FIX-03` (`b941b4d`):** Auto-hid `#pos-floating-cart-pill` on empty cart and added `148px` mobile grid bottom padding when cart is non-empty; moved `.saas-toast-stack` to bottom (`84px` / `144px` above cart pill on mobile, `24px` bottom-right on desktop); refactored Menu Manager rows to 2-row `.pos-menu-row-card` with `>=44x44px` actions; fixed `1280x800` 4-column dish card inline stepper clipping & `390x844` header breathing room; enforced `>=44x44px` tap targets (`#btn-toggle-password`, `#btn-add-variant-row`, sheet `✕` buttons, `#split-upi-confirm-check` label), compact mobile Cash Checkout Sheet (`Change Due` + `Pay Cash` visible without scroll), and non-negative `#zreport-counted-cash` default in `payments-panel.js`.
    - **Polish Verification:** `pnpm exec tsc --noEmit` (exit `0`), `pnpm vitest run tests/unit` (**60 files / 408 tests passed**), sequential PG16 (`app_user`) integration tests (**4 files / 11 tests passed**), and live Playwright Chromium verification on Fastify 5 + PG16 (`app_user`, `390x844` & `1280x800`): **50/50 checks passed**, `0` console errors, `0` page errors, `0` CSP violations, `0` HTTP `>=400` errors, `0` broken images, `0px` horizontal overflow, `0` external `api.qrserver.com` calls.
- **Next Permitted Step:** Phase 4 Closed & Merged to `master` (`29c7c3a`).
- **Phase 5: Localization, CA Exports & Production VPS Launch Pack (COMPLETE on `phase5/i18n-exports-production` from `29c7c3a` — Production Launch Readiness Complete):**
  - **Step 0 (`master` Sync):** Fast-forward merged `phase4/saas-ui-ux-overhaul` (`29c7c3a`) into `master` and pushed `origin/master` (`29c7c3ad33f52f23a2a180aa30810a27d16fe008`); cut branch `phase5/i18n-exports-production`.
  - **`I18N-01` (`897dda1`):** Created zero-dependency, CSP-safe `client/js/i18n.js` (+ `client/js/i18n.d.ts`) supporting `en` (English), `te` (Telugu — తెలుగు), `hi` (Hindi — हिन्दी), and `ta` (Tamil — தமிழ்), persisted in `localStorage` (`frose_ui_lang`). Applied strictly via `.textContent` and `.placeholder` across `/billing.html`, `/kitchen.html`, `/packaging.html`, `kitchen.js`, `packaging.js`, `payments-panel.js`, and `settings-component.js` (4-pill **Language / భాష / भाषा / மொழி** selector), leaving dynamic dish names and statutory receipt text intact. Verified complete key parity and zero unsafe DOM sinks in `tests/unit/i18n-01-localization.test.ts`.
  - **`EXP-01` (`eeb9958`):** Added authenticated, RLS-isolated (`requireAuth`, `requireRole('owner', 'cashier')`, `withTenantContext(vendorId)`) CSV export endpoints `GET /api/v1/galla/export/sales.csv` and `GET /api/v1/galla/export/expenses.csv` in `galla.routes.ts` & `galla.service.ts` with strict Zod IST `dateFrom`/`dateTo` validation, integer-paise to INR formatting (`6300 -> 63.00`), and CSV formula-injection neutralization (`'=` / `'+` / `'-` / `'@`). Wired 1-tap **"Export Sales CSV (CA / GST)"** and **"Export Expenses CSV"** buttons in `client/js/payments-panel.js`. Verified in `tests/unit/exp-01-csv-exports.test.ts` and `tests/integration/exp-01-csv-pg.test.ts` (PG16 `app_user`).
  - **`OPS-01` (`5360a3a`, `8d4f617`):** Added `GET /health/ready` in `server/src/app.ts` (`SELECT 1` DB probe returning `200` when healthy and `503` without leaking internal credentials when unreachable); added `Dockerfile` (multi-stage Node 22 slim, non-root `node` user, `pnpm install --prod --frozen-lockfile`, built `dist/`), `docker-compose.prod.yml` (Fastify 5 + PG16 + Caddy 2 HTTPS, non-exposed PG port, log rotation, healthchecks), `deploy/Caddyfile`, `deploy/backup-pg.sh` (14-day retention + optional S3/R2 sync), and `DEPLOY.md`; updated `client/sw.js` (`frose-street-v9-production-v56-phase5-i18n-ops`, precaching `/js/i18n.js` and passing `/health*` directly to network). Verified in `tests/unit/ops-01-health-and-deploy.test.ts` and `tests/unit/off-04-service-worker.test.ts`.
  - **Verification:**
    - `pnpm exec tsc --noEmit`: exit `0`.
    - `pnpm vitest run tests/unit`: **63 files / 418 tests passed**.
    - Sequential PG16 (`app_user`) integration tests (`sec-04-rls-pg`, `off-02-idempotency-pg`, `ind-phase3-pg`, `ux-01-pg`, `exp-01-csv-pg`): **5 files / 12 tests passed** against PostgreSQL 16 as non-superuser `app_user` (`NOBYPASSRLS`).
    - Live Playwright Chromium verification on Fastify 5 + PG16 (`app_user`, port `55433`, `390x844` mobile & `1280x800` desktop): `GET /health/ready` (`200`, `db: connected`) -> Vendor login (`98****xx`) -> Regular GST Cash order (`₹63.00`) & Expense (`₹63.00`) -> Language switching across `te`, `hi`, `ta`, `en` with reload persistence (`0px` horizontal overflow across all 4 scripts on Billing, Payments, and Kitchen KDS) -> `Export Sales CSV` (`200`, `text/csv`, `frose-sales-2026-11-26.csv`, `63.00`) & `Export Expenses CSV` (`200`, `text/csv`, `frose-expenses-2026-11-26.csv`, `63.00`) -> Offline reload with updated `sw.js` (`FroseI18n` cached). Browser console errors: `0`, page errors: `0`, CSP violations: `0`, unexpected HTTP `>=400` responses: `0`, server log errors (`level>=40`): `0`.
- **Next Permitted Step:** **Phase 5 & Production Launch Readiness COMPLETE (Gate Stop).** Committed locally on `phase5/i18n-exports-production`; awaiting explicit Project Head approval before merging/pushing to `origin/master`.
- **Super Admin Portal Overhaul (`ADMIN-01` through `ADMIN-05` on `feat/super-admin-overhaul` from `abf7523` — Verification Complete, Gate Stop):**
  - **`ADMIN-01` (`c023eba`):** Fixed `serializeBigInt` `Date` corruption (`val instanceof Date -> toISOString()`) in `server/src/modules/admin/admin.routes.ts`, excluded `is_superadmin = true` and cancelled orders consistently in `admin.service.ts` (`getOverview`, `getAnalytics`), removed duplicate JS handlers & `ReferenceError`, removed `&pwd=` URL parameter leaks and hardcoded UPI VPAs, wired menu add/toggle to backend APIs, removed fake offline vendor-create fallback, and deleted dead `client/js/admin.js`.
  - **`ADMIN-02` (`1888fbb`):** Extracted all inline `<style>` and color hacks from `client/admin.html` into `client/css/admin.css` strictly over `tokens.css` & `ui-kit.css` semantic variables (Crisp Light, Obsidian Dark, Sunlight High-Contrast; fixed `html, body` mobile scroll lock and sticky topbar); replaced all emojis with CSP-safe SVG helper `FroseAdminIcons` (`createElementNS`); built linear header, 4-column KPI grid (`tabular-nums`, Cash/UPI split, clickable filters), sticky table headers + `⋯` overflow menus, single mobile bottom nav (`<1024px`), and stacked mobile cards (`<768px`, `>=44x44px` tap targets).
  - **`ADMIN-03` (`3bf34dc`):** Standardized universal tap-outside and `Escape` topmost-layer dismissal, `saas-modal-open` scroll locking, URL query state & `history.pushState`/`popstate` synchronization (`?tab=&vendor=`), in-app Back navigation (`#btn-inspector-back`), `/` & `Ctrl+K`/`Cmd+K` search shortcut, replacement of all `alert()`/`confirm()` with `FroseUI.confirmModal`/`showToast`, and double-click mutation guards (`withButtonLock`).
  - **`ADMIN-04` (`f10c1ec`):** Added Migration `020_admin_audit_and_suspended.ts` (`suspended_reason`, `monthly_fee_paise BIGINT`, `admin_audit_logs` with `app_user` grants and superadmin RLS policy), `403 ACCOUNT_SUSPENDED` enforcement on login/refresh in `auth.routes.ts`, `GET /api/v1/admin/vendors/:id/detail` (profile, compliance, license, devices, turnover, subscriptions), `POST /api/v1/admin/vendors/:id/renew` (flexible durations, payment method, ledger insert, audit log), `DELETE /api/v1/admin/vendors/:id/devices/:deviceId`, `POST /api/v1/admin/vendors/:id/unlock` (`login_lockouts`), `GET /api/v1/admin/audit-logs`, and real Postgres latency/port + `WebSocketHub.getStats()` telemetry in `GET /api/v1/admin/system-health`; wired 360° Inspector Drawer, full Edit Stall modal, persistent Suspend/Reactivate kill-switch, and Audit & Health view.
  - **`ADMIN-05` (`83bae84` + final polish commit):** Added DB-derived `GET /api/v1/admin/alerts`, `GET /api/v1/admin/subscriptions`, and formula-safe CSV exports `GET /api/v1/admin/export/vendors.csv` & `GET /api/v1/admin/export/subscriptions.csv`; wired Notifications drawer 1-click vendor redirect, Overview `Action Needed Today`, Subscriptions Ledger tab, and CSV download actions; bumped `client/sw.js` precache (`frose-street-v9-production-v57-admin-overhaul`); added PG16 suite `tests/integration/admin-overhaul-pg.test.ts`; fixed empty `src=""` on `#qr-modal-image` and `390px` header wordmark wrapping.
  - **Verification (secrets & PII redacted):**
    - `pnpm exec tsc --noEmit`: exit `0`.
    - `pnpm vitest run tests/unit`: **69 files / 434 tests passed**.
    - Sequential PG16 (`app_user`, `NOBYPASSRLS`) integration suites (`admin-overhaul-pg`, `sec-04-rls-pg`, `off-02-idempotency-pg`, `ind-phase3-pg`, `ux-01-pg`, `exp-01-csv-pg`): **6 files / 13 tests passed** across migrations `001`–`020`.
    - Live Playwright Chromium verification on Fastify 5 + PG16 (`app_user`, port `55433`, redacted admin/vendor test accounts) across `1440x900`, `1280x800`, `768x1024`, and `390x844` (Light / Dark / Sunlight themes): `?tab=&vendor=` reload & `Escape`/tap-outside/Browser Back drawer dismissal, `/` search shortcut, `+30d` flexible renewal, `Fiscal Ledger`, `Edit Stall`, `Menu Manager` add/toggle, `Suspend` (`403 ACCOUNT_SUSPENDED` verified against `/api/v1/auth/login`) & `Reactivate`, `Overview`/`Subscriptions`/`Analytics`/`Users`/`Audit & Health`/`Settings`, Notifications bell deep-link, and `/api/v1/admin/export/*.csv` formula neutralization. Console errors: `0`, page errors: `0`, CSP violations: `0`, unexpected network errors (`>=400`): `0`, broken images: `0`, horizontal overflow across all viewports: `0px`, mobile `<44x44px` interactive targets: `0`.
- **Next Permitted Step:** **Super Admin Portal Overhaul COMPLETE (`feat/super-admin-overhaul`).** Stopped at Project Head gate awaiting explicit approval before merging/pushing to `master`.
- **Vendor POS UX Upgrades (`POS-UX-01` & `POS-UX-02` on `feat/pos-image-picker-and-category-rail` — Verification Complete, Gate Stop):**
  - **`POS-UX-01` (`4a5bd6a`):** Replaced the preset-first dish photo flow in `#modal-add-dish` (`client/billing.html`, `client/js/billing.js`, `client/css/workspace.css`) with a direct **Take Photo (Camera)** (`capture="environment"`) and **Choose from Gallery** picker featuring offscreen `<canvas>` resize & compression (max `400x400px`, WebP/JPEG quality `0.75` stepping down to target `<= 60 KB` / hard cap `<= 120 KB`), live `64x64px` thumbnail preview with `✕` remove button, and collapsed `Presets or Paste https:// URL (optional)` fallback (no automatic Biryani photo default; removed hardcoded Biryani fallback in `billing.js` and `client/js/idb-store.js`). Enforced strict raster data URI validation (`^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$`, max `180_000` chars) in `server/src/modules/menu/menu.routes.ts`, `menu.service.ts`, and `client/js/safe-dom.js`, and updated `imgSrc` CSP in `server/src/app.ts` to `["'self'", 'data:', 'blob:', 'https:']`.
  - **`POS-UX-02` (`10471c8` + desktop 3-col & `openAddDishModal` DOM-event fix):** Replaced the horizontal category chip bar on the Bill tab with a Blinkit/Zepto-style 2-column split workspace (`pos-bill-split-body`): left-side independently scrollable vertical category rail (`#pos-category-sidebar.pos-category-rail`, `88px` mobile / `132px` tablet+desktop, `>=48px` items, active left accent bar, `+ Add` button) and right-side independently scrollable dish grid (`pos-dishes-pane`, category header count, dense 2-column mobile cards, 3-column `1024px–1380px` desktop cards so inline `- 1 +` steppers never clip, and `148px` bottom clearance when Dynamic Island cart pill is active). Added 4-language `i18n.js` keys (`en`, `te`, `hi`, `ta`) and bumped `client/sw.js` cache (`frose-street-v9-production-v58-pos-ux`).
  - **Verification (secrets & PII redacted):**
    - `pnpm exec tsc --noEmit`: exit `0`.
    - `pnpm vitest run tests/unit`: **69 files / 437 tests passed**.
    - Sequential PG16 (`app_user`, `NOBYPASSRLS`) integration suites (`sec-04-rls-pg`, `off-02-idempotency-pg`, `ind-phase3-pg`, `ux-01-pg`, `admin-overhaul-pg`, `exp-01-csv-pg`): **6 files / 13 tests passed** across migrations `001`–`020`.
    - Live Playwright Chromium verification on Fastify 5 + PG16 (`app_user`, port `55433`, redacted test vendor) at `390x844` (Light, Dark, Sunlight, Telugu `te`) and `1280x800` Desktop: uploaded 600x600 PNG via Gallery picker -> canvas compressed to `data:image/webp;base64,...` (`400px`, `2 KB`) -> `POST /api/v1/menu` (`201`) -> persisted in PG16 and rendered (`naturalWidth: 400`) after full page reload; 6 categories scrolled & filtered accurately; `+ Add` / `- 1 +` steppers & Dynamic Island checkout verified; `0px` horizontal overflow across all viewports/themes/languages; `0` console errors, `0` page errors, `0` CSP violations, `0` unexpected HTTP `>=400`, `0` broken images. Review screenshots saved to `_pos_ux_screenshots/`.
- **Next Permitted Step:** **Vendor POS UX Upgrades (`feat/pos-image-picker-and-category-rail`) COMPLETE.** Stopped at Project Head gate awaiting explicit approval before merging/pushing to `master`.
- **PWA Auto-Update Architecture (`PWA-UPD-01` through `PWA-UPD-03` on `feat/pwa-auto-update` from `d9fc36b` — Verification Complete, Gate Stop):**
  - **`PWA-UPD-01` (`faf0b82`):** Added deterministic `12`-char SHA-256 `buildId` generator over `client/` core assets + `package.json` version (with `process.env.APP_BUILD_ID` override and in-memory cache) in `server/src/config/build-info.ts`; exposed `GET /api/v1/version` (`Cache-Control: no-store`, `CDN-Cache-Control: no-store`, rate-limit `300/min`); added explicit `GET /sw.js` route BEFORE `@fastify/static` injecting `buildId` for `__FROSE_BUILD_ID__` with `no-cache, no-store, must-revalidate`, `CDN-Cache-Control: no-store`, `Cloudflare-CDN-Cache-Control: no-store`, and `Service-Worker-Allowed: /`; enforced `Cache-Control: no-cache, must-revalidate` + `CDN-Cache-Control: no-cache` on `.html`, `manifest.json`, `.js`, and `.css` static responses and portal HTML aliases in `server/src/app.ts`.
  - **`PWA-UPD-02` (`88ed7da`):** Upgraded `client/sw.js` to dynamic `CACHE_NAME = 'frose-street-' + BUILD_ID` with `{ cache: 'reload' }` precaching, strict waiting-state lifecycle (never calls `self.skipWaiting()` inside `install`; activates only via `SKIP_WAITING` message), `activate` cleanup restricted to obsolete `frose-street-*` caches + `self.clients.claim()`, `network-only` bypass for `/api/*`, `/health*`, `/ws`, and `/sw.js`, `3000ms` `AbortController` network-first for HTML navigations, `CACHE_NAME`-scoped cache-first for static assets, and zero IndexedDB modifications.
  - **`PWA-UPD-03` (`1374e03`):** Created 100% CSP-safe `client/js/pwa-updater.js` (zero unsafe DOM sinks, zero inline scripts/styles) loaded across all 8 HTML shells (`billing.html`, `kitchen.html`, `packaging.html`, `admin.html`, `login.html`, `register.html`, `menu-setup.html`, `index.html`) and precached in `client/sw.js`, removing duplicate scattered SW registrations from `billing.js`, `app.js`, and `session-guard.js`; registered `/sw.js` with `{ updateViaCache: 'none' }` and triggers on load, `visibilitychange`, `focus` (`>=30s` throttle), `online`, and `10m` `/api/v1/version` polling; added localized (`en`, `te`, `hi`, `ta`) `.pwa-update-banner` UI in `client/css/ui-kit.css` & `style.css` (`>=44x44px` tap targets, `z-index: 350` below modals, `body.has-cart-items` clearance above Dynamic Island), `controllerchange` single-reload guard + `3s` fallback safety, and `App Version` (`v<version> · <shortBuildId>`) + `Check for Updates` / `Update Now` controls in both `settings-component.js` (`/billing` Settings) and `admin.html` / `admin-page.js` (`/admin` Settings).
  - **Verification (secrets & PII redacted):**
    - `pnpm exec tsc --noEmit`: exit `0`.
    - `pnpm vitest run tests/unit`: **72 files / 445 tests passed**.
    - Sequential PG16 (`app_user`, `NOBYPASSRLS`) integration suites (`sec-04-rls-pg`, `off-02-idempotency-pg`, `ind-phase3-pg`, `ux-01-pg`, `admin-overhaul-pg`, `exp-01-csv-pg`): **6 files / 13 tests passed** across migrations `001`–`020`.
    - Live Playwright Chromium end-to-end simulation on Fastify 5 (`localhost:3100`) + PG16 (`app_user`, port `55433`, redacted test stall) at `390x844` mobile: loaded `/billing.html` under `APP_BUILD_ID="build_v1"` (`frose-street-build_v1`, Settings `v1.0.0 · build_v1`, manual check toast `"You're on the latest version"`) -> restarted Fastify 5 with `APP_BUILD_ID="build_v2"` without clearing storage -> triggered `visibilitychange` while on active Bill screen with Dynamic Island cart -> verified `"New update available"` banner (`44px` tap targets, `0px` horizontal overflow, `0` overlap with cart pill/nav/topbar, `_pwa_update_proof.png`), Dark theme cycle, `Later` -> Settings `"Update ready"` badge persistence, and `visibilitychange` re-prompt -> clicked `Update Now` -> automatic single reload to `frose-street-build_v2` (old `frose-street-build_v1` deleted, Settings `v1.0.0 · build_v2`, IndexedDB `frose_offline_db` sentinel intact) -> offline Airplane Mode (`context.setOffline(true)`) reload succeeded from `frose-street-build_v2`. Console errors (online): `0` (offline `/api/*` returned intentional `503 OFFLINE`), page errors: `0`, CSP violations: `0`, unexpected HTTP errors: `0`.
- **Next Permitted Step:** **PWA Auto-Update Architecture (`feat/pwa-auto-update`) COMPLETE.** Stopped at Project Head gate awaiting explicit approval before merging/pushing to `master`.
- **PWA Cache-Busting, Fast SW Install & Admin Mobile Clearance (`feat/pwa-cache-bust-and-fast-install` from `ba2acf9` — Verification Complete, Gate Stop):**
  - **Atomic HTML -> JS/CSS/Manifest Version Stamping (`server/src/app.ts`):** Added `renderStampedHtml` and registered dynamic `.html` portal routes (`/`, `/index.html`, `/login.html`, `/register.html`, `/billing.html`, `/kitchen.html`, `/packaging.html`, `/menu-setup.html`, `/admin.html`) before `@fastify/static` to stamp `?v=${buildId}` onto local `/js/*`, `/css/*`, and `/manifest.json` references, with `Cache-Control: no-cache, no-store, must-revalidate`, `CDN-Cache-Control: no-store`, and `Cloudflare-CDN-Cache-Control: no-store`.
  - **Sub-Second SW Activation & Manifest Fix (`client/sw.js`, `client/manifest.json`):** Split `sw.js` precaching into `CORE_PRECACHE_ASSETS` (11 critical files in `install`) and non-blocking `SECONDARY_PRECACHE_ASSETS` (`warmSecondaryAssets()` in `activate`), keeping `ignoreSearch: true` for `?v=${buildId}` offline cache hits; separated `manifest.json` icons into explicit `"purpose": "any"` and `"purpose": "maskable"` entries for `192x192` and `512x512`.
  - **Mobile `/admin.html` Bottom-Nav Clearance (`client/css/admin.css`):** Increased `.admin-main` bottom padding to `calc(112px + env(safe-area-inset-bottom, 0px))` so `#btn-action-view-all` and lowest Overview/Vendors actions scroll cleanly above `.admin-bottom-nav`.
  - **Verification (secrets & PII redacted):**
    - `pnpm exec tsc --noEmit`: exit `0`.
    - `pnpm vitest run tests/unit`: **73 files / 448 tests passed** (including `tests/unit/pwa-cache-bust-and-fast-install.test.ts` and updated `tests/unit/pwa-upd-01-build-and-headers.test.ts`).
    - Sequential PG16 (`app_user`, `NOBYPASSRLS`) integration suites (`sec-04-rls-pg`, `off-02-idempotency-pg`, `ind-phase3-pg`, `ux-01-pg`, `admin-overhaul-pg`, `exp-01-csv-pg`): **6 files / 13 tests passed** across migrations `001`–`020`.
    - Live Playwright Chromium verification on BOTH `http://localhost:3100` AND `https://street.frosetech.com` (`390x844` mobile & `1280x800` desktop): `navigator.serviceWorker.controller` activated in `886ms` (local) and `2420ms` (prod) (`<= 2500ms`); authenticated Vendor (`/billing?setup=1`, redacted account) verified all JS/CSS stamped with `?v=8ffdce9f1cdc`, theme toggle, `+ Add` category, `+ Dish`, and Settings bottom tab (`0` console errors, `0` page errors); Airplane Mode (`setOffline(true)`) reload succeeded with `?v=8ffdce9f1cdc` assets and `#btn-bill-quick-add` operational; `/admin.html` (`390x844`, mocked `/api/v1/auth/me` since Super Admin credentials were not provided) scrolled `#btn-action-view-all` cleanly above `.admin-bottom-nav` (`btnBottom: 594 < navTop: 783`, `viewAllClear: true`).
- **Next Permitted Step:** **PWA Cache-Busting & Fast Install (`feat/pwa-cache-bust-and-fast-install`) COMPLETE.** Stopped at Project Head gate awaiting explicit approval before merging/pushing to `master`.
- **Vendor Portal & Connected Subportals Rebuild & Polish (`VENDOR-01` through `VENDOR-06` on `feat/vendor-portal-overhaul` from `master` `530f809` — Verification Complete, Gate Stop):**
  - **`VENDOR-01` (`80a4c7d`):** Added Migration `021_vendor_upi_and_galla_counted.ts` (`vendors.upi_id`, `vendors.payee_name`, `daily_summaries.counted_cash_paise BIGINT`), registered in `migrator.ts`, `types.ts`, and `database-migrations.test.ts`; extended `GET /api/v1/auth/me` and `PATCH /api/v1/auth/profile` (strict Zod `.strict()`, RLS-scoped) to persist and return `upiId` & `payeeName`; replaced decorative fake QR SVGs in `billing.js` (`payUpiOrder()`) and `settings-component.js` with scannable `FroseQrLocal.toDataUrl(...)` UPI QR codes (encoding `upi://pay?pa=...&pn=...&am=...&cu=INR`) and clear `"Set UPI ID in Settings"` CTA when unconfigured; wired `savePaymentScanner()` to PostgreSQL; added explicit `isVeg: boolean` across every dish in `STREET_MENU_PRESETS` (`menu.presets.ts`) and persisted `is_veg` in `seedPresets()` (`menu.service.ts`). Verified in `tests/unit/vendor-01-upi-presets.test.ts`.
  - **`VENDOR-02` (`51eb342`):** Refactored `updateCartUI(affectedDishId)` in `client/js/billing.js` to patch only the affected `[data-dish-id]` `.saas-dish-action-slot` via `patchDishCardAction()` without rebuilding `#pos-dishes-grid`; added `120ms` debounce with instant Enter/Clear on `#bill-search-input`; reused single module-level `BroadcastChannel('frose_orders')` in `billing.js` and `orders-panel.js`; added double-tap in-flight locks & loading states across `executeOrderSuccess`, `submitVoidOrder`, `submitAddDish` (`billing.js`), `submitOrderEdit` (`orders-panel.js`), expense/close-day (`payments-panel.js`), and `togglingItemIds` (`menu-panel.js`). Verified in `tests/unit/vendor-02-perf-locks.test.ts`.
  - **`VENDOR-03` (`9a0a4a4`):** Implemented LIFO `overlayStack`, tap-outside backdrop dismissal (honoring `data-static-backdrop="true"`), global `Escape` dismissal, `syncModalScrollLock()`, and `history.pushState`/`popstate` synchronization (`froseOverlay` & `froseTab`) across `client/js/ui-components.js`, `billing-page.js`, `billing.js`, `orders-panel.js`, `payments-panel.js`, `kitchen.js`, and `packaging.js`, preventing hardware/browser `Back` from leaving `/billing.html` while overlays or secondary tabs are open; routed station switch sheets via `FroseUI.openSheet` and added `← Back` controls on Checkout, Order Detail, Z-Report, Menu Setup, Kitchen, and Packaging sheets. Verified in `tests/unit/vendor-03-overlay-stack.test.ts`.
  - **`VENDOR-04` (`57b5fdc`):** Unified Light, Dark, and Sunlight theme tokens across `/login.html`, `/register.html`, `/menu-setup.html`, `/kitchen.html`, and `/packaging.html` (`tokens.css`, `ui-kit.css`, `workspace.css`, `portals-saas.css`); removed Burgundy/Cream overrides on `/menu-setup.html` and fixed `.form-input-setup` flex squish (`>=44px` height), replacing native `alert()`/`confirm()` with `FroseUI`; eliminated raw OS emojis and empty `src=""` attributes across vendor HTML/JS pages; fixed `FroseTheme.subscribe()` + `FroseUI.renderThemeIcon()` SVG sync; changed `1024px–1279px` dish grid to `repeat(2, minmax(0, 1fr))` (`195px` cards, zero clipping), stacked `<639px` card footer steppers (`>=44x44px`), `.saas-switch` inside `.saas-switch-wrap`, and `156px`/`96px` mobile rail/grid bottom clearance. Note: updated `tests/unit/login-security.test.ts` to allow the restored `"New stall?" -> /register.html` link explicitly requested by `VENDOR-04` while keeping PIN login eliminated. Verified in `tests/unit/vendor-04-theme-zero-emoji.test.ts`.
  - **`VENDOR-05` (`6fd9fc8`):** Reset `#split-cash-input` & `#cash-tendered-input` whenever cart total changes (`lastCartTotalPaise`); protected `clearCurrentCart` with `FroseUI.confirmModal`; made `#pos-sync-status-badge` clickable to open the **Offline Outbox Inspector** (`#outbox-inspector-modal`) with `Sync Now`; added **Subscription & Plan Status** card (`#settings-subscription-card`) and clickable expiry alert banner (`#pos-subscription-banner`); added `countedCashPaise` persistence to `POST /api/v1/galla/close-day` (`galla.routes.ts`, `galla.service.ts`, `payments-panel.js`) and immediate `updateVariance()` calculation on Z-Report open; added rush accelerators (`/` search shortcut, `Escape` blur/clear, `+ Custom ₹` modal `#modal-custom-item`, per-item Parcel pill notes); extended `client/js/i18n.js` (`en`, `te`, `hi`, `ta`) across dynamic workspace UI strings; aligned `/index.html` with `tokens.css`/`theme.js`, removing dummy `3,480`/`PAIR-8821` data and hydrating live Galla telemetry via `client/js/index-page.js`. Verified in `tests/unit/vendor-05-checkout-i18n-hub.test.ts`.
  - **`VENDOR-06` Verification (secrets & PII redacted):**
    - `pnpm exec tsc --noEmit`: exit `0`.
    - `pnpm vitest run tests/unit`: **78 files / 473 tests passed** (+ targeted re-run of impacted files after final touch-target polish).
    - Sequential PG16 (`app_user`, `NOBYPASSRLS`) integration suites (`sec-04-rls-pg`, `off-02-idempotency-pg`, `ind-phase3-pg`, `ux-01-pg`, `admin-overhaul-pg`, `exp-01-csv-pg`, `vendor-overhaul-pg`): **7 files / 14 tests passed** across migrations `001`–`021`.
    - Live Playwright Chromium verification on Fastify 5 + PG16 (`app_user`, port `55433`, redacted temporary QA stall cleaned post-test) across **all 7 viewports** (`360x800`, `390x844`, `412x915`, `768x1024`, `1024x768`, `1280x800`, `1440x900`), **all 3 themes** (`light`, `dark`, `sunlight`), and **Telugu (`te`)**: onboarding (`/register.html`), Dark login & menu-setup, Settings UPI persistence across reload (`qastall@oksbi`), in-place card patching (`sameNode: true`, `2.2ms`), real UPI QR image generation (`data:image/png;base64,...`, `205px`), `Escape` / browser `Back` overlay stack keeping `/billing.html` open, Telugu Z-Report `countedCashPaise` variance (`+₹100 Over`), `/kitchen.html`, `/packaging.html`, and `/` hub (`₹60` live Galla, zero dummy values). Console errors: `0`, page errors: `0`, unexpected HTTP `>=400` responses: `0`, broken images: `0`, horizontal overflow across all viewports: `0px`, mobile/tablet `<44x44px` touch targets: `0`. Screenshots archived in `_vendor_after_screenshots/` (`01`–`06`).
- **Next Permitted Step:** **Vendor Portal & Connected Subportals Rebuild (`feat/vendor-portal-overhaul`) COMPLETE (Gate Stop).** Committed locally on `feat/vendor-portal-overhaul`; awaiting explicit Project Head approval before merging or pushing to `master`.

---

## Multi-Period Reports, 4-Digit Owner PIN, Binary Exports & Per-Item Fulfillment (`RPTS-01`–`RPTS-03`, `KDS-ITEM-01`–`KDS-ITEM-02`)
- **Branch:** `feat/reports-pin-and-item-fulfillment` (cut from `master` at `1d80795`)
- **Implemented & Verified:**
  1. **`RPTS-01` (Migration `022` + Owner PIN + Multi-Period Analytics API):** Added `vendors.owner_pin_hash`, `profit_adjustments` table (`BIGINT` paise + `app_user` RLS policy `tenant_isolation_profit_adjustments`), and `order_items.{kitchen_ready, kitchen_ready_at, packaging_ready, packaging_ready_at}`. Implemented `crypto.scryptSync` + `crypto.timingSafeEqual` 4-digit Owner PIN (`POST /api/v1/auth/owner-pin`, `POST /api/v1/auth/owner-pin/verify` with 5-attempt / 15-min `429 PIN_LOCKED` lockout, `hasOwnerPin` boolean in `/me`), `GET /api/v1/galla/report`, and PIN-protected `PATCH/DELETE /api/v1/galla/expenses/:id` + `POST /api/v1/galla/profit-adjustments` (keeping `login-security.test.ts` PIN login disabled).
  2. **`RPTS-02` (Binary PDF & Word `.docx` Export Engine):** Added `GET /api/v1/galla/report/export?from=&to=&format=pdf|docx` generating pure Node `%PDF-1.4` binary PDFs and pure Node OOXML `.docx` ZIP archives (`node:zlib` + CRC32 + XML escaping, zero headless Chromium or native dependencies).
  3. **`RPTS-03` (Reports & Owner PIN UI):** Added segmented period filters (`Today`, `Yesterday`, `This Week`, `This Month`, `Custom Date`), Financial Summary Grid, Net Profit card with `Edit / Adjust (PIN)`, `FroseUI.openSheet` 4-digit PIN keypad & setup modal, expense edit & profit adjustment sheets, PDF/DOCX/CSV downloads, Settings Owner PIN security controls, and 4-locale i18n (`en`, `te`, `hi`, `ta`). Fixed `api-client.js` `AUTH_BYPASS_PATHS` so wrong Owner PIN `401` responses do not trigger 401 refresh retries.
  4. **`KDS-ITEM-01` & `KDS-ITEM-02` (Per-Item Fulfillment Backend + Kitchen/Packaging/Orders UI):** Added `PATCH /api/v1/orders/:orderId/items/:itemId/fulfillment`, automatic parent order transitions (`preparing <-> ready <-> served` using `ready_at` / `delivered_at`), bulk `/status` item flag sync, `partialReadyQueue` in `GET /api/v1/orders/live` & `/active`, `order:item_updated` WebSocket broadcasts, Kitchen & Packaging per-item checklist sheets + `Mark All Ready` / `Mark All Packed`, Billing Orders live Ready/Packed progress pills, and `>=44x44px` `.brand-lockup` touch target fix.
- **Verification Summary:**
  - `pnpm exec tsc --noEmit`: exit `0`
  - `pnpm vitest run tests/unit`: **83/83 files, 492/492 tests passed**
  - `pnpm vitest run --no-file-parallelism tests/integration --testTimeout=30000 --hookTimeout=45000`: **8/8 files, 15/15 tests passed** against PG16 (`app_user`, `NOBYPASSRLS`) across migrations `001`–`022` (including `tests/integration/reports-pin-and-items-pg.test.ts`)
  - `pnpm run migrate:latest`: Migration `022_reports_pin_and_item_fulfillment` applied cleanly on live PG16
  - Live Playwright Chromium E2E (`http://127.0.0.1:3188`, PG16 `app_user`, `390x844` + `1280x800`, Light/Dark/Sunlight): `0` console errors, `0` page errors, `0` unexpected HTTP `>=400` responses, `0` CSP violations, `0px` horizontal overflow, `0` touch targets `<44x44px`, `0` temporary QA rows remaining in PG16. Screenshots saved locally (untracked) in `_rpts_kds_screenshots/` (`01`–`04`).
- **Next Permitted Step:** **`RPTS-01`–`RPTS-03` & `KDS-ITEM-01`–`KDS-ITEM-02` (`feat/reports-pin-and-item-fulfillment`) COMPLETE (Gate Stop).** Committed locally on `feat/reports-pin-and-item-fulfillment`; awaiting explicit Project Head approval before merging or pushing to `master`.

---

## Send Bill WhatsApp with Thermal-Print Receipt Image (`feat/whatsapp-thermal-receipt-image`)
- **Branch:** `feat/whatsapp-thermal-receipt-image` (cut from `master`)
- **Implemented & Verified:**
  1. **Receipt Modal & Localization (`client/billing.html`, `client/js/i18n.js`):** Replaced the primary green `"Copy Bill Text (WhatsApp)"` button in `#receipt-modal` (and `#btn-flash-copy-whatsapp` in `#token-flash-modal`) with `"Send Bill WhatsApp"` (`#btn-send-whatsapp`, unified inline SVG, `>=44px` height), retaining `#btn-copy-bill-text` as a secondary `"Copy Receipt Text"` button; added `en`, `te`, `hi`, and `ta` keys (`receipt.send_whatsapp`, `receipt.copy_text`, `receipt.wa_phone_title`, `receipt.wa_phone_hint`, `receipt.wa_phone_label`, `receipt.wa_phone_placeholder`, `receipt.wa_phone_invalid`, `receipt.wa_send_action`, `receipt.wa_image_ready`, `receipt.wa_share_sent`).
  2. **Phone Number Input Sheet (`#whatsapp-phone-sheet`, `client/js/billing.js`):** Implemented `FroseUI.openSheet('whatsapp-phone-sheet')` with fixed `+91` badge, `inputmode="tel"`, `maxlength="10"`, paste/input sanitization, inline validation, `Enter` submit, and tap-outside / `Escape` / hardware `Back` dismissal.
  3. **High-DPI Thermal Receipt Image Generator & WhatsApp Delivery (`client/js/receipt-view.js`, `client/js/receipt-view.d.ts`):** Added `normalizeWhatsAppPhone`, `buildWhatsAppCaption`, `buildWhatsAppUrl`, `getThermalCanvasMetrics`, `renderReceiptToCanvas`, and `buildThermalReceiptImage` rendering `58mm` (`384px` logical @ `2x`) and `80mm` (`576px` logical @ `2x`) thermal receipts onto an HTML5 `<canvas>` and exporting `receipt-<receiptNo>.png` (`image/png`). Uses `navigator.share({ files: [pngFile], text })` when supported, or triggers PNG download + toast + `window.open('https://wa.me/91<number>?text=...', '_blank', 'noopener,noreferrer')`.
- **Verification Summary (secrets & PII redacted):**
  - `pnpm exec tsc --noEmit`: exit `0`
  - `pnpm vitest run tests/unit`: **84/84 files, 497/497 tests passed** (including `tests/unit/whatsapp-thermal-receipt.test.ts`)
  - `pnpm vitest run tests/integration --no-file-parallelism`: **8/8 files, 15/15 tests passed** on PostgreSQL 16 (`app_user`, `NOBYPASSRLS`)
  - Live Playwright Chromium (`http://127.0.0.1:3199/billing`, `390x844` mobile, Light & Dark themes): verified `#btn-send-whatsapp` (`>=44px`), `#whatsapp-phone-sheet` (`Escape` & backdrop dismissal, `>=44px` touch targets, `0px` horizontal overflow), invalid number inline error, valid 10-digit submit generating valid PNG (`\x89PNG`) download `receipt-FS-2627-0006.png` and `https://wa.me/91...` redirect with `0` console errors, `0` page errors, `0` CSP errors, and `0` unexpected network errors.
- **Next Permitted Step:** **Send Bill WhatsApp (`feat/whatsapp-thermal-receipt-image`) COMPLETE (Gate Stop).** Committed locally on `feat/whatsapp-thermal-receipt-image`; awaiting explicit Project Head approval before merging or pushing to `master`.

---

## Navigation Stack, Top-Bar Back Button & Analytics/Reports -> Payments Routing (`feat/nav-stack-and-payments-routing`)
- **Branch:** `feat/nav-stack-and-payments-routing` (cut from `master` at `adc4db4`)
- **Implemented & Verified:**
  1. **`NAV-01` (Analytics / Reports -> Payments Tab Routing):** Updated `client/index.html` (`#btn-open-reports`, `#btn-dock-analytics`, and clickable `#galla-drawer` glance strip) to route directly to `/billing.html?tab=payments`, removed the duplicate `#reports-modal`, and updated `client/js/billing.js` (`normalizeWorkspaceTab`) to map `?tab=reports`, `?tab=analytics`, `#reports`, `#analytics`, and `hashchange` events directly to the `payments` tab.
  2. **`NAV-02` (Top-Bar Back Arrow Across All Portal Pages):** Added unified `1.75px`-stroke SVG back arrow button (`data-nav-back`, `aria-label="Back"`, `.frose-nav-back` with `min-width: 44px; min-height: 44px` in `client/css/ui-kit.css`) to `/billing.html`, `/kitchen.html`, `/packaging.html`, `/menu-setup.html`, `/login.html`, `/register.html`, and `/index.html`.
  3. **`NAV-03` (Deterministic Navigation & Overlay Stack Controller):** Created `client/js/nav-controller.js` (precached in `client/sw.js` and loaded across all portal pages) managing a bounded `sessionStorage` navigation stack (`frose_nav_stack_v1`) + `history.state` metadata, single-tap `[data-nav-back]` / `[data-nav-href]` delegation, LIFO overlay dismissal prior to tab/page back-stepping, exact previous-tab/previous-page restoration (including `/index.html` -> `/menu-setup.html` -> `/index.html` instead of hardcoded `/billing`), and deterministic empty-stack fallback.
- **Verification Summary (secrets & PII redacted):**
  - `pnpm exec tsc --noEmit`: exit `0`
  - `pnpm vitest run tests/unit`: **85/85 files, 512/512 tests passed** (including `tests/unit/nav-stack-and-payments-routing.test.ts` with 15 tests)
  - `pnpm vitest run tests/integration --fileParallelism=false`: **8/8 files, 15/15 tests passed** on PostgreSQL 16
  - Live Playwright Chromium (`390x844` and `1280x800` across Light, Dark, and Sunlight themes): verified `0` functional failures, `0` CSP violations, `0px` horizontal overflow, `>=44x44px` back arrow touch targets on all 7 portal pages, single-click Reports -> Payments routing, `?tab=reports`/`?tab=analytics`/`#reports`/`#analytics` alias activation, and multi-step overlay -> tab -> previous-page back navigation. (Note: rapid-loop navigation across 6 theme/viewport passes triggered Fastify's localhost `429` rate limit on later iterations; `app.js:172` has a pre-existing `pinModal is not defined` reference on window click.)
- **Next Permitted Step:** **Navigation Stack & Payments Routing (`feat/nav-stack-and-payments-routing`) COMPLETE (Gate Stop).** Committed locally on `feat/nav-stack-and-payments-routing`; awaiting explicit Project Head approval before merging or pushing to `master`.

---

## Brand Identity, Adaptive PWA Icons, Header Lockups & Cold-Launch Animation (`feat/brand-icons-and-launch-animation`)
- **Branch:** `feat/brand-icons-and-launch-animation` (cut from `master`)
- **Implemented & Verified:**
  1. **`BRAND-01` (Precision Vector Assets & Adaptive PWA Icons):** Created deterministic asset generator (`scripts/generate-brand-icons.mjs`) outputting watermark-free vector masters (`client/icons/frose-mark.svg`, `client/icons/favicon.svg`, `client/icons/logo-lockup-light.svg`, `client/icons/logo-lockup-dark.svg`) and exact-dimension PNGs (`favicon-32.png` `32x32`, `icon-192.png` `192x192`, `icon-512.png` `512x512`, `icon-maskable-192.png` `192x192` inside 60% safe zone, `icon-maskable-512.png` `512x512` inside 60% safe zone, `apple-touch-icon.png` `180x180`) on `#F4F7F6` ground.
  2. **`BRAND-02` (PWA Manifest, HTML Head Links & Service Worker Precache):** Updated `client/manifest.json` (`id: "/"`, `background_color: "#F4F7F6"`, `theme_color: "#0F172A"`, separate `any` and `maskable` icon entries), added `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`, and `manifest.json` links across all 8 portal HTML files (`index.html`, `login.html`, `register.html`, `billing.html`, `menu-setup.html`, `kitchen.html`, `packaging.html`, `admin.html`), and precached all new assets in `client/sw.js` while keeping `CORE_PRECACHE_ASSETS <= 12`.
  3. **`BRAND-03` (Sub-Second Cold-Launch Splash, Unified Header Lockups & `app.js` Fix):** Created CSP-safe `client/js/launch-splash.js` (zero `innerHTML`, `sessionStorage` key `frose_cold_launch_v1` single-run guard, theme-aware Light/Sunlight vs Dark lockup, `~820ms` 60fps CSS/SVG animation with `prefers-reduced-motion` support and immediate `pointer-events: none` exit) + `.frose-launch-splash` / `.frose-brand-emblem-tile` styles in `client/css/ui-kit.css`, unified header/auth brand lockups across all 8 portal HTML pages, and removed the undefined `pinModal` reference in `client/js/app.js`.
- **Verification Summary (secrets & PII redacted):**
  - `pnpm exec tsc --noEmit`: exit `0`
  - `pnpm vitest run tests/unit`: **86/86 files, 523/523 tests passed** (including `tests/unit/brand-icons-and-launch.test.ts` with 11 tests)
  - `pnpm vitest run tests/integration --fileParallelism=false`: **8/8 files, 15/15 tests passed** on PostgreSQL 16
  - Live Playwright Chromium (`390x844` and `1280x800` across Light, Dark, and Sunlight themes): verified cold-launch splash renders on fresh session (`logo-lockup-light.svg` in Light, `logo-lockup-dark.svg` in Dark), disappears cleanly within `<= 1.2s`, does NOT replay on reload, all brand images load (`naturalWidth > 0`, `0` broken images), `0` console errors, `0` page errors, `0` CSP violations, `0` unexpected HTTP `>=400`, `0px` horizontal overflow, and `0` `.frose-nav-back` targets `<44x44px`. Proof screenshots saved in `_brand_launch_screenshots/`.
- **Next Permitted Step:** **Brand Identity & Cold-Launch Animation (`feat/brand-icons-and-launch-animation`) COMPLETE (Gate Stop).** Committed locally on `feat/brand-icons-and-launch-animation`; awaiting explicit Project Head approval before merging or pushing to `master`.

### Post-Merge Inline-SVG & Entry-Page Upgrade (`feat/brand-icons-and-launch-animation`)
- **Delta Implemented:**
  - Upgraded `client/js/launch-splash.js` and `client/css/ui-kit.css` to render direct inline `<svg>` shapes via `createElementNS` (zero `<use>`, `stroke-dashoffset`, `clip-path`, or raw HTML injection) with staged GPU-only `transform`/`opacity` choreography: emblem settle (`0–280ms`), `FROSE STREET` wordmark glide (`200–520ms`), emerald shimmer sweep (`0–780ms`), and smooth exit (`pointer-events: none`).
  - Added `/js/launch-splash.js?v=1.0.0` to `kitchen.html`, `packaging.html`, and `admin.html` (completing all 6 entry pages: `index.html`, `login.html`, `billing.html`, `kitchen.html`, `packaging.html`, `admin.html`).
  - Replaced `<img src="/icons/frose-mark.svg">` inside `.frose-brand-emblem-tile` across all 8 portal HTML files with direct inline `<svg viewBox="0 0 120 120">` emblems.
- **Verification Summary (secrets & PII redacted):**
  - `pnpm exec tsc --noEmit`: exit `0`
  - `pnpm vitest run tests/unit`: **86/86 files, 523/523 tests passed** (including `tests/unit/brand-icons-and-launch.test.ts` with 11 tests)
  - `pnpm vitest run tests/integration --fileParallelism=false`: **8/8 files, 15/15 tests passed** on PostgreSQL 16
  - Live Playwright Chromium (`390x844` and `1280x800` across Light, Dark, and Sunlight themes): verified inline-SVG cold-launch splash (`FROSE STREET`, disappeared in `1390ms`, no replay on reload), `0` console errors, `0` page errors, `0` CSP violations, `0` unexpected network errors, `0px` horizontal overflow, `0` broken images, and `0` header touch targets `<44x44px`. Proof screenshots updated in `_brand_launch_screenshots/01-cold-launch-splash.png` and `_brand_launch_screenshots/02-portal-headers-and-icons.png`.

---

## PWA Icons, Emerald-Obsidian Home Refactor, Collision-Free Headers & UI Gates (`feat/pwa-brand-header-and-ui-gates`)
- **Branch:** `feat/pwa-brand-header-and-ui-gates` (cut from `master`)
- **Implemented & Verified:**
  1. **`FIX-01` (Versioned PWA Icons & `BUILD_ID` Asset Hashing):** Generated `-v2` versioned icon assets (`favicon-v2.svg`, `favicon-32-v2.png`, `icon-192-v2.png`, `icon-512-v2.png`, `icon-maskable-192-v2.png`, `icon-maskable-512-v2.png`, `apple-touch-icon-v2.png`) via `scripts/generate-brand-icons.mjs`, updated `client/manifest.json`, `client/sw.js`, and all 8 portal HTML heads, updated `server/src/config/build-info.ts` (`collectCoreClientAssets()`) to hash `.png` and `.svg` files, and kept `client/js/launch-splash.js` active in both standalone PWA and browser tabs.
  2. **`FIX-02` (Emerald Green + Deep Obsidian Refactor):** Removed all legacy maroon/burgundy/orange brand accents (`#5B0612`, `#700A18`, `#2A0A10`, `#FFF5F6`, `#F59E0B`/`#EA580C` brand accents) from `client/index.html`, `client/css/style.css`, and `client/js/receipt-view.js`, replacing hardcoded surfaces with `tokens.css` variables for Light, Dark, and Sunlight parity and updating the Home welcome stall SVG and `<meta name="theme-color" content="#0F172A">`.
  3. **`FIX-03` (Collision-Free 2-Tier Responsive Headers):** Updated `client/css/portals-saas.css` and `client/menu-setup.html` so stat-heavy headers (`kitchen.html`, `packaging.html`) wrap `.kds-header-stats` / `.packaging-header-stats` onto a dedicated second row below `768px`, `Stations` compacts to a `44x44px` icon button below `480px`, and `register.html` / `menu-setup.html` / `billing.html` truncate cleanly at `360x800` with `>=44x44px` touch targets.
  4. **`FIX-04` (Root vs. Child Back-Button Architecture):** Removed `[data-nav-back]` from root screens (`index.html`, `login.html`), kept `[data-nav-back]` on all 5 child screens (`billing.html`, `kitchen.html`, `packaging.html`, `menu-setup.html`, `register.html`), and guarded root paths in `client/js/nav-controller.js`.
  5. **`FIX-05` (Permanent `AGENTS.md` + Playwright Anti-Overlap & UX Gate):** Added `scripts/verify-ui-gates.mjs` (`pnpm verify:ui-gates`) and codified the 6 mandatory UI/UX pre-approval gates in `AGENTS.md`.
- **Verification Summary (secrets & PII redacted):**
  - `pnpm exec tsc --noEmit`: exit `0`
  - `pnpm vitest run tests/unit`: **86/86 files, 524/524 tests passed**
  - `pnpm vitest run tests/integration --fileParallelism=false`: **8/8 files, 15/15 tests passed** on PostgreSQL 16
  - `pnpm verify:ui-gates`: **72/72** portal/viewport/theme combinations (`360x800`, `390x844`, `1280x800` × Light, Dark, Sunlight across all 8 portals) passed with **0** collisions, **0** hit-test failures, **0** touch targets `<44x44px`, **0** legacy maroon hexes/styles, **0** console/page/CSP errors, and **0px** horizontal overflow. Proof screenshots inspected in `_ui_gate_screenshots/`.
- **Next Permitted Step:** **Gate Stop.** Committed locally on `feat/pwa-brand-header-and-ui-gates`; awaiting explicit Project Head approval before merging or pushing to `master`.


---

## i18n Interpolation Root-Cause Fix & Gates 7–8 Anti-Regression Upgrade (`fix/i18n-interpolation-and-e2e-regression-gates`)
- **Branch:** `fix/i18n-interpolation-and-e2e-regression-gates` (cut from `master`)
- **Root Cause (`BUG-01`):**
  - `client/js/billing.js` contained a duplicate hoisted `function tr(key, fallback)` at lines 1418–1424 that shadowed `function tr(key, fallback, vars)` at lines 92–99, silently dropping the `vars` interpolation object on every `tr()` call in `billing.js` (`bill.all_items`, `bill.category_items`, `bill.cart_summary`, `bill.sizes_count`, `bill.from_price`, `status.offline_pending`), causing literal `{count}`, `{unit}`, and `{total}` to render in the UI.
  - `client/js/i18n.js` (`applyTranslations`) also lacked a guard against overwriting parameterized `[data-i18n]` nodes when `data-i18n-params` was absent, and `client/js/payments-panel.js` had a 2-arg `tr(key, fallback)` helper.
- **Implemented & Verified:**
  1. **`BUG-01` (Root-Cause Fix & Unit Regression Suite):** Removed the shadowed `tr()` declaration in `client/js/billing.js`, upgraded `tr()` in `client/js/payments-panel.js` to forward `vars`, hardened `client/js/i18n.js` (`t()` + `applyTranslations()` with `data-i18n-params` support and anti-clobbering guard), and added `tests/unit/i18n-interpolation-integrity.test.ts`.
  2. **`GATE-01` (Gate 7 & Gate 8):** Added Gate 7 (Global Visible-Text Corruption Scanner for `{...}`, `{{...}}`, `${...}`, `undefined`, `NaN`, `[object Object]`) to `scripts/verify-ui-gates.mjs`, created `scripts/verify-e2e-flows.mjs` (Gate 8 live E2E cart/checkout/theme-cycle/tab-switch and cross-portal flows at `360x800` & `390x844`), and wired `pnpm verify:all-gates` in `package.json`.
  3. **`GATE-02` (Permanent `AGENTS.md` Rules):** Codified Gates 7–8, the Cross-Feature Blast-Radius Rule, No Dynamic Text Clobbering Rule, and Final-Commit Verification Rule in `AGENTS.md`.
- **Verification Summary (after final commit; secrets & PII redacted):**
  - `pnpm exec tsc --noEmit`: passed
  - `pnpm vitest run tests/unit`: passed
  - `pnpm vitest run tests/integration --fileParallelism=false`: passed
  - `pnpm verify:all-gates`: passed; proof screenshot `_e2e_proof_screenshots/billing-cart-fixed.png` visually verified (`All · 2 items`, `8 items · ₹400`).
- **Next Permitted Step:** **Gate Stop.** Committed locally on `fix/i18n-interpolation-and-e2e-regression-gates`; awaiting explicit Project Head approval before merging or pushing to `master`.


---

## Auth Redirect, Child Back Navigation & Gate 9 (`fix/auth-redirect-and-back-navigation`)
- **Branch:** `fix/auth-redirect-and-back-navigation` (cut from `master`)
- **Root Causes:**
  1. **Wrong Post-Login Redirect (`/billing?setup=1` instead of `/index.html`):** `client/js/idb-store.js` (`clearSessionStorageKeys`, line 524) wiped `frose_first_login_done` on logout, and `client/js/login-page.js` (lines 124–135) branched on `!localStorage.getItem('frose_first_login_done')` to redirect via `window.location.href = '/billing?setup=1'` instead of `window.location.replace('/index.html')`.
  2. **Broken `#btn-billing-back` / Child Back Navigation:** `client/js/nav-controller.js` (`getEmptyFallbackUrl`, lines 190–205) defaulted authenticated child portals to `/billing.html` instead of `/index.html`, `readStack()` did not filter `/login.html` or `/register.html`, `recordCurrentEntry()` did not clear `frose_nav_stack_v1` when returning to `/index.html` via native `history.back()`, and `client/js/ios-fast-nav.js` (`window.fastNavigate`, lines 38–47) wrapped cross-page `window.location.href` inside `document.startViewTransition(...)`.
  3. **Phone Back Gesture (`history.back()`) Returning to `/login.html`:** `client/js/login-page.js` (lines 119, 128, 133) used `window.location.href` instead of `window.location.replace(...)` and lacked an active-session check on load and `pageshow` (`bfcache` `event.persisted`) restore; logout fallbacks (`client/js/index-page.js:33`, `client/js/dom-events.js:25`, `client/js/kitchen.js:896`, `client/js/packaging.js:912`) used `location.href` and did not clear `sessionStorage` nav/return keys.
- **Implemented:**
  1. **`AUTH-NAV-01`:** Updated `client/js/login-page.js` to redirect vendor logins strictly to `/index.html` via `window.location.replace('/index.html')` (Super Admin to `/admin.html`), added load + `pageshow` bfcache session redirect guard, and updated `client/js/idb-store.js` plus all portal logout fallbacks (`index-page.js`, `dom-events.js`, `kitchen.js`, `packaging.js`) to wipe `sessionStorage` nav/return keys and redirect with `window.location.replace('/login.html')`.
  2. **`AUTH-NAV-02`:** Hardened `client/js/nav-controller.js` to filter `/login.html` and `/register.html` from `frose_nav_stack_v1`, clear the nav stack when landing on root portals (`/index.html`, `/login.html`, `/admin.html`), prevent self-looping, route `register.html` back to `/login.html`, and fall back deterministically to `/index.html` on all authenticated child portals; simplified `client/js/ios-fast-nav.js` `fastNavigate` to assign `window.location.href = url` directly.
  3. **`GATE-03`:** Added **Gate 9 — Auth Lifecycle, Landing Route & Back-Gesture Integrity** to `scripts/verify-e2e-flows.mjs` and codified it in `AGENTS.md`; added `tests/unit/auth-redirect-and-nav-lifecycle.test.ts` and updated `tests/unit/nav-stack-and-payments-routing.test.ts`.
- **Verification Summary (after final commit; secrets & PII redacted):**
  - `pnpm exec tsc --noEmit`, `pnpm vitest run tests/unit`, `pnpm vitest run tests/integration --fileParallelism=false`, `pnpm verify:all-gates` (Gates 1–9).
- **Next Permitted Step:** **Gate Stop.** Committed locally on `fix/auth-redirect-and-back-navigation`; awaiting explicit Project Head approval before merging or pushing to `master`.


---

## Production-Blocker Fixes & Real-DB Gate 10 (`feat/prod-readiness-crud-upi-pin-nav-wa`)
- **Branch:** `feat/prod-readiness-crud-upi-pin-nav-wa` (cut from `master`)
- **Root Causes (File Paths + Line Numbers):**
  1. **`PROD-01` (Missing Category CRUD Backend & UI):** Categories existed only as a raw string column on `menu_items` (`server/src/db/migrations/003_create_menu_items.ts:10`) and client-side `FroseIdbStore.setMeta('categories', ...)` (`client/js/billing.js:1642`, `client/js/menu-setup.js:91`); `server/src/modules/menu/menu.routes.ts` had zero category endpoints, and `client/js/menu-panel.js` had no Edit/Delete category controls.
  2. **`PROD-02` (UPI ID Add/Update/Select Persistence):** `vendors` stored only a single `upi_id` (`server/src/db/migrations/021_vendor_upi_and_galla_counted.ts:6`) with no multi-UPI list/default selection, `client/index.html:1170` duplicated `#sett-upi-id` outside `#settings-panel-root`, and `client/js/settings-component.js:868` only updated `btn-save-upi-settings` / `renderSettingsHub()` inside `billing.html` without syncing `index.html` or server-backed UPI entries.
  3. **`PROD-03` (WhatsApp Receipt Image Gesture Block):** `client/js/billing.js:1526-1547` (`submitWhatsAppReceipt`) awaited `FroseReceiptView.buildThermalReceiptImage(...)` (`canvas.toBlob`) inside the click handler before calling `navigator.share({ files })`, breaking the synchronous user-gesture activation window on mobile browsers.
  4. **`PROD-04` (Flat Tab History on Back):** `client/js/nav-controller.js:230-245` (`recordTab`) pushed a new `history.pushState` and `frose_nav_stack_v1` entry for every sub-tab switch (`Orders` → `Menu` → `Settings`), forcing Back to step through every old sub-tab instead of returning to `Bill` first and exiting to `/index.html` second.
  5. **`PROD-05` (PIN Change/Verify Failures & Missing Eye Toggles):** `server/src/modules/auth/auth.schemas.ts:52-60` and `server/src/modules/auth/auth.service.ts:350,434` restricted PINs strictly to 4 digits (`/^\d{4}$/`), `client/js/settings-component.js:461-512` lacked Confirm New PIN, inline error display (`data?.message` was omitted at line 505), `403 CURRENT_AUTH_REQUIRED` stale-cache recovery, background-hydration input protection (`initSettings`), and `44×44px` Eye Show/Hide toggles across Settings, Payments PIN sheet (`client/js/payments-panel.js:662`), and Registration (`client/register.html:358-372`).
- **Implemented:**
  1. **`PROD-01`:** Added `server/src/db/migrations/023_menu_categories.ts` (strict tenant RLS + `app_user` grants + backfill), `GET/POST/PUT/DELETE /api/v1/menu/categories` with rename propagation to `menu_items` and safe dish reassignment on delete, plus Edit/Delete modals and controls in `client/billing.html`, `client/js/billing.js`, `client/js/menu-panel.js`, and `client/js/menu-setup.js`.
  2. **`PROD-02`:** Added `server/src/db/migrations/024_vendor_upi_ids.ts`, `POST/PATCH/DELETE /api/v1/auth/upi-ids` endpoints, and multi-UPI selector/add/remove/default UI in `client/js/settings-component.js` + `client/index.html`.
  3. **`PROD-03`:** Added background receipt PNG `File` pre-rendering (`prewarmReceiptImage`) in `client/js/billing.js` and 1-tap synchronous `shareReceiptImageSync` (`#btn-share-receipt-image` in `client/billing.html`) alongside direct `wa.me/91<phone>` customer chat. (Note: WhatsApp `wa.me` deep-links support text-only prefill; attaching a PNG image directly into a pre-selected chat without the OS share sheet requires the server-side WhatsApp Business Cloud API.)
  4. **`PROD-04`:** Redesigned `client/js/nav-controller.js` + `client/js/index-page.js` into a 3-Tier Hierarchical Navigation State Machine (Tier 1 Overlays → Tier 2 Single-Entry Sub-Tab to `Bill`/`Dashboard` → Tier 3 Exit to `/index.html`, never `/login.html`).
  5. **`PROD-05`:** Enabled 4–6 digit string PINs preserving leading zeros (`0482`, `009123`), added `FroseSafeDom.wrapPasswordInput` (`44×44px` Eye SVG toggle, zero `innerHTML`), Confirm New PIN, inline error alerts, and stale-state recovery across Settings, Payments PIN sheet, and Registration.
  6. **`GATE-04`:** Added **Gate 10 (Real-PostgreSQL Persistence & Hierarchical Nav E2E Gate, 10A–10E)** to `scripts/verify-e2e-flows.mjs` and codified Gate 10 in `AGENTS.md`.
- **Next Permitted Step:** **Gate Stop.** All automated checks (`tsc --noEmit`, `tests/unit`, `tests/integration`, `pnpm verify:all-gates` Gates 1–10) run after final commit; awaiting explicit Project Head approval before merging or pushing to `master`.


---

## SaaS Feature-Flagged Master QR, Dine-In Tables, Split/Proof Checkout & Packaging WhatsApp Ready (`feat/saas-master-qr-tables-checkout-wa`)
- **Branch:** `feat/saas-master-qr-tables-checkout-wa` (cut from `master`)
- **Pre-Implementation Audit:**
  - Verified zero legacy duplicate table-ordering portal files or routes existed in `client/` or `server/`. Unified all public QR self-ordering under `/order/:slug` (`client/order.html`, `client/js/public-order.js`, `server/src/modules/public-order/`).
- **Implemented:**
  1. **`QR-01`:** Added `server/src/db/migrations/025_saas_qr_ordering_and_tables.ts` (`vendors.public_slug`, `vendors.feature_flags`, `vendors.qr_ordering_paused`, `vendor_tables` with strict tenant RLS & `app_user` grants, and QR order/split/proof/WhatsApp columns on `orders`), `server/src/modules/qr/qr-flags.ts`, `memory-db.ts` updates, and `tests/unit/qr-01-schema.test.ts`.
  2. **`QR-02`:** Upgraded `server/src/modules/admin/` and `client/admin.html` / `client/css/admin.css` / `client/js/admin-page.js` with editable `publicSlug` + live `/order/:slug` preview, SaaS Feature Module presets & toggles, passphrase eye toggles, 1-click Master QR Link/PNG export, and `tests/integration/qr-02-admin-flags-pg.test.ts`.
  3. **`QR-03`:** Added `server/src/modules/tables/` (`GET/POST/PUT/DELETE /api/v1/tables`, `PATCH /api/v1/tables/qr-pause`), feature-flagged Master Stall QR card + Branded Obsidian/Emerald Standee PNG export + Dine-In Tables manager in `client/js/settings-component.js`, and `tests/integration/qr-03-tables-pg.test.ts`.
  4. **`QR-04`:** Built `/order/:slug` (`client/order.html`, `client/css/public-order.css`, `client/js/public-order.js`) + `/api/v1/public/*` (`public-order.routes.ts`, `public-order.service.ts`, `public-order.sse.ts`) with ~450ms FROSE splash, optional mobile gate, live PostgreSQL menu, Cash/UPI/Split (integer paise), magic-byte-validated payment proof upload, rate-limiting, live SSE tracker, and `tests/integration/qr-04-public-order-pg.test.ts`.
  5. **`QR-05`:** Added `/api/v1/orders/qr-pending`, `/:id/payment-proof`, `/:id/approve-payment`, `/:id/reject-payment`, `/:id/whatsapp-ready`, `client/js/qr-approvals.js` in `billing.html`, QR badges in `kitchen.js` & `packaging.js`, Packaging **Order Ready & WhatsApp** (`wa.me/91<phone>?text=...`), and `tests/integration/qr-05-approval-and-wa-pg.test.ts`.
  6. **`GATE-05`:** Added **Gate 11 (11A–11E)** against real Express + PostgreSQL in `scripts/verify-e2e-flows.mjs` and codified Gate 11 in `AGENTS.md`.
- **Next Permitted Step:** **Gate Stop.** All automated checks (`tsc --noEmit`, `tests/unit`, `tests/integration`, `pnpm verify:all-gates` Gates 1–11) run after final commit, with `_qr_saas_screenshots/` visually inspected; awaiting explicit Project Head approval before merging or pushing to `master`.


---

## Focused UX Patch: 3-Digit QR Verification ID & Dedicated Online Orders Drawer (`feat/qr-ref-id-and-online-orders-badge`)
- **Branch:** `feat/qr-ref-id-and-online-orders-badge` (cut from `master`)
- **Implemented:**
  1. **`QR-UX-01`:** Added `server/src/db/migrations/026_qr_ref_code.ts` (`orders.qr_ref_code`, partial unique index on active `AWAITING_PAYMENT_APPROVAL` rows per vendor, nullable `token_no` until counter approval), `generateQrRefCode()` (`QR-100`..`QR-999`), `/api/v1/public/stalls/:slug/orders` alias, prominent `Order ID: QR-XXX` card on `client/order.html` waiting screen, and `tests/unit/qr-ux-01-ref-code.test.ts`.
  2. **`QR-UX-02`:** Removed `#qr-approvals-strip` from `#tab-panel-bill` (`0px` menu shift), added feature-flagged `#btn-online-orders-trigger` with WhatsApp-style `#online-orders-unread-badge` in `billing.html` header, and built Tier-1 slide-over `#online-orders-drawer` with 3-digit ID filter, `QR-XXX` badges, and live Approve/Reject actions in `client/js/qr-approvals.js` & `client/css/workspace.css`.
  3. **`GATE-06`:** Extended Gate 11 in `scripts/verify-e2e-flows.mjs` and `AGENTS.md` to verify `QR-XXX` format, `0px` menu grid shift, `360x800` header hit-test, live unread badge updates, and `Escape` drawer dismissal.
- **Next Permitted Step:** **Gate Stop.** All post-final-commit checks (`tsc --noEmit`, `tests/unit`, `tests/integration`, `pnpm verify:all-gates` Gates 1–11) run and `_qr_ux_patch_screenshots/` inspected; awaiting Project Head approval before merging or pushing to `master`.


---

## Passwordless Kitchen/Packaging QR Pairing, Strict Kiosk Role-Lock & Instant Device Revocation (`fix/device-qr-pairing-kiosk-lock`)
- **Branch:** `fix/device-qr-pairing-kiosk-lock` (cut from `master`)
- **Pre-Implementation Audit:**
  - Root cause 1 (login bounce): `client/kitchen.html` and `client/packaging.html` load `client/js/session-guard.js` synchronously in `<head>`, which redirected to `/login` when `localStorage` was empty before `kitchen.js`/`packaging.js` could redeem `?pair_token=`, and `kitchen.js`/`packaging.js` called `checkUrlPairing()` without `await`.
  - Root cause 2 (missing RBAC/kiosk/revocation): `requireAuth` and `websocket.routes.ts` did not verify `devices.is_active` in PostgreSQL; `DELETE /api/v1/devices/:id` did not close active WebSockets; `GET /api/v1/auth/me` leaked owner fields and omitted `isDevice`/`lockedPortal`; multiple routes (`/devices`, `/tables`, `/orders/qr-pending`, `/orders/history`, `/orders/:id/payment-proof`, `/menu/categories`, `/subscriptions/status`, `/payments/vpa`) lacked `requireRole`; and UI had no route lock or kiosk header mode.
- **Implemented:**
  1. **`PAIR-01`:** Added `isDevice: true` claim in `DeviceService.pairDevice()`, scoped `GET /api/v1/auth/me` for devices (`lockedPortal`, zero owner PII/secrets), live PostgreSQL `devices.is_active` enforcement + `401 DEVICE_REVOKED` in `requireAuth` and `websocket.routes.ts`, `WebSocketHub.disconnectDevice()` on revocation, strict `requireRole` guards across all route modules, and `tests/integration/pair-01-kiosk-rbac-pg.test.ts`.
  2. **`PAIR-02`:** Updated `client/js/session-guard.js` to intercept `?pair=` / `?pair_token=` / `?token=`, call `POST /api/v1/devices/pair`, scrub URL via `history.replaceState`, hydrate device session, and render CSP-safe error screen on invalid/expired QR; updated `client/js/settings-component.js` to emit `?pair=` URLs with live countdown; updated `kitchen.js`/`packaging.js` to `await` session bootstrap.
  3. **`PAIR-03`:** Added strict kiosk route lock in `session-guard.js` and `nav-controller.js`, `401 DEVICE_REVOKED` status overlay in `api-client.js` and WebSocket `device_revoked` / `4001` handlers, and Kiosk header mode (`.kiosk-station-pill` + `>=44x44px` `#btn-kiosk-disconnect`, hiding `[data-nav-back]` and `#btn-open-station` for devices while keeping them visible for owners).
  4. **`GATE-07`:** Added **Gate 12 (12A–12D)** against real Fastify 5 + PostgreSQL in `scripts/verify-e2e-flows.mjs` and codified Gate 12 in `AGENTS.md`.
- **Next Permitted Step:** **Gate Stop.** All post-final-commit checks (`tsc --noEmit`, `tests/unit`, `tests/integration --fileParallelism=false`, `pnpm verify:all-gates` Gates 1–12) run and `_pair_kiosk_screenshots/` visually inspected; awaiting Project Head approval before merging or pushing to `master`.
