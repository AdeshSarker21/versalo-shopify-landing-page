# Versalo — Shopify translation landing page

A premium, conversion-focused, single-page marketing site for **Versalo**, a fictional SaaS product that translates Shopify stores into 30 languages in one click.

Built for Part 1 of the AI Marketing Engineer (PHP / Laravel, Astro) technical assessment at Translation Services USA.

| | |
| --- | --- |
| **Live page** | https://adeshsarker21.github.io/versalo-shopify-landing-page/ |
| **Repository** | https://github.com/AdeshSarker21/versalo-shopify-landing-page |
| **Stack** | HTML5, modern CSS, vanilla JavaScript — no frameworks, no build step, no runtime dependencies |

> **Demo notice:** Versalo is a fictional product. The signup form is a front-end demonstration only: it validates in the browser, shows a success state, and pushes one `generate_lead` event to `window.dataLayer`. No account is created, no payment is taken, and nothing is sent to a server or stored anywhere.

---

## Highlights

- **Exact headline:** “Sell in 30 languages by Friday.”
- **Three benefit blocks:** reach worldwide customers, translate a store in one click, and manage 30 languages without busywork.
- **One pricing card:** Starter — **$19/month**, with a prominent CTA that jumps to the signup form.
- **Accessible signup form:** Name + Email with inline, per-field errors beside each label, `aria-invalid`, `aria-describedby`, `role="alert"` errors, focus management and a `role="status"` success panel.
- **Exact tracking:** one `window.dataLayer.push({event: "generate_lead", plan: "starter"})` call per valid signup, fired only after validation succeeds.
- **Zero third-party requests:** no trackers, no external fonts, no CDN, no cookies.
- **~110 KB decoded** for the whole initial page (HTML + CSS + JS + two self-hosted font files + favicon).
- **Responsive** at 360, 390, 768, 1024 and 1440 px with no horizontal scrolling.
- **SEO ready:** title, description, canonical, Open Graph, Twitter card, a 1200×630 OG image, and JSON-LD.

## Project structure

```text
.
├── index.html                  # The complete landing page (semantic HTML5 + inline SVG icon sprite)
├── assets/
│   ├── css/styles.css          # Design tokens, layout, components, responsive and motion rules
│   ├── js/main.js              # Form validation, submit state machine, dataLayer event
│   ├── fonts/
│   │   ├── plus-jakarta-sans-latin.woff2        # Variable font, 400–800 (SIL OFL 1.1)
│   │   └── instrument-serif-italic-latin.woff2  # Display italic accent (SIL OFL 1.1)
│   └── img/
│       ├── og-image.jpg        # 1200×630 Open Graph / Twitter image
│       ├── favicon.svg         # Scalable favicon
│       └── apple-touch-icon.png
├── tests/
│   ├── serve.mjs               # Tiny zero-dependency static server (used by `npm run serve` and tests)
│   └── e2e.mjs                 # Playwright-driven checks (form, tracking, responsive, SEO, network)
├── package.json                # Dev tooling only (playwright-core); the site itself has no dependencies
├── package-lock.json
├── .nojekyll                   # Tells GitHub Pages to serve files as-is
└── .gitignore
```

## Run locally

No build step is required. Any static file server works; two options:

```bash
# Option A — tiny Node server (no install needed)
node tests/serve.mjs
# -> http://127.0.0.1:8080/

# Option B — Python
python -m http.server 8080
```

Then open <http://127.0.0.1:8080/>.

## Tests

The automated suite drives a real local Chrome (or Edge) through the page using `playwright-core`. It runs **117 checks** locally, and **118** when `BASE_URL` is set (the extra check compares the canonical URL with the deployed URL):

- **Content & structure** — exact headline, exactly three benefit blocks, exactly one pricing card (Starter, `$19/month`), CTA target, labels, `novalidate`, autocomplete, no broken anchors or duplicate IDs.
- **Signup validation** — empty name + empty email, valid name + empty email, empty name + valid email, seven invalid email formats, whitespace-only name, and a valid submission.
- **Tracking** — `generate_lead` never fires for invalid input, fires once per valid signup with the exact payload `{"event":"generate_lead","plan":"starter"}`, survives duplicate submit events and repeated clicks, and fires again only after an explicit reset and a new valid signup.
- **No reload** — a window sentinel and navigation-entry count prove the page never reloads on submit.
- **Safety** — a `<img onerror>` payload in the name field is rendered as inert text.
- **Responsive** — 360, 390, 768, 1024 and 1440 px viewports; horizontal overflow, out-of-viewport elements, touch-target heights, column stacking, and visibility of every section.
- **SEO** — title, description, canonical, Open Graph, Twitter, OG image fetch (HTTP 200, real image > 10 KB), favicon, apple-touch-icon and JSON-LD.
- **Network hygiene** — zero third-party requests, zero console errors, zero failed requests or HTTP errors.

```bash
npm install            # installs playwright-core (devDependency only)
npm test               # runs the suite against a temporary local server

# Test the deployed site instead of local files (canonical URL is compared strictly):
BASE_URL=https://adeshsarker21.github.io/versalo-shopify-landing-page/ npm test

# Also save full-page screenshots:
SHOTS_DIR=./tests/screenshots npm test
```

> On Windows PowerShell, set environment variables first: `$env:BASE_URL="https://…"` then `npm test`.
> If Chrome is not auto-detected, set `CHROME_PATH` to the browser executable.

### Manual test cases

| # | Name | Email | Expected |
| --- | --- | --- | --- |
| 1 | *(empty)* | *(empty)* | “Please enter your name.” beside Name, “Please enter your email.” beside Email, focus on Name, no event |
| 2 | `Ada Lovelace` | *(empty)* | Only the email error, focus on Email, no event |
| 3 | *(empty)* | `ada@yourstore.com` | Only the name error, focus on Name, no event |
| 4 | `Ada Lovelace` | `ada@store` (or another invalid format) | “Enter a valid email, e.g. ada@store.com.” beside Email, no event; error clears as soon as the address is valid |
| 5 | `Ada Lovelace` | `ada@yourstore.com` | Button disables while processing (“Setting things up…”), then success panel replaces the form, exactly one `generate_lead` event with `plan: "starter"`, no reload |

## How the signup and tracking work

- `index.html` initialises the data layer in the `<head>`: `window.dataLayer = window.dataLayer || [];`
- `assets/js/main.js` runs a small state machine: `idle → submitting → success`. Only `idle` accepts a submit, so double clicks, Enter presses, and programmatic duplicate submits during processing are ignored.
- On submit, the form is validated with a deliberately simple, readable email pattern (local part, `@`, one or more domain labels, alphabetic TLD of 2–63 characters). Native browser validation popups are disabled with `novalidate` so the accessible inline errors are always used.
- Invalid submissions show per-field errors and focus the first invalid field. They never touch `dataLayer`.
- After a valid submission finishes its short simulated processing delay (700 ms), the success panel is revealed and focused, the form is hidden, and this exact line runs once:

  ```js
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({event: "generate_lead", plan: "starter"});
  ```

- “Submit another response” resets the form to `idle`, clears values and errors, and returns focus to Name. No event fires on reset.
- The success copy is explicit that this is a front-end demo: no account is created and no data leaves the browser.

## SEO metadata

| Tag | Value |
| --- | --- |
| Title | `Versalo — Sell in 30 Languages on Shopify by Friday` |
| Meta description | Versalo translates your Shopify store into 30 languages in one click — products, checkout, and SEO included. Simple Starter plan, $19/month. |
| Canonical | `https://adeshsarker21.github.io/versalo-shopify-landing-page/` |
| `og:title` | `Versalo — Sell in 30 languages by Friday` |
| `og:description` | Translate your entire Shopify store into 30 languages in one click. No code, no spreadsheets, no agency retainer. $19/month, cancel anytime. |
| `og:image` | `https://adeshsarker21.github.io/versalo-shopify-landing-page/assets/img/og-image.jpg` (1200×630, JPEG, 91 KB) |
| `og:url` / `og:type` | Same as canonical / `website` |
| Twitter | `summary_large_image` card with matching title, description and image |
| Structured data | `SoftwareApplication` JSON-LD with an `Offer` for Starter at `19.00 USD` |

If you deploy under a different URL, update the absolute URLs in `index.html` (canonical link, `og:url`, `og:image`, `og:image:secure_url`, `twitter:image`, JSON-LD `url`/`offers.url`) and rerun the tests with `BASE_URL` set.

## Performance notes

What keeps the page fast:

- **No frameworks or libraries on the page.** One 4.7 KB script, one 34 KB stylesheet (uncompressed; GitHub Pages compresses over the wire), one 23 KB HTML document.
- **No raster images are loaded by the page.** The hero product visual is HTML, CSS and inline SVG. The OG image is only referenced in metadata.
- **Self-hosted fonts:** Plus Jakarta Sans (variable, 27 KB) and Instrument Serif Italic (22 KB), both Latin-subset WOFF2, preloaded, `font-display: swap`, with metric-adjusted local fallbacks to limit layout shift.
- **LCP-friendly:** the hero copy and preview never animate opacity, and the LCP text renders immediately with the fallback font.
- **No third-party requests**, no GTM, no analytics, no cookies.
- **Motion is limited** to a pulsing status dot, a gently floating badge and hover transitions; all are disabled under `prefers-reduced-motion: reduce`.

### Verified performance (mobile)

**PageSpeed Insights** — real report, mobile form factor, run 18 Dec 2026 08:03 UTC (Lighthouse 13.8.0, simulated Slow 4G, Moto G Power emulation):

| Category | Score |
| --- | --- |
| Performance | **100** |
| Accessibility | 100 |
| Best practices | 100 |
| SEO | 100 |

- Report: <https://pagespeed.web.dev/analysis/https-adeshsarker21-github-io-versalo-shopify-landing-page/4l0hjbsuwgluw49f9ennsn?form_factor=mobile>
- Lab metrics from the report: FCP **0.9 s**, LCP **0.9 s**, TBT **0 ms**, CLS **0**, Speed Index **0.9 s**, total page weight **66 KiB** transferred.

An independent local run of Lighthouse 13.9.0 (mobile, same deployed URL, performance + accessibility + best-practices + SEO) also scored **100 / 100 / 100 / 100** (FCP 1.2 s, LCP 1.2 s, TBT 0 ms, CLS 0).

Notes:

- PSI's CrUX field section shows “No Data” because this is a newly deployed URL without enough real-user traffic; the scores above come from the Lighthouse run PSI performs for the report.
- Direct requests to the PSI API and web UI from the development network returned HTTP 429 (`Queries per day` quota for the anonymous API project), so the PSI web report was retrieved through the `r.jina.ai` reader, which triggered the analysis from a different network. The scores above are read from the Lighthouse JSON embedded in that PSI report; opening the report link in a normal browser shows the same run.

## Accessibility

- Semantic landmarks (`header`, `nav`, `main`, `section`, `footer`), one `h1`, logical heading levels and a skip link.
- Visible `:focus-visible` rings on every interactive element (lime on dark sections, brand blue on light sections).
- Form labels are programmatically bound; errors are placed beside the field label, linked with `aria-describedby`, marked with `aria-invalid="true"` and announced through `role="alert"`. The success panel uses `role="status"` and receives focus.
- Colour contrast: body copy, muted text, buttons, links and error red were chosen to meet WCAG AA on their backgrounds.
- Touch targets are at least 40 px tall; inputs use 16 px text to avoid iOS zoom on focus.
- Decorative SVGs, preview mock-up and icons are hidden from assistive technology; the German preview text is illustrative only.
- `prefers-reduced-motion` is respected.

## Deployment

The site is deployed with **GitHub Pages** straight from the `main` branch root — no build step, no secrets.

1. Push this repository to GitHub (public).
2. In **Settings → Pages**, choose **Deploy from a branch → `main` → `/ (root)`**.
3. Wait for the Pages build to finish; the page is served at `https://<user>.github.io/<repo>/`.
4. Verify with:

   ```bash
   BASE_URL=https://<user>.github.io/<repo>/ npm test
   curl -I https://<user>.github.io/<repo>/assets/img/og-image.jpg
   ```

5. Run the deployed URL through [PageSpeed Insights](https://pagespeed.web.dev/) (mobile) and, optionally, the [W3C validator](https://validator.w3.org/).

The `.nojekyll` file skips Jekyll processing so every static file is served as-is.

## Credits

- Fonts: [Plus Jakarta Sans](https://fonts.google.com/specimen/Plus+Jakarta+Sans) and [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif), both licensed under the [SIL Open Font License 1.1](https://openfontlicense.org/), self-hosted as Latin subsets.
- Icons, logo, storefront preview and OG image are original inline SVG, CSS and HTML created for this project.

## License

Released for assessment and portfolio use. Versalo is a fictional brand created for this project.
