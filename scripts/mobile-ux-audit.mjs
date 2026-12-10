import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.join(repoRoot, "out");
const routes = [
  "/",
  "/pricing/",
  "/login/",
  "/signup/",
  "/merge/",
  "/split/",
  "/delete-pdf-pages/",
  "/extract-pdf-pages/",
  "/organize-pdf/",
  "/rotate/",
  "/reorder/",
  "/compress/",
  "/word-to-pdf/",
  "/pdf-to-word/",
  "/image-to-pdf/",
  "/jpg-to-pdf/",
  "/png-to-pdf/",
  "/pdf-to-jpg/",
  "/pdf-to-png/",
  "/pdf-to-text/",
  "/sign-pdf/",
  "/redact-pdf/",
  "/tools/pdf-page-counter/",
  "/tools/pdf-metadata-viewer/",
  "/tools/pdf-file-size-checker/",
  "/tools/image-to-text/",
  "/tools/qr-code-generator/",
];
const widths = [360, 390, 414];
const viewportHeight = 844;
const screenshotDir = process.env.MOBILE_AUDIT_SCREENSHOT_DIR;
const branchLabel = (process.env.MOBILE_AUDIT_BRANCH ?? "branch").replace(/[^a-z0-9_-]/gi, "-");
const baseUrl = process.env.BASE_URL;
const mimeType = (filePath) => ({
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
      response.writeHead(200, { "Content-Type": mimeType(candidate), "Cache-Control": "no-store" });
      response.end(await readFile(candidate));
    } catch {
      response.writeHead(404).end("Not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

let serverHandle;
let targetBaseUrl = baseUrl;
if (!targetBaseUrl) {
  serverHandle = await startStaticServer();
  targetBaseUrl = serverHandle.baseUrl;
}

const browserOptions = { headless: true };
if (process.env.CHROME_PATH) browserOptions.executablePath = process.env.CHROME_PATH;
else if (existsSync("/usr/bin/chromium")) browserOptions.executablePath = "/usr/bin/chromium";
const browser = await chromium.launch(browserOptions);
const results = [];
const failures = [];

try {
  for (const route of routes) {
    const context = await browser.newContext({
      viewport: { width: widths[0], height: viewportHeight },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    try {
      for (const width of widths) {
        await page.setViewportSize({ width, height: viewportHeight });
        const response = await page.goto(new URL(route, targetBaseUrl).toString(), {
          waitUntil: "networkidle",
          timeout: 30000,
        });
        if (!response || response.status() >= 400) {
          throw new Error(`${route} returned HTTP ${response?.status() ?? "no response"} at ${width}px`);
        }
        await page.evaluate(() => document.fonts?.ready);
        const metrics = await page.evaluate(() => {
          const rect = (element) => {
            if (!element) return null;
            const box = element.getBoundingClientRect();
            return {
              left: Math.round(box.left * 10) / 10,
              right: Math.round(box.right * 10) / 10,
              width: Math.round(box.width * 10) / 10,
              top: Math.round(box.top * 10) / 10,
              height: Math.round(box.height * 10) / 10,
            };
          };
          const visibleOverflow = Array.from(document.querySelectorAll("body *"))
            .filter((element) => {
              const style = getComputedStyle(element);
              const box = element.getBoundingClientRect();
              return style.display !== "none"
                && style.visibility !== "hidden"
                && Number(style.opacity) !== 0
                && box.width > 1
                && box.height > 1
                && (box.left < -1 || box.right > window.innerWidth + 1);
            })
            .slice(0, 8)
            .map((element) => ({
              tag: element.tagName.toLowerCase(),
              className: typeof element.className === "string" ? element.className.slice(0, 120) : "",
              text: (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 70),
              rect: rect(element),
            }));
          const main = document.querySelector("main");
          const heading = document.querySelector("h1");
          const undersizedHeaderButtons = Array.from(document.querySelectorAll("header button"))
            .filter((element) => {
              const style = getComputedStyle(element);
              const box = element.getBoundingClientRect();
              return style.display !== "none"
                && style.visibility !== "hidden"
                && Number(style.opacity) !== 0
                && box.width > 0
                && box.height > 0
                && (box.width < 44 || box.height < 44);
            })
            .map((element) => ({
              label: element.getAttribute("aria-label") ?? (element.textContent ?? "").trim(),
              rect: rect(element),
            }));
          const undersizedFooterLinks = Array.from(document.querySelectorAll("footer a"))
            .filter((element) => {
              const style = getComputedStyle(element);
              const box = element.getBoundingClientRect();
              return style.display !== "none"
                && style.visibility !== "hidden"
                && Number(style.opacity) !== 0
                && box.width > 0
                && box.height > 0
                && (box.width < 44 || box.height < 44);
            })
            .map((element) => ({
              label: (element.textContent ?? "").trim(),
              rect: rect(element),
            }));
          return {
            viewportWidth: window.innerWidth,
            documentWidth: document.documentElement.scrollWidth,
            bodyWidth: document.body.scrollWidth,
            documentClientWidth: document.documentElement.clientWidth,
            main: rect(main),
            h1: rect(heading),
            undersizedHeaderButtons,
            undersizedFooterLinks,
            horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1
              || document.body.scrollWidth > window.innerWidth + 1,
            visibleOverflow,
          };
        });
        const result = { route, width, ...metrics };
        results.push(result);
        if (metrics.horizontalOverflow || !metrics.h1 || !metrics.main || metrics.undersizedHeaderButtons.length || metrics.undersizedFooterLinks.length) failures.push(result);

        if (screenshotDir) {
          const routeSlug = route.split("/").filter(Boolean).join("-") || "home";
          const directory = path.join(screenshotDir, branchLabel, routeSlug);
          await import("node:fs/promises").then(({ mkdir }) => mkdir(directory, { recursive: true }));
          await page.screenshot({
            path: path.join(directory, `${width}.png`),
            fullPage: true,
            animations: "disabled",
          });
        }
      }
      if (pageErrors.length) throw new Error(`${route} browser errors: ${pageErrors.join("; ")}`);
    } catch (error) {
      const failure = { route, error: error instanceof Error ? error.message : String(error) };
      failures.push(failure);
      console.error(JSON.stringify(failure));
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  if (serverHandle) await new Promise((resolve) => serverHandle.server.close(resolve));
}

for (const result of results) console.log(JSON.stringify(result));
console.log(JSON.stringify({ baseUrl: targetBaseUrl, routes: routes.length, widths, scans: results.length, failures: failures.length }));
if (failures.length) process.exitCode = 1;
