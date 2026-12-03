# FROSE Street — Mandatory Agent & Subagent Rules

These rules apply to the main agent and every subagent on every task. Breaking any rule invalidates the task.

## 1. Pre-Flight Challenge Gate (STOP & QUESTION BEFORE CODING)
Before creating any file, installing any dependency, changing any schema, or editing code, run a 5-point check:
1. **Is it actually needed?** Inspect the existing codebase first; never duplicate utilities, routes, tables, or UI components.
2. **What is the real vendor/user value?** Challenge any change that adds complexity without clear security, reliability, or UX value.
3. **What errors or edge cases will it trigger?** Check offline mode, mobile viewports, auth cookies, CORS/CSP, Postgres types, and race conditions.
4. **Will it disturb anything existing?** Trace every affected caller, route, DB query, migration, and UI screen before editing.
5. **Is there a security, data-loss, or legal/compliance risk?** (Auth, UPI/payment wording, GST/FSSAI, customer PII, git secrets).

**Rule:** If ANY check reveals a conflict, hidden break, redundant work, or ambiguity — STOP and ask the user with concise options before editing. Never blindly follow a flawed prompt.

## 2. Real-Time Human Testing (Zero Fake Verification)
Never claim "verified", "tested", or "all passing" based only on reading code, `grep`, or unit tests.

For EVERY change affecting UI, auth, billing, KDS, settings, WebSockets, or APIs:
1. **Run the real app locally** (backend + frontend) and test it like a human vendor using the browser subagent (`/browser`) or live browser DevTools/Playwright.
2. **Test real flows end-to-end:**
   - Happy path (real clicks, typing, submits, page reloads).
   - Edge/failure paths (empty fields, wrong credentials, unauthorized requests, offline toggle, failed API calls).
   - Mobile POS viewport (`390x844`): verify >= 44px touch targets, readable text, zero overflow/clipping.
3. **Inspect live diagnostics during every flow:**
   - **Browser Console:** Report exact error count. Any uncaught JS error, unhandled promise rejection, or unexpected CSP error is a FAIL — fix it first.
   - **Network Tab:** Verify HTTP status codes, cookie flags, and payloads. Any unexpected 4xx/5xx, failed asset load, or token/PII in a URL is a FAIL.
   - **Server Logs:** Check terminal output for runtime exceptions or leaked secrets/PII.

**Proof-or-It-Didn't-Happen Rule:** Every final report MUST include:
- Exact commands run (build, typecheck, lint, tests) with real pass/fail counts.
- Live browser test log: exact URLs visited, actions performed, viewport tested, console error count (`0` required), and unexpected network error count (`0` required).
- Explicit `NOT VERIFIED LIVE: <reason>` if any flow or browser test could not run. Never fabricate or assume a pass.

## 3. FROSE Street Non-Negotiable Engineering Invariants
- **Money:** Integer paise ONLY (`Number.isSafeInteger` on client, `BIGINT` in Postgres). Never use floats for money; never pass raw `BigInt` to `JSON.stringify`.
- **XSS & DOM Safety:** Never inject dynamic/untrusted data via `innerHTML`, `outerHTML`, `insertAdjacentHTML`, or inline `onclick=` attributes. Use `document.createElement`, `textContent`, and `addEventListener`.
- **Auth & Sessions:** Never store tokens in `localStorage`, `sessionStorage`, or URL query strings. Issue `httpOnly`, `Secure`, `SameSite=Strict` cookies. Validate all route inputs (`body`, `query`, `params`) with strict Zod schemas rejecting unknown fields (block mass assignment like `is_superadmin`).
- **No Hardcoded Defaults or Secrets:** Never hardcode admin accounts, passwords, phone numbers, or default UPI IDs/VPAs in code, seeds, or reports. Redact all secrets/PII in logs and `AUDIT.md`.
- **Multi-Tenant Isolation & RLS:** Every tenant route and query must enforce `vendor_id` ownership (no IDOR) and Row-Level Security. In-memory storage cannot replace durable storage. Keep DB migrations clean, ordered, and reproducible from scratch.
- **Payment Wording:** Never imply FROSE processes or settles UPI payments (use "Marked paid (UPI)", never "Received on FROSE Pay").

## 4. Strict Execution & Git Hygiene
- **TDD per finding:** Write a failing regression test first, verify it fails for the right reason, apply the minimal fix, then confirm it passes.
- **One commit per finding:** Prefix commits with finding IDs (e.g., `SEC-05: ...`). Never bundle unrelated refactors.
- **Minimal Code (Ponytail):** Reuse before adding. The standard library and platform features beat external npm packages. The best code is code never written.
- **Inviolable Git Safety:** NEVER run `git reset --hard`, `git clean -fd`, or force-push. Never discard or overwrite uncommitted user modifications.
- **No silent shortcuts:** Never silently revert files, disable tests, loosen lint/TS rules, or bypass security checks to make a build pass.
- **Hard stop at phase gates:** Wait for explicit user approval of `git diff --stat`, test output, and `AUDIT.md` before starting the next step.
- **Permanent Master Branch Gate:** After completing any phase or sub-phase, commit locally on the phase branch, present the verification report, and ALWAYS STOP to ask Project Head for explicit permission BEFORE merging or pushing to `master`. Never push to `master` without explicit approval for that phase/sub-phase.

## 5. Mandatory UI/UX & Regression Pre-Approval Gates (Gates 1–11)
Before asking Project Head for approval on ANY change (CSS, icons, splash, i18n, navigation, UI, or backend), run `pnpm verify:all-gates` (`scripts/verify-ui-gates.mjs` + `scripts/verify-e2e-flows.mjs`) against the live local server across all 8 portals (`index.html`, `login.html`, `admin.html`, `billing.html`, `kitchen.html`, `packaging.html`, `menu-setup.html`, `register.html`) at `360x800`, `390x844`, and `1280x800` in Light, Dark, and Sunlight modes:
1. **Zero 2D Element Collision Gate:** Pairwise `getBoundingClientRect()` intersection check across all visible header, nav, toolbar, and bottom-dock elements. Any overlap `> 1px` in both axes is an immediate HARD FAIL.
2. **True Hit-Test & Clickability Gate:** Every visible interactive control (`button`, `a`, `[role="tab"]`, `[data-nav-back]`) in headers/navs/docks MUST resolve via `document.elementsFromPoint(cx, cy)` with zero intercepting overlays/siblings, pass Playwright `.click({ trial: true })`, and meet `>= 44x44px` mobile touch targets.
3. **Root vs. Child Back-Button Gate:** Root screens (`index.html`, `login.html`, `admin.html`) MUST have `0` `[data-nav-back]` elements; Child screens (`billing.html`, `kitchen.html`, `packaging.html`, `menu-setup.html`, `register.html`) MUST have a visible, clickable `[data-nav-back]` button.
4. **Brand Palette Regression Guard:** Zero legacy maroon/burgundy hexes (`#5B0612`, `#700A18`, `#2A0A10`, `#FFF5F6`) may exist in `client/` or resolve on primary headers/CTAs. Primary brand identity is Emerald Green (`#10B981` / `#059669`) + Deep Obsidian (`#0F172A`).
5. **Real Asset & Manifest Cache-Busting Gate:** Every icon in `client/manifest.json` must exist on disk, have valid PNG headers/dimensions, and use versioned filenames (`-v2.png` / `-vN.png`) not shadowed by `sw.js`.
6. **Mandatory Visual Proof Before Approval:** Capture and visually inspect `360x800` and `390x844` screenshots of every touched portal before reporting completion.
7. **Global Visible-Text Corruption Scanner (Hard Fail):** Across all 8 portals and after every interactive E2E state change, `document.body.innerText` MUST contain ZERO raw template tokens (`/\{[a-zA-Z_][a-zA-Z0-9_.-]*\}/`, `/\{\{.*?\}\}/`, `/\$\{.*?\}/`) and ZERO broken JS coercions (`/\bundefined\b/`, `/\bNaN\b/`, `/\[object Object\]/`).
8. **Mandatory E2E Business Flow Regression Suite:** Live Playwright Chromium (`360x800` & `390x844`) must verify Billing POS add/decrement/checkout/theme-cycle/tab-switch flows and Cross-Portal navigation (`index.html`, `kitchen.html`, `packaging.html`, `menu-setup.html`) with `0` console/page/CSP errors.
9. **Auth Lifecycle, Landing Route & Back-Gesture Integrity:** Live Playwright Chromium (`390x844`) must verify real Logout -> `/login.html` (storage/nav cleared) -> Vendor Login -> strictly `/index.html` (never `/billing.html`) -> immediate `goBack()` never returns to `/login.html` -> `#btn-billing-back` and `goBack()` from `/billing.html`, `/kitchen.html`, `/packaging.html`, `/menu-setup.html`, and fresh-tab `/billing.html` deterministically return to `/index.html` with session intact.
10. **Real-PostgreSQL Persistence & Hierarchical Nav E2E Gate (Zero Mocks):** Live Playwright Chromium (`390x844`) against the real Fastify 5 + PostgreSQL server must verify: (10A) Category Create -> Rename -> `reload()` -> Delete -> `reload()`; (10B) UPI ID Add/Update -> `reload()` persistence from PostgreSQL; (10C) PIN Eye Show/Hide toggle + Change PIN (with leading-zero string preservation) -> `reload()` + old-PIN 401 / new-PIN 200; (10D) 3-sub-tab Billing navigation (`Orders` -> `Menu` -> `Settings`) returning to `Bill` on 1st Back (`#btn-billing-back` and `page.goBack()`) and `/index.html` on 2nd Back; (10E) Pre-rendered thermal receipt PNG `File` (`size > 1000`, `image/png`) shared synchronously via `navigator.share`.
11. **SaaS Feature-Flagged Master QR, Dine-In Tables, Split/Proof Checkout & Packaging WhatsApp Ready Gate (Zero Mocks):** Live Playwright Chromium (`390x844` & `360x800`) against the real Fastify 5 + PostgreSQL server must verify: (11A) Default stall isolation (`qr_self_ordering: false` blocks `/order/:slug` and hides `#btn-online-orders-trigger`) + Super Admin feature flag enablement & table creation persistence across reload; (11B) Customer `/order/:slug` splash -> mobile gate -> live menu -> Split (Cash + UPI) + PNG proof upload -> `Awaiting Counter Confirmation` displaying valid 3-digit `QR-XXX` ID (`tokenNumber` strictly `null`, blocked from Kitchen/Packaging); (11C) `billing.html` **Online Orders** header icon + live unread badge with `0px` vertical menu shift -> Tier-1 slide-over drawer displaying matching `QR-XXX` -> `Escape` closes onto `Bill` -> `Payment Received` flips customer live to `✓ Payment Received` + Token # & Receipt # + Kitchen/Packaging routing; (11D) Packaging `Order Ready & WhatsApp` -> live customer Ready alert + `whatsapp_notified_at` DB persistence + token-matched `https://wa.me/91<phone>?text=...`; (11E) Dine-In Table QR `?table=T1` -> `TABLE 1 (QR)` routing.
12. **Passwordless Kitchen/Packaging QR Pairing, Kiosk Lock & Instant Revocation Gate (Zero Mocks):** Live Playwright Chromium (`390x844`) against the real Fastify 5 + PostgreSQL server must verify: (12A) Owner generates Kitchen pairing URL -> isolated fresh browser context visits `?pair=...` -> zero redirect to `/login.html`, `?pair=` scrubbed from URL, `/kitchen.html` loads directly with `[data-nav-back]` and Stations switcher hidden; (12B) Paired Kitchen device navigating to `/billing.html`, `/index.html`, or `/packaging.html` redirects back to `/kitchen.html` and owner APIs (`/galla/report`, `/orders/qr-pending`, `POST /menu`) return `403`; (12C) Isolated Packaging pairing opens `/packaging.html` directly and blocks `/kitchen.html` and `/billing.html`; (12D) Owner clicking **Revoke** in Settings immediately disconnects the Kitchen device with `401 DEVICE_REVOKED` and renders the branded **Access Revoked by Owner** screen.

### Permanent Anti-Regression Laws
- **Cross-Feature Blast-Radius Rule:** Every branch—whether touching CSS, icons, splash, i18n, navigation, or backend—MUST run the full `pnpm verify:all-gates` suite (Gates 1–12). Partial verification is strictly forbidden.
- **No Dynamic Text Clobbering Rule:** Never attach bare static `data-i18n` attributes to elements whose text requires runtime interpolation (`{count}`, `{unit}`, `{total}`, prices, names) unless the translation engine preserves and re-applies stored params (`data-i18n-params`).
- **Final-Commit Verification Rule:** All automated checks (`pnpm exec tsc --noEmit`, `pnpm vitest run tests/unit`, `pnpm vitest run tests/integration --fileParallelism=false`, and `pnpm verify:all-gates`) must run and pass 100% AFTER the final commit on the branch, with fresh mobile proof screenshots inspected visually before asking Project Head for merge approval.

