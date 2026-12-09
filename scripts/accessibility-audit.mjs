import { chromium } from "playwright";
import axe from "axe-core";

const baseUrl = process.env.BASE_URL;
if (!baseUrl) throw new Error("Set BASE_URL to the static site preview URL.");

const sitemapResponse = await fetch(new URL("/sitemap.xml", baseUrl));
if (!sitemapResponse.ok) throw new Error(`Could not read sitemap.xml: HTTP ${sitemapResponse.status}`);
const sitemap = await sitemapResponse.text();
const routes = new Set(["/", "/login/", "/signup/"]);
for (const match of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
  routes.add(new URL(match[1], baseUrl).pathname);
}
for (const route of (process.env.A11Y_EXTRA_ROUTES ?? "").split(",").map((value) => value.trim()).filter(Boolean)) {
  routes.add(route.startsWith("/") ? route : `/${route}`);
}

const viewports = [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1440, height: 900 },
];
const themes = ["light", "dark"];
const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const results = [];
const failures = [];
const browserOptions = { headless: true };
if (process.env.CHROME_PATH) browserOptions.executablePath = process.env.CHROME_PATH;
else if (process.platform === "linux") browserOptions.executablePath = "/usr/bin/chromium";
const browser = await chromium.launch(browserOptions);

async function runKeyboardProbe(page) {
  const count = await page.evaluate(() => {
    const isVisible = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    };
    const candidates = [...document.querySelectorAll(
      'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
    )].filter(isVisible);
    candidates.forEach((element, index) => {
      const style = getComputedStyle(element);
      element.setAttribute("data-a11y-probe", String(index));
      element.setAttribute("data-a11y-base", JSON.stringify({
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineColor: style.outlineColor,
        outlineOffset: style.outlineOffset,
        boxShadow: style.boxShadow,
        borderColor: style.borderColor,
        textDecorationLine: style.textDecorationLine,
        backgroundColor: style.backgroundColor,
        color: style.color,
      }));
    });
    return candidates.length;
  });

  const invisibleFocus = [];
  const visited = new Set();
  for (let index = 0; index < Math.min(count + 1, 40); index += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const element = document.activeElement;
      if (!(element instanceof HTMLElement) || element === document.body) return null;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const baseline = JSON.parse(element.getAttribute("data-a11y-base") ?? "{}");
      const current = {
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineColor: style.outlineColor,
        outlineOffset: style.outlineOffset,
        boxShadow: style.boxShadow,
        borderColor: style.borderColor,
        textDecorationLine: style.textDecorationLine,
        backgroundColor: style.backgroundColor,
        color: style.color,
      };
      const changed = Object.keys(current).some((key) => current[key] !== baseline[key]);
      const visibleOutline = current.outlineStyle !== "none" && current.outlineWidth !== "0px";
      const visibleShadow = current.boxShadow !== "none";
      const visibleTextCue = current.textDecorationLine.includes("underline") && !baseline.textDecorationLine?.includes("underline");
      const visibleBorderCue = current.borderColor !== baseline.borderColor;
      return {
        id: element.getAttribute("data-a11y-probe"),
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role"),
        label: (element.getAttribute("aria-label") ?? element.innerText ?? element.getAttribute("name") ?? "").trim().slice(0, 90),
        focusVisible: element.matches(":focus-visible"),
        indicator: visibleOutline || visibleShadow || visibleTextCue || visibleBorderCue,
        changed,
        outline: `${current.outlineStyle} ${current.outlineWidth} ${current.outlineColor}`,
        shadow: current.boxShadow,
        rect: { width: Math.round(rect.width), height: Math.round(rect.height) },
      };
    });
    if (!focused) continue;
    visited.add(focused.id);
    if (focused.rect.width > 0 && focused.rect.height > 0 && focused.focusVisible && !focused.indicator) invisibleFocus.push(focused);
  }
  return { tabbableCount: count, visitedCount: visited.size, invisibleFocus };
}

async function auditNavigationInteractions(page, viewportName) {
  const results = {};
  if (viewportName === "desktop") {
    const trigger = page.locator('header button[aria-haspopup="true"]').first();
    if (await trigger.count()) {
      await trigger.focus();
      await page.keyboard.press("Enter");
      await page.waitForTimeout(100);
      results.desktopDisclosureOpensOnEnter = (await trigger.getAttribute("aria-expanded")) === "true";
      await page.keyboard.press("Escape");
      await page.waitForTimeout(100);
      results.desktopDisclosureClosesOnEscape = (await trigger.getAttribute("aria-expanded")) === "false";
      results.desktopDisclosureReturnsFocus = await trigger.evaluate((element) => document.activeElement === element);
    }
  } else {
    const trigger = page.getByRole("button", { name: "Open menu" }).first();
    if (await trigger.count()) {
      await trigger.focus();
      await page.keyboard.press("Enter");
      await page.waitForTimeout(100);
      const dialog = page.getByRole("dialog", { name: "Navigation menu" });
      results.mobileDialogOpensOnEnter = await dialog.isVisible().catch(() => false);
      results.mobileDialogReceivesFocus = await dialog.evaluate((element) => element.contains(document.activeElement)).catch(() => false);
      const focusable = dialog.locator('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
      const first = focusable.first();
      const last = focusable.last();
      if (await first.count()) {
        await last.focus();
        await page.keyboard.press("Tab");
        results.mobileFocusTrapsAtEnd = await first.evaluate((element) => document.activeElement === element).catch(() => false);
        await first.focus();
        await page.keyboard.press("Shift+Tab");
        results.mobileFocusTrapsAtStart = await last.evaluate((element) => document.activeElement === element).catch(() => false);
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(100);
      results.mobileDialogClosesOnEscape = !(await dialog.isVisible().catch(() => false));
      results.mobileDialogReturnsFocus = await trigger.evaluate((element) => document.activeElement === element).catch(() => false);
    }
  }
  return results;
}

try {
  for (const viewport of viewports) {
    for (const theme of themes) {
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, colorScheme: theme });
      await context.addInitScript((value) => localStorage.setItem("theme", value), theme);
      const page = await context.newPage();
      for (const route of [...routes].sort()) {
        const pageErrors = [];
        const onPageError = (error) => pageErrors.push(error.message);
        page.on("pageerror", onPageError);
        let item;
        try {
          const response = await page.goto(new URL(route, baseUrl).toString(), { waitUntil: "domcontentloaded", timeout: 20000 });
          if (!response || response.status() >= 400) throw new Error(`Route returned HTTP ${response?.status() ?? "no response"}`);
          await page.locator("body").waitFor({ state: "visible", timeout: 10000 });
          await page.waitForTimeout(150);
          const actualTheme = await page.locator("html").evaluate((element) => element.classList.contains("dark") ? "dark" : "light");
          if (actualTheme !== theme) throw new Error(`Requested ${theme} theme but document rendered ${actualTheme}`);
          await page.addScriptTag({ content: axe.source });
          const axeResult = await page.evaluate(async (runTags) => {
            const report = await window.axe.run(document, { runOnly: { type: "tag", values: runTags } });
            return report.violations.map((violation) => ({
              id: violation.id,
              impact: violation.impact,
              help: violation.help,
              nodes: violation.nodes.map((node) => ({
                target: node.target,
                html: node.html.slice(0, 240),
                summary: node.failureSummary,
              })),
            }));
          }, tags);
          item = { route, viewport: viewport.name, theme, status: response.status(), violations: axeResult, pageErrors };
          item.keyboard = await runKeyboardProbe(page);
          if (route === "/") item.navigation = await auditNavigationInteractions(page, viewport.name);
          const navigationFailed = Object.values(item.navigation ?? {}).some((passed) => passed === false);
          if (axeResult.length || pageErrors.length || item.keyboard?.invisibleFocus?.length || navigationFailed) failures.push(item);
        } catch (error) {
          item = { route, viewport: viewport.name, theme, error: error instanceof Error ? error.message : String(error), pageErrors };
          failures.push(item);
        }
        results.push(item);
        page.off("pageerror", onPageError);
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}

console.log(JSON.stringify({ baseUrl, routes: routes.size, scans: results.length, failedScans: failures.length, failures }, null, 2));
if (failures.length) process.exitCode = 1;
