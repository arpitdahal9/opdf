# PleaseFixMyPDF QA, UX and security review

**Reviewed:** 10 December 2026<br>
**Author:** Manus AI<br>
**Production site:** [pleasefixmypdf.com](https://pleasefixmypdf.com)<br>
**Repository:** [arpitdahal9/opdf](https://github.com/arpitdahal9/opdf)

Production PDF workflows work for the tested fixtures, but the live redaction tool only paints a black overlay and leaves the covered text recoverable. The QA branch replaces that behavior with flattened image pages and adds security headers, accessibility fixes, and automated checks. The separately scoped RevenueCat checkout is on `manus/checkout-revenuecat`; it was preview-tested without a purchase or production deployment.

## Findings by priority

### Critical — redaction did not remove covered content

The live `/redact-pdf/` flow displayed a black rectangle over a text marker, but `pdftotext` recovered the marker and surrounding text from its downloaded PDF. A recipient could remove the overlay or extract the covered text. This contradicts the live interface's promise of permanent redaction and presents a direct confidentiality risk.

**Remediation in `manus/qa-fixes`:** each page is rendered to pixels, each selected mask is painted into those pixels, and a new PDF is assembled from the resulting images. A browser preview run on a two-page fixture produced a two-page PDF with no selectable text items; the screenshot below shows the mask covering the fixture text. The trade-off is documented in the interface: redacted output is rasterized, non-searchable, and stripped of the original metadata.

![QA preview showing the redaction mask covering the fixture text](assets/print/redaction-qa-proof.png)

### High — production responses lack security headers

The live apex response returned HTTP 200 but did not include Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, or Permissions-Policy. A Content Security Policy is a defense-in-depth control; it does not replace safe rendering or input validation. [1]

**Remediation in both branches:** added a Cloudflare Workers Static Assets `_headers` file with a restrictive baseline CSP, HSTS, `nosniff`, frame protection, referrer policy, and a permissions policy. Cloudflare documents `_headers` as the static-asset mechanism for response headers. [4] The CSP allows the bundled RevenueCat SDK hosts and the Stripe Checkout sources named in Stripe's CSP guidance. [10] The unused Lemon Squeezy domains were removed. Verify the actual response headers on the Cloudflare preview before production use.

### High — the baseline dependency tree contained vulnerable packages

The baseline `npm audit` reported 33 vulnerabilities: five critical, 16 high, 11 moderate, and one low. The unused direct `xlsx` dependency had high-severity Prototype Pollution and Regular Expression Denial of Service advisories, with no fix available in the configured package registry. The application does not import `xlsx`; its only source reference was the `.xlsx` file-extension pattern in middleware.

**Remediation in both branches:** removed the unused `xlsx` dependency and refreshed the lockfile to patched dependency versions. The QA branch adds `npm audit --audit-level=low` to CI. The final audit on each branch reported zero vulnerabilities.

### Medium — privacy copy did not disclose observed analytics accurately

Production pages loaded Cloudflare's RUM beacon and sent performance/navigation data to `/cdn-cgi/rum`. The recorded browser requests included page location and browser timing fields. They did not contain PDF or image bytes. Cloudflare describes the beacon as a source of browser performance data, including URL and timing information. [3] The live privacy wording said analytics might be used, which did not match the active beacon.

**Remediation in `manus/qa-fixes`:** privacy copy now names the active performance analytics behavior and distinguishes that telemetry from document processing. No uploaded document bytes were observed in the tested tool flows.

### Medium — keyboard and assistive-technology defects

The live interface had inconsistent accessible names for upload controls and tool actions, low-contrast text in several states, and weak status/error announcements. Dragging was the only route for some page-order interactions. WCAG 2.2 includes keyboard operation, focus visibility, alternatives to dragging movements, minimum target size, error identification, and status-message criteria. [2]

**Remediation in `manus/qa-fixes`:** improved accessible names, contrast, error/status labels, and the reorder controls. The new Playwright/axe smoke suite checks all 23 tool routes at a 390-pixel viewport. Its last stable run passed 23/23 routes with zero axe violations. This automated scan is not a substitute for screen-reader and keyboard testing.

### Medium — `www` hostname does not resolve

A live request to `https://www.pleasefixmypdf.com/` failed DNS resolution from the audit environment. The apex hostname resolved and returned HTTP 200. This creates an avoidable broken entry point and may split canonical signals.

**Remediation:** this requires DNS or domain configuration, not a repository change. Add a `www` DNS record and redirect it to the canonical apex, or consistently publish only the apex URL. No DNS changes or production deployment were made during this review.

### Medium — free-tier limits are a client-side control

The static site processes files in the browser and does not expose a server-side usage API. A daily usage counter stored in a browser can be cleared or modified, so it is a product gate rather than an abuse-resistant quota. The no-server, static-export requirement rules out a server-enforced counter in this change set.

**Remediation in `manus/checkout-revenuecat`:** implements consistent 5-per-day and 10 MB free-use gates, Pro bypass, and the merge pre-processing gate. The limitation is documented; enforceable cross-device quotas would require a separately approved backend, which is outside the assets-only Worker design.

### Low — compression can trade fidelity for size

The live compressor rasterizes pages. On the 20 MB test file it produced a 49,592-byte, one-page PDF in 2.8 seconds of reported processing time. That is an approximately 99.8% size reduction, but the output is no longer equivalent to a text-preserving optimization. The tool already explains that pages are rendered and rebuilt; keep the quality choice visible and encourage users to inspect the output before relying on it.

### Low — lab performance is strong, but the main thread remains busy

A single mobile Lighthouse lab run scored 91 for Performance, 96 for Accessibility, 100 for Best Practices, and 100 for SEO. It measured 1.5 seconds LCP, 320 ms Total Blocking Time, and 0 CLS. The homepage's reported time to interactive was 8.3 seconds. These are lab measurements, not field Core Web Vitals; Lighthouse does not provide a field INP measurement in this run. Google's good CWV thresholds are LCP at or below 2.5 seconds, INP below 200 ms, and CLS below 0.1. [5]

**Recommendation:** keep PDF processing libraries and OCR code lazy-loaded, reduce main-thread work on the homepage, and monitor field data after release. No production performance change was deployed.

## Feature inventory and production walkthrough

The repository and live site expose 23 tools. The test fixtures included a three-page selectable-text PDF, a three-page scanned PDF, a roughly 21 MB PDF, an encrypted PDF, a corrupted PDF, a DOCX file, and PNG images. Tests ran in Chromium on desktop. Mobile flow checks used a 390-pixel viewport; dark-mode captures covered the homepage and core PDF workflows. Each screenshot below is included as an in-document walkthrough asset.

### Merge PDF

![Merge PDF walkthrough](assets/print/merge.png)

**Live result: Pass.** Steps: opened `/merge/`, uploaded `small-text.pdf` and `multi-page-scanned.pdf`, then clicked **Merge PDFs**. Expected one six-page PDF. Actual `merged.pdf` contained six pages and measured 220,221 bytes. Elapsed time was 4.68 seconds. The page count and preview were correct.

### Split PDF

![Split PDF walkthrough](assets/print/split.png)

**Live result: Pass.** Steps: opened `/split/`, uploaded the three-page text PDF, left all pages selected, and chose the split download. Expected a ZIP containing one PDF per source page. Actual `small-text_pages.zip` contained three PDFs and measured 3,706 bytes. Elapsed time was 3.80 seconds. All three output files were present.

### Delete PDF Pages

![Delete PDF Pages walkthrough](assets/print/delete-pages.png)

**Live result: Pass.** Steps: opened `/delete-pdf-pages/`, uploaded the three-page text PDF, removed page 1, and downloaded the remainder. Expected pages 2 and 3 only. Actual PDF contained two pages and measured 1,547 bytes. Elapsed time was 3.82 seconds. The displayed page markers matched the remaining pages.

### Extract PDF Pages

![Extract PDF Pages walkthrough](assets/print/extract-pages.png)

**Live result: Pass after a corrected rerun.** Steps: opened `/extract-pdf-pages/`, uploaded the three-page text PDF, selected the all-pages extract action, and downloaded the ZIP. Expected three one-page PDFs. Actual `small-text_pages.zip` contained three PDFs and measured 3,709 bytes. The first automated attempt timed out on a stale button locator after 29.87 seconds; the corrected run produced the expected output. The corrected-run timer was not retained.

### Rotate PDF

![Rotate PDF walkthrough](assets/print/rotate.png)

**Live result: Pass.** Steps: opened `/rotate/`, uploaded the text PDF, rotated all pages, and applied the change. Expected a three-page PDF with the requested rotation. Actual output contained three pages and measured 2,072 bytes. Elapsed time was 3.72 seconds. The tool preview showed a 90-degree rotation on all pages.

### Reorder PDF Pages

![Reorder PDF walkthrough](assets/print/reorder.png)

**Live result: Pass after a corrected rerun.** Steps: opened `/reorder/`, uploaded the text PDF, moved page 2 ahead of page 1, and saved the new order. Expected three pages in order 2, 1, 3. Actual output `small-text_reordered.pdf` contained three pages and measured 1,917 bytes. The original attempt failed after 2.67 seconds because a non-exact accessible-name selector matched both the move and remove controls. The corrected-run timer was not retained.

### Organize PDF

![Organize PDF walkthrough](assets/print/organize.png)

**Live result: Pass after correcting the test harness.** Steps: opened `/organize-pdf/`, uploaded the text PDF, dragged page 2 before page 1, and saved. Expected order 2, 1, 3. Actual output contained three pages and showed that order. It measured 1,917 bytes and completed in 3.84 seconds. The earlier failure was a test-script scoping error, not a product error.

### Compress PDF

![Compress PDF walkthrough](assets/print/compress.png)

**Live result: Pass.** Steps: opened `/compress/`, uploaded `large-21mb.pdf`, selected the compression level, and ran compression. Expected a downloadable, smaller PDF. Actual output measured 49,592 bytes and retained one page. The UI reported 2.8 seconds processing time; the full browser flow took 7.27 seconds. The displayed reduction rounded to 100%; the measured reduction was about 99.8%. Because the compressor rebuilds pages as images, selectable text is not retained.

### Sign PDF

![Sign PDF walkthrough](assets/print/sign.png)

**Live result: Pass after a corrected rerun.** Steps: opened `/sign-pdf/`, uploaded the text PDF, selected pages for signing, entered initials, and applied the signature. Expected a signed three-page PDF. Actual `small-text_signed.pdf` contained three pages and measured 7,883 bytes. A first attempt spent 29.17 seconds waiting for an obsolete placeholder. The corrected run produced the expected artifact; its timer was not retained.

### Redact PDF

![Live Redact PDF walkthrough](assets/print/redact.png)

**Live production result: Fail.** Steps: opened `/redact-pdf/`, uploaded the text PDF, drew a black box over the page marker, and downloaded the output. The screen appeared redacted and the three-page output measured 2,469 bytes, but text extraction recovered the supposedly hidden markers. The live implementation was unsafe for confidential redaction.

**QA preview result: Pass for content flattening.** The QA branch renders each page to an image before painting masks and creating the output. A two-page browser preview download preserved both pages and exposed zero selectable text items. The explanatory copy warns that redacted output is rasterized and non-searchable. The screenshot above in the Critical finding records the preview state.

### Word to PDF

![Word to PDF walkthrough](assets/print/word-to-pdf.png)

**Live result: Pass.** Steps: opened `/word-to-pdf/`, uploaded `sample.docx`, and selected **Convert this file**. Expected a generated PDF. Actual `sample.pdf` measured 898 bytes and contained one page. Elapsed time was 3.50 seconds. The simple test document rendered successfully.

### PDF to Word

![PDF to Word walkthrough](assets/print/pdf-to-word.png)

**Live result: Pass.** Steps: opened `/pdf-to-word/`, uploaded the three-page text PDF, and converted it. Expected a DOCX with extracted text. Actual `small-text.docx` measured 8,625 bytes; extracted page text and markers were present. Elapsed time was 3.32 seconds. Complex layout fidelity is not promised by this text-first conversion.

### Image to PDF

![Image to PDF walkthrough](assets/print/image-to-pdf.png)

**Live result: Pass.** Steps: opened `/image-to-pdf/`, uploaded two PNG images, and created a PDF. Expected two ordered pages. Actual PDF contained two pages and measured 6,586 bytes. Elapsed time was 3.89 seconds. Both images were included.

### JPG to PDF

![JPG to PDF walkthrough](assets/print/jpg-to-pdf.png)

**Live result: Pass for the shared image route; JPEG-specific coverage remains limited.** Steps: opened `/jpg-to-pdf/`, uploaded the same two PNG fixtures, and created a PDF. Expected two pages. Actual PDF contained two pages and measured 6,585 bytes in 3.84 seconds. This verified the shared conversion route, but the fixture was PNG rather than JPEG, so JPEG-only decoding was not independently exercised.

### PNG to PDF

![PNG to PDF walkthrough](assets/print/png-to-pdf.png)

**Live result: Pass.** Steps: opened `/png-to-pdf/`, uploaded two PNG images, and created a PDF. Expected two pages. Actual output contained two pages and measured 6,585 bytes. Elapsed time was 3.67 seconds. The output was readable at the tested fixture resolution.

### PDF to JPG

![PDF to JPG walkthrough](assets/print/pdf-to-jpg.png)

**Live result: Pass.** Steps: opened `/pdf-to-jpg/`, uploaded the three-page text PDF, and downloaded all pages as JPG. Expected three image files in a ZIP. Actual ZIP contained three JPG images and measured 138,356 bytes. Elapsed time was 3.72 seconds. All expected page filenames were present.

### PDF to PNG

![PDF to PNG walkthrough](assets/print/pdf-to-png.png)

**Live result: Pass.** Steps: opened `/pdf-to-png/`, uploaded the text PDF, and downloaded all pages as PNG. Expected three image files in a ZIP. Actual ZIP contained three PNG images and measured 224,007 bytes. Elapsed time was 3.65 seconds. All three images were present.

### PDF to Text

![PDF to Text walkthrough](assets/print/pdf-to-text.png)

**Live result: Pass.** Steps: opened `/pdf-to-text/`, uploaded the text PDF, and downloaded the extracted text. Expected text and page-specific markers. Actual `.txt` measured 493 bytes and contained all three page markers. Elapsed time was 3.72 seconds. Text remained selectable and readable.

### PDF page counter

![Page counter walkthrough](assets/print/page-counter.png)

**Live result: Pass.** Steps: opened `/tools/pdf-page-counter/` and uploaded the three-page PDF. Expected a count of three. Actual display showed three pages. Elapsed time was 3.17 seconds.

### PDF metadata viewer

![Metadata viewer walkthrough](assets/print/metadata.png)

**Live result: Pass.** Steps: opened `/tools/pdf-metadata-viewer/` and uploaded the text PDF. Expected title, author, and page count. Actual values included “QA Sample Text PDF,” “QA Fixture,” and three pages. Elapsed time was 3.69 seconds.

### PDF file size checker

![File size checker walkthrough](assets/print/size-checker.png)

**Live result: Pass.** Steps: opened `/tools/pdf-file-size-checker/` and uploaded the roughly 21 MB PDF. Expected the file's size. Actual display reported 20 MB. Elapsed time was 3.09 seconds. The checker reported the source size without processing the file.

### Image to Text OCR

![OCR walkthrough](assets/print/ocr.png)

**Live result: Pass.** Steps: opened `/tools/image-to-text/` and uploaded the scanned-page PNG. Expected recognized text in the result area. The OCR workflow completed and exposed a text result. Elapsed time was 4.05 seconds. The checked-in CI fixture separately asserts the recognized phrase `SCANNED SAMPLE PAGE 1`.

### QR code generator

![QR code generator walkthrough](assets/print/qr.png)

**Live result: Pass.** Steps: opened `/tools/qr-code-generator/`, entered a URL, and downloaded the PNG. Expected a generated QR image. Actual `qr-code.png` measured 3,524 bytes. Elapsed time was 2.64 seconds. The QR output was generated without an upload.

## Error handling, files, and privacy

The live encrypted-PDF test showed a clear password-protected-file rejection. A corrupted PDF produced an invalid-PDF error rather than a browser exception. A file over 100 MB was rejected before processing. The screenshots below record those error states and the malicious-filename probe.

![Password-protected PDF rejection](assets/print/password-error.png)

![Corrupted PDF rejection](assets/print/corrupt-error.png)

![Oversized file rejection](assets/print/oversize-error.png)

![Filename XSS probe](assets/print/filename-xss.png)

The QA branch validates extension/MIME against each tool's accepted type, checks a PDF signature before parsing, and enforces the 100 MB per-file limit. A PDF signature check is only an initial type check; the PDF parser still needs to handle malformed files safely. The malicious filename was displayed as escaped text and did not execute markup in the tested browser.

Network monitoring during tool flows observed Cloudflare RUM POST requests. It did not observe PDF/image file uploads or file bytes. This matched the local-only processing behavior in the tested flows. Browser memory and object URLs are temporary processing state; the site does not retain a server copy of those documents.

## Responsive layout, color modes, and accessibility

Production screenshots covered the desktop interface, a 390-pixel mobile viewport, and dark mode. Mobile captures include the homepage, Merge, and Rotate. Dark-mode captures include the homepage and Merge. The layouts remained usable at those representative routes. The 23-route QA smoke suite ran at 390 pixels and passed route loading, fixture acceptance, page-error checks, and axe WCAG 2.0/2.1/2.2 A/AA rules with zero reported violations.

![Mobile homepage](assets/print/mobile-home.png)

![Mobile Merge](assets/print/mobile-merge.png)

![Mobile Rotate](assets/print/mobile-rotate.png)

![Dark homepage](assets/print/dark-home.png)

![Dark Merge](assets/print/dark-merge.png)

The smoke checks do not establish full keyboard, screen-reader, or touch-target conformance. Keep keyboard-only reordering, visible focus, clear progress announcements, and target sizing in manual regression tests. WCAG 2.2 includes an alternative to dragging movements, so reorder should remain operable without a drag gesture. [2]

## Links, headers, SEO, and analytics

A route-level HTTP check covered 33 public URLs, including the tool routes, policy pages, `/sitemap.xml`, and `/robots.txt`. Every checked route returned HTTP 200. Each checked tool route had a page title, description, Open Graph title, and JSON-LD structured data. Google recommends structured data that reflects visible page content; it can make pages eligible for enhanced results but does not guarantee them. [6] The sitemap and robots files both returned HTTP 200. A sitemap can help discovery, but it does not guarantee crawling or indexing. [7]

A mobile Lighthouse lab run returned 91 Performance, 96 Accessibility, 100 Best Practices, and 100 SEO. LCP was 1.5 seconds, TBT was 320 ms, CLS was 0, Speed Index was 3.9 seconds, and time to interactive was 8.3 seconds. Treat the scores as one lab run on the homepage rather than a field-data guarantee. Google's Core Web Vitals thresholds are LCP ≤2.5 seconds, INP <200 milliseconds, and CLS <0.1. [5]

The live apex hostname returned HTTP 200 through Cloudflare. The `www` hostname failed name resolution in this environment. The production response had Cloudflare and cache metadata, but the six security headers listed above were absent.

## Monetization and checkout readiness

The live main branch still contains Lemon Squeezy API/webhook routes, but the project uses Next.js static export and an assets-only Cloudflare Worker. The build warns that `next export` disables those API routes and middleware. No purchase was started during this audit.

The separate `manus/checkout-revenuecat` branch removes the Lemon Squeezy routes and dependency. It implements RevenueCat Web Billing with Clerk client email-code authentication, Pro entitlement state/cache, explicit monthly and lifetime purchase buttons, a success route, restore/manage actions, and free-use gates. The static export is preserved. `@clerk/react` is used instead of `@clerk/nextjs` to avoid adding Next.js server actions or server routes to the static-only app.

The Clerk publishable key is not available yet. The login and signup pages show a clear “sign-in not configured” fallback. Clerk user ID is used as RevenueCat `appUserId`. No secret or public billing key value is committed. The checkout branch uses these documented build-time variables in `.env.example`:

| Variable | Purpose | Default or state |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk client auth key | Not yet available; fallback shown |
| `NEXT_PUBLIC_REVENUECAT_WEB_BILLING_KEY` | RevenueCat Web Billing public key | Set only in preview/build environment |
| `NEXT_PUBLIC_RC_ENTITLEMENT_ID` | Pro entitlement name | `pro` |
| `NEXT_PUBLIC_RC_OFFERING_ID` | RevenueCat offering identifier | `default` |

RevenueCat's Web SDK supports fetching offerings, identifying an app user, and retrieving customer entitlements. [8] The Clerk key is public configuration intended for client-side use. [9] The monthly `$rc_monthly` and lifetime `$rc_lifetime` packages are only purchased after an explicit button click. The active entitlement check uses `pro`. The “Restore Pro” action refreshes customer information for the signed-in user; “Manage subscription” uses RevenueCat's management URL when present.

Checkout preview tests passed on desktop and 390-pixel mobile for `/pricing/`, `/login/`, `/signup/`, and `/pricing/success/`. The pricing page had zero axe violations. The missing-key fallback was visible, and no purchase request was made. Build, TypeScript, lint, and diff checks passed on that branch. No production deployment was performed.

## Recommended UX improvements

Keep the existing visual identity, but make the mobile workflow more direct. Put the file picker/drop target, file type, per-file size limit, and privacy statement together in the first viewport. After selection, show page count and a clear sticky primary action. Keep progress, cancel, and recoverable error states visible for long processing jobs.

Add keyboard alternatives to dragging for page reorder and merge ordering. Offer move-up/move-down controls and announce updated positions to assistive technology. Keep batch selection clear: show each file in a queue, its size, and any unsupported-file reason before processing.

Make output quality visible before download. For compression, show the actual byte reduction instead of rounding a 99.8% change to “100%,” and warn when pages are rasterized. For redaction, retain the explicit notice that the result is flattened and no longer searchable. Keep the local-processing claim beside a concise disclosure of Cloudflare performance telemetry.

## Fix branches and validation

The QA work is isolated on `manus/qa-fixes`; checkout implementation is isolated on `manus/checkout-revenuecat`. Both branches are based on `main`. The QA branch adds a 23-route Playwright/axe smoke suite, an OCR fixture, static export CI, security headers, accessible labels and contrast fixes, client-side file validation, a compression buffer-copy fix, and permanent image-based redaction. The checkout branch removes Lemon Squeezy and implements RevenueCat/Clerk as a separate static-export change.

Final QA validation on 10 December 2026 passed `npm audit --audit-level=low` with zero vulnerabilities, `npm run lint` with zero errors, `npx tsc --noEmit --incremental false`, `npm run build`, `git diff --check`, and `npm run test:smoke`. The smoke suite passed all 23 routes at 390-pixel width with zero axe violations. The QA lint run reported two warnings in unchanged `next.config.mjs` and `src/middleware.ts`. Checkout audit, lint, type checking, static build, and diff checks also passed with zero vulnerabilities and zero lint errors; its lint run reported four warnings. Both branches were validated locally. The QA branch later produced a [Cloudflare Worker Preview](https://manus-qa-fixes-opdf.arpitdahal9.workers.dev). Neither branch was deployed to production, and no purchase was created.

## References

- [1] OWASP Content Security Policy Cheat Sheet.
- [2] W3C WCAG 2.2 Quick Reference.
- [3] Cloudflare RUM beacon documentation.
- [4] Cloudflare Workers Static Assets headers documentation.
- [5] Google Search Central Core Web Vitals documentation.
- [6] Google Search Central structured data introduction.
- [7] Google Search Central sitemap overview.
- [8] RevenueCat Web Billing SDK documentation.
- [9] Clerk Next.js quickstart.
- [10] Stripe Integration Security Guide: Content Security Policy.

[1]: https://cheatsheetseries.owasp.org/cheatsheets/Content-Security-Policy-Cheat-Sheet.html "OWASP Content Security Policy Cheat Sheet"
[2]: https://www.w3.org/WAI/WCAG22/quickref/ "W3C WCAG 2.2 Quick Reference"
[3]: https://developers.cloudflare.com/speed/observatory/rum-beacon/ "Cloudflare RUM beacon"
[4]: https://developers.cloudflare.com/workers/static-assets/headers/ "Cloudflare Workers Static Assets headers"
[5]: https://developers.google.com/search/docs/appearance/core-web-vitals "Google Search Central Core Web Vitals"
[6]: https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data "Google Search Central structured data introduction"
[7]: https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview "Google Search Central sitemap overview"
[8]: https://www.revenuecat.com/docs/web/web-billing/web-sdk "RevenueCat Web Billing SDK"
[9]: https://clerk.com/docs/nextjs/getting-started/quickstart "Clerk Next.js quickstart"
[10]: https://docs.stripe.com/security/guide#content-security-policy "Stripe Integration Security Guide Content Security Policy"
