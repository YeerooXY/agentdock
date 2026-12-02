# Deterministic interface rules

Script checks for interface problems that an LLM judge would otherwise have to notice. They run without model calls. Each finding names the rule, the element or file location and a threshold. Findings are warnings until a project turns them into gates (planned step 3).

## Rendered checks (`electron/ui-rules.cjs`, every browser profile)

Run before the review disables animations, so motion is measured as shipped.

| Rule | Detects | Threshold |
| --- | --- | --- |
| `nested-boxes` | Visible bordered, outlined or ringed boxes stacked inside each other | 3 or more levels |
| `unanimated-controls` | Buttons, links, tabs and inputs with no transition or animation | any |
| `unanimated-overlays` | Dialogs, popovers and menus that appear with no transition or animation | any |
| `looping-animation` | Running animations with infinite iterations after load | any |
| `reduced-motion-running` | Moving or looping animations still running after reduced motion is emulated | any |
| `selectable-controls` | Text inside buttons, labels, tabs, menus, navigation and toolbars that the user can highlight | any |
| `touching-text` | Neighbouring text elements with no gap, such as "Choose songsOne song" | gap under 1.5 px on the same line |
| `sibling-layout` | Elements sharing a class and parent whose content stacks differently | any difference |
| `control-alignment` | Buttons, links and fields side by side on one line whose centres differ, or neighbouring buttons with different heights | over 2 px |
| `control-spacing` | Neighbouring controls closer than 6 px, side by side or stacked directly above each other | under 6 px |
| `control-overload` | More than 12 controls on the first screen outside fixed navigation; move secondary choices into a menu or filter sheet | over 12 |
| `chrome-share` | Viewport height taken by fixed or sticky bars, or outside the main scroll area | over 35% |
| `covered-content` | After scrolling to the end, the last content is still under a fixed bar | any |
| `input-style-outliers` | Text fields whose border, radius, background or font size differ from the most common field style | any |
| `mixed-tooltips` | Native `title` tooltips used alongside custom tooltips | both present |

## Craft hints (`electron/ui-craft-rules.cjs`, every browser profile)

Style recommendations, reported as hints in a separate `craft` category.

| Rule | Detects | Threshold |
| --- | --- | --- |
| `nested-radius` | A rounded element in the corner of a rounded container whose radius is not the outer radius minus the inset | off by more than 3 px or 30% |
| `opaque-borders` | Neutral borders drawn in a solid colour instead of a translucent one such as `rgb(0 0 0 / 0.12)` | any |
| `icon-stroke-weight` | Icon stroke width that does not match the stem width of the text beside it | under 0.6x or over 1.7x |
| `carousel-edge-fade` | Horizontal scrollers with three or more items and no `mask-image` edge fade | any |
| `dark-depth` | On a dark page, a raised surface with a shadow that is not lighter than what it sits on | any |
| `white-image-background` | On a tinted light page, an image with white corners and no `mix-blend-mode: multiply` | any |

Blurring an icon while it swaps out cannot be checked from a single snapshot.

## Content and page-fit checks (`electron/ui-content-rules.cjs`, every browser profile)

Visible wording that generated pages tend to ship, and page-level fit. The in-app review lists these under `content`.

| Rule | Detects | Threshold |
| --- | --- | --- |
| `placeholder-text` | Lorem ipsum, TODO, NaN, undefined, `[object Object]`, template braces or "demo version" in visible text | any |
| `stock-phrases` | Generic marketing phrases: "unlock the", "elevate your", "seamless", "not just X, it's Y", "whether you're", "trusted by 10,000+", "no credit card required", "made with ❤" and similar | any |
| `emoji-in-chrome` | Emoji in headings, buttons, links or labels | any |
| `exclamation-overuse` | Text blocks with exclamation marks | more than 2 |
| `heading-punctuation` | Headings ending with a full stop or exclamation mark | any |
| `separator-glyphs` | Middle dots, bullets or em dashes separating short labels and metadata | any, in text up to 80 characters |
| `instruction-copy` | Text explaining an obvious control: "click the", "tap here", "choose … below", "scroll down" | any |
| `folded-content` | Two or more closed expanders (`details`) each hiding a short answer of up to 200 characters | 2 or more |
| `clock-format` | 12-hour times (7:30 PM) on a page whose language is not en-US | any |
| `dead-links` | Links with `href="#"`, an empty href or `javascript:` | any |
| `horizontal-overflow` | The page is wider than the viewport | over 1 px |
| `fixed-viewport` | A viewport meta tag without `width=device-width`, or one that blocks zoom | any |
| `covered-start` | Content at the top of the page under a fixed bar before scrolling | any |
| `small-targets` | Controls smaller than 44 x 44 px on touch, 24 x 24 px otherwise; inline links in running text are exempt | under the size |

## Accessibility (axe-core, command line and showcase)

`inspectAccessibility` runs axe-core with the WCAG 2 A and AA tags and maps results to stable ids: `low-contrast`, `image-alt`, `page-lang`, `control-name`, and `accessibility-other` for the rest. The in-app review keeps its own axe pass with WCAG 2.1 and 2.2 tags and lists every axe rule by name.

## Shipped-code checks (`electron/ui-code-rules.cjs`)

Starts from each HTML page and reads only the local scripts and styles it loads, plus inline blocks.

| Rule | Detects | Threshold |
| --- | --- | --- |
| `hardcoded-secret` | A password, API key, client secret or token literal, or a known key format (`sk_live_`, `AKIA`, `ghp_`, `xoxb-`, `AIza`, JWT) | any; references, empty values and interface wording are exempt |
| `debug-leftovers` | `console.log`, `debugger`, and TODO or FIXME comments in scripts and markup | any |
| `native-dialogs` | `alert`, `confirm` or `prompt` calls | any |
| `external-resources` | Scripts, styles or fonts loaded from another host | any |

## Interaction checks (desktop Chromium)

| Rule | Detects | Threshold |
| --- | --- | --- |
| `focus-lost` | Tab moves focus to the page body | any, within 40 Tab presses |
| `no-focus-indicator` | A keyboard-focused control looks the same as when it is not focused | any |
| `mouse-focus-ring` | A focus ring appears after pressing a button with the mouse | any of the first 12 visible buttons |

The mouse check presses and moves away before releasing, so no click fires.

## Source checks (`electron/ui-source-rules.cjs`)

| Rule | Detects | Threshold |
| --- | --- | --- |
| `focus-without-visible` | A `:focus` rule that draws an outline or shadow without `:focus-visible` | any |
| `small-font` | Font sizes below 12 px (0.75 rem/em) | under 12 px |
| `reduced-motion-missing` | A stylesheet with transitions or animations and no `prefers-reduced-motion` block | any |
| `reduced-motion-uncovered` | An animation or transform transition whose selector has no matching reduced-motion override (same pseudo-element and modifiers, equal specificity or `!important`) | any |
| `looping-animation` | An `infinite` animation outside a reduced-motion block | any |
| `window-min-size` | An Electron `BrowserWindow` or MAUI `Window` created without a minimum width and height | any |

| `viewport-height` | `100vh` without a `100dvh` fallback in the same rule | any |
| `hsl-palette` | Colour tokens (`--name: hsl(...)`) defined in HSL instead of OKLCH | any |
| `gradient-interpolation` | Gradients between two or more colours without `in oklch` or `in oklab` | any; black, white and transparent fades are exempt |

## Good and bad comparison

`tests/fixtures/ui-rules-site.cjs` builds one shop page in two versions. The good version follows every rule; the bad version breaks each once. `node scripts/ui-rules-showcase.cjs` writes both, runs all checks on desktop, phone and dark mode, and saves `.local/verification/ui-rules/REPORT.md` with full-page screenshots. `tests/ui-rules-showcase.test.cjs` requires every rule to fire on the bad page and none on the good page, so a new rule needs a matching case in both versions.

Run against a project: `node scripts/ui-rules.cjs <project-root> [url]`. Source and shipped-code checks always run; with a URL, every rendered, craft, content, accessibility and motion check runs on a desktop and a phone profile, and the keyboard probe runs on desktop.

## Planned

- Step 2b: dialog open, Escape and return-focus scenarios declared per project, and a stable way to load native-app screens (a served fixture) so rendered checks can run without hand-built HTML.
- Step 3: run on file change at idle priority, alongside documentation upkeep, and fail tasks on gated rules. Per-project allowlist entries need a written reason.
- Step 4: screenshot comparison against the last approved capture.
