// Regression test: at phone widths the redaction box the user draws must land
// exactly where it was drawn, and the downloaded PDF must contain no text.
import { createServer } from "node:http";
import { readFile, stat, mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, PDFName, StandardFonts, rgb } from "pdf-lib";
import { chromium } from "playwright";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.join(repoRoot, "out");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".wasm": "application/wasm" };

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    let candidate = path.resolve(outputDir, `.${pathname}`);
    if (!candidate.startsWith(outputDir)) return void response.writeHead(403).end();
    try { if ((await stat(candidate)).isDirectory()) candidate = path.join(candidate, "index.html"); }
    catch { if (!path.extname(candidate)) candidate = path.join(candidate, "index.html"); }
    response.writeHead(200, { "Content-Type": types[path.extname(candidate)] ?? "application/octet-stream" });
    response.end(await readFile(candidate));
  } catch { response.writeHead(404).end(); }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = process.env.BASE_URL ?? `http://127.0.0.1:${server.address().port}`;

const temp = await mkdtemp(path.join(tmpdir(), "pfmp-redact-"));
const source = await PDFDocument.create();
const font = await source.embedFont(StandardFonts.Helvetica);
source.addPage([612, 792]).drawText("SECRET 1234567890", { x: 60, y: 700, size: 24, font, color: rgb(0, 0, 0) });
const input = path.join(temp, "input.pdf");
await (await import("node:fs/promises")).writeFile(input, await source.save());

const browserOptions = { headless: true };
if (process.env.CHROME_PATH) browserOptions.executablePath = process.env.CHROME_PATH;
else if (existsSync("/usr/bin/chromium")) browserOptions.executablePath = "/usr/bin/chromium";
const browser = await chromium.launch(browserOptions);
const failures = [];
try {
  for (const width of [360, 390, 414]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, acceptDownloads: true });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/redact-pdf/`);
    await page.setInputFiles("input[type=file]", input);
    const canvas = page.locator("canvas").first();
    await canvas.waitFor();
    await page.waitForFunction(() => document.querySelector("canvas")?.parentElement?.querySelector(".pointer-events-none"));
    const cb = await canvas.boundingBox();
    const drawn = { x: cb.x + cb.width * 0.08, y: cb.y + cb.height * 0.07, width: cb.width * 0.84, height: cb.height * 0.08 };
    await page.mouse.move(drawn.x, drawn.y);
    await page.mouse.down();
    await page.mouse.move(drawn.x + drawn.width, drawn.y + drawn.height, { steps: 4 });
    await page.mouse.up();
    const overlay = await page.locator(".pointer-events-none > .bg-black").first().boundingBox();
    const container = await page.locator("canvas + .pointer-events-none").boundingBox();
    const off = Math.max(Math.abs(overlay.x - drawn.x), Math.abs(overlay.y - drawn.y), Math.abs(overlay.width - drawn.width), Math.abs(overlay.height - drawn.height));
    const containerOff = Math.max(Math.abs(container.width - cb.width), Math.abs(container.height - cb.height));
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /download/i }).first().click()]);
    const output = await PDFDocument.load(await readFile(await download.path()));
    const fonts = output.getPages().map((p) => (p.node.Resources()?.lookup(PDFName.of("Font"))?.keys?.() ?? []).length > 0);
    const result = { width, drawnVsOverlayPx: Number(off.toFixed(2)), canvasVsOverlayPx: Number(containerOff.toFixed(2)), outputHasFonts: fonts.some(Boolean) };
    console.log(JSON.stringify(result));
    if (off > 2 || containerOff > 1 || result.outputHasFonts) failures.push(result);
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
  await rm(temp, { recursive: true, force: true });
}
if (failures.length) { console.error("Redaction alignment failed", failures); process.exit(1); }
console.log("Redaction alignment passed");
