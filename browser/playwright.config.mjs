// The athlete portal in real browsers (docs/CREW-PORTAL.md). Not part of
// `npm test`, which every deploy runs on a machine with no browsers.
//
//   npm run check:crew                       this checkout, with made-up people
//   CREW_URL=<staging> npm run check:crew    a deployed copy, as sam@example.com
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "playwright/test";
import { chromiumPath } from "../scripts/check-layout.mjs";

const deployed = Boolean(process.env.CREW_URL);
const chrome = {
  browserName: "chromium",
  launchOptions: { executablePath: chromiumPath() },
};
const android = {
  ...chrome,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
};
const safari = {
  browserName: "webkit",
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15",
};

// Every screen gets the tests tagged @every. The iPhone and Chrome on a
// computer, one per engine, get the rest too.
const screens = [
  { name: "iPhone", use: { ...devices["iPhone 15"], apple: "iPhone" } },
  { name: "Android phone", use: { ...android, viewport: { width: 390, height: 844 } } },
  { name: "small phone", use: { ...android, viewport: { width: 320, height: 568 } } },
  {
    name: "iPad", // it calls itself a Mac
    use: {
      ...safari,
      apple: "iPad",
      hasTouch: true,
      viewport: { width: 768, height: 1024 },
    },
  },
  {
    name: "Chrome desktop",
    use: { ...chrome, viewport: { width: 1440, height: 900 } },
  },
  {
    name: "Safari desktop",
    use: { ...safari, viewport: { width: 1280, height: 800 } },
  },
];
const whole = ["iPhone", "Chrome desktop"];

export default defineConfig({
  testDir: ".",
  outputDir: path.join(tmpdir(), "check-crew"),
  fullyParallel: true,
  // Staging takes six sign-ins a minute, so a deployed run goes one at a time.
  workers: deployed ? 1 : 2,
  timeout: deployed ? 90_000 : 30_000,
  quiet: true,
  reporter: "list",
  use: { ignoreHTTPSErrors: true, screenshot: "only-on-failure" },
  projects: deployed
    ? screens
        .filter(({ name }) => [...whole, "Android phone"].includes(name))
        .map((screen) => ({ ...screen, grep: /@deployed/ }))
    : screens.map((screen) =>
        whole.includes(screen.name) ? screen : { ...screen, grep: /@every/ },
      ),
});
