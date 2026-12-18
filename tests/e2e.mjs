#!/usr/bin/env node
/**
 * End-to-end checks for the Versalo landing page.
 *
 *   npm test                          -> serves this repo locally and tests it
 *   BASE_URL=https://... npm test     -> tests a deployed page
 *   SHOTS_DIR=/some/dir npm test      -> also saves full-page screenshots
 *
 * Requires Google Chrome or Microsoft Edge installed locally. Set CHROME_PATH
 * to point at a specific browser binary if auto-detection fails.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { createStaticServer } from "./serve.mjs";

const IS_LIVE = Boolean(process.env.BASE_URL);
const SHOTS_DIR = process.env.SHOTS_DIR || "";
const EXPECTED_H1 = "Sell in 30 languages by Friday";
const EXPECTED_EVENT = '{"event":"generate_lead","plan":"starter"}';
const EXPECTED_WAIT_MS = 3000;

let baseUrl = "";
let localServer = null;

if (IS_LIVE) {
  baseUrl = new URL(process.env.BASE_URL).toString();
} else {
  localServer = createStaticServer();
  await new Promise((resolve) => localServer.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${localServer.address().port}/`;
}

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"),
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ].filter(Boolean);

  return candidates.find((candidate) => fs.existsSync(candidate));
}

const results = [];
let failureCount = 0;

function check(name, condition, detail = "") {
  const ok = Boolean(condition);
  if (!ok) failureCount += 1;
  results.push({ ok, name, detail });
  const suffix = detail ? ` — ${detail}` : "";
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${suffix}`);
  return ok;
}

function section(title) {
  console.log(`\n== ${title} ==`);
}

function short(value, max = 160) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function normalizeUrl(value) {
  const url = new URL(value);
  url.hash = "";
  let text = url.toString();
  if (!text.endsWith("/") && !path.extname(url.pathname)) {
    text += "/";
  }
  return text;
}

function parseAttributes(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g;
  let match;
  while ((match = re.exec(tag))) {
    attrs[match[1].toLowerCase()] = match[2];
  }
  return attrs;
}

function extractMeta(html) {
  const meta = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const attrs = parseAttributes(tag);
    const key = attrs.name || attrs.property;
    if (key) {
      meta[key.toLowerCase()] = attrs.content || "";
    }
  }
  return meta;
}

function extractLink(html, rel) {
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    const attrs = parseAttributes(tag);
    if ((attrs.rel || "").toLowerCase() === rel) {
      return attrs.href || "";
    }
  }
  return "";
}

async function fetchResource(url) {
  try {
    const response = await fetch(url, { redirect: "follow" });
    const bytes = Buffer.from(await response.arrayBuffer());
    return {
      ok: response.ok,
      status: response.status,
      contentType: response.headers.get("content-type") || "",
      bytes: bytes.length
    };
  } catch (error) {
    return { ok: false, status: 0, contentType: "", bytes: 0, error: error.message };
  }
}

const browserPath = findBrowser();
if (!browserPath) {
  console.error("No local Chrome/Edge found. Set CHROME_PATH and re-run.");
  if (localServer) localServer.close();
  process.exit(2);
}

if (SHOTS_DIR) {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
}

console.log(`Versalo e2e checks — ${IS_LIVE ? "LIVE" : "local"} target: ${baseUrl}`);
console.log(`Browser: ${browserPath}`);

const browser = await chromium.launch({ executablePath: browserPath, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });

const pageIssues = [];
const requestLog = [];

function attachListeners(page, label) {
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      pageIssues.push(`${label}: console error: ${msg.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    pageIssues.push(`${label}: page error: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    pageIssues.push(`${label}: request failed: ${request.url()} (${request.failure()?.errorText || "unknown"})`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      pageIssues.push(`${label}: HTTP ${response.status()} for ${response.url()}`);
    }
    if (label === "structure") {
      requestLog.push({ url: response.url(), status: response.status(), type: response.request().resourceType() });
    }
  });
}

async function openPage(label, viewport) {
  const page = await context.newPage();
  if (viewport) {
    await page.setViewportSize(viewport);
  }
  attachListeners(page, label);
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.evaluate(() => {
    window.__testSentinel = "still-here";
  });
  return page;
}

async function readFormState(page) {
  return page.evaluate(() => {
    const byId = (id) => document.getElementById(id);
    const isShown = (el) => Boolean(el) && !el.hidden && getComputedStyle(el).display !== "none";
    const text = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
    const name = byId("name");
    const email = byId("email");
    const events = (window.dataLayer || []).filter((entry) => entry && entry.event === "generate_lead");
    return {
      nameError: isShown(byId("name-error")) ? text(byId("name-error")) : "",
      emailError: isShown(byId("email-error")) ? text(byId("email-error")) : "",
      nameInvalid: name.getAttribute("aria-invalid"),
      emailInvalid: email.getAttribute("aria-invalid"),
      nameDescribedBy: name.getAttribute("aria-describedby"),
      emailDescribedBy: email.getAttribute("aria-describedby"),
      nameErrorInField: byId("name-error")?.closest(".field") === name.closest(".field"),
      emailErrorInField: byId("email-error")?.closest(".field") === email.closest(".field"),
      successVisible: isShown(byId("signup-success")),
      successText: text(byId("signup-success")),
      formVisible: isShown(byId("signup-form")),
      submitDisabled: byId("signup-submit").disabled,
      submitLabel: text(document.querySelector("#signup-submit .btn__label")),
      submitBusy: document.getElementById("signup-form").getAttribute("aria-busy"),
      events,
      sentinel: window.__testSentinel,
      href: location.href,
      navigationEntries: performance.getEntriesByType("navigation").length,
      activeId: document.activeElement?.id || ""
    };
  });
}

async function submitForm(page) {
  await page.locator("#signup-submit").click();
}

try {
  /* ---------------------------------------------------------------------- */
  section("Content & structure");
  /* ---------------------------------------------------------------------- */
  const page = await openPage("structure");

  const initial = await readFormState(page);
  check("dataLayer is initialised on load as an empty array", await page.evaluate(() => Array.isArray(window.dataLayer) && window.dataLayer.length === 0), short(initial.events));

  const h1 = (await page.locator("h1").evaluate((el) => el.textContent.replace(/\s+/g, " ").trim()));
  check(`Headline is exactly "${EXPECTED_H1}"`, h1 === EXPECTED_H1, `got "${h1}"`);

  const structure = await page.evaluate(() => {
    const cards = [...document.querySelectorAll(".benefit-card")];
    const priceCards = [...document.querySelectorAll(".price-card")];
    const anchors = [...document.querySelectorAll('a[href^="#"]')];
    const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
    const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
    const brokenAnchors = anchors
      .map((a) => a.getAttribute("href"))
      .filter((href) => href === "#" || href.length < 2 || !document.querySelector(href));
    const inputs = [...document.querySelectorAll("#signup-form input")];
    return {
      benefitCount: cards.length,
      benefitTitles: cards.map((card) => card.querySelector("h3")?.textContent.trim() || ""),
      benefitCopyLengths: cards.map((card) => (card.querySelector(".benefit-card__copy")?.textContent.trim() || "").length),
      priceCardCount: priceCards.length,
      priceToken: document.querySelector(".price")?.textContent.replace(/\s+/g, "") || "",
      planName: document.querySelector("#plan-name")?.textContent.trim() || "",
      priceCardText: (priceCards[0]?.innerText || "").replace(/\s+/g, " ").trim(),
      pricingCtaTargets: [...document.querySelectorAll(".price-card a.btn")].map((a) => a.getAttribute("href")),
      pricingCtaText: [...document.querySelectorAll(".price-card a.btn")].map((a) => a.textContent.trim()),
      h2Count: document.querySelectorAll("h2").length,
      formCount: document.querySelectorAll("form").length,
      brokenAnchors,
      duplicateIds,
      imgCount: document.querySelectorAll("img").length,
      labelsOk: inputs.every((input) => {
        const label = document.querySelector(`label[for="${input.id}"]`);
        return Boolean(label) && label.control === input && input.required;
      }),
      autocomplete: inputs.map((input) => input.getAttribute("autocomplete")),
      novalidate: document.getElementById("signup-form").hasAttribute("novalidate"),
      lang: document.documentElement.lang,
      viewportMeta: document.querySelector('meta[name="viewport"]')?.content || ""
    };
  });

  check("Exactly three benefit blocks exist", structure.benefitCount === 3, `count=${structure.benefitCount}`);
  check("Each benefit block has a title and original copy", structure.benefitTitles.every(Boolean) && structure.benefitCopyLengths.every((length) => length > 120), short(structure.benefitTitles));
  check("Exactly one pricing card exists", structure.priceCardCount === 1, `count=${structure.priceCardCount}`);
  check('Plan name is "Starter"', structure.planName === "Starter", structure.planName);
  check("Price is $19/month", structure.priceToken === "$19/month", structure.priceToken);
  check("Pricing card copy mentions Starter and $19/month", /Starter/.test(structure.priceCardText) && /\$19\s*\/\s*month/.test(structure.priceCardText), short(structure.priceCardText, 80));
  check("Pricing CTA links to the signup form", structure.pricingCtaTargets.length === 1 && structure.pricingCtaTargets[0] === "#signup" && Boolean(structure.pricingCtaText[0]), `${structure.pricingCtaTargets[0]} "${structure.pricingCtaText[0]}"`);
  check("Exactly one form exists on the page", structure.formCount === 1, `count=${structure.formCount}`);
  check("All in-page anchor links resolve to real targets", structure.brokenAnchors.length === 0, short(structure.brokenAnchors));
  check("No duplicate element IDs", structure.duplicateIds.length === 0, short(structure.duplicateIds));
  check("Every form input has a bound label and required flag", structure.labelsOk);
  check("Inputs declare autocomplete (name, email)", structure.autocomplete.join(",") === "name,email", structure.autocomplete.join(","));
  check("Form uses novalidate so custom accessible errors are shown", structure.novalidate);
  check('Document language is "en"', structure.lang === "en", structure.lang);
  check("Responsive viewport meta is present", /width=device-width/.test(structure.viewportMeta), structure.viewportMeta);

  /* ---------------------------------------------------------------------- */
  section("SEO metadata (fetched source)");
  /* ---------------------------------------------------------------------- */
  const htmlResponse = await fetch(baseUrl);
  const html = await htmlResponse.text();
  const meta = extractMeta(html);
  const canonical = extractLink(html, "canonical");
  const icon = extractLink(html, "icon");
  const appleIcon = extractLink(html, "apple-touch-icon");
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";

  check("HTML document responds with HTTP 200", htmlResponse.ok, `status=${htmlResponse.status}`);
  check("Title tag is present", pageTitle.length >= 20 && pageTitle.length <= 65, `"${pageTitle}" (${pageTitle.length} chars)`);
  check("Meta description is present and well sized", meta.description && meta.description.length >= 70 && meta.description.length <= 170, `${meta.description?.length || 0} chars`);
  check("Canonical URL is present and absolute HTTPS", /^https:\/\//.test(canonical), canonical);
  if (IS_LIVE) {
    check("Canonical URL equals the deployed page URL", normalizeUrl(canonical) === normalizeUrl(baseUrl), `${canonical} vs ${baseUrl}`);
  }
  check("og:title is present", Boolean(meta["og:title"]), meta["og:title"]);
  check("og:description is present", Boolean(meta["og:description"]) && meta["og:description"].length >= 70, meta["og:description"]);
  check("og:type is website", meta["og:type"] === "website", meta["og:type"]);
  check("og:url matches the canonical URL", meta["og:url"] === canonical, meta["og:url"]);
  check("og:image is an absolute HTTPS URL", /^https:\/\//.test(meta["og:image"] || ""), meta["og:image"]);
  check("og:image dimensions are 1200x630", meta["og:image:width"] === "1200" && meta["og:image:height"] === "630", `${meta["og:image:width"]}x${meta["og:image:height"]}`);
  check("og:image:alt is present", Boolean(meta["og:image:alt"]));
  check("Twitter card uses summary_large_image", meta["twitter:card"] === "summary_large_image", meta["twitter:card"]);
  check("Twitter title/description/image are present", Boolean(meta["twitter:title"] && meta["twitter:description"] && meta["twitter:image"]));
  check("Twitter image matches og:image", meta["twitter:image"] === meta["og:image"]);

  // Locally the metadata still points at the production URL, so fetch the same
  // file from the local server (stripping the GitHub Pages project prefix).
  const prodPrefix = "/versalo-shopify-landing-page/";
  let ogImageUrl = meta["og:image"];
  if (!IS_LIVE) {
    const { pathname } = new URL(meta["og:image"]);
    const localPath = pathname.startsWith(prodPrefix) ? `/${pathname.slice(prodPrefix.length)}` : pathname;
    ogImageUrl = new URL(localPath, baseUrl).toString();
  }
  const ogImage = await fetchResource(ogImageUrl);
  check("OG image is publicly reachable (HTTP 200)", ogImage.ok, `status=${ogImage.status}, type=${ogImage.contentType}, bytes=${ogImage.bytes}, url=${ogImageUrl}`);
  check("OG image is a real image larger than 10 KB", /^image\/(jpeg|png|webp)/.test(ogImage.contentType) && ogImage.bytes > 10000, `${ogImage.contentType}, ${ogImage.bytes} bytes`);

  const faviconUrl = new URL(icon, baseUrl).toString();
  const favicon = await fetchResource(faviconUrl);
  check("Favicon resolves (HTTP 200, SVG)", favicon.ok && /svg/.test(favicon.contentType), `status=${favicon.status}, type=${favicon.contentType}`);

  if (appleIcon) {
    const apple = await fetchResource(new URL(appleIcon, baseUrl).toString());
    check("Apple touch icon resolves (HTTP 200, PNG)", apple.ok && /png/.test(apple.contentType), `status=${apple.status}, type=${apple.contentType}, bytes=${apple.bytes}`);
  }

  let jsonLd = null;
  const ldMatch = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  if (ldMatch) {
    try {
      jsonLd = JSON.parse(ldMatch[1]);
    } catch {
      jsonLd = null;
    }
  }
  check("JSON-LD structured data parses", Boolean(jsonLd), jsonLd ? jsonLd["@type"] : "missing or invalid");
  check("JSON-LD offer matches Starter at $19 USD", Boolean(jsonLd?.offers) && jsonLd.offers.name === "Starter" && String(jsonLd.offers.price) === "19.00" && jsonLd.offers.priceCurrency === "USD", JSON.stringify(jsonLd?.offers || {}));

  /* ---------------------------------------------------------------------- */
  section("Initial load: network, resources & console");
  /* ---------------------------------------------------------------------- */
  const resources = await page.evaluate(() => {
    const entries = performance.getEntriesByType("resource").map((entry) => ({
      name: entry.name.replace(location.origin, ""),
      initiator: entry.initiatorType,
      transfer: entry.transferSize,
      decoded: entry.decodedBodySize
    }));
    const nav = performance.getEntriesByType("navigation")[0];
    return {
      navigationTransfer: nav ? nav.transferSize : 0,
      navigationDecoded: nav ? nav.decodedBodySize : 0,
      resources: entries
    };
  });
  const thirdParty = [...new Set([...resources.resources.map((r) => r.name), ...requestLog.map((r) => r.url)].filter((url) => !url.startsWith("/") && !url.startsWith(baseUrl)))];
  check("Page loads with zero third-party requests", thirdParty.length === 0, short(thirdParty));
  check("No failed requests during initial load", pageIssues.filter((issue) => issue.startsWith("structure:")).length === 0, short(pageIssues.filter((issue) => issue.startsWith("structure:"))));
  const totalBytes = resources.navigationDecoded + resources.resources.reduce((sum, resource) => sum + (resource.decoded || 0), 0);
  console.log("INFO  Initial-load resources (decoded bytes):");
  console.log(`      HTML ${resources.navigationDecoded} bytes`);
  for (const resource of resources.resources) {
    console.log(`      ${resource.initiator.padEnd(10)} ${String(resource.decoded).padStart(7)} bytes  ${resource.name}`);
  }
  console.log(`      Total decoded: ${totalBytes} bytes`);

  if (SHOTS_DIR) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: path.join(SHOTS_DIR, "desktop-1440.png"), fullPage: true });
  }

  /* ---------------------------------------------------------------------- */
  section("Signup form validation");
  /* ---------------------------------------------------------------------- */

  // Case 1 — empty name and empty email
  {
    const p = await openPage("form-empty-both");
    await submitForm(p);
    await p.waitForTimeout(150);
    const s = await readFormState(p);

    check("Empty name + empty email — both field errors appear", s.nameError === "Please enter your name." && s.emailError === "Please enter your email.", `${s.nameError} | ${s.emailError}`);
    check("Empty name + empty email — each error sits beside its own field", s.nameErrorInField && s.emailErrorInField);
    check("Empty name + empty email — aria-invalid and aria-describedby are set", s.nameInvalid === "true" && s.emailInvalid === "true" && s.nameDescribedBy === "name-error" && s.emailDescribedBy === "email-error", `name aria-invalid=${s.nameInvalid}, email aria-invalid=${s.emailInvalid}`);
    check("Empty name + empty email — focus moves to the name field", s.activeId === "name", s.activeId);
    check("Empty name + empty email — no generate_lead event fires", s.events.length === 0, JSON.stringify(s.events));
    check("Empty name + empty email — no success message, form still visible", s.formVisible && !s.successVisible);
    check("Empty name + empty email — page did not reload", s.sentinel === "still-here" && s.navigationEntries === 1 && s.href === baseUrl, `href=${s.href}`);

    if (SHOTS_DIR) {
      await p.locator("#signup").screenshot({ path: path.join(SHOTS_DIR, "form-case1-errors.png") });
    }
    await p.close();
  }

  // Case 2 — valid name, empty email
  {
    const p = await openPage("form-empty-email");
    await p.fill("#name", "Ada Lovelace");
    await submitForm(p);
    await p.waitForTimeout(150);
    const s = await readFormState(p);

    check("Valid name + empty email — only the email error appears", s.nameError === "" && s.emailError === "Please enter your email.", `${s.nameError} | ${s.emailError}`);
    check("Valid name + empty email — name is not marked invalid, email is", s.nameInvalid === null && s.emailInvalid === "true", `name=${s.nameInvalid}, email=${s.emailInvalid}`);
    check("Valid name + empty email — focus moves to the email field", s.activeId === "email", s.activeId);
    check("Valid name + empty email — no generate_lead event fires", s.events.length === 0, JSON.stringify(s.events));
    check("Valid name + empty email — no success message", !s.successVisible && s.formVisible);
    await p.close();
  }

  // Case 3 — empty name, valid email
  {
    const p = await openPage("form-empty-name");
    await p.fill("#email", "ada@yourstore.com");
    await submitForm(p);
    await p.waitForTimeout(150);
    const s = await readFormState(p);

    check("Empty name + valid email — only the name error appears", s.nameError === "Please enter your name." && s.emailError === "", `${s.nameError} | ${s.emailError}`);
    check("Empty name + valid email — email is not marked invalid, name is", s.emailInvalid === null && s.nameInvalid === "true", `name=${s.nameInvalid}, email=${s.emailInvalid}`);
    check("Empty name + valid email — focus moves to the name field", s.activeId === "name", s.activeId);
    check("Empty name + valid email — no generate_lead event fires", s.events.length === 0, JSON.stringify(s.events));
    await p.close();
  }

  // Case 4 — invalid email formats, then live correction
  {
    const p = await openPage("form-invalid-email");
    await p.fill("#name", "Ada Lovelace");
    const invalidEmails = ["ada@store", "ada.store.com", "ada @store.com", "ada@store..com", "@store.com", "ada@store.c", "ada@@store.com"];
    let allRejected = true;
    let anyEventFired = false;
    let details = "";
    for (const value of invalidEmails) {
      await p.fill("#email", value);
      await submitForm(p);
      await p.waitForTimeout(90);
      const s = await readFormState(p);
      const rejected = s.emailError === "Enter a valid email, e.g. ada@store.com." && s.emailInvalid === "true" && s.nameError === "" && !s.successVisible;
      if (!rejected) {
        allRejected = false;
        details += `[${value}] -> ${s.emailError || "no error"}; `;
      }
      if (s.events.length > 0) anyEventFired = true;
    }
    check("Invalid email formats — all rejected with the email error beside the field", allRejected, details || invalidEmails.join(", "));
    check("Invalid email formats — no generate_lead event fires", !anyEventFired);

    await p.fill("#email", "ada@yourstore.com");
    await p.waitForTimeout(80);
    const corrected = await readFormState(p);
    check("Invalid email — error clears live once the address becomes valid", corrected.emailError === "" && corrected.emailInvalid === null, `${corrected.emailError} | ${corrected.emailInvalid}`);
    check("Invalid email — no generate_lead event fires while correcting", corrected.events.length === 0);
    await p.close();
  }

  // Whitespace-only name
  {
    const p = await openPage("form-whitespace-name");
    await p.fill("#name", "   ");
    await p.fill("#email", "ada@yourstore.com");
    await submitForm(p);
    await p.waitForTimeout(150);
    const s = await readFormState(p);
    check("Whitespace-only name is rejected as empty", s.nameError === "Please enter your name." && s.emailError === "" && s.events.length === 0, `${s.nameError} | events=${s.events.length}`);
    await p.close();
  }

  // Case 5 — valid name and valid email, including duplicate-submit protection
  {
    const p = await openPage("form-valid");
    await p.fill("#name", "Ada Lovelace");
    await p.fill("#email", "ada@yourstore.com");
    const before = await readFormState(p);
    await submitForm(p);
    await p.waitForTimeout(80);
    const processing = await readFormState(p);

    check("Valid submit — button is disabled while processing", processing.submitDisabled === true && processing.submitLabel === "Setting things up…" && processing.submitBusy === "true", `disabled=${processing.submitDisabled}, label="${processing.submitLabel}", aria-busy=${processing.submitBusy}`);
    check("Valid submit — success and tracking wait until processing finishes", !processing.successVisible && processing.events.length === 0);

    const prevented = await p.evaluate(() => {
      const form = document.getElementById("signup-form");
      let count = 0;
      for (let i = 0; i < 3; i += 1) {
        const event = new SubmitEvent("submit", { bubbles: true, cancelable: true });
        form.dispatchEvent(event);
        if (event.defaultPrevented) count += 1;
      }
      return count;
    });
    check("Duplicate submit events during processing are intercepted", prevented === 3, `prevented=${prevented}/3`);

    const success = p.locator("#signup-success");
    await success.waitFor({ state: "visible", timeout: EXPECTED_WAIT_MS });
    const done = await readFormState(p);

    check("Valid name + valid email — success message is shown", done.successVisible && !done.formVisible && done.successText.includes("Ada Lovelace") && done.successText.includes("ada@yourstore.com"), short(done.successText, 110));
    check("Valid name + valid email — success panel receives focus", done.activeId === "signup-success", done.activeId);
    check("Valid name + valid email — exactly one generate_lead event fires", done.events.length === 1, JSON.stringify(done.events));
    check("generate_lead payload is exactly {event: 'generate_lead', plan: 'starter'}", JSON.stringify(done.events[0]) === EXPECTED_EVENT, JSON.stringify(done.events[0]));
    check("Valid name + valid email — page did not reload", done.sentinel === "still-here" && done.href === before.href && done.navigationEntries === before.navigationEntries, `href=${done.href}`);
    check("Valid name + valid email — form controls keep valid state cleared", done.nameInvalid === null && done.emailInvalid === null);

    await p.waitForTimeout(500);
    const later = await readFormState(p);
    check("generate_lead does not fire again on its own after success", later.events.length === 1, `events=${later.events.length}`);

    if (SHOTS_DIR) {
      await p.locator("#signup").screenshot({ path: path.join(SHOTS_DIR, "form-case5-success.png") });
    }

    // Reset, then submit again with the keyboard (Enter) to prove one event per signup
    await p.locator("#signup-reset").click();
    const reset = await readFormState(p);
    const resetValues = await p.evaluate(() => ({ name: document.getElementById("name").value, email: document.getElementById("email").value }));
    check("Submit another response — form is restored empty and usable", reset.formVisible && !reset.successVisible && resetValues.name === "" && resetValues.email === "" && reset.nameError === "" && reset.emailError === "" && reset.activeId === "name", JSON.stringify(resetValues));
    check("Reset does not fire or remove tracking events", reset.events.length === 1 && JSON.stringify(reset.events[0]) === EXPECTED_EVENT);

    await p.fill("#name", "Grace Hopper");
    await p.fill("#email", "grace@store.co");
    await p.locator("#email").press("Enter");
    await success.waitFor({ state: "visible", timeout: EXPECTED_WAIT_MS });
    const second = await readFormState(p);
    check("Second valid signup (keyboard submit) adds exactly one more generate_lead", second.events.length === 2 && JSON.stringify(second.events[1]) === EXPECTED_EVENT && second.successText.includes("Grace Hopper") && second.successText.includes("grace@store.co"), JSON.stringify(second.events));
    check("Second valid signup did not reload the page", second.sentinel === "still-here" && second.navigationEntries === before.navigationEntries);

    // User-supplied text must be rendered as text, never as HTML
    await p.locator("#signup-reset").click();
    const payload = '<img src=x onerror="window.__xss=1">';
    await p.fill("#name", payload);
    await p.fill("#email", "xss@store.com");
    await submitForm(p);
    await success.waitFor({ state: "visible", timeout: EXPECTED_WAIT_MS });
    const xss = await p.evaluate(() => ({
      fired: Boolean(window.__xss),
      injectedImage: Boolean(document.querySelector("#success-name img")),
      shownText: document.getElementById("success-name").textContent
    }));
    check("User-supplied name is rendered as inert text", !xss.fired && !xss.injectedImage && xss.shownText === payload, short(xss, 140));
    await p.close();
  }

  /* ---------------------------------------------------------------------- */
  section("Responsive layout & overflow");
  /* ---------------------------------------------------------------------- */
  const responsivePage = await context.newPage();
  attachListeners(responsivePage, "responsive");

  const viewports = [
    { name: "mobile-390", width: 390, height: 844, shot: true },
    { name: "tablet-768", width: 768, height: 1024, shot: true },
    { name: "desktop-1440", width: 1440, height: 900, shot: true },
    { name: "mobile-360", width: 360, height: 780, shot: false },
    { name: "laptop-1024", width: 1024, height: 768, shot: false }
  ];

  for (const viewport of viewports) {
    const { name, width, height } = viewport;
    await responsivePage.setViewportSize({ width, height });
    await responsivePage.goto(baseUrl, { waitUntil: "networkidle" });
    await responsivePage.evaluate(() => document.fonts.ready);

    const metrics = await responsivePage.evaluate(() => {
      const winWidth = window.innerWidth;
      const root = document.documentElement;
      const offenders = [];

      for (const el of document.querySelectorAll("body *")) {
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.right > winWidth + 1 || rect.left < -1) {
          const cls = typeof el.className === "string" ? el.className : el.getAttribute("class") || "";
          offenders.push(`${el.tagName.toLowerCase()}.${cls.split(" ").join(".")} [${Math.round(rect.left)}, ${Math.round(rect.right)}]`);
        }
      }

      const sectionSelectors = [
        ["header", ".site-header"],
        ["hero", ".hero"],
        ["stats", ".stats__card"],
        ["benefits", "#benefits"],
        ["pricing", "#pricing"],
        ["price card", ".price-card"],
        ["signup form card", "#signup"],
        ["faq", "#faq"],
        ["footer", ".site-footer"]
      ];
      const sections = sectionSelectors.map(([label, selector]) => {
        const el = document.querySelector(selector);
        if (!el) return { label, visible: false, width: 0 };
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return {
          label,
          visible: style.display !== "none" && style.visibility !== "hidden" && rect.width > 40 && rect.height > 20,
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width)
        };
      });

      const benefitCards = [...document.querySelectorAll(".benefit-card")].map((el) => {
        const rect = el.getBoundingClientRect();
        return { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width) };
      });
      const priceRect = document.querySelector(".price-card").getBoundingClientRect();
      const signupRect = document.querySelector(".signup-card").getBoundingClientRect();
      const nav = document.querySelector(".nav");
      const headerCta = document.querySelector(".site-header .btn");
      const h1Style = getComputedStyle(document.querySelector("h1"));
      const smallTargets = [...document.querySelectorAll(".btn, button, input, summary, .brand")]
        .filter((el) => {
          const style = getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden") return false;
          if (el.closest(".nav") && getComputedStyle(el.closest(".nav")).display === "none") return false;
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && rect.height < 40;
        })
        .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} (${Math.round(el.getBoundingClientRect().height)}px)`);

      return {
        innerWidth: winWidth,
        docScrollWidth: root.scrollWidth,
        docClientWidth: root.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
        pageHeight: root.scrollHeight,
        offenders,
        sections,
        benefitCards,
        priceSignup: {
          priceLeft: Math.round(priceRect.left),
          priceTop: Math.round(priceRect.top),
          signupLeft: Math.round(signupRect.left),
          signupTop: Math.round(signupRect.top)
        },
        navVisible: getComputedStyle(nav).display !== "none",
        headerCtaVisible: Boolean(headerCta) && getComputedStyle(headerCta).display !== "none",
        h1FontSize: Math.round(parseFloat(h1Style.fontSize)),
        smallTargets
      };
    });

    check(`${width}px — no horizontal scrolling`, metrics.docScrollWidth <= metrics.docClientWidth && metrics.bodyScrollWidth <= metrics.docClientWidth, `scrollWidth=${metrics.docScrollWidth}, clientWidth=${metrics.docClientWidth}`);
    check(`${width}px — no visible element extends past the viewport`, metrics.offenders.length === 0, short(metrics.offenders, 300));
    check(`${width}px — header, hero, stats, benefits, pricing, form, FAQ and footer all render`, metrics.sections.every((s) => s.visible), short(metrics.sections.filter((s) => !s.visible)));
    check(`${width}px — primary controls have at least 40px touch height`, metrics.smallTargets.length === 0, short(metrics.smallTargets));
    check(`${width}px — header CTA is visible`, metrics.headerCtaVisible);

    if (width <= 760) {
      check(`${width}px — desktop nav collapses and brand + CTA remain`, !metrics.navVisible && metrics.headerCtaVisible);
    } else if (width >= 1000) {
      check(`${width}px — desktop navigation links are visible`, metrics.navVisible);
    }

    if (width >= 1000) {
      check(`${width}px — three benefit cards sit side by side`, metrics.benefitCards.length === 3 && metrics.benefitCards.every((card) => Math.abs(card.top - metrics.benefitCards[0].top) < 2), JSON.stringify(metrics.benefitCards.map((card) => card.top)));
      check(`${width}px — pricing and signup cards sit side by side`, Math.abs(metrics.priceSignup.priceTop - metrics.priceSignup.signupTop) < 4 && metrics.priceSignup.signupLeft > metrics.priceSignup.priceLeft, JSON.stringify(metrics.priceSignup));
    } else {
      check(`${width}px — benefit cards stack in a single column`, metrics.benefitCards.every((card, index) => index === 0 || card.top > metrics.benefitCards[index - 1].top), JSON.stringify(metrics.benefitCards.map((card) => card.top)));
      check(`${width}px — pricing and signup cards stack in a single column`, metrics.priceSignup.signupTop > metrics.priceSignup.priceTop + 100, JSON.stringify(metrics.priceSignup));
    }

    if (width === 390) {
      check("390px — headline font size is at least 40px", metrics.h1FontSize >= 40, `${metrics.h1FontSize}px`);
      check("390px — page renders all sections in a single pass without 5000px+ dead space", metrics.pageHeight < 7000, `${metrics.pageHeight}px tall`);
    }

    if (SHOTS_DIR && viewport.shot) {
      await responsivePage.screenshot({ path: path.join(SHOTS_DIR, `${name}-fold.png`), fullPage: false });
      await responsivePage.screenshot({ path: path.join(SHOTS_DIR, `${name}-full.png`), fullPage: true });
    }
  }
  await responsivePage.close();

  /* ---------------------------------------------------------------------- */
  section("Console, network & runtime hygiene");
  /* ---------------------------------------------------------------------- */
  check("No console errors, page errors, failed requests or HTTP errors anywhere", pageIssues.length === 0, short(pageIssues.slice(0, 6), 400));
} catch (error) {
  failureCount += 1;
  console.error("\nUNEXPECTED TEST ERROR:", error);
} finally {
  await browser.close();
  if (localServer) {
    localServer.close();
  }
}

console.log(`\n${failureCount === 0 ? "ALL CHECKS PASSED" : "CHECKS FAILED"} — ${results.filter((r) => r.ok).length} passed, ${failureCount} failed, ${results.length} total`);
process.exit(failureCount === 0 ? 0 : 1);
