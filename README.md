# Booth Ledger — v0.10 development prototype

Working name only; no branding decision. This is a single-booth, mobile-responsive, offline-first HTML, desktop and Android app source prototype, not a published SaaS or mobile app store release.

## Run

Open `dist/Booth_Ledger.html` directly in a modern browser. It is self-contained, needs no server or libraries, and opens to the import screen for a new user. Sample dashboard is optional and clearly fictional. For real testing, use **Data sources** and select three from your own authorized Ricochet Go account:

1. Inventory > More > Export
2. Payout > Export (pending)
3. Payout History > Export (full history)

Use exports captured at approximately the same time, including header-only exports for empty categories. Set the snapshot date to the actual export date. The three CSVs validate as one snapshot; a successful import replaces the previous transaction and inventory snapshot. Invalid imports preserve the prior snapshot. The app will not change anything in Ricochet. It stores imported data and user-entered values locally in the browser (not encrypted or synced); private data must be handled on a trusted device. Storage support for local files varies by browser, and moving/renaming the file may change its storage origin. Do not treat it as an authoritative accounting system or backup.

### Features delivered
- Separate import adapters, an in-process fictional sandbox, and an embedded desktop Ricochet login/export connector with an explicit development-only feature flag. No separate server, hosted proxy, or credential storage.
- Dashboard: gross sales, vendor earnings, outstanding earnings, recorded payout/expense deductions, category performance, monthly sales, current inventory and aging.
- Inventory search/filter/sort, editable optional unit costs (one unit assumed per merchandise sale line; no actual quantity per sale in current export schema).
- Sales list; repeated transaction IDs are preserved as separate lines.
- Payout history controls; manual received-amount comparison per batch; other monthly expense totals.
- Local one-booth storage and validation notices. Fictional demo separate from user imports.

## Build and tests

Node.js 20+ recommended. No npm dependencies are required for HTML build, engine tests or the mocked connector/UI tests. The desktop runtime needs Electron and Playwright Chromium (see below).

```sh
node build.cjs
npm test
```

Optional real-browser smoke test requires Playwright and installed Chromium:
```sh
node tests/browser.test.cjs
# or CHROMIUM_PATH=/path/to/chromium node tests/browser.test.cjs
```

Engine, desktop connector, and Android JS: 38 automated cases and three mocked UI harnesses passed (offline, live desktop IPC and Android native bridge). UI harness executed the bundled page scripts against a minimal mocked DOM, testing navigation, import, local save, editing, reconciliation, invalid import preservation, first-run onboarding, direct sign-in, native enable-on-submit and disable-on-completion, optional sample view, and real-data isolation. Browser smoke test was attempted, but Chromium executable was missing from the development environment; visual and actual-browser end-to-end checks remain pending. Synthetic export fixtures follow known headers and rules; raw Example booth exports were not exercised. The sample dataset MUST NOT be represented as actual Example booth results.

## Authoritative data contract and limitations

Money is integer cents; dates are YYYY-MM-DD. Product and transaction identifiers stay strings. Current inventory percentage is a check only; paid/pending actual vendor amounts remain authoritative. Gross = aged price minus sale discounts; vendor amount is taken from Amount, and mall share = gross minus vendor amount. History summaries and rent adjustments are separated from merchandise lines, compared to available batch/grand totals, and not counted as sales. File snapshots replace, so pending-to-paid transitions do not accumulate duplicates. Overlapping exact pending/paid keys reject the bundle; ambiguous name/sku linking leaves costs unknown. Returns, non-rent adjustments, unusual numeric formats and other unrecognized rows fail rather than silently altering accounting. If actual records contain additional legitimate formats, add test fixtures for those variants.

The remaining-after-recorded-costs metric is **not** profit: vendor earnings minus recorded rent/expenses and recorded unit costs. Unknown costs and possible unentered expenses are explicit. Sales filter uses sold date; paid receipts/rent use paid date. Income recognition and actual bank settlement are distinct. Payout receipts are manual, not connected bank data. Imported control totals are checked where present; missing controls produce warnings. Currency and dates assume US/Pacific vendor use. Only the first 250 matching item/sale rows are shown; search to narrow. Real multiple-booth support, per-user backend, authentication, cloud sync, statement amendments, privacy/security review and reliable access controls remain future work.

## First-run experience (v0.10)

A fresh install opens to the Dashboard empty state, not fictional sales. Its Connect or import data button goes to Data sources, where the Android development build shows the real Ricochet Go sign-in form and manual CSV upload. A booth name is not required for sign-in; the existing local label is preserved. No simulated provider login, test account, fake sync controls, or developer toggle appears in the user interface. The optional View sample dashboard button displays explicitly fictional numbers without connecting to anything. The earlier sandbox adapter remains in the engine for automated tests only. The ordinary HTML and disabled desktop/release Android builds show a plain unavailable-connection message and support CSV upload.

## Desktop app and embedded Ricochet connector (v0.3)

The desktop application embeds the existing HTML in Electron and includes the connector in its main process. It does not run an HTTP server, require a remote backend or send data through Booth Ledger infrastructure. The isolated renderer communicates with the embedded connector over Electron IPC. A static HTML file alone cannot reliably perform authenticated cross-origin requests or read another site's downloads; the desktop runtime supplies that capability.

From the extracted source directory on a trusted development computer with Node.js installed:

```sh
npm install
npx playwright install chromium
npm run build
npm start
```

This launches the desktop app with live mode off. To enable the private development-mode UI **when approved for live testing**, close the app and run:

```sh
npm run start:live
```

Ordinary launches and packaged builds have the live connector disabled. A later authorized release requires a deliberate release configuration change, QA, and packaging. No live test was run, nothing was published, and approval has not been obtained. Electron and Chromium installation require network access; neither executable was available in the current development environment. The source is provided, not an installable binary or mobile app.

In live mode, Data sources > Ricochet Go connection asks for the mall subdomain (e.g. examplemall), username/email and password. Sign in & sync launches an isolated Playwright browser context, opens the normal mall vendor login, then uses visible controls for Inventory > More > Export, Payout > Export and Payout History > Export. It reads the three CSV downloads, validates the complete bundle, then imports it via the same engine as manual uploads. Any failed sync preserves the last saved snapshot. Re-enter credentials for each sync; no permanent session, automatic background refresh, password storage, or credential logging is implemented. The form clears the password at submission, and the browser/context close after each sync. This is a local account-binding hash, not an authenticated tenant identity. Exported data and recorded costs remain local in the desktop app's storage, which is separate from the standalone HTML browser storage. Manual import into the same named booth is still permitted. No MFA/challenge bypass; account verification requiring user interaction stops the sync. Known portal selectors are based on the recorded navigation workflow and require live verification. A different portal layout, multi-account selector, cross-origin resource requirement or non-CSV export may require an adjustment. No official API/OAuth has been confirmed.

Files: desktop/main.cjs (isolated runtime, development flag, IPC), desktop/preload.cjs (narrow bridge), desktop/connector-service.cjs (validation, concurrency guard, account binding), desktop/ricochet-connector.cjs (Playwright login and export implementation). Tests inject a fake browser driver and connector, verify redirect rejection, all three export actions, invalid export rejection, disabled mode, account isolation, no credentials written to storage, and repeated sync preservation of manually recorded costs. No real portal call was made.

## Android (v0.10)

The Android project in `android/` is intended for Android device testing. It uses the existing dashboard as an embedded trusted local WebView, with the Android system file picker for CSVs. The read-only vendor connector is embedded in a separate WebView and uses a narrow native bridge only on the local dashboard. No server or hosted proxy is used. The remote portal has no native interface, and sign-in is scoped to the selected mall host. A normal visible portal login, menu actions, standard CSV downloads and same-origin blob exports are implemented. The password is transient, never written to local storage, and the portal WebView is destroyed and its cookies cleared after sync. The dashboard validates all three exports before committing. Live connector gate is off at launch; the debug app shows the normal sign-in form and its explicit Sign in & sync action opens the native gate only for that sync, then closes it. The release build refuses live mode. No live Ricochet access or distribution occurred.

### Build an APK

This repository contains a standard Gradle Android application (compile SDK 35, minimum Android 8.0, target 34 for private development testing). Build on a machine with JDK 17, Gradle 8.9, Android SDK platform 35 and build tools 35.0.0:

```sh
node build.cjs
npm test
gradle -p android :app:assembleDebug
```

Expected APK path: `android/app/build/outputs/apk/debug/app-debug.apk`. Verify its signature with the SDK's apksigner and test on an Android device. A compiled APK is **not included** in this source archive: the present workspace has no Android SDK, Gradle, APK signing tools or Android emulator. The v0.4 native Android build passed SDK compilation in GitHub Actions. The v0.10 workflow recompiles and validates this update. The embedded JavaScript and mocked connection/bridge tests pass. Actual Android install, system file picker, WebView styling, lifecycle, portal selectors and downloads still require real-device validation.

The included `.github/workflows/android-debug.yml` can build and signature-verify a debug APK in the explicitly approved public build branch (build-only workflow, no app backend). No real vendor data or credentials are included. Once built, download the APK artifact, extract it and install locally on Android. The v0.10 development APK uses package com.boothledger.app.v10 and launcher label Booth Ledger 0.10, allowing side-by-side installation without removing earlier versions or their local data. It has separate local storage. Debug signing keys can differ between independent build runners; a later upgrade may require a consistent signing key or uninstall, which can erase local app data. Establish a managed private signing key before ongoing testing. No app store publication or release packaging has been performed.

### Android test flow

Open the debug APK once compiled and installed. Dashboard opens on every launch. On a fresh installation, use Connect or import data to open the Ricochet sign-in form and CSV picker. Enter mall code or its full HTTPS Ricochet login address, username and password and choose Sign in & sync when ready for a permitted live connection test. The native gate is opened only by that click and closed on completion; no test account or developer switch appears. The optional sample dashboard contains fictional data and never touches the portal. During sync, the app displays the selected portal in a dedicated, isolated WebView below an app-owned progress and Cancel bar. Automatic export remains the default. If a report control or download stalls, the app switches to guided manual navigation within that portal; the vendor can also select Continue manually after sign-in. Each report is armed once and validated in sequence. Payout navigation waits briefly before the next export and observes active loading indicators. The app accepts inline CSV data URLs from normal download actions as well as same-origin HTTPS and Blob downloads; it can recover a unique expected-format Blob generated after an automated Export click when a download event is absent. A single bounded retry is permitted for payout reports if the first click produces no observable file, and failure reports include non-sensitive capture diagnostics. The Android portal workflow is not yet verified against Ricochet, which may require selector or download handling adjustments. If unexpected navigation is rejected, the app reports the sync phase plus the expected and blocked origins (no URL paths, credentials, query strings or fragments). The selected mall remains the only permitted network origin. Native navigation readiness and document origin checks wait for a committed and ready page; blank and opaque startup documents cannot receive sign-in actions. A cross-origin login form action is rejected before filling credentials. Generated same-origin Blob exports are retained only during a normal armed download, so object URL revocation does not lose content. Generic MIME types and absent filenames are accepted as candidate text, not as evidence of a valid report. Native checks verify the expected CSV header and encoding, followed by full normalization and reconciliation in the trusted dashboard. No challenge or verification bypass is implemented.

## Next milestone

Install and run the Android app on a device and perform visual/actual-browser QA against a local portal fixture. Validate against actual user-provided authorized CSVs, particularly unusual payout control and adjustment rows. After Ricochet permits live testing, confirm the exact sign-in fields, account selection, export controls, CSV schema and history coverage. Redesign or switch to an official interface if required. Release only with provider approval; if declined, distribute the CSV-only version. Finalize name, device form factor and pilot plans after product validation.
