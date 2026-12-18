"use strict";

/**
 * Linki Playwright Anti-Ban & Humanization Preload
 * Loaded via NODE_OPTIONS="--require /data/anti_ban_preload.cjs" (Coolify)
 * or "--require /app/anti_ban_preload.cjs" (docker-compose.linki.yml).
 *
 * Addresses LinkedIn automation detection vectors in upstream moaljumaa/linki:
 *   1. Aligns Chromium timezone/locale with the host region (India/Asia-Kolkata
 *      instead of hardcoded America/New_York).
 *   2. Enforces a randomized inter-lead cooldown (28-75s) before opening the next
 *      outreach profile, eliminating mid-day catch-up bursts.
 *   3. Performs randomized profile reading scroll + off-center cursor movement
 *      after loading /in/ profiles while keeping top-card CTAs in view.
 *   4. Adds human click hesitation jitter, smooth mouse motion, and realistic
 *      click hold duration across LinkedIn UI interactions.
 */

if (globalThis.__LINKI_ANTIBAN_LOADED) {
  return;
}
globalThis.__LINKI_ANTIBAN_LOADED = true;

// Skip non-app short-lived npm launcher processes cleanly
const entryArg = (process.argv && process.argv[1]) || "";
if (entryArg.includes("npm-cli.js") || entryArg.includes("npx-cli.js")) {
  return;
}

const crypto = require("crypto");
const Module = require("module");

const CFG = {
  timezone: process.env.LINKI_TIMEZONE || "Asia/Kolkata",
  locale: process.env.LINKI_LOCALE || "en-IN",
  cooldownMinMs: clampInt(process.env.LINKI_COOLDOWN_MIN_MS, 28000, 5000, 90000),
  cooldownMaxMs: clampInt(process.env.LINKI_COOLDOWN_MAX_MS, 75000, 10000, 95000),
  clickJitterMinMs: clampInt(process.env.LINKI_CLICK_JITTER_MIN_MS, 450, 50, 5000),
  clickJitterMaxMs: clampInt(process.env.LINKI_CLICK_JITTER_MAX_MS, 1400, 100, 8000),
  humanScroll: process.env.LINKI_HUMAN_SCROLL !== "false",
};

if (CFG.cooldownMaxMs < CFG.cooldownMinMs) {
  CFG.cooldownMaxMs = CFG.cooldownMinMs;
}
if (CFG.clickJitterMaxMs < CFG.clickJitterMinMs) {
  CFG.clickJitterMaxMs = CFG.clickJitterMinMs;
}

let lastLeadNavAt = 0;
let navCount = 0;
let locatorProtoPatched = false;

function clampInt(raw, fallback, min, max) {
  const n = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function randInt(min, max) {
  if (max <= min) return min;
  return crypto.randomInt(min, max + 1);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isOutreachTargetUrl(url) {
  return /linkedin\.com\/(?:in\/|sales\/lead\/|mynetwork\/invite-connect\/custom-invite|messaging\/(?:compose|thread\/new))/i.test(
    String(url || "")
  );
}

function isProfileUrl(url) {
  return /linkedin\.com\/in\//i.test(String(url || ""));
}

function isLinkedinPageUrl(url) {
  return /linkedin\.com/i.test(String(url || ""));
}

/** Picks a bimodal randomized cooldown safely under Linki's 120s page-lock guard. */
function nextInterLeadCooldownMs() {
  navCount += 1;
  // ~15% chance (or every 6th-ish nav) to take a slightly longer upper-band pause
  const upperStart = Math.max(CFG.cooldownMinMs, CFG.cooldownMaxMs - 12000);
  if (navCount % 6 === 0 || Math.random() < 0.15) {
    return randInt(upperStart, CFG.cooldownMaxMs);
  }
  const midCap = Math.max(CFG.cooldownMinMs + 5000, CFG.cooldownMaxMs - 14000);
  return randInt(CFG.cooldownMinMs, midCap);
}

function wrapLocatorProto(samplePage) {
  if (locatorProtoPatched) return;
  try {
    const sampleLoc = samplePage.locator("body");
    const proto = Object.getPrototypeOf(sampleLoc);
    if (!proto || typeof proto.click !== "function" || proto.__antiBanPatched) {
      return;
    }
    const origClick = proto.click;
    const origBoundingBox = typeof proto.boundingBox === "function" ? proto.boundingBox : null;

    proto.click = async function wrappedClick(options) {
      let curUrl = "";
      let pageObj = null;
      try {
        pageObj = typeof this.page === "function" ? this.page() : null;
        curUrl = pageObj && typeof pageObj.url === "function" ? pageObj.url() : "";
      } catch {
        curUrl = "";
      }

      const opts = options ? { ...options } : {};
      if (isLinkedinPageUrl(curUrl)) {
        await sleep(randInt(CFG.clickJitterMinMs, CFG.clickJitterMaxMs));

        if (!opts.force && origBoundingBox && pageObj && pageObj.mouse) {
          try {
            const box = await origBoundingBox.call(this, { timeout: 1200 });
            if (box && box.width > 2 && box.height > 2) {
              const targetX = box.x + box.width * (0.25 + Math.random() * 0.5);
              const targetY = box.y + box.height * (0.25 + Math.random() * 0.5);
              await pageObj.mouse.move(targetX, targetY, { steps: randInt(4, 10) });
              await sleep(randInt(90, 260));
            }
          } catch {
            // Best-effort pointer movement — never block real Playwright click
          }
        }

        if (opts.delay === undefined) {
          opts.delay = randInt(45, 130);
        }
      }
      return origClick.call(this, opts);
    };

    proto.__antiBanPatched = true;
    locatorProtoPatched = true;
  } catch (err) {
    console.warn("[anti-ban] Could not wrap Locator.prototype:", err && err.message ? err.message : err);
  }
}

async function simulateHumanProfileRead(page) {
  if (!CFG.humanScroll) return;
  try {
    await sleep(randInt(900, 2200));
    await page.mouse.move(randInt(240, 960), randInt(180, 540), { steps: randInt(5, 11) });

    let scrolledDown = 0;
    const steps = randInt(2, 4);
    for (let i = 0; i < steps; i++) {
      const delta = randInt(170, 420);
      await page.mouse.wheel(0, delta);
      scrolledDown += delta;
      await sleep(randInt(550, 1450));
      if (Math.random() < 0.6) {
        await page.mouse.move(randInt(200, 1050), randInt(160, 620), { steps: randInt(3, 8) });
      }
    }

    // Scroll back toward the profile top card so primary CTA buttons remain cleanly in view
    if (scrolledDown > 0) {
      const backUp = Math.floor(scrolledDown * (0.7 + Math.random() * 0.3));
      await page.mouse.wheel(0, -backUp);
      await sleep(randInt(450, 1100));
    }
  } catch {
    // Non-fatal if page closed or navigated mid-scroll
  }
}

function wrapPage(page) {
  if (!page || page.__antiBanPageWrapped) return page;
  page.__antiBanPageWrapped = true;
  page.__antiBanHasLeadNav = false;

  wrapLocatorProto(page);

  if (typeof page.goto === "function") {
    const origGoto = page.goto.bind(page);
    page.goto = async function wrappedGoto(url, options) {
      if (isOutreachTargetUrl(url)) {
        if (!page.__antiBanHasLeadNav) {
          page.__antiBanHasLeadNav = true;
          const targetCooldown = nextInterLeadCooldownMs();
          if (lastLeadNavAt > 0) {
            const elapsed = Date.now() - lastLeadNavAt;
            const remaining = targetCooldown - elapsed;
            if (remaining > 0) {
              console.log(
                `[anti-ban] Randomized inter-lead cooldown ${(remaining / 1000).toFixed(1)}s before ${String(url).slice(0, 64)}`
              );
              await sleep(remaining);
            }
          }
          lastLeadNavAt = Date.now();
        } else {
          // Intra-step transition (e.g. /in/ -> /custom-invite or /messaging/compose)
          await sleep(randInt(1400, 3800));
        }
      }

      const result = await origGoto(url, options);

      if (isProfileUrl(url)) {
        await simulateHumanProfileRead(page);
      }
      return result;
    };
  }

  if (typeof page.close === "function") {
    const origClose = page.close.bind(page);
    page.close = async function wrappedClose(...args) {
      if (page.__antiBanHasLeadNav) {
        lastLeadNavAt = Date.now();
      }
      return origClose(...args);
    };
  }

  return page;
}

function wrapBrowser(browser) {
  if (!browser || browser.__antiBanBrowserWrapped) return browser;
  browser.__antiBanBrowserWrapped = true;

  if (typeof browser.newContext === "function") {
    const origNewContext = browser.newContext.bind(browser);
    browser.newContext = async function wrappedNewContext(options) {
      const nextOpts = options ? { ...options } : {};
      if (!nextOpts.timezoneId || nextOpts.timezoneId === "America/New_York") {
        nextOpts.timezoneId = CFG.timezone;
      }
      if (!nextOpts.locale || nextOpts.locale === "en-US") {
        nextOpts.locale = CFG.locale;
      }

      const ctx = await origNewContext(nextOpts);
      if (ctx && typeof ctx.newPage === "function" && !ctx.__antiBanCtxWrapped) {
        ctx.__antiBanCtxWrapped = true;
        const origNewPage = ctx.newPage.bind(ctx);
        ctx.newPage = async function wrappedNewPage(...args) {
          const page = await origNewPage(...args);
          return wrapPage(page);
        };
      }
      return ctx;
    };
  }

  return browser;
}

function wrapPlaywrightExtra(mod) {
  if (!mod || !mod.chromium || mod.chromium.__antiBanExtraWrapped) return mod;
  mod.chromium.__antiBanExtraWrapped = true;

  const origLaunch = mod.chromium.launch.bind(mod.chromium);
  mod.chromium.launch = async function wrappedLaunch(options) {
    const browser = await origLaunch(options);
    return wrapBrowser(browser);
  };

  console.log(
    `[anti-ban] Linki Playwright humanization active (tz=${CFG.timezone}, locale=${CFG.locale}, cooldown=${Math.round(
      CFG.cooldownMinMs / 1000
    )}-${Math.round(CFG.cooldownMaxMs / 1000)}s, clickJitter=${CFG.clickJitterMinMs}-${CFG.clickJitterMaxMs}ms)`
  );
  return mod;
}

const origLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  const loaded = origLoad.apply(this, arguments);
  const reqStr = String(request || "");
  if (
    /(?:^|[\\/])playwright-extra(?:-[a-f0-9]+)?(?:[\\/]dist[\\/]index\.cjs\.js)?$/i.test(reqStr) &&
    loaded &&
    loaded.chromium
  ) {
    return wrapPlaywrightExtra(loaded);
  }
  return loaded;
};
