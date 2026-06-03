# Corporate Affiliation Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Chrome Manifest V3 extension that lets auditors manually collect Riskbird company pages, compare multiple companies for affiliation signals, preserve the latest 20 comparison records, copy audit-ready conclusions, and export Excel workpapers.

**Architecture:** A Vite + TypeScript MV3 extension with four extension surfaces: Content Script for Riskbird extraction, Background Service Worker as the single state and storage authority, Side Panel for day-to-day collection and summary review, and Detail Page for full evidence review. Core comparison, normalization, storage, history, and export logic live in focused modules with unit tests.

**Tech Stack:** Chrome Manifest V3, TypeScript, Vite, Vitest, vanilla HTML/CSS/TS, `chrome.storage.local`, SheetJS-compatible `xlsx` package for `.xlsx` export.

---

## Scope Notes

- The current workspace is not a Git repository. Commit steps are included for future repo use; skip them until Git is initialized.
- Riskbird DOM extraction must be validated against real page fixtures. Browser inspection confirmed the current Riskbird page is open and logged in, but DOM snapshot extraction was unstable in this environment, so the implementation must include a fixture-capture/manual-selector task.
- Telephone data is a list, not a single field. Riskbird pages may show a “更多” entry with additional numbers; the extractor must expand or otherwise collect those extra numbers when available.

## File Structure

```text
E:/Codex/Corporate_Affiliation/
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
├── public/
│   └── manifest.json
├── src/
│   ├── shared/
│   │   ├── types.ts
│   │   ├── normalize.ts
│   │   ├── comparator.ts
│   │   ├── conclusion.ts
│   │   └── excel.ts
│   ├── background/
│   │   ├── background.ts
│   │   ├── storage.ts
│   │   ├── history.ts
│   │   ├── session.ts
│   │   └── messaging.ts
│   ├── content/
│   │   ├── content.ts
│   │   ├── riskbirdExtractor.ts
│   │   └── riskbirdSelectors.ts
│   ├── sidepanel/
│   │   ├── sidepanel.html
│   │   ├── sidepanel.ts
│   │   └── sidepanel.css
│   └── detail/
│       ├── detail.html
│       ├── detail.ts
│       └── detail.css
└── tests/
    ├── setup.ts
    ├── fixtures/
    │   ├── companyData.ts
    │   └── riskbird-company-page.html
    ├── shared/
    │   ├── normalize.test.ts
    │   ├── comparator.test.ts
    │   ├── conclusion.test.ts
    │   └── excel.test.ts
    ├── background/
    │   ├── storage.test.ts
    │   ├── history.test.ts
    │   └── session.test.ts
    └── content/
        └── riskbirdExtractor.test.ts
```

## Task 1: Project Scaffold

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `vitest.config.ts`
- Create: `tests/setup.ts`
- Create: `public/manifest.json`
- Create placeholder extension entry files under `src/`

- [ ] **Step 1: Initialize package metadata**

Run:

```powershell
npm init -y
```

Expected: `package.json` exists.

- [ ] **Step 2: Install dependencies**

Run:

```powershell
npm install --save-dev typescript vite vitest @types/chrome jsdom @types/jsdom
npm install xlsx
```

Expected: dependencies are added to `package.json`.

- [ ] **Step 3: Add scripts**

Update `package.json`:

```json
{
  "scripts": {
    "dev": "vite build --watch",
    "build": "vite build",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  }
}
```

- [ ] **Step 4: Create TypeScript and Vite config**

Use strict TypeScript, DOM libs, and Vite multi-entry build for background, content, sidepanel, and detail page.

- [ ] **Step 5: Create Manifest V3 config**

`public/manifest.json` must include:

- `manifest_version: 3`
- `permissions`: `storage`, `sidePanel`, `tabs`, `activeTab`
- `host_permissions`: `https://www.riskbird.com/*`
- background service worker
- content script matching Riskbird
- side panel default path

- [ ] **Step 6: Create placeholder entry files**

Create minimal files so `npm run build` succeeds:

- `src/background/background.ts`
- `src/content/content.ts`
- `src/sidepanel/sidepanel.html`
- `src/sidepanel/sidepanel.ts`
- `src/sidepanel/sidepanel.css`
- `src/detail/detail.html`
- `src/detail/detail.ts`
- `src/detail/detail.css`

- [ ] **Step 7: Verify scaffold**

Run:

```powershell
npm run typecheck
npm run build
npm test
```

Expected: all commands pass.

- [ ] **Step 8: Commit**

If Git is initialized:

```powershell
git add package.json package-lock.json tsconfig.json vite.config.ts vitest.config.ts public src tests
git commit -m "chore: scaffold MV3 extension project"
```

## Task 2: Shared Types

**Files:**
- Create: `src/shared/types.ts`
- Create: `tests/fixtures/companyData.ts`

- [ ] **Step 1: Define core types**

`CompanyCapture` must model phone numbers as an array:

```typescript
export interface CompanyCapture {
  id: string;
  companyName: string;
  shortName: string;
  status: string | null;
  abnormalDate: string | null;
  legalRepresentative: string | null;
  address: string | null;
  phones: string[];
  email: string | null;
  executives: Array<{ name: string; role: string | null }>;
  sourceUrl: string;
  capturedAt: number;
  missingFields: string[];
  warnings: string[];
}
```

Add `EvidenceItem`, `ComparisonResult`, `HistoryRecord`, `RiskLevel`, and message types.

- [ ] **Step 2: Write fixture captures**

Create fixtures covering:

- one active company with two phone numbers
- one active company with one matching phone number
- one cancelled company with cancellation date
- one unrelated company

- [ ] **Step 3: Typecheck**

Run:

```powershell
npm run typecheck
```

Expected: 0 errors.

## Task 3: Normalization Utilities

**Files:**
- Create: `src/shared/normalize.ts`
- Create: `tests/shared/normalize.test.ts`

- [ ] **Step 1: Write failing tests**

Cover:

- `normalizePersonName`
- `normalizePhone`
- `normalizePhoneList`
- `getPhoneTail`
- `normalizeEmail`
- `extractEmailDomain`
- `normalizeAddressTokens`
- `makeCompanyShortName`

Important phone tests:

```typescript
expect(normalizePhone('+86 0371-6 123-4568')).toBe('037161234568');
expect(normalizePhoneList(['0371-6******8', ' 0371-8******6 '])).toEqual(['03716******8', '03718******6']);
```

- [ ] **Step 2: Implement normalizers**

Keep functions pure and independent from Chrome APIs.

- [ ] **Step 3: Verify**

Run:

```powershell
npm test -- normalize
```

Expected: all normalization tests pass.

## Task 4: Comparison Engine

**Files:**
- Create: `src/shared/comparator.ts`
- Create: `src/shared/conclusion.ts`
- Create: `tests/shared/comparator.test.ts`
- Create: `tests/shared/conclusion.test.ts`

- [ ] **Step 1: Write failing comparator tests**

Cover:

- legal representative exact match is strong hit
- any phone in `phones[]` matching any phone in another company is strong hit
- phone tail match is suspicious hit
- email exact match is strong hit
- email domain match is suspicious hit
- executive name appearing in another company is strong hit regardless of role
- address token similarity is suspicious hit
- cancellation/revocation status is high-attention item

- [ ] **Step 2: Implement pairwise comparison**

For `N` companies, compare every pair. Generate evidence items with:

- field
- involved company ids and names
- original values
- normalized values
- judgment type
- explanation

- [ ] **Step 3: Implement conclusion builder**

Risk rules:

- high risk: multiple strong hits, or strong hit plus high-attention status
- medium risk: one strong hit or multiple suspicious hits
- low risk / to verify: one suspicious hit
- no obvious affiliation: no hits

- [ ] **Step 4: Verify**

Run:

```powershell
npm test -- comparator
npm test -- conclusion
```

Expected: all tests pass.

## Task 5: Storage and History

**Files:**
- Create: `src/background/storage.ts`
- Create: `src/background/history.ts`
- Create: `tests/background/storage.test.ts`
- Create: `tests/background/history.test.ts`

- [ ] **Step 1: Mock Chrome storage**

In `tests/setup.ts`, provide an in-memory `chrome.storage.local` mock.

- [ ] **Step 2: Write failing storage tests**

Cover:

- current capture list read/write
- current comparison read/write
- history read/write
- malformed storage fallback

- [ ] **Step 3: Write failing history tests**

Cover:

- appending one record
- preserving newest first
- keeping only latest 20 after 21 writes
- history title displays first 3 short names plus `等 N 家`

- [ ] **Step 4: Implement storage wrappers**

All direct `chrome.storage.local` access should stay in `storage.ts`.

- [ ] **Step 5: Verify**

Run:

```powershell
npm test -- storage
npm test -- history
```

Expected: all tests pass.

## Task 6: Riskbird Extractor

**Files:**
- Create: `src/content/riskbirdSelectors.ts`
- Create: `src/content/riskbirdExtractor.ts`
- Modify: `src/content/content.ts`
- Create: `tests/content/riskbirdExtractor.test.ts`
- Create/Update: `tests/fixtures/riskbird-company-page.html`

- [ ] **Step 1: Capture or create a Riskbird fixture**

Use the logged-in Riskbird page to save a representative HTML snippet containing:

- company name
- status
- legal representative
- address
- phone area with “更多”
- email
- executives / main personnel
- cancellation or revocation date if available on another sample page

If automated capture is unstable, manually copy the smallest relevant DOM snippets into `tests/fixtures/riskbird-company-page.html`.

- [ ] **Step 2: Write failing extraction tests**

Use JSDOM with the fixture. Assert:

- company name is extracted
- status is extracted
- phones include directly visible phone and “更多” phones
- address, legal representative, email, and executives are extracted when present
- missing fields are recorded
- failed phone expansion adds warning `电话更多未展开`

- [ ] **Step 3: Implement selector config**

`riskbirdSelectors.ts` should contain selector candidates and label keywords. Prefer label-nearby extraction before brittle single selectors.

- [ ] **Step 4: Implement extractor**

`extractRiskbirdCompany(document)` returns `CompanyCapture` data without sending messages. Keep DOM reading separate from Chrome messaging.

- [ ] **Step 5: Implement content script messaging**

`content.ts` should:

- detect Riskbird company detail pages
- run extraction only when user clicks “采集当前企业” from Side Panel, or when Background asks it to capture
- send `capture.currentPage.result`
- avoid automatic scraping loops

- [ ] **Step 6: Verify**

Run:

```powershell
npm test -- riskbirdExtractor
npm run typecheck
```

Expected: tests pass and types are clean.

## Task 7: Background Session and Messaging

**Files:**
- Create: `src/background/session.ts`
- Create: `src/background/messaging.ts`
- Modify: `src/background/background.ts`
- Create: `tests/background/session.test.ts`

- [ ] **Step 1: Write failing session tests**

Cover:

- adding first company
- adding multiple companies
- duplicate company update/skip behavior
- clearing current list
- generating comparison
- saving history on comparison
- soft warning after more than 10 companies

- [ ] **Step 2: Implement session functions**

Functions:

- `addCapture(capture)`
- `removeCapture(id)`
- `clearCaptures()`
- `generateComparison()`
- `getCurrentState()`
- `openDetail(recordId)`

- [ ] **Step 3: Implement message router**

Handle:

- `capture.currentPage.request`
- `capture.currentPage.result`
- `captures.list`
- `captures.clear`
- `comparison.generate`
- `history.list`
- `history.get`
- `detail.open`
- `export.excel`

- [ ] **Step 4: Wire background entry**

`background.ts` registers the message router and Side Panel behavior.

- [ ] **Step 5: Verify**

Run:

```powershell
npm test -- session
npm run typecheck
npm run build
```

Expected: all pass.

## Task 8: Side Panel UI

**Files:**
- Modify: `src/sidepanel/sidepanel.html`
- Modify: `src/sidepanel/sidepanel.ts`
- Modify: `src/sidepanel/sidepanel.css`

- [ ] **Step 1: Build static layout**

Use the approved local preview as the visual reference:

- capture header
- collected company list
- soft limit notice after 10 companies
- result summary
- key evidence table
- history list with company names/short names
- actions: `打开明细页`, `复制结论`, `导出 Excel`

- [ ] **Step 2: Add message calls**

Wire buttons to Background messages. Keep UI state rendered from Background responses.

- [ ] **Step 3: Add manual correction affordance**

When a field is missing or extractor warning exists, show a lightweight edit action for key fields.

- [ ] **Step 4: Verify in build**

Run:

```powershell
npm run build
```

Expected: side panel assets generated.

## Task 9: Detail Page

**Files:**
- Modify: `src/detail/detail.html`
- Modify: `src/detail/detail.ts`
- Modify: `src/detail/detail.css`

- [ ] **Step 1: Render full comparison result**

Read `recordId` or `current` from query string. Render:

- full company list
- conclusion and risk level
- all evidence items
- original capture data
- source URLs and capture times

- [ ] **Step 2: Add actions**

Buttons:

- copy conclusion
- export Excel
- return/close hint

- [ ] **Step 3: Handle missing record**

Show “记录不存在或已被清理” when history item is gone.

- [ ] **Step 4: Verify**

Run:

```powershell
npm run build
```

Expected: detail page assets generated.

## Task 10: Copy Text and Excel Export

**Files:**
- Create: `src/shared/excel.ts`
- Modify: `src/shared/conclusion.ts`
- Create: `tests/shared/excel.test.ts`

- [ ] **Step 1: Write failing export tests**

Cover:

- workbook has sheets: `比对结论`, `证据明细`, `原始采集数据`
- phone list is preserved, joined with `、`
- evidence detail uses long table structure for multiple companies
- high-attention status is included

- [ ] **Step 2: Implement copy text builder**

Produce audit-ready Chinese text with:

- comparison scope
- matched facts
- high-attention statuses
- recommended follow-up audit checks

- [ ] **Step 3: Implement workbook generation**

Use `xlsx` to generate `.xlsx` in browser. Keep workbook construction pure where possible, and do browser download in UI layer.

- [ ] **Step 4: Verify**

Run:

```powershell
npm test -- excel
npm run build
```

Expected: tests pass and build succeeds.

## Task 11: Manual Chrome Verification

**Files:**
- Modify only if verification finds defects.

- [ ] **Step 1: Build extension**

Run:

```powershell
npm run build
```

Expected: `dist/` exists.

- [ ] **Step 2: Load extension**

Open Chrome extensions page, enable developer mode, and load `dist/` as unpacked extension.

- [ ] **Step 3: Verify Riskbird logged-in page collection**

On a logged-in Riskbird company detail page:

- open Side Panel
- click `采集当前企业`
- verify company name, status, legal representative, address, phone list, email, personnel, URL, and capture time
- verify “更多” phone numbers are included

- [ ] **Step 4: Verify multi-company comparison**

Collect at least 3 companies, then 11 companies. Expected:

- 3 companies can generate result normally
- after 10 companies, soft warning appears
- 11 companies still generate result

- [ ] **Step 5: Verify history**

Generate 21 records. Expected:

- latest 20 remain
- history list shows company names/short names
- opening an old retained record shows full detail

- [ ] **Step 6: Verify output**

Expected:

- copy text can paste into audit workpaper
- `.xlsx` opens in Excel with Chinese intact
- evidence supports conclusion

## Task 12: Final Documentation

**Files:**
- Create: `README.md`
- Create: `docs/manual-test-checklist.md`

- [ ] **Step 1: Write README**

Include:

- what the extension does
- how to install dependencies
- how to build
- how to load unpacked extension
- how to use on Riskbird
- privacy note: history stored locally only

- [ ] **Step 2: Write manual test checklist**

Convert Task 11 into a reusable checklist.

- [ ] **Step 3: Verify docs**

Open the Markdown files and check the steps are usable by a non-developer auditor plus a developer.

## Execution Order

Recommended order:

1. Task 1
2. Task 2
3. Task 3
4. Task 4
5. Task 5
6. Task 6
7. Task 7
8. Task 10
9. Task 8
10. Task 9
11. Task 11
12. Task 12

Task 8 and Task 9 can begin with mock data after Tasks 2-5 are stable.
