# StarLedger Web architecture

This document is the maintenance boundary for the current single-page Web build. The goal is not to rewrite working behavior; it is to keep future changes local and reversible.

## Active paper renderer

The production shell currently loads `paper/app.js`. The root-level application/runtime layers described below are retained for legacy recovery and tests; do not load their viewport controller into the paper renderer.

- `paper/dialog-viewport.js` owns keyboard geometry for the single native `#dialog`, including entry, child pickers and secondary settings/forms. `paper/app.js` calls its open/render/close lifecycle; `paper/workflows.css` consumes its frame and scroll-inset tokens.
- Keep the unoccluded native **fixed** dialog frame stable during keyboard resize/pan. Do not add `visualViewport.offsetTop/offsetLeft` or document scroll to its position. Reveal the focused control by scrolling its internal scrollport, never by shrinking or moving the whole sheet. Keyboard focus must not change the user's calculator visibility preference. Compact layout is derived from the unoccluded screen height.
- On iOS, the dialog's capture-phase focus handler briefly relocates only the real text field to prevent Safari's native focus reveal from moving the whole page, then restores it before the next paint. It never overrides global focus, clones inputs, intercepts touchend or refocuses an already focused input. See [keyboard research](KEYBOARD-FOCUS.md) for source comparisons and limitations.
- `paper-tests/keyboard-browser.cjs` guards these contracts in Chromium and WebKit with simulated viewport/keyboard events and real touch focus dispatch, including repeated taps, composition node identity, orientation, document pan, scroll restoration and standalone mode. Assert raw rendered coordinates: subtracting a mocked viewport offset would conceal the very translation being tested. Real iPhone Safari keyboard behavior still requires device acceptance.

## Active production ownership

- `paper/app.js` is the shell controller and commit boundary; `paper/domain/ledger.js`, `csv.js`, `workspace.js` and `relations.js` own financial semantics, import, main ledger and relations.
- `paper/domain/store.js` saves the revisioned snapshot to production IndexedDB. `paper/domain/migrate.js` reads the old database without rewriting it. Keep failed/interrupted saves recoverable.
- `paper/domain/backup.js` owns ZIP entries, content hash and import; `paper/connections.js` owns external folder and remote backup decisions. Folder writes are explicit, not continuous mirroring. Cloud backup credentials are device-only and never fixtures.
- `paper/domain/recognizer.js` owns local parsing; `paper/ocr-handoff.js` owns the queued shortcut/clipboard transport. Compatibility parser copies must match. UI never bypasses draft review.
- `scripts/build-site.mjs` builds `dist` and generates content-addressed `sw.js` from `paper/sw-template.txt`. Use the production bundle for browser tests; preserve the user's draft when an update is available.

## Historical root runtime layers (legacy recovery and tests only)

1. **index.html — shell and visual compatibility**
   - Owns the static DOM shell and the current ordered CSS cascade.
   - The Safari/browser-tab compatibility styles stay here for now because their order is behavior-sensitive.
   - Do not add business logic here. Keep only the tiny display-mode bootstrap inline.

2. **app.js — core application**
   - Owns ledger data, IndexedDB/workspace handling, main state, rendering, entry editing and core event flow.
   - OCR parsing rules do not belong here.
   - UI-only browser workarounds should not be added here unless the core renderer itself requires them.

3. **recognizer.js — OCR recognition**
   - Owns OCR text recognition and mapping rules.
   - Treat this as an independent subsystem. UI refactors should not change it.

4. **ui-runtime.js — UI compatibility and interaction runtime**
   - Owns search-filter behavior, mobile/desktop interaction patches, page swipe/transition helpers, Safari visualViewport modal placement and related UI controllers.
   - New browser-specific workarounds belong here instead of being appended as another inline script in index.html.
   - Prefer one owner for each interaction. Avoid wrapping/replacing the same global function repeatedly.

5. **books-stats.js — books/month-year feature controller**
   - Owns the later books and statistics header behavior that depends on styles loaded near the end of index.html.
   - It remains a separate file to preserve its execution position relative to those styles.

6. **ui-foundation.css — shared visual foundation**
   - Owns the modern visual tokens, shared page chrome, cards, navigation and page-level responsive presentation.
   - Loads after the historical inline CSS so migrated components have one explicit owner.
   - Must load before `mobile-compat.css`; Safari/browser-tab geometry does not belong here.

7. **mobile-compat.css — final mobile browser compatibility**
   - Loads after all historical inline styles and owns the last-word Safari browser-tab overrides.
   - Owns browser-chrome clearance, document-scrollbar suppression, short-page scroll sentinels and pager hand-off guards.
   - Do not put normal component styling here. This file is for browser/runtime compatibility only.

8. **sw.js — offline cache**
   - Every new runtime file loaded by index.html must be added to the precache list.
   - Bump the cache key when the runtime file set changes.

9. **backup-zip.js — complete backup container**
   - Owns ZIP container creation, reading and CRC validation only.
   - The meaning and validation of ledger CSV/config/relations remain in `app.js` and reuse the workspace parser.
   - `app.js` computes the SHA-256 content hash from canonical CSV/config/relations, stores it in `StarLedgerBackup.json`, and verifies it on import. Generated export timestamps and device labels are excluded.
   - Cloud sync keeps the last verified content hash locally as its common baseline. WebDAV ETag only skips a download when that baseline is known; a changed or missing ETag requires reading and validating the ZIP before upload or restore.

## Change rules

- A refactor should preserve behavior first. Structural moves and behavior changes should be separate commits.
- Do not add a new `<script>...</script>` patch to index.html. Put it in the owning JS file.
- Do not add a new CSS override layer unless an existing selector cannot be safely changed. The current CSS cascade is historical and order-sensitive; CSS consolidation is a separate future task.
- Page navigation, modal/overlay lifecycle, and visualViewport/Safari behavior are high-risk areas. Change one of these systems at a time.
- OCR changes and UI-animation changes should never be mixed in one commit.
- If a workaround is browser-specific, make the browser condition explicit and comment the failure mode it prevents.

## Regression checklist (choose active renderer equivalents)

Before merging UI work, verify at least:

- cold open on Home;
- Home scrolled -> Month/Year -> Home;
- Month/Year scrolled -> Books -> Month/Year;
- Books -> Month/Year with Safari bottom bar expanded and collapsed;
- Search filter open/close and scrolling;
- single entry open/close;
- text keyboard open/close inside entry;
- account/category/tag child sheets inside entry;
- multi-bill stack open/close;
- bulk edit open/close and scroll;
- light/dark mode;
- standalone/PWA and Safari browser-tab modes when the change touches viewport or navigation behavior.

The GitHub workflow includes static/build checks, `npm test`, and Chromium/WebKit paper browser regression scripts. The iPhone pass remains required for Safari chrome, keyboard and visualViewport behavior.

## Historical secondary screens and entry keypad (legacy only)

- Mobile primary overlays share `--sl-secondary-*` frame tokens in `ui-foundation.css`; Safari supplies browser-chrome clearance in `mobile-compat.css`. Bottom navigation stays hidden throughout the overlay lifecycle. Child pickers retain their existing nested lifecycle.
- In Safari browser tabs, `ui-runtime.js` positions the document overlay before text focus. During keyboard input it retains that visual viewport offset, follows document scroll only, and freezes the card frame until the overlay closes. Mobile modal cards fade in place; do not add vertical entrance motion that can be captured as the keyboard anchor.
- `app.js` owns keypad visibility. `beginEntryKeypad({source, page, keypadOpen})` initializes a task; `setEntryKeypadOpen` handles explicit user toggles. The task controller initializes once, while form/card rerenders reuse the current visibility.
- Home new entries and OCR start open. Browsing/editing entries remember the explicit toggle in local browser storage; Home/OCR never overwrite that browsing preference. A caller can override initial visibility with `keypadOpen`.
- Device regression: collapse in Search, close/reopen another bill, switch related bills and change category/type; then open Home new entry and OCR, and return to Search. Check secondary cards with short screens, Safari chrome expanded/collapsed, and standalone mode, including text keyboard focus and dismissal.

## iPhone widgets

- After IndexedDB commits, `paper/widget-sync.js` coalesces edits and retries pending revisions. Only a full sync token can PUT `/widget-live`. The Worker stores the latest summary in a SQLite Durable Object per DAV destination. GET `/widget` uses this snapshot first and falls back to the ZIP when absent. A successful backup invalidates older snapshots. Summary writes never advance the backup baseline.

- `paper/domain/widget.js` derives a compact snapshot using the existing ledger selectors, budget and asset rules. `paper/domain/backup.js` embeds it in `StarLedgerBackup.json` from the same state and timestamp as the ZIP. Generated summaries remain outside the canonical content hash, like other manifest metadata.
- `paper/widget-settings.js` owns installation help, pairing and cloud summary inspection; `paper/connections.js` supplies the authenticated requests and conflict-safe explicit backup. `refreshWidget` forces an upload only after equal remote content has been verified; it never bypasses remote conflict review. Automatic backup checks changed revisions every five seconds, with a five-minute upload cooldown and one-minute idle checks.
- `cloudflare/widget.mjs` derives a domain-separated read-only capability from SYNC_TOKEN and reads bounded, validated backups. `/widget` returns only snapshot data. `/widget-config` requires the full sync credential. The feature needs a Wrangler module deployment, not a single-file copy.
- `paper/scriptable/StarLedgerWidget.js` owns the small/medium iOS layouts, Keychain pairing and connection-specific offline cache. Scriptable never calculates financial totals or reads full ZIPs.

- Widget `#entry` links are consumed after storage initialization and on hash changes. They reuse `startEntry`, clear the action hash to prevent reload duplicates, and never replace a live draft or pending OCR task. Small widgets open the paired ledger. Medium widgets link to entry on the left and ledger home on the right. Only the boxed refresh control runs Scriptable. Both web links carry the encoded ledger name in the fragment. Card layout shares the paper renderer palette and serif type treatment, with mandatory backup timestamps for previews, offline data and backups at least a day old.

### Widget editor v3

`paper/widget-model.js` is the shared normalization, metric metadata, formatting and palette model. The generator embeds it in the standalone Scriptable file on build, so the browser and widget use one format contract. `prefs.widgetConfig` is ledger-owned, hashed canonical configuration; the manifest snapshot carries its sanitized copy. Existing v1 snapshot fields and Keychain namespace remain compatible. New metrics call existing ledger/account selectors; no duplicate balance calculation or extra cloud storage is introduced. The UI drafts small/medium independently, persists only on Save, and explicitly requests existing conflict-safe backup to publish configuration.

## Homepage financial motion

`paper/motion.js` owns digit rolling. `paper/app.js` marks homepage summary and account values with stable `data-metric` keys, captures their displayed targets before render and animates changes after render. The scope includes the main ledger, selected period and month/year mode; navigation and period changes establish a fresh baseline. No ledger values or storage semantics are changed. During motion, assistive technology gets the final formatted value once, and rapid rerenders capture that target instead of duplicate animation layers. Reduced motion updates immediately. The production build hashes the runtime and precaches the versioned motion import.

## Entry history suggestions

`paper/domain/entry-suggestions.js` reuses the existing history predictor/scorer for the active entry renderer. Amounts (including complete calculator expressions), merchant and note text drive category, account, merchant, book, note and tag choices. Deleted rows, the edited bill and other types/currencies are excluded; hidden or missing accounts/books are not offered. Only an explicit tap updates a draft field. Each entry row offers at most one alternative after its chevron, without adding row height. Category/account pickers show all ranked candidates after the search row; text/book pickers show them first. Live refresh replaces only the inline suggestion slots so text composition keeps the original input node. Tests cover ranking, multi-draft isolation, keypad state and saving in Chromium/WebKit. The production build hashes and precaches this module automatically.

## OCR description prefill

`paper/domain/recognizer.js` owns description extraction and category inference; the legacy copy in `recognizer.js` stays byte-identical (checked by the payment-detail tests). `paper/app.js` supplies existing expense/income category maps alongside history and uses the existing OCR draft handoff. Extracted product descriptions populate notes and feed the shared history predictor. An explicit OCR category path takes priority, then a unique description match against existing categories, then description-specific history. An explicit OCR remark takes priority for the note, followed by the product or transaction description. For common flattened payment details, the payment field and timestamp locate the description without a product vocabulary. Unrelated equal-amount history cannot override a product description. Suggestions never create taxonomy or write a bill; the user reviews and saves the draft.

Research references (reviewed 2026-12-03; implementation adapted to the existing local parser, no third-party source copied):

- [AutoAccounting BillTool](https://github.com/AutoAccountingOrg/AutoAccounting/blob/master/server/src/main/java/org/ezbook/server/ai/tools/BillTool.kt), [CategoryTool](https://github.com/AutoAccountingOrg/AutoAccounting/blob/master/server/src/main/java/org/ezbook/server/ai/tools/CategoryTool.kt), and [DefaultData prompts](https://github.com/AutoAccountingOrg/AutoAccounting/blob/master/server/src/main/java/org/ezbook/server/constant/DefaultData.kt): extract product separately, prefer product meaning for classification, and validate parent/child paths against the current ledger. Repository GPL-3.0; file headers contain inconsistent license text, so these are design references only.
- [ocr-miniapp BillParser](https://github.com/Leiceco/ocr-miniapp/blob/main/lib/services/bill_parser.dart) and [OCRService](https://github.com/Leiceco/ocr-miniapp/blob/main/lib/services/ocr_service.dart): local keyword classification and form prefill. The OCR route fills merchant/amount only, uses Latin recognition, and does not solve flattened Chinese product descriptions or hierarchical categories directly. README declares MIT; no standalone LICENSE found at review time.

The deterministic fallback is intentionally bounded: unfamiliar descriptions still fill notes but may need a category suggestion tap; conflicting paths remain unfilled. Fixtures cover flattened label/value order, ordinary inline/adjacent fields, marketing noise, order IDs, conflicting/deleted history, and existing custom category paths.

## Entry reference exchange rates

`paper/domain/fx.js` queries Frankfurter v2 with only currency and a ten-day range ending at the bill date, selecting the latest valid CNY reference on or before that date. The active entry renderer automatically fills missing rates, re-queries changed dates/currencies and offers explicit retry in the currency picker. Request tokens belong to each draft; task closure, date/currency changes and manual input invalidate late responses. Existing saved rates remain intact until edited. Saving keeps the reference source/date in `extras.fx`; manual overrides clear that provenance. Failed/unsupported/future queries leave manual entry available. Browser regressions mock the network for deterministic success, retry and manual-override coverage; real service availability depends on the user's network.
