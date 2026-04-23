import { chromium } from "@playwright/test";

const targetUrl = process.argv[2];

if (!targetUrl) {
  console.error("Usage: node scripts/smoke-mobile.mjs <url>");
  process.exit(1);
}

const browser = await chromium.launch({
  headless: true,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});

const context = await browser.newContext({
  permissions: ["microphone"],
  viewport: { width: 390, height: 844 },
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/135.0.0.0 Mobile/15E148 Safari/604.1",
});

const page = await context.newPage();
const logs = [];

page.on("console", (msg) => logs.push(`console:${msg.type()}:${msg.text()}`));
page.on("pageerror", (err) => logs.push(`pageerror:${err.message}`));
page.on("requestfailed", (req) => logs.push(`requestfailed:${req.url()}::${req.failure()?.errorText}`));

await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.locator("h1:has-text('STT 성능 검증 PWA')").waitFor({ timeout: 60000 });

const versionText = await page.locator(".version-pill").textContent();
const tabs = await page.locator(".tab-button").allTextContents();

await page.locator("button:has-text('Vosk')").click();
await page.locator("button:has-text('시작')").click();
await page.waitForFunction(
  () => document.body.innerText.includes("LISTENING") || document.body.innerText.includes("ERROR"),
  { timeout: 60000 },
);

const statusAfterStart = await page.locator(".status-strip .badge").nth(1).textContent();
const stopEnabled = await page.locator("button:has-text('정지')").isEnabled().catch(() => false);

if (stopEnabled) {
  await page.locator("button:has-text('정지')").click();
  await page.waitForFunction(
    () => document.body.innerText.includes("DONE") || document.body.innerText.includes("ERROR"),
    { timeout: 60000 },
  );
}

const statusAfterStop = await page.locator(".status-strip .badge").nth(1).textContent();
const bodyText = await page.locator("body").innerText();

console.log(
  JSON.stringify(
    {
      targetUrl,
      versionText,
      tabs,
      statusAfterStart,
      statusAfterStop,
      stopEnabled,
      hasCrash: bodyText.includes("Cannot read properties of undefined"),
      logs: logs.slice(-20),
    },
    null,
    2,
  ),
);

await browser.close();
