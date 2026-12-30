# Charts

Three charts, all on **TanStack Charts** (`@tanstack/charts`), in `src/components/charts/`:

- `install-chart.tsx`: a skill's installs, on its page. The running total is a line, and
  what each day added is bars under it.
  A dot on the date line marks each day the skill's file changed.
- `compare-chart.tsx`: up to three skills, one line each, as installs or as growth.
- `spark.tsx`: the shape of three months, in Quick look.

Import them from `load.tsx` and nowhere else. It loads each one when it's drawn. A plain
import of any of them puts the library, about 70 KB, in the file every page loads.

`kit.ts` has what they share: colours, motion, ranges, date ticks. `charts.css` styles the
nodes the library draws and we can't put a class on.

They replaced a larger set in Dec 2026, with a hand-made hover overlay, a tooltip and a
brush. The traps below were found with those and still hold.

The library's docs come with it, in `node_modules/@tanstack/charts/docs/`, indexed by
`llms.txt`. **Read those rather than memory or a mirror.** They match the version we have,
and it moves quickly.

## How they work

- **No tooltip.** Pointing at a day changes the big numbers above the chart to that day's,
  and the caption to its date. So a chart needs a readout, and nothing ever covers it.
- **The library picks the day, for the pointer and the keyboard.** `Glide` draws the
  pointer's line and dots; `focusGuideX` draws the keyboard's. `focusRing` is off, or there
  would be two dots.
- **Yellow is the day that matters:** the newest, and the bar being pointed at. Lines are
  ink. Only the compare chart uses other colours, because telling lines apart is its job,
  and each column's heading wears its line's colour.

## Rules

- **The pointer's line is ours, not the library's** (`glide.tsx`). It moves straight from
  the pointer event, exactly under the pointer, with a dot riding each line. The library's
  cursor jumps from day to day, and even with no duration each change of day cancels the
  one before it: shaken side to side, it moved in 1 of 151 frames (Dec 2026). It is left
  for the keyboard, where a day at a time is right. The library still picks the day.
- **The number above a chart blends, it doesn't roll** (`readout.tsx`): TextMorph's default
  with half the blur, on nearly every frame of a sweep. Tried and dropped: a roll with fades (old digits pile up into a smudge), one
  roll at a time (it flickers and falls behind the date), `useDeferredValue` (a fast sweep
  never lets it finish, so the number freezes), and NumberFlow (156 ms a frame at a quarter
  of the CPU's speed). The date changes at once and morphs on the way back.

- **The plot is its own memoised component.** A new render from the parent passes the
  chart new props, and that cuts the cursor's movement short. So the number above changes
  in the parent, and `Plot` gets only things that stay the same: the rows, the anchor, and
  a stable callback.
- **`onFocusChange` also fires when nothing moved.** Compare with the last day before
  setting state, or it loops.
- **An axis that doesn't start at zero says so.** A total barely moves next to its own
  size, so the install chart's axis starts near the lowest day. It has labels, and no fill
  under the line, which would claim a zero. The compare chart does start at zero, since
  its lines' heights are compared.
- **Lines are monotone** (`CURVE`). A natural spline overshot by 21% and drew falls in
  counts that never fell.
- **Work out `gained` before cutting the range** (`toDays`), or the first day shown has
  nothing to be compared with and reads as none.
- **Bars leave out the first day of a range.** It is the day the range is counted from, so
  what it added isn't in the total above. A day that added nothing gets a flat line, so it
  can't be taken for a day we missed. Bars fill 80% of their day at every range (the
  library's own sizing): capped at 22px, a week looked unfinished.
- **The marks for file changes are ours, laid over the chart** (`ChangeMarks`), because each
  is a button that opens that change. They take their place from the same dates and
  `MARGIN` as the plot, in CSS, so nothing is measured. They aren't in the tab order: a
  skill can have dozens, and the list of changes has them all.
- **Old axis labels go before new ones come** (`TICK_LABELS`), and what sits on a line
  (the dot at its end) jumps to a new range with it.
- **An axis label must say where its tick is** (`axisCounts`). Being different from the
  others isn't enough: 1.4M and 1.6M once read 1M and 2M.
- **A series starts at its first recorded day.** Filling in the days before it claims we
  measured something.

## Traps

- **`scale: () => scaleLinear().domain(…)` loses its domain.** The arrow makes it a
  factory, which infers one. Pass the scale itself.
- **Marks read together at one x need different `z`.** Grouped focus keeps one point per
  group, and the default group is shared, so the bar would swallow the line.
- **Dates go on a UTC time scale** with ticks from `calendarTicks`. It counts from a fixed
  day, the newest, so a date that stays in view keeps its place when the range changes
  instead of fading out and in.
- **`thin` drops labels unevenly.** Ask for fewer ticks on narrow charts instead. The
  definition is a function of the chart's own width for that.
- **Don't mount a chart inside something that scales in.** It measures itself with
  `getBoundingClientRect` and is never told when the scale is gone, so everything stays
  the wrong size.
- **Pass `initialWidth`** near the real one. The first drawing is made at that width and
  stretched until it's measured.
- **`touch-action: pan-y`** on the host (`CHART_HOST_STYLE`), or the page scrolls when a
  finger moves along the chart.
- **Don't set `opacity` on the chart's text in CSS.** The library fades labels with that
  attribute, and CSS beats it: old labels stay solid under the new ones until they're
  removed. `fill-opacity` is the one that makes them too faint.
- **Grid lines come out at 11% of the border colour**, which is invisible. charts.css
  sets that back.
