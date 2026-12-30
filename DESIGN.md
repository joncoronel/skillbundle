---
name: Skillpeep
description: Take a peep at agent skills before you install them.
colors:
  housing: "oklch(0.951 0.002 85)"
  slab: "oklch(1 0 0)"
  well: "oklch(0.965 0.002 85)"
  control: "oklch(0.915 0.004 85)"
  ink: "oklch(0.225 0.004 85)"
  ink-label: "oklch(0.99 0 0)"
  ink-muted: "oklch(0.495 0.006 85)"
  yolk: "oklch(0.862 0.172 88)"
  warning: "oklch(0.96 0.04 62)"
  warning-ink: "oklch(0.51 0.13 52)"
  danger: "oklch(0.97 0.04 25)"
  danger-ink: "oklch(0.5 0.18 25)"
  compare-2: "oklch(0.63 0.17 45)"
  compare-3: "oklch(0.58 0.12 240)"
typography:
  hero:
    fontFamily: "Allo, Allo fallback, system-ui, sans-serif"
    fontSize: "clamp(2.5rem, 5.2vw, 3.875rem)"
    fontWeight: 700
    lineHeight: 1.03
  display:
    fontFamily: "Allo, Allo fallback, system-ui, sans-serif"
    fontSize: "clamp(2rem, 4vw, 3rem)"
    fontWeight: 700
    lineHeight: 1.06
  title:
    fontFamily: "Allo, Allo fallback, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: 1.25
  body:
    fontFamily: "Allo, Allo fallback, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: "Allo, Allo fallback, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Allo, Allo fallback, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.4
  code:
    fontFamily: "Google Sans Code, ui-monospace, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.625
rounded:
  control: "16px"
  inset: "20px"
  slab: "26px"
  full: "9999px"
spacing:
  slab-list: "8px"
  slab-card: "14px"
  slab-section: "24px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ink-label}"
    rounded: "{rounded.control}"
    height: "36px"
    padding: "0 14px"
  button-secondary:
    backgroundColor: "{colors.control}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
  slab-section:
    backgroundColor: "{colors.slab}"
    rounded: "{rounded.slab}"
    padding: "{spacing.slab-section}"
  add-button:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    size: "36px"
  add-button-added:
    backgroundColor: "{colors.yolk}"
    textColor: "{colors.ink}"
  audit-pill:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "4px 12px 4px 8px"
---

# Design System: Skillpeep

## Overview

**Creative North Star: "The Soft Machine"**

Skillpeep looks like a well-made household object: a light, warm-grey housing with white slabs set on it, large round corners, near-black controls and one yellow part. The yellow part is Peep, two eyes over an edge, and it is the logo.

One object is the site: the search box. It starts big in the middle of the home page with Peep sitting on it, and glides into the header when it is used. Everything after that opens in place. A row opens to a Quick look, a chart's big number becomes the day you point at, and a skill is one page to scroll.

The page is calm so that the few things that matter can be seen. It has no loud page colour, no colour per category and no stickers.

**Key Characteristics:**

- Warm-grey page, white slabs, no cards inside cards.
- Ink for controls and lines. Yellow only for what is alive.
- One family, Allo, with size and weight doing the work.
- Words and numbers change where they are.
- The search box travels between scenes. The Peep on it ducks behind it first.

## Colors

A nearly neutral grey (hue 85) with one yellow. `src/globals.css` holds the values, for light and dark. `src/lib/og/theme.ts` repeats the light ones in hex for the share images: change them together.

### Primary

- **Yolk** (`--yolk`): Peep, and what is alive. Ink on it is 11:1. It is the same in both themes.
- **Ink** (`--foreground`, `--primary`): text, icons, primary buttons, pressed toggles, chart lines.

### Neutral

- **Housing** (`--background`): the page and the header.
- **Slab** (`--card`, `--surface-3`): slabs, the search box, and controls that sit on a well.
- **Floating** (`--surface-5`): menus, panels, suggestions and bars over a slab. White in light, two steps lighter than the slab in dark.
- **Well** (`--muted`): a sunken area in a slab. An open row, a command, a diff, a bar's track, the row under the pointer.
- **Control** (`--secondary`): secondary buttons and the soft toggle track.
- **Muted Ink** (`--muted-foreground`): sources, captions, notes, axis labels. 5.3:1 on the housing.

### Tertiary

- **Warning** (`--warning`, `--warning-foreground`) and **Danger** (`--danger`, `--danger-foreground`): an auditor's warning or failure, a delisted skill, an install that may fail. A pale fill with dark text of the same hue, plus an icon or words.
- **Compare 2** and **Compare 3** (`--compare-line-2`, `--compare-line-3`): the second and third lines of the compare chart, and the marks on their columns. The first line is ink. Used nowhere else.

### Dark theme

The same roles, still warm, with slabs lighter than the page: housing `oklch(0.188 0.004 85)`, slab `oklch(0.238 0.004 85)`, well `oklch(0.275 0.004 85)`, control `oklch(0.32 0.004 85)`, ink `oklch(0.945 0.004 85)`, muted ink `oklch(0.72 0.006 85)`. Ink buttons turn pale with dark labels.

### Named Rules

**The Alive Rule.** Yellow marks only what is alive: Peep, the newest or pointed-at day, the current version, what you have added, this page among its copies, selected text. Search matches are underlined in ink instead: a page of them would drown the rest out.

**The Second Sign Rule.** Yellow is 1.5:1 on white, so it never carries a meaning alone. It comes with an ink outline, a tick, heavier text, or words.

**The Neutral Pass Rule.** A passed audit is ink on a well and says "No issues found". It is never green, because auditors passed thousands of malicious skills. A pass means nobody found anything, and no more.

## Typography

**Display and Body Font:** Allo (with Allo fallback, system-ui, sans-serif)
**Machine Font:** Google Sans Code (with ui-monospace, monospace)

Allo is round and plain, and one variable file covers weights 400 to 700. The mono is only for machine strings: commands, code and diffs. In a command, what never changes (`npx skills add`, `--skill`) is muted and the rest is ink at 500. Counts, dates and labels are Allo.

"Allo fallback" is Arial with measured overrides, made at build time by fontaine (`vite.config.mts`), so the layout holds while Allo loads. It is Arial and not a local Inter because `local()` only helps with a font people already have, and nearly every machine has Arial.

### Hierarchy

- **Hero** (700, clamp(2.5rem, 5.2vw, 3.875rem), 1.03): the home page's headline, `text-hero`.
- **Display** (700, clamp(2rem, 4vw, 3rem), 1.06): every other page's h1, `text-display`.
- **Figure** (700, 2.5rem, 1): the install chart's big number.
- **Readout** (700, 1.625rem): a compared skill's number. A version's date is 1.25rem.
- **Title** (600, 1.375rem, 1.25): section headings and the Popular, Trending and Hot switch, `text-title`.
- **Name** (600, 1.0625rem): a skill's name in a row, `--text-name`.
- **Body** (400, 1rem): page introductions.
- **Small** (400 to 600, 0.9375rem, 1.45): most of the interface, `text-sm`. This is larger than Tailwind's own.
- **Label** (600, 0.8125rem, 1.4): audit pills. At weight 400 it is fine print, `text-xs`.
- **Code** (400, 0.8125rem): commands and diffs.

Running text stops at 52 to 68 characters (`ch`). The SKILL.md stops at 74, set once as `--doc-measure` so every block shares a right edge. Its code blocks and tables use the full width.

### The skill page's scale

A skill's page is dense where the others are lists, so everything in it is a step smaller. `.dense` in `src/globals.css` changes the steps themselves, and the controls follow: Display clamp(1.75rem, 3vw, 2.25rem), Title 1.125rem, Name 0.9375rem, Small 0.875rem. The description and the SKILL.md are 0.9375rem, the file at a line height of 1.65. Headings inside the file stay under the section titles, at 1.0625rem and 1rem.

### Named Rules

**The No Tracking Rule.** Never set letter-spacing. Allo's optical size already tightens large text, and more on top made headings cramped. `--tracking-tight` is zero for this reason.

**The Counting Rule.** Numbers that line up or change use `tabular-nums`.

## Layout

- **Lists of links** follow their order. A ranking of any length is one to a line (a publisher's repos). A ranking that fits on a screen may take columns, read downwards (categories). A long A to Z is grouped by letter (publishers). Never a grid that has to be read in zigzags, or one that leaves a lone item in half a box.
- **Browse pages** sit in one column, 68rem wide (`PAGE_WIDTH`), with 16px gutters and 24px from `sm`.
- **The home search** is 48rem wide and centred, with the catalog slab under it.
- **The skill page** is 72rem wide: the text on the left, a 20rem install card on the right that stays in view from `lg`. On a phone the card comes after the description. The file comes first and is the only sheet. Security, installs and copies are set straight on the housing, lined up with the text on that sheet, 44px apart. Similar skills are a list, on a slab like any other.
- **The header** is 64px tall, 76px from `sm`, and 84rem wide. It sticks, in the page's own colour, and content fades out under it over 16px. Anchors use `scroll-mt-24` to clear it. It holds every main page, Add a skill too, so nobody has to find the footer for one.
- **Long lists** load twice by themselves as they're scrolled, then end in a "Show more" button, so the footer can be reached.
- **Slab padding** follows what is inside: 8px around a list of rows, 14px around the install card, 20px around a section and 24px from `sm`.
- **A slab's outside heading** is inset 8px, 12px from `sm`, to sit over the rows and not over the corner.

Breakpoints are Tailwind's: 640, 768, 1024. Controls are one step taller below `sm` and on touch screens. Text inputs are at least 16px, or iOS zooms in.

A bar that floats at the bottom carries `data-floating-bar`. The footer then makes room below itself while the bar is open, so its last links can be reached.

### Named Rules

**The Same Shape Rule.** A skeleton keeps the page's real layout, so nothing moves when the content arrives. It has no h1, because the real one is not there yet. Change a page's shape and change its skeleton with it.

**The Fixed Date Rule.** Server-rendered output has no relative dates and nothing else that reads the clock. The HTML is cached for everyone, so "3 days ago" would go wrong. Use `formatDate`.

## Elevation & Depth

Depth is mostly tone: housing, slab, well. Two soft shadows say how far something is off the page. Neither is used for emphasis.

### Shadow Vocabulary

- **Slab** (`--slab-shadow`, `0 0 0 1px oklch(0 0 0 / 0.025), 0 2px 3px oklch(0 0 0 / 0.035), 0 20px 40px -24px oklch(0 0 0 / 0.16)`): slabs, and the search box in the header.
- **Lift** (`--lift-shadow`, `0 0 0 1px oklch(0 0 0 / 0.03), 0 2px 4px oklch(0 0 0 / 0.05), 0 22px 44px -16px oklch(0 0 0 / 0.2)`): what floats. The big search box, its suggestions, menus, filter panels, and your list at the bottom.

In dark, both swap the outer hairline for a faint light one inside.

### Named Rules

**The No Nested Cards Rule.** A slab never holds another slab. Inside one, group with space, a hairline (`--border`) or a well. A control on a well turns white, so it can still be seen.

## Shapes

Large, soft corners at every size.

- **Slab** (26px, `rounded-slab`): slabs, the big search box, its suggestions, your list.
- **Inset** (20px, `rounded-2xl`): wells, commands, the filter panels and the header's search box.
- **Control** (16px, `rounded-lg`, from `--radius`): buttons, toggles and selects. At 36px tall they read as nearly round, so the filters and the sort beside them are 14px.
- **Inside something round:** the outer corner less the gap between them, so the two curves run side by side, and the same gap on every side. In a slab that is 18px at 8px in, or 16px at 10px in. In an inset it is 14px at 6px in: a command's copy button, a filter's choices. A 36px row any rounder than that turns into a pill.
- **Full**: tags and links to categories, the add button, bars and dots.

Icons are HugeIcons line icons with a heavy stroke (2 to 2.4) to match Allo, 16 to 18px. Lines that carry data are 3px. On its own (the logo, a tab, a message) Peep's bottom corners are rounded a little. Where it looks over an edge (the search box, a card, a bar) they are square, so no gap shows.

Cubby UI's toggle group is changed: `--toggle-group-inner-radius` is as round as the outside, where the registry has 3px. Keep it when the component is updated.

## Components

### Peep

Two ink eyes on a yellow dome (`src/components/peep.tsx`). `look` points the eyes, `happy` closes them, `isReading` moves them along lines of text. On the search box they follow the text as it is typed, and look at the Search button when it is about to be used. Unasked, Peep only blinks, in three drawings and never by squashing the eyes, which left them blurry. It comes up from behind the install card when the command is copied, and reads while a repo is being matched. It stands on a short ink bar on the not-found and error pages.

### Page titles

No breadcrumbs. They'd repeat the title, the logo and the line under the title. That line links to what's above instead: "by vercel-labs / skills" on a skill, "54 skills by heygen-com" on a repo (`UpLink` in `src/components/page.tsx`).

### Search box

- **Big:** 76px tall, 64px on a phone. Slab radius, lift shadow, 20px text, a 56px ink Search button inside whose corners follow the box's. No `/` hint: that is for the header's box.
- **Header:** 44px tall, inset radius, slab shadow.
- **States:** an ink outline 2px off while focused. The icon turns into a spinner, or GitHub's mark for a pasted repo link. The button then says Match. `/` focuses the box. Suggestions open below it, always ending in a quiet line for adding a skill that isn't there, and get shorter before they'd cover the headline.
- **Travel:** `changeScene` (`src/lib/scene.ts`) carries the box in a 520ms view transition. The Peep on it stays where it is and ducks behind the edge in 70ms, and comes up again once the box is back. The header holds still and the rest of the page fades. With reduced motion it just changes.

**The One Object Rule.** The search box is one object. A scene shows it in the middle or in the header, never both, and it is the only thing that crosses the page. The logo stays in the header on every page. The Peep on the big box is the character, not the logo, and never leaves the box.

### Page changes

**Steps** on one page (Add a skill) turn into each other with `changeStep`: the sheet moves and changes size in 420ms while what's on it fades, and the rest of the page holds still.

The name that was clicked travels to become the next page's title in 320ms, and goes back to its row on Back. Around it the old page fades in 100ms and the new one comes in over 250ms, 8px from below, or from above on Back. The header and the selection bar hold still. With reduced motion the page just changes. See `src/lib/page-transition.ts`.

### Buttons

- **Primary:** ink with a near-white label, 36px tall, 40px on a phone. The main copy button is 44px and full width.
- **Secondary:** the control grey. **Ghost:** no fill until hover, for icons and Clear. **Field:** a faint tint, for filters.
- **States:** hover shifts the fill. Press shrinks the fill to 98% and leaves the label still. Focus is a 2px `--ring` outline. Disabled is 60% opacity.
- **After pressing:** the word and icon change in place, such as "Copy install command" to "Copied".

### Search filters

- **The row:** Category, Publisher, Security, Installs, Official. Off is a tint with the filter's name. On is ink, says what was chosen ("Frontend +1") and has an × of its own. "Clear all" comes with the second one. Ink means a filter is on.
- **Panels** open below, lifted, with the inset corner. Each choice takes effect at once and says how many skills it would leave. Categories are all there, most matches first and read downwards, with the empty ones faded. Publishers start with the ones that match most. Security is the four verdicts with the icons the skills wear, and nothing to explain. Installs is a range slider whose steps grow (10, 20, 50, 100), under bars showing where the skills are: the count follows the drag, and letting go searches.
- **Order and scope** (sort, "Search descriptions too") are on the line with the number of results. They leave nothing out, so they aren't filters.
- **On a phone** one button opens a sheet with every choice laid out, and nothing in it to open. Its button says how many skills there are.

### Rows and Quick look

Rows sit in one slab (`SkillList`): name, source and a line of description, then category, signs, installs and an add button. The name is a link. The rest of the row opens Quick look in place, over 300ms, and the row becomes a well. One is open at a time. The add button's plus turns into a tick on yellow.

### Slabs, chips and marks

- **Slab:** `SLAB` (`src/components/skill-row.tsx`) is white, 26px corners and the slab shadow. It is the only card.
- **Category chips:** full round, ink at 5% on the housing and 9% on hover.
- **Audit pills:** an icon and the auditor's name or the verdict. They turn white on a well.
- **The file's sheet:** its bar stays under the header while the file is on screen, in one row on a phone too. A switch at its left goes between the file and its changes, and says how many there are. Changes are a list, newest first and already open: the date, the version, and how much changed in words ("40 lines added, 63 removed", "Version number only"). A row opens in place to a well holding the diff. A control this close to the content has to explain itself: a draggable timeline here looked good and nobody could tell what it was.
- **Audits:** a sentence with the overall verdict, then each auditor, the worst first: its icon, its name, what it said and the date, which links to its report. Nothing opens, because nearly all of them say only a few words. A failure or a warning has its colour, a pass is muted.
- **Long text** (`src/components/long-text.tsx`): a description or a finding over 400 characters shows four lines, with "Read more" at the end of the last.
- **The lens:** beside a skill page, the page's sections are listed as a faded miniature, each with a small picture drawn from its own data: the install curve and the auditors' verdicts. A white lens holds the sections that are on screen, and what is under it is in full colour. It rests on whole rows only, one or several, never part of one. To move on, its front edge goes first (240ms) and its back edge follows, so it stretches and lets go. It can be dragged to move the page. A picture draws itself once when the lens takes it in. Not shown below `lg`.

### Your list

- **Your list:** a bar at the bottom: a lifted slab from `sm`, a full-width drawer on a phone. The count is ink on yellow and grows a little when something is added. It opens upwards to the skills, and clearing can be undone.

### Charts

[docs/charts.md](docs/charts.md) has the full rules. Lines are ink, 3px and never overshoot. The newest day is a yellow dot with an ink ring. A small ink dot under the bars marks a day the skill's file changed, and opens that change. What each day added is soft ink bars that turn yellow under the pointer. Grid lines are dotted hairlines. An axis that does not start at zero has labels and no fill under its line.

**The In Place Rule.** Numbers and labels change where they are, with TextMorph. Pointing at a day counts the number above the chart, so nothing covers it. The line follows the pointer with no animation. A tooltip only names a small icon.

## Do's and Don'ts

### Do:

- **Do** use `FLOATING` (`src/lib/floating.ts`) for anything that opens or floats over a slab. On the slab's own colour it can't be told apart in dark.
- **Do** use `SLAB` for a new surface, and a well (`--muted`) for a group inside it.
- **Do** say what a verdict means in words: "No issues found", "Warning", "Failed", "Not audited".
- **Do** give every movement a reduced-motion version. The change still happens, without the travel.
- **Do** open and move things with `cubic-bezier(.32, .72, 0, 1)`, let Peep and small dots overshoot a little with `cubic-bezier(.34, 1.4, .5, 1)`, and use `--ease-out-cubic` for the rest.

### Don't:

- **Don't** use yellow for a button at rest, a link, a heading or decoration.
- **Don't** show a passed audit in green.
- **Don't** set letter-spacing, or use the mono for anything but commands, code and diffs.
- **Don't** give categories colours. The compare chart's two extra colours are for telling lines apart.
- **Don't** print a relative date or the current year from the clock in server-rendered output.
- **Don't** fade a list row's hover fill. It changes at once, or the highlight trails the pointer down the list.
- **Don't** name a second search box with `data-scene` while another is on screen, or send Peep across the page.
