import { createServer } from "node:http";
import { readFile, mkdtemp, rm, writeFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Document, Paragraph, Packer } from "docx";
import { chromium } from "playwright";
import axe from "axe-core";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.join(repoRoot, "out");
const temporaryDir = await mkdtemp(path.join(tmpdir(), "pleasefixmypdf-smoke-"));
const fixture = (name) => path.join(temporaryDir, name);

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type);
  const payload = Buffer.concat([typeBytes, data]);
  let crc = 0xffffffff;
  for (const byte of payload) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBytes.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc, 8 + data.length);
  return chunk;
}

async function createFixtures() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const label of ["PleaseFixMyPDF automated smoke test page one", "Page two for ordering and extraction tests"]) {
    const page = pdf.addPage([612, 792]);
    page.drawText(label, { x: 72, y: 700, size: 18, font, color: rgb(0.1, 0.2, 0.4) });
  }
  await writeFile(fixture("smoke.pdf"), await pdf.save());
  await writeFile(fixture("ocr-smoke.png"), await readFile(path.join(repoRoot, "scripts/fixtures/ocr-smoke.png")));

  const document = new Document({ sections: [{ children: [new Paragraph("PleaseFixMyPDF DOCX smoke test")] }] });
  await writeFile(fixture("smoke.docx"), await Packer.toBuffer(document));

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rgbaPixel = Buffer.from([0, 60, 120, 220, 255]);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(rgbaPixel)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  await writeFile(fixture("smoke.png"), png);
}

const routes = [
  { route: "/merge/", heading: "Merge PDF Files", file: "smoke.pdf" },
  { route: "/split/", heading: "Split PDF", file: "smoke.pdf" },
  { route: "/delete-pdf-pages/", heading: "Delete PDF Pages", file: "smoke.pdf" },
  { route: "/extract-pdf-pages/", heading: "Extract PDF Pages", file: "smoke.pdf" },
  { route: "/organize-pdf/", heading: "Organize PDF", file: "smoke.pdf" },
  { route: "/rotate/", heading: "Rotate PDF Pages", file: "smoke.pdf" },
  { route: "/reorder/", heading: "Reorder PDF Pages", file: "smoke.pdf" },
  { route: "/compress/", heading: "Compress PDF", file: "smoke.pdf", process: "compress" },
  { route: "/word-to-pdf/", heading: "Convert Word to PDF", file: "smoke.docx" },
  { route: "/pdf-to-word/", heading: "Convert PDF to Word", file: "smoke.pdf" },
  { route: "/image-to-pdf/", heading: "Convert Images to PDF", file: "smoke.png" },
  { route: "/jpg-to-pdf/", heading: "Convert Images to PDF", file: "smoke.png" },
  { route: "/png-to-pdf/", heading: "Convert Images to PDF", file: "smoke.png" },
  { route: "/pdf-to-jpg/", heading: "PDF to JPG", file: "smoke.pdf", acceptCue: "Download all pages as JPG" },
  { route: "/pdf-to-png/", heading: "PDF to PNG", file: "smoke.pdf", acceptCue: "Download all pages as PNG" },
  { route: "/pdf-to-text/", heading: "PDF to Text (and back)", file: "smoke.pdf", acceptCue: "Download as .txt" },
  { route: "/sign-pdf/", heading: "Sign PDF", file: "smoke.pdf" },
  { route: "/redact-pdf/", heading: "Redact PDF", file: "smoke.pdf" },
  { route: "/tools/pdf-page-counter/", heading: "PDF page counter", file: "smoke.pdf" },
  { route: "/tools/pdf-metadata-viewer/", heading: "PDF metadata viewer", file: "smoke.pdf" },
  { route: "/tools/pdf-file-size-checker/", heading: "PDF file size checker", file: "smoke.pdf" },
  { route: "/tools/image-to-text/", heading: "Image to Text", file: "ocr-smoke.png", expectTextInTextarea: "SCANNED SAMPLE PAGE 1", initialDailyCount: 4 },
  { route: "/tools/qr-code-generator/", heading: "QR code generator", qr: true },
];

function mimeType(filePath) {
  return ({
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
    ".xml": "application/xml",
    ".txt": "text/plain; charset=utf-8",
  })[path.extname(filePath)] ?? "application/octet-stream";
}

async function startStaticServer() {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
      let candidate = path.resolve(outputDir, `.${pathname}`);
      if (!candidate.startsWith(`${outputDir}${path.sep}`) && candidate !== outputDir) {
        response.writeHead(403).end("Forbidden");
        return;
      }
      try {
        if ((await stat(candidate)).isDirectory()) candidate = path.join(candidate, "index.html");
      } catch {
        if (!path.extname(candidate)) candidate = path.join(candidate, "index.html");
      }
      const body = await readFile(candidate);
      response.writeHead(200, { "Content-Type": mimeType(candidate), "Cache-Control": "no-store" });
      response.end(body);
    } catch {
      response.writeHead(404).end("Not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

await createFixtures();
let serverHandle;
let baseUrl = process.env.BASE_URL;
if (!baseUrl) {
  serverHandle = await startStaticServer();
  baseUrl = serverHandle.baseUrl;
}

const browserOptions = { headless: true };
if (process.env.CHROME_PATH) browserOptions.executablePath = process.env.CHROME_PATH;
else if (existsSync("/usr/bin/chromium")) browserOptions.executablePath = "/usr/bin/chromium";
const browser = await chromium.launch(browserOptions);
const failures = [];
const routeResults = [];
const axeCounts = {};

try {
  for (const item of routes) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    if (item.initialDailyCount) {
      await page.addInitScript((dailyCount) => {
        localStorage.setItem("pfmpdf_usage", JSON.stringify({
          dailyCount,
          date: new Date().toISOString().split("T")[0],
          totalAllTime: dailyCount,
          toolsUsed: [],
        }));
      }, item.initialDailyCount);
    }
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const startedAt = Date.now();
    try {
      const response = await page.goto(new URL(item.route, baseUrl).toString(), { waitUntil: "networkidle", timeout: 30000 });
      if (!response || response.status() >= 400) throw new Error(`Route returned ${response?.status() ?? "no response"}`);
      const heading = (await page.locator("h1").first().innerText()).trim();
      if (heading !== item.heading) throw new Error(`Expected h1 “${item.heading}”, received “${heading}”`);

      if (item.qr) {
        await page.getByLabel("Text or URL").fill("https://pleasefixmypdf.com/smoke-test");
        await page.locator("canvas, img[alt*=QR], img[src^='data:image']").first().waitFor({ timeout: 10000 });
      } else {
        const input = page.locator('input[type="file"]').first();
        await input.setInputFiles(fixture(item.file));
        if (item.process === "compress") {
          await page.getByRole("button", { name: "Compress PDF", exact: true }).click();
          await page.getByText("Processing stats", { exact: true }).waitFor({ state: "visible", timeout: 30000 });
        } else if (item.expectTextInTextarea) {
          await page.waitForFunction(
            (expected) => Array.from(document.querySelectorAll("textarea")).some((textarea) => textarea.value.includes(expected)),
            item.expectTextInTextarea,
            { timeout: 30000 },
          );
        } else {
          const acceptedText = item.acceptCue ?? item.file;
          await page.getByText(acceptedText, { exact: false }).first().waitFor({ state: "visible", timeout: 10000 });
        }
        await page.waitForTimeout(item.route.includes("image-to-text") ? 1200 : 500);
        const bodyText = await page.locator("body").innerText();
        const acceptedText = item.acceptCue ?? item.file;
        const acceptedInTextarea = item.expectTextInTextarea
          ? (await page.locator("textarea").first().inputValue()).includes(item.expectTextInTextarea)
          : false;
        if (item.process !== "compress" && !item.expectTextInTextarea && !bodyText.includes(acceptedText)) {
          throw new Error(`Uploaded fixture ${item.file} was not shown as accepted`);
        }
        if (item.expectTextInTextarea && !acceptedInTextarea) throw new Error(`Expected OCR text was not found: ${item.expectTextInTextarea}`);
        if (item.route === "/tools/image-to-text/") {
          const usageAfterOcr = await page.evaluate(() => JSON.parse(localStorage.getItem("pfmpdf_usage") ?? "{}"));
          if (usageAfterOcr.dailyCount !== 5 || !usageAfterOcr.toolsUsed.includes("image-to-text")) {
            throw new Error("Successful OCR was not counted as the fifth free operation");
          }
          await page.getByRole("dialog").getByRole("button", { name: "Close and view result" }).click();
          await page.getByRole("dialog").waitFor({ state: "hidden" });
          await page.getByRole("button", { name: "Download as .txt" }).click();
          const usageAfterDownload = await page.evaluate(() => JSON.parse(localStorage.getItem("pfmpdf_usage") ?? "{}"));
          if (usageAfterDownload.dailyCount !== 5) throw new Error("Downloading OCR text counted the same operation twice");
        }
        if (bodyText.includes("does not appear to be a valid PDF") || bodyText.includes("not a supported file type")) {
          throw new Error("A valid smoke fixture was rejected by file validation");
        }
      }

      if (item.route === "/merge/") {
        await page.getByRole("button", { name: /smoke\.pdf/ }).first().click();
        await page.getByRole("button", { name: "Move page 2 up" }).click();
        await page.getByRole("button", { name: "Move page 1 down" }).click();
      }

      await page.addScriptTag({ content: axe.source });
      const axeResults = await page.evaluate(async () => {
        const results = await window.axe.run(document, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        });
        return results.violations.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          nodes: violation.nodes.map((node) => ({
            target: node.target,
            html: node.html,
            visibleText: document.querySelector(node.target[0])?.textContent?.trim(),
            ariaLabel: document.querySelector(node.target[0])?.getAttribute("aria-label"),
            failureSummary: node.failureSummary,
          })),
        }));
      });
      for (const violation of axeResults) axeCounts[violation.impact ?? "unknown"] = (axeCounts[violation.impact ?? "unknown"] ?? 0) + 1;

      if (pageErrors.length) throw new Error(`Browser error: ${pageErrors.join("; ")}`);
      const result = { route: item.route, result: "PASS", heading, elapsedMs: Date.now() - startedAt, axeViolations: axeResults };
      routeResults.push(result);
      console.log(JSON.stringify(result));
    } catch (error) {
      const result = { route: item.route, result: "FAIL", elapsedMs: Date.now() - startedAt, error: error instanceof Error ? error.message : String(error), pageErrors };
      routeResults.push(result);
      failures.push(result);
      console.error(JSON.stringify(result));
    } finally {
      await page.close();
    }
  }

} finally {
  await browser.close();
  if (serverHandle) await new Promise((resolve) => serverHandle.server.close(resolve));
  await rm(temporaryDir, { recursive: true, force: true });
}

console.log(JSON.stringify({ total: routeResults.length, passed: routeResults.filter((result) => result.result === "PASS").length, failed: failures.length, axeViolationCountsByImpact: axeCounts }));
if (failures.length) process.exitCode = 1;
