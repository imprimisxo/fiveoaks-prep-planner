---
name: fiveoaks-prep-list
description: >
  Build dated, printable Five Oaks Duck Lodge prep lists from a dinner booking. Given the
  service date(s), guest count, salad or soup, entree meal (#1-#5) and dessert, it back-schedules every
  component task (thaw, cut, dry brine, sous vide, sauces, desserts) from Chef's day and hour
  offsets onto one check-off sheet per prep day, with each night's clock-time tasks on a
  separate Service Timeline. Tasks from different nights of a stay that land on the same day
  share that day's sheet. Output is two Five Oaks branded .docx files (the prep list and the
  Service Timeline) plus print PDFs. Use whenever the user asks for a Five Oaks prep list, prep schedule, prep
  sheets, prep calendar, or "what do we need to prep" for a lodge dinner, hunting party, or
  group stay, including short asks that give a date, a guest count, and a meal number or
  dessert, or "we have a group Fri-Sun, build the prep sheets". Also use when Chef just
  gives a host name and a dinner date: that brings up the salad or soup, dinner, and
  dessert selection menus. Also use to add or change a Five Oaks salad, soup,
  meal, dessert, component, service time, or prep timing. For turning a recipe
  into an SOP use fiveoaks-sop. For PBCC, PVCC, or ChefMac station checklists use their own
  prep-list skills.
---

# Five Oaks Prep List

Turns a booking into the dated prep sheets the Five Oaks kitchen works from: one page per
day, each with a check box beside every task, from the first thaw through plate-up.

The value here is the **back-scheduling**. Chef's menu says "-8 days, put ribeye roast in
reefer to thaw". For a Friday dinner that has to show up on the Thursday eight days before,
next to whatever else is due that Thursday for other nights of the stay. The generator does
that arithmetic. Your job is to get the booking right, run it, check it, and tell Chef
anything that needs his attention.

**Sibling skill:** `fiveoaks-sop` turns a recipe into a production SOP. Several tasks here
say "per SOP"; those SOPs live in `/Users/cheflance/Five_Oaks/SOP/`.

## Files

| Path | What it is |
|---|---|
| `data/menu.json` | The source of truth: service times, meals, desserts, and each component's tasks in Chef's own wording |
| `scripts/build_prep_list.js` | Command line generator: reads the request, writes the prep list and Service Timeline .docx files, prints the full schedule as text |
| `scripts/prep_core.js` | The scheduling and document code itself, shared by the generator and the web app |
| `scripts/render_docx.sh` | Renders a .docx through Microsoft Word to PDF and page PNGs |
| `scripts/stage_webapp.sh` | Gathers the web app and the files it loads into one folder for publishing |
| `scripts/publish_site.sh` | Stages the web app into `docs/` and pushes it to the no-login website (GitHub Pages) |
| `webapp/index.html` | The Prep Planner web app (see "Web app" below) |
| `docs/` | The website's served copies, rebuilt by `publish_site.sh`; never edited by hand |
| `webapp/firestore.rules` | The website database's access rules, pasted into the Firebase console |
| `references/selection_menu.md` | The appetizer, salad or soup, dinner, and dessert selection menu shown when Chef gives a host and date |
| `assets/FiveOaksLogo.png` | Green FIVE OAKS mallard wordmark, 700 x 204 |

## Step 1: Get the booking

For each dinner you need five things, plus the appetizers when Chef names them. The
dinner runs in three courses: a salad or soup at 7:00 PM, the entree at 7:30 PM, and
dessert at 8:00 PM. Appetizers come first, at 6:00 PM: one Duck and one Non-duck
appetizer per dinner, or none of either (Chef, 2026-10-25). The keys are in `menu.json`
under `appetizers`; the web app and the chat selection menu show them as buttons.

| Field | Notes |
|---|---|
| Date | Resolve "next Friday" or "the 6th" against today's date and say the date you used |
| Guests | Prints in every band so the cook knows how many steaks, slices, skillets |
| Salad or soup | 1-4, see below, or `none` |
| Meal | 1-5, see below |
| Dessert | `skillet-cookie`, `cheesecake`, `bread-pudding`, `brownie`, `lemon-icebox-pie`, `fudgy-cocoa-brownie`, or `none` |

| Salad or soup | Key | Earliest prep |
|---|---|---|
| 1. Five Oaks Ranch Salad | `ranch-salad` | -2 days, ranch dressing |
| 2. House Bacon Salad | `bacon-salad` | -6 hours |
| 3. Caesar Salad | `caesar-salad` | -4 hours |
| 4. Duck Gumbo | `duck-gumbo` | -7 days, gumbo made |

The request's `salad` field takes the key, the number (`2` or `"#2"`), or the name.

| Meal | Plate |
|---|---|
| 1 | Bone-in Cowboy Ribeye, Sauteed Wild Mushrooms, Cajun Rice, Sauteed Green Beans |
| 2 | Bone-in Filet with Demi-glace, Au Gratin Rice, Grilled Broccolini |
| 3 | Prime Rib with Au Jus, Mashed Potatoes, Sauteed Green Beans |
| 4 | Dry Aged Duroc Pork Ribeye with Money Sauce, Au Gratin Rice, Lemon Grilled Asparagus |
| 5 | Salmon with Creamy Dill Sauce, Au Gratin Rice, Lemon Grilled Asparagus |

If the user names the dish instead of the number ("the prime rib night"), map it and say so.

**When Chef gives a host and a dinner date but not the courses, show the selection
menu.** It has three single-selection menus in course order: salad or soup, dinner, then
dessert. A guest count field is added when that's missing. The template and its fill-in
rules are in `references/selection_menu.md`. Chef asked for this menu, so use it rather
than asking in prose. For several bookings at once, put them all in one form.

Don't guess a guest count, because it prints on every band. Missing course choices
matter too: dessert prep starts up to ten days out, and the gumbo seven.

## Step 2: Write the request

Write a small JSON file in the scratchpad, one entry in `services` per dinner, filled in
from the booking. In this shape, angle brackets mark values to fill in:

```
{
  "services": [
    { "date": "YYYY-MM-DD", "host": "<party name>", "guests": <count>,
      "salad": "<salad or soup key, number, or none>", "meal": <1-5>,
      "dessert": "<dessert key or none>" }
  ]
}
```

Optional fields:

- `appetizer_duck` and `appetizer_nonduck` on a service: one key from `menu.json`
  `appetizers` each (its short or full name works too), or `none`. The dish must belong to
  that category, or the run stops. Leave them out when the dinner has no appetizers.
- `label` names the group. It goes in the filename and footer. Leave it out when each
  night is a different party.
- `host` on a service is that night's party name, as the reservation gives it. It prints
  on the Tonight line and on every band for that dinner. Always include it when the
  reservation names a host: on back-to-back nights it's how the cooks tell the bands apart.
- `today` (`YYYY-MM-DD`) backdates the run. Leave it out and the generator uses today's
  date.
- `times` on a service overrides that night's course times, for example
  `{ "dinner": "20:00", "dessert": "20:30" }`. Use it when Chef says a night runs late. Don't
  edit `menu.json` for a one-off change.
- `extras` on a service adds whole components to that night, for example
  `["Blue Bell Ice Cream"]`. Names must match `menu.json` exactly.
- `batch` (request level) lists components to make once for every dinner that uses them,
  for example `["Classic Cheesecake", "Homemade Hot Fudge"]`. The component's first
  `batch_steps` tasks in `menu.json` (the make-ahead run) happen once, on the earliest
  dinner's dates. The task text names the batch size and the dinners it covers:
  "(double batch for <host> <m/d> + <host> <m/d>)". Each dinner keeps its own later tasks
  (thaw, reheat, plate). Only components with `batch_steps` can be batched; today that's
  the cheesecake and the hot fudge.
- `done` on a service: the tasks already ticked off, as the web app saves them (task key
  -> the day it was ticked, `YYYY-MM-DD`), or a plain list of task keys (read as ticked
  before today). Ticked rows come off the sheets and the .docx (Chef, 2026-11-14), and
  `sheets[].counts` keeps the totals (`total`, `done`, and the open counts per section);
  a day with every task ticked builds no document. `id` on a service is the web app's
  dinner id, carried back on each row's `tasks` so a tick saves to the right dinner. A
  chat request leaves both out. See "Check-offs" under Web app.
- `show_done: true` at the top level keeps ticked rows on the sheets, marked done (the
  web app's "Show checked tasks"). Ticked rows then print with a check instead of an
  empty box. Default false.

  Chef's standing preference (2026-10-22) is to combine and double these "to the earliest
  date". So when a run has the cheesecake or the hot fudge on more than one night,
  include them in `batch` by default and say so in the delivery message.

## Step 3: Run the generator

`docx` is not installed globally. Install it into a scratch dir once per session. Keep
the version pinned at 9.8.1, the same one the web app loads, so both build the same file:

```bash
cd <scratchpad>/node && npm init -y && npm install docx@9.8.1 --no-audit --no-fund
```

`require('docx')` resolves from the script's own folder, not your cwd, so pass `NODE_PATH`:

```bash
NODE_PATH=<scratchpad>/node/node_modules node ~/.claude/skills/fiveoaks-prep-list/scripts/build_prep_list.js <scratchpad>/request.json
```

It writes `/Users/cheflance/Five_Oaks/Prep Lists/FiveOaks_Prep_List_<first date>[_to_<last date>][_<Label>].docx`
and, beside it, `FiveOaks_Service_Timeline_<same dates and label>.docx`. Add `--out <path>` to
write somewhere else while testing; the timeline then takes that name plus
`_Service_Timeline`. Each `WROTE` line gives that file's sheet and checkbox counts.

**Read the printed schedule before going further.** It lists every sheet and every task.
Check it against what the user asked: the right nights, meals, and desserts, and guest
counts in the right places. Look hardest at any `PAST DUE` and `WARNING` lines.

Each batch has a shelf life from its SOP, set as `batch_max_days` in `menu.json`. When a
later dinner falls past it, the run handles it in one of two ways:

- **`frozen share`:** the component defines `batch_freeze` (the hot fudge does). The
  generator adds two tasks under that dinner's band: freeze its share on the make day,
  and pull it to the reefer to thaw the day before the dinner. That's the SOP's own route,
  and Chef approved it on 2026-10-22. Mention it in the delivery message, but it's not a
  problem.
- **`WARNING`:** the component has no freeze route. The sheets are still written as
  asked. Lead the delivery message with the warning, and offer Chef the choice of making
  that dinner's share separately or adding a `batch_freeze` route if the SOP allows one.

## How the schedule is built

These are the rules the generator applies. Know them so you can explain a sheet to Chef.

- **Day offsets** (`-4 days, ...`) are advance prep. The task lands on that calendar day with
  no clock time, in the **Advance Prep** table, under a band naming the dinner it's for.
- **Hour and minute offsets** (`-3 hours`, `-4 ½ hours`, `-1/2 hours`, `-15 minutes`) go on
  the **Service Timeline**, counted back from that component's course time. `0 hours` and
  `0 days` both mean the course time itself.
- **The Service Timeline is its own document** (Chef, 2026-11-20: "Remove the service
  timeline from the daily prep list. create a separate document for that."). The prep list
  carries Every Day, Past Due and Advance Prep; the timeline is a second .docx with one sheet
  per day that has timed tasks: the logo, "Service Timeline: <date>", the same Tonight and
  course-times lines and sign-off, then the Time / Item / Task table, its Task header
  naming tonight's dinner date, "Task (for Tue 12/29)" (below). On the page each day
  has a View and a Download button for each. The Advance Prep note still names the time the
  timeline starts. Each document picks its own print density, so a service day's prep list
  no longer shrinks to fit its timeline. `build()` returns `doc` (prep list) and
  `timelineDoc`, `stem` and `timelineStem`, and per sheet `timelineFit` (density, estimate,
  maySpill; null on a day with no timed rows).
- **Course times** come from `service_times` in `menu.json`: appetizers 6:00 PM, salad or
  soup 7:00 PM, dinner (entrees) 7:30 PM, dessert 8:00 PM. Each component keys off its own
  `course`. The course-times line under "Tonight" lists only the courses that have prep
  that night, so Appetizers shows only on nights with an appetizer picked. The picked
  appetizers lead the menu label ("Arancini + Spinach Dip + Duck Gumbo + ..."), so the
  Tonight line and the bands can wrap; the one-page height estimate counts those wraps.
- **One sheet per day, every day.** Since 2026-11-14 every day from today through the last
  dinner gets a sheet, because each opens with the daily tasks (below); a day with no other
  prep carries just those. Each sheet starts on a new page with the logo, so one day can be
  pulled off the packet and posted.
- **Every task ends with its dinner's date** (Chef, 2026-11-15), as "(for Tue 11/24)",
  on screen and in the Word files, in Past Due, Advance Prep and the Service Timeline. Daily
  tasks get none. A batch row already ends with its dinners ("double batch for Smith 11/24 +
  Jones 11/25") and gets nothing more. The date goes on after the check-off key is taken,
  so a menu.json task never needs a date in it and earlier ticks still hold. The shorter
  form, not "(for Tue 11/24 dinner)", keeps more days to one printed page.
- **On the Service Timeline, tonight's date shows once** (Chef, 2026-12-07, picking
  Option 1 of the page-fit options). A timeline row for that night's dinner carries no
  "(for Tue 12/29)"; the Task column header reads "Task (for Tue 12/29)" instead, in the
  Word file and on screen (`sheet.timelineTaskHead`). A timeline row for any other night's
  dinner (an offset past midnight) keeps its own date, and so does every Past Due and
  Advance Prep row. The same date on all 40 rows of a full service night was what put
  timelines over one page: a 12/07 sweep of all 140,000 single-dinner menus had 1,377
  timelines that might spill before this, none after.
- **Daily tasks open every sheet.** `daily_tasks` in `menu.json` (Chef, 2026-11-14: "Feed
  sourdough starter", the first task each day; the Sourdough Starter SOP feeds the mother
  every 24 hours) print under **Every Day**, ahead of Past Due. A daily task is never past
  due: a missed day doesn't carry over. Report lines read `daily <item>: <task>`.
- **Overlapping nights share a sheet.** On the Friday of a Fri-Sun stay, Friday's prep list
  carries the advance prep due that day for Saturday and Sunday, each under its own band,
  and Friday's Service Timeline carries that night's timed tasks. Two parties on one night
  share one timeline.
- **Identical timeline lines merge.** "Plate and serve" at 7:30 PM for four components
  prints once, naming all four, so there's one box to check rather than four.
- **Past-due work moves to today.** If a booking comes in late, any task dated before
  today goes to the top of today's sheet under **Past Due: Do First**, with its original
  date. A cheesecake ordered for four days out can't be baked seven days out. When the
  run has past-due lines, lead the delivery message with them. Chef may need to change
  the menu, not just rush the prep. A task ticked off in the web app before today is done,
  so it never moves to today.

## Step 4: Validate

Run a structural check first. It works anywhere:

```bash
python3 - "<file>.docx" <<'EOF'
import zipfile,xml.dom.minidom as m,re,sys
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
[m.parseString(z.read(n)) for n in z.namelist() if n.endswith(('.xml','.rels'))]
doc=z.read('word/document.xml').decode()
fx=z.read([n for n in z.namelist() if n.startswith('word/footer')][0]).decode()
print('headers:', [n for n in z.namelist() if n.startswith('word/header')], '| logos:', doc.count('<a:blip'))
print('page breaks:', doc.count('<w:pageBreakBefore/>'), '| boxes:', doc.count('>o</w:t>'))
print('footer tab:', bool(re.search(r'<w:r>(?:<w:rPr>.*?</w:rPr>)?<w:tab/></w:r>', fx)), '| NUMPAGES:', fx.count('NUMPAGES'))
print('tan-as-text:', len(re.findall(r'<w:color w:val="C49E76"', doc)), '| dashes:', len(re.findall('[–—]', doc+fx)))
EOF
```

Expected results:

- `headers: []`
- `logos` equals that file's sheet count on its `WROTE` line, and `page breaks` is one fewer.
- `boxes` equals that file's checkbox count.

Run it on both files, the prep list and the Service Timeline.
- `footer tab: True` and `NUMPAGES: 1`.
- `tan-as-text: 0` and `dashes: 0`.

Then render through Word, the handler of record, and read the page images:

```bash
~/.claude/skills/fiveoaks-prep-list/scripts/render_docx.sh "/Users/cheflance/Five_Oaks/Prep Lists/<file>.docx"
```

On the PNGs, confirm these things:

- Each sheet starts on its own page with the logo once at the top.
- The tables span the full column, and every task row has a green box.
- A Service Timeline sheet fits on one page, or the report marked it `MAY SPILL`.
- The prep list has no Service Timeline section.
- There is no blank trailing page.

**Every day on one page.** Chef chose this on 2026-10-23, even if heavy days get smaller
text. Each sheet estimates its own height, wrapping long tasks the way Word does, and
uses the largest density that fits:

- 10pt (`normal`) is the default.
- 9pt (`compact`) and 8pt (`tight`) are used only on the days that need them.
- 7.5pt (`smallest`) only when 8pt won't fit (Chef, 2026-12-07, with the timeline date
  shown once, above). In the 12/07 sweep, 262 of 140,000 single-dinner timelines used it;
  no single-dinner prep list needs it.

The printed schedule shows the choice on each day's line, for example
`[compact, est 685 of 706 pt]`, then the Service Timeline's own on a service day, for example
`timeline [tight, est 609 of 706 pt]`.

The estimate was calibrated against Word renders on 2026-10-23. A five-night run with a
salad or soup, entree, and dessert every night put its two fullest days at 9pt, and they
measured within about 5pt of the estimate. A sheet must fit with an 8pt margin to spare
(`FIT_MARGIN`).

The wrap measures each word with IBM Plex Sans Condensed's own glyph widths (`PLEX_REGULAR`,
`PLEX_BOLD` in `prep_core.js`) since 2026-12-07. Before, it used one average width (0.40 em)
for every letter, and Title Case item names run wider: a timeline estimated at 696.8 of
697.6 pt wrapped "Chocolate Chip Skillet Cookie, Homemade Hot Fudge" twice in Word and put
its last row on a second page. With the glyph widths, the heaviest single-dinner timeline
at each size rendered through Word on one page, and the estimate ran a little high every
time (safe side):

| Size | Estimate | Word | Room left on the page |
|---|---|---|---|
| 10pt, 24 rows | 697.5 pt | 690.0 pt | 15.6 pt |
| 9pt, 31 rows | 697.4 pt | 686.5 pt | 19.1 pt |
| 8pt, 41 rows | 696.8 pt | 685.0 pt | 20.6 pt |
| 7.5pt, 42 rows | 682.3 pt | 670.2 pt | 35.4 pt |

- **`MAY SPILL` on a day:** it doesn't fit even at 7.5pt. In the 12/07 sweep of all 140,000
  single-dinner menus (today 12/01, dinner Tue 12/29), no prep list or timeline may spill.
  Two parties on one night can still spill the timeline. Mention it in the delivery
  message. The header row repeats on the second page, so it's usable.
- **A render that spills on a day the estimate cleared:** the estimator is off. Check the
  wrapped cells against Word first (a character missing from `PLEX_EXTRA` is counted wide),
  then raise `FIT_MARGIN` rather than shrinking the 10pt default.

Things not to undo, each one bought back page space:

- Don't bring back the full menu description line under "Tonight".
- Don't move the sign-off back onto its own line. It sits right-aligned on the
  course-times line, at the true right margin (`W`, not `TabStopPosition.MAX`).
- Don't add "PM" back to each course time. The line reads "Salad or Soup 7:00 | Dinner
  7:30 | Dessert 8:00 PM", which keeps four courses and the sign-off on one line at 10pt.

> **Word can stall.** On a cold start the first AppleScript call can take over two
> minutes and fail with `AppleEvent timed out (-1712)`, so retry once. If it keeps
> timing out while Word answers simple queries, Word is usually waiting on a "Grant File
> Access" dialog for the file's folder. Ask Chef to grant it rather than retrying in a
> loop. Render from inside `/Users/cheflance/Five_Oaks/`, not from `/tmp`, so the grant
> sticks.

## Step 5: Deliver

1. Copy `_render/render.pdf` next to each .docx with the same stem
   (`FiveOaks_Prep_List_..._.pdf`, `FiveOaks_Service_Timeline_..._.pdf`). The PDF is what
   prints the same from a phone or iPad, with the brand fonts baked in. Then delete the
   `_render` folder.
2. Open both .docx files in Word for Chef.
3. Reply briefly:
   - Any past-due lines first, with what they mean for the menu.
   - The sheet dates, each with its task count.
   - Any assumption you made, such as a resolved date or a meal you mapped from a dish name.
   - Anything on the sheets that looks off to you, such as two tasks that clash at the
     same time. Ask Chef about it rather than editing the menu yourself.

## Web app

Chef asked for this on 2026-10-23: a page he can open from any device to enter bookings
and build the prep list himself. The same page, `webapp/index.html`, runs in two places:

| Where | Login | Dinners are saved in |
|---|---|---|
| **Website**, https://imprimisxo.github.io/fiveoaks-prep-planner/ | None, just a kitchen code once per device | Firebase Firestore, shared by every device that uses the same kitchen code |
| **Claude artifact**, https://claude.ai/artifact/VjxfPZT27CMgeCd3JU81ez | claude.ai | The artifact's database |

The website is Chef's main way in. He asked for it the same day because the Claude login
was slow. The artifact still works.

- **Flow:** the Five Oaks logo at the top, then an **Add Guest/Date** button. It opens a
  form for Host (the host sponsor), Dinner Date, and Number of Guests, with an **Add Dinner
  Service** button. That button saves the dinner and opens it in Edit Dinner for the
  menu: Appetizers (a Duck group and a Non-duck group, one pick or "No ... appetizer" in
  each), Salad or Soup, Main Course (the entree), and Dessert. Each choice card shows how
  far ahead its prep starts and flags it when the dinner is too close. Dinners saved
  before 2026-10-25 have no appetizer picks, so their menus ask for those once before the
  prep list builds.
- **Edit Dinner** (Chef, 2026-11-20, asked for a way to "edit (delete, change, and
  modify)" a booked dinner and picked "One Edit Dinner screen"). Each upcoming dinner's
  ticket has one outlined **Edit Dinner** button, in place of the old Edit details,
  Change menu and Remove. It opens one panel above the list: Host, Dinner Date and Number
  of Guests fields, the menu picks, then **Delete Dinner** and **Done**. Each field saves
  when it's changed (blur, Enter or a date pick), with the same checks as the new-dinner
  form (host required, today or later, a whole number of guests 1 or more); a bad value
  shows its error, keeps the saved value, and stops Done from closing the panel. Menu
  picks save on tap. The fields are drawn once when the panel opens and the rest is
  redrawn only when it changes, so typing isn't wiped by another device's change and a
  tap on a dish right after typing still lands. Delete Dinner asks "Delete <host>,
  <date>? Its menu and check-offs go with it." with **Keep** and **Delete**. A past
  dinner shows only **Delete**, with the same question; the Past dinners section stays
  open across redraws. Moving the date leaves check-offs with the date they were saved
  for (the key carries the task date), and the panel says so: "The N prep tasks checked
  off for <old date> stay with that date ... Moving the dinner back to <old date> brings
  them back." It counts with `build()` (`counts.done` less daily rows, plus
  `tickedEarlier`) for the old and new dates, so a move back reports the check-offs
  that return.
- **Prep List** (Chef's change, 2026-10-23): a calendar field picks the prep day
  (today by default, no past days) and chips list every day that has prep. Pressing
  **Prep List** shows that day's task counts and a row of buttons per document.
  **View Prep List** shows the day's sheet on screen, laid out like the printed one.
  **Download Prep List** saves the .docx for that one day, `FiveOaks_Prep_List_<date>.docx`.
  On a day with timed tasks a second row has **View Service Timeline** and **Download
  Service Timeline** (`FiveOaks_Service_Timeline_<date>.docx`); one sheet is open at a
  time, and ticks work the same on both. Nothing downloads on its own. The schedule always covers every ticked upcoming dinner, so a day's sheet
  carries advance prep for later nights too. `build()` takes `only: "<date>"` for the
  one-day document, and without `docx` it returns the schedule alone (`doc` is null),
  which is what the on-screen sheet uses.
- **Check-offs** (Chef asked 2026-11-14: done tasks kept showing as late). Every box on
  the on-screen sheet is a checkbox; tapping the box or anywhere on the row ticks it, and
  tapping again unticks it. A tick saves on the dinner as `done.<task key>` = the day it
  was ticked. The key (`taskKey` in `prep_core.js`, FNV-1a of component, task text before
  any batch note, scheduled date and clock time) stays the same across loads, so a tick
  sticks; moving a dinner to another date gives its tasks new keys. A ticked task comes
  off that day's sheet and its download (Chef asked the same day: "Once the task is
  checked as completed, remove it from the prep list for that meal"). Each tick brings up
  a "Checked off: <task>" bar with **Undo** for 10 seconds. **Show checked tasks (N)**
  brings the ticked rows back on screen, struck through, so one can be unticked later;
  the download always leaves them off. A day with everything ticked says "Everything for
  this day is checked off." and has nothing to download. A past-due task ticked before
  today drops off Past Due for good. A
  merged timeline row covering two parties saves to both dinners and is checked only when
  both are. A batch row (cheesecake, hot fudge) saves to every dinner in the batch and
  reads as done when any has it, so the tick survives the batch changing hands. A daily
  task (the starter feeding) saves to the nearest dinner still ahead that day and reads as
  done when any dinner still ahead has it, so no dinner collects a key for every day
  before it (Firestore allows 400 per dinner). The day
  summary counts only unticked past-due tasks and adds "N of M checked off"; a day chip
  gets a check when everything on it is ticked; a dinner's ticket shows a late note only
  for its unticked past-due tasks.
  Website: each tick writes the dotted path `done.<key>` (unticks delete it), so two
  devices ticking one dinner don't overwrite each other. Artifact: its store merges
  nested objects, so an untick saves `null`. Firestore refuses `done` until the
  2026-11-14 `firestore.rules` are pasted into the console.
- **Same output as the generator.** The page runs the same `prep_core.js` and
  `menu.json`, with the same `batch` default (cheesecake and hot fudge), and loads docx
  9.8.1 from jsDelivr. On 2026-10-23 a three-dinner run gave the same schedule text and
  the same 33,857-byte .docx in the browser and from `build_prep_list.js`. The page
  always uses the brand fonts, and it can't make the PDF, since that needs Word on
  Chef's Mac.
- **Website storage.** Outside Claude the page fetches `firebase-config.json` from beside
  it and loads the Firebase compat SDK 10.12.2 from gstatic. On a device's first visit
  it asks for the kitchen code (at least 12 characters; trimmed, lowercased, spaces
  collapsed) and keeps it in that browser. Dinners live at
  `kitchens/<SHA-256 of "fiveoaks-prep-planner:" + code>/services/<id>`, so the code itself
  never leaves the device. `webapp/firestore.rules` allows only that 64-character path
  and the dinner fields, and nothing can list `kitchens`, so the code is what keeps the
  list private. The Firebase project is `fiveoaks-prep` on Chef's Google account (free
  Spark plan, Firestore in nam5, Gemini and Analytics off), set up 2026-10-23. Paste the
  rules into its console (Firestore, Rules tab) after any change. Don't name a path
  wildcard `{service}`: `service` is a reserved word there, and the rules won't compile.
  **Change kitchen code** in the footer forgets the code on that device.
  Firestore keeps an offline copy, so the list opens and edits queue when the Wi-Fi drops.
- **Website files.** This skill's own repo, the public `imprimisxo/fiveoaks-prep-planner`,
  serves the site from `docs/` (Chef merged the old `fiveoaks-prep-list` repo into it on
  2026-10-26 and archived it). `docs/` holds staged copies: `index.html`, `prep_core.js`,
  `menu.json`, the logo, `firebase-config.json` and `.nojekyll`. Never edit `docs/` by
  hand; `publish_site.sh` rebuilds it from the sources. `webapp/index.html` starts at
  `<title>` because the artifact publish wraps it in a doctype and phone-size (viewport)
  tag, so `publish_site.sh` puts the same four lines in front of the website's copy
  (Chef, 2026-11-21). Without them a phone lays the page out 980 px wide and shrinks it.
  Don't add them to `webapp/index.html` itself. `webapp/firebase-config.json` is
  the Firebase web config. It is public by design: it only tells browsers where the
  database is.
- **Dinner fields**, the same in both stores, one document per dinner: `host`, `date`
  (YYYY-MM-DD), `guests`, `appetizer_duck` and `appetizer_nonduck` (key or `none`),
  `salad` (key or `none`), `meal` (`"1"` to `"5"`), `dessert` (key or `none`), `created`,
  and `done` (the check-offs, a map of task key to the day ticked; up to 400 keys).
  A course that is still `null` (or missing) hasn't been picked. `firestore.rules` allows
  the two appetizer fields since 2026-10-25 and `done` since 2026-11-14; paste the rules
  into the Firebase console before the website takes them, or Firestore refuses them. When Chef
  wants the PDF of artifact dinners, read them with ArtifactData `list` on the artifact
  URL. Website dinners are out of Claude's reach unless Chef shares his kitchen code, so
  ask him for the dinners instead. Then run them through Steps 2 to 5.
- **Republish after any change** to `menu.json`, `prep_core.js`, or `webapp/index.html`,
  or the pages keep the old menu.
  - Website: run `scripts/publish_site.sh "<commit message>"`. It stages the files into
    `docs/`, commits them together with the sources they came from, and pushes the
    skill's repo. Other uncommitted work stays out of that commit. GitHub Pages updates
    in about a minute.
  - Artifact: stage the files into the scratchpad with `scripts/stage_webapp.sh
    <scratchpad>/prep-app`, then publish the staged `index.html` with `prep_core.js`,
    `menu.json` and `FiveOaksLogo.png` as `files`. Pass the artifact URL as `url` (read
    the artifact first if this conversation hasn't), and leave `capabilities` out so the
    stored `db` and `downloads` carry over.
- **Keep `prep_core.js` and the page ASCII outside comments.** Write `½` as the escape
  backslash-u00BD in code. A server that doesn't declare UTF-8 makes the browser misread
  it, and every "-3 ½ hours" task then fails to parse.

## Changing the menu

All menu edits go in `data/menu.json`. The script needs no changes.

- **Task syntax:** `"<offset>, <task>"`, for example `"-4 ½ hours, Weigh potatoes and add 1%
  salt by weight"`. Offsets take `days`, `hours`, or `minutes`, with whole numbers, `½`,
  `¼`, `¾`, or `1/2`. Keep Chef's wording. The generator only capitalizes the first letter.
- **New component:** add it under `components` with a `course` (`appetizers`, `salad`,
  `dinner`, or `dessert`) and its `tasks`, then list it in a salad or soup, meal, or
  dessert.
- **Daily tasks:** `daily_tasks` is a list of `{ "item": ..., "task": ... }`, printed in
  that order at the top of every day's sheet. Changing a task's wording gives it new
  check-off keys, so earlier ticks on it no longer show.
- **New salad, soup, meal, or dessert:** add an entry to `salads_soups`, `meals`, or
  `desserts` with `name`, a `short` name for headers, and its `components` in plating
  order. Meal keys are numbers. Salad, soup, and dessert keys are lowercase with hyphens.
  Then add its card to `references/selection_menu.md` with the same key.
- **Appetizers:** the `appetizers` map (Chef, 2026-10-25) holds 56 dishes, each with a
  `category` (`duck` or `non-duck`), `name`, `short`, and `components`. Each component has
  `"course": "appetizers"`, which keys off 6:00 PM, and its tasks come from the dish's html
  SOP in `/Users/cheflance/Five_Oaks/SOP`. To add an appetizer, add its component and an
  entry with `"category": "duck"` or `"non-duck"`; the web app lists it in that group on
  its own. Keep each `short` unique: the request can name a dish by it.
- **Salads & Soups:** a menu section (`salads_soups`) like desserts, one choice per
  dinner, picked with the request's `salad` field. It's part of the dinner, not an
  appetizer. Each entry carries Chef's `number` (1-4) besides its key. Their components
  take `"course": "salad"`, which keys off 7:00 PM, ahead of the 7:30 PM entrees. A
  component listed both as the salad and in `extras` isn't doubled.
- **Shared components:** Au Gratin Rice, Sauteed Green Beans, Lemon Grilled Asparagus, Blue
  Bell Ice Cream, Homemade Hot Fudge, and Homemade Sweetened Whipped Cream each appear in several meals or
  desserts. Edit the one component entry and every meal using it picks up the change.

After any edit, run the generator once on a sample booking to confirm it still parses.
Then republish the web app (see "Web app") so its menus match.

## Chef's corrections to the original list

`menu.json` started as a copy of Chef's list (`/Users/cheflance/Five_Oaks/Prep List.docx`).
On 2026-10-22 Chef settled the gaps below. These corrections now live only in `menu.json`,
which is the source of truth. Never re-import from the .docx, or they will be lost.

- Course times: salad or soup 7:00 PM, entrees 7:30 PM, dessert 8:00 PM. Entrees were
  7:00 PM and dessert 7:30 PM until Chef added the Salad or Soup course the same day.
- **Sauteed Wild Mushrooms:** gently warm on the stove at -1 1/2 hours. (The thaw at
  -1 day was dropped on 2026-10-25; see below.)
- **Hot fudge:** the brownie and the skillet cookie share one Homemade Hot Fudge list,
  made 5 days ahead. Chef switched to a commercial hot fudge on 2026-11-18 (component and
  all its prep removed, "Homemade" dropped from both dessert names), then on 2026-11-19
  kept the homemade fudge and dropped the commercial one, so the list is back as it was.
- **Brownie:** box mix since 2026-11-19 (Chef), so the Warm Chocolate Brownie has one prep
  row, "make brownies and keep warm" at -7 hours (1:00 PM), plus its plating row. The
  -3 day thaw of frozen brownies and the -3 hour warm-oven hold came off. The Brown Butter
  Fudge Brownies SOP stays in SOP/Dessert but is no longer the planner's brownie.
- **Lemon Icebox Pie** (Chef, 2026-11-26): the fifth dessert, `lemon-icebox-pie`, from
  FiveOaks_SOP_Lemon_Icebox_Pie (SOP/Dessert): two 9-inch pies, 8 slices each, 16
  servings. The pies are made at -1 day and chill overnight (the SOP's two-day plan; it
  allows up to 2 days ahead, holds 4 days counting the make day, and does not freeze).
  Raspberries are rinsed and the pies sliced with a hot knife at -15 minutes, then the
  plate gets the cream, fresh zest, and 3 raspberries at 8:00 PM. Chef's menu line is
  "Lemon Icebox Pie with Homemade Whipped Cream", so the cream comes from the shared
  Homemade Sweetened Whipped Cream rows (as on the cheesecake and bread pudding), not the
  SOP's own 357 g garnish cream. It's the lightest of the five desserts in the page-fit
  sweep: 101 spill sheets of 506,250, against 102 to 437 for the other four.
- **Fudgy Cocoa Brownie** (Chef, 2026-12-05): the sixth dessert, `fudgy-cocoa-brownie`, from
  FiveOaks_SOP_Fudgy_Cocoa_Brownies (SOP/Dessert): a scratch cocoa brownie, one 9 x 13 pan
  of 12 plated bars (2 pans for 13-24 guests), with the same Blue Bell and Homemade Hot
  Fudge rows as the Brownie. Chef said not to replace the box mix, so the Warm Chocolate
  Brownie (`brownie`) stays as it is and this is a second brownie card. Rows: make at
  -7 hours (1:00 PM) per the SOP's same-day plan, cooling, chilling and cutting the bars on
  the same row; warm the bars at 300°F for 5-6 minutes at -15 minutes; plate at 8:00 PM.
  The warm row costs a line: 186 spill sheets of 581,250 in the page-fit sweep, against 63
  to 315 for the other five (the Brownie 109). A separate -2 hour cut row made it 319.
- **Prime Rib** (Chef, 2026-11-19, revising his 11/14 list, which replaced the 10/22 one):
  thaw -8 days, dry brine -4 days for 72 hours, sous vide -1 day for 12 hours, then out of
  the bath the same day (bag juices saved for the Red Wine Au Jus) and air dried overnight
  on a rack in the reefer, seared at -4 hours (3:30 PM) and back to the reefer, warmed to
  130°F at -3 hours, sliced at -30 minutes. Until 11/19 the brine started -6 days, the cook
  was -3 days, the bath came off -2 days and the sear was -1 day. Chef wrote the warm-up as
  "day 0"; a 0-day task lands at course time, after the slice, so he set -3 hours.
- **Duck Arancini** (Chef, 2026-11-19): made in bulk ahead and frozen, so the planner
  no longer schedules the confit thaw, risotto, forming, breading, or freezing. It keeps
  a -1 day sauce row and the service rows: fryer to 335°F with a test ball at -30
  minutes, 10 fried from frozen from -25 minutes, gastrique dots and passing at 6:00 PM.
  The same day Chef swapped the -1 day truffle aioli for "Make Tart Cherry & Black Pepper
  Gastrique" (FiveOaks_SOP_Tart_Cherry_and_Black_Pepper_Gastrique, SOP/Sauces), and the
  aioli dots at 6:00 PM for gastrique dots.
- **Creamy Horseradish Sauce** (Chef, 2026-11-17): its own component in the Prime Rib
  dinner, from FiveOaks_SOP_Creamy_Horseradish_Sauce_for_Prime_Rib (SOP/Sauces). About
  480 g made, rested at least 2 hours, tasted and portioned 30 g per guest into chilled
  2 oz ramekins, all at -1 day in one row ("make and portion horseradish sauce per SOP");
  it holds 3 days and does not freeze. The wrapped ramekins hold overnight in the reefer
  and go out with the prime rib's plating row; the garnish chives, cut at -1 day and held
  apart, go on at plating. History: the portioning first sat at the SOP's -1 hour, which as
  its own row put more Prime Rib service-day sheets over one page (1,062 to 2,086 maySpill
  sheets of 489,375; worst 809.5 to 830.5 pt). Chef folded it into the prime rib's -3 hours
  warm-up row, then later on 11/17 moved it to Day -1 ("Change the prep time to day -1"),
  and the warm-up row went back to its own wording. No extra spill (1,037 both ways).
- **Money Sauce:** made 2 days ahead per its SOP (no parsley), cooled and refrigerated,
  then warmed at -2 hours.
- **Skillet Cookie:** no whipped cream. It is served with Blue Bell, using the scoop
  tasks shared with the brownie.
- **Entree-time overlap is intended:** on cheesecake and hot fudge nights, the cheesecake
  is plated and the fudge reheated at 7:30 PM while the entrees go out. Chef confirmed this
  is correct, so don't flag it.
- **Batching:** combine and double the cheesecake and the hot fudge onto the earliest
  date when a run uses them on more than one night (see `batch` in Step 2).
- **Salads & Soups list (2026-10-23):** Chef's four items, numbered 1-4 and entered in
  his wording. "Ceasar" is spelled Caesar. His Duck Gumbo list replaced the 15-step
  version derived from FiveOaks_SOP_Duck_Confit_Gumbo the day before.
- **Gumbo freeze and thaw:** the gumbo is made at -7 days. The SOP allows only 3-4 days
  refrigerated, so it's frozen the same day, with the duck in separate containers. Both
  are pulled to the reefer to thaw at -2 days, inside the SOP's 24-48 hour thaw. Chef
  added these steps on 2026-10-23, so this is settled.
- **Macerated Strawberry Sauce:** made and stored at -1 day, not -2 days. The SOP allows
  only 2 days refrigerated and is best the day it is made. Chef moved it on 2026-10-24.
- **Duck Confit Crab Cakes make-ahead:** mixed, formed, breaded, and frozen at -10 days, not
  -1 day. Chef changed the SOP's Step 1 plan on 2026-11-09. The confit thaws at -11 days, and
  the frozen cakes hold 30 days. The Meyer lemon aioli was dropped on 2026-11-10 for the
  Louisiana Creole Rémoulade (below).
- **Louisiana Creole Rémoulade** (Chef, 2026-11-10): replaces the Meyer lemon aioli on the
  Duck Confit Crab Cakes and the Great Value tartar on the Southern Fried Catfish Bites. It
  is its own component, from FiveOaks_SOP_Louisiana_Creole_Remoulade (SOP/Sauces), listed in
  both dishes, so it prints once on a night that serves both: ingredients checked at -2 days,
  a 1 kg batch made and rested in the reefer overnight at -1 day (it holds 4 days and does
  not freeze). Its SOP Step 6 service work (fold, taste, thin the service portion, fill the
  squeeze bottle) has no row of its own: it rides in each dish's existing -1 hour row (the
  catfish breading row, the crab cakes chives row), so on a night with both dishes each row
  readies that dish's own portion. The dishes' plating rows name the rémoulade. It ran on
  the Claude artifact from 2026-11-10 and reached the website on 2026-11-11 with two
  rémoulade rows at -1 hour, which put the heaviest catfish nights over one page (Non-duck
  sweep, 3,000 runs: worst 738.1 pt, 22 maySpill sheets) and crab cake nights too (worst
  747.1 pt, 32). One merged row still gave 707.1 pt, 2 sheets. Folding the work into the
  dishes' rows (Chef's OK, 2026-11-11) brings catfish back to 696.6 pt, 0 sheets, and crab
  cakes back to their pre-swap numbers (worst 705.1 pt with the Mushroom Arancini, 4
  sheets, all with the Arancini or Mushroom Tart, as before). Since 2026-11-26 it is also on
  the Fried Oysters (below), as a 30 g cup beside the oysters; the oysters' -30 minute
  fryer row folds, tastes, and portions it.
- **Duck Asian Egg Rolls make-ahead:** filling cooked, squeezed, rolled, and frozen at -9 days,
  not -1 day. Chef changed the SOP's Step 1 plan on 2026-11-09. The confit and wrappers thaw
  at -10 days, and the frozen rolls hold 60 days. On 2026-11-18 Chef added two sauces beside
  the plum sauce (SOP Step 6): spicy Kewpie-style mayo mixed at -1 day (the Kewpie-Style
  Mayo made per its SOP if none is on hand) and Chinese hot mustard made when the fryer goes
  on at -30 minutes, in the fryer row. A separate -1 hour row sent 320 event-day sheets to a
  second page, up from 154, so Chef moved it on 2026-11-19. Each tray carries three ramekins.
- **Duck Southwest Egg Rolls make-ahead:** the same Day -9 plan as the Asian egg rolls (Chef,
  2026-11-18, SOP approved 2026-11-19). The confit, frozen corn, and 60 wrappers thaw at
  -10 days; the filling is roasted, cooked, chilled, squeezed, finished, rolled, frozen, and
  double-bagged at -9 days, labeled with the event date. The cilantro lime crema stays at
  -1 day, and the fry stays on the service timeline.
- **SOP review of 2026-10-25** (`/Users/cheflance/Five_Oaks/FiveOaksClaudeWorkspace/reports/
  SOP Prep Activities by Dish.md`): Chef's calls, each with a `_note` in `menu.json`.
  - **Sauteed Wild Mushrooms:** no freeze. The SOP says the butter sauce breaks and the
    mushrooms go spongy when frozen, so the base is made at -2 days and refrigerated, warmed
    at -1 1/2 hours, and finished with the butter, lemon, and chives at -15 minutes.
  - **Creamy Dill Sauce:** base at -2 days; the thermos holds only the base (warmed at -30
    minutes); dill and lemon go in at -10 minutes, inside the SOP's 15 minute window.
  - **Lemon Grilled Asparagus:** grill lit at -45 minutes, batches grilled from -30 minutes,
    no batch held over 15 minutes, tossed at -10 minutes.
  - **Au Gratin Rice:** the veggie sauté moved from -3 hours to -1 day, with the rice. The
    SOP needs them chilled to 41°F, oil and all, before they meet the cold rice and cream.
  - **Cajun Rice:** cooked at -2 1/2 hours and held from -1 hour, not -4 and -3. The SOP
    says best texture within 2 hours of holding.
  - **Five Oaks Ranch Salad:** it is FiveOaks_SOP_Spring_Mix_Salad_with_Peppercorn_Ranch_Dressing.
    The SOP's vegetable prep (tomatoes, cucumber, radishes, red onion, cheddar) was added at
    -1 hour. Chef kept his "cut and wash lettuce" tasks and left the SOP as it is, so don't
    flag the rewash difference.
  - **Duck Gumbo:** the duck fold-in moved from -2 hours to -1 hour, the SOP's best window.
    That puts it back at 6:00 PM with the mushroom warm and the whipped cream on Meal 1
    nights, which Chef accepted when he asked for it.
  - **Classic Cheesecake plate:** cheesecake, Macerated Strawberry Sauce, and whipped cream.
    The Chef Jamie's SOP raspberry coulis, fresh raspberries, and zest over the slice are
    left off. The strawberry sauce always gets the SOP's optional lemon zest, so its task
    reads "make the SOP, including the lemon zest."
  - **Appetizer course** (added the same day): 23 Duck appetizers and one Non-duck (3
    Cheese Spinach Dip), one of each per dinner. A second Non-duck, the Wild Mushroom &
    Gruyère Tart, was added on 2026-10-26 from its new SOP: pastry thaw at -2 days, all
    components at -1 day, shells par-baked at -3 hours, tarts baked at -20 minutes. A
    third, the Southern Fried Catfish Bites, was added on 2026-10-30 and retimed on
    2026-11-09 to Chef's store-bought rewrite (Louisiana Fish Fry, Martha White hush puppy
    mix, Great Value tartar): thaw and tartar check at -2 days, cut and dredge pan at -1
    day, patty batter, fryer to 340°F and buttermilk soak at -2 hours, patties fried at
    -1 1/2 hours, catfish breaded at -1 hour, fried at -45 minutes, plated at -15 minutes.
    The two -2 hours rows are one task so the service day fits one page. Since 2026-11-10
    the Louisiana Creole Rémoulade replaces the tartar (see above), so the tartar check and
    tartar bag are gone, the -1 hour row also readies the rémoulade, and the plate takes
    5-6 g rémoulade. A fourth, the
    Mushroom & Cheese Arancini, was added on 2026-10-30: risotto at -2 days, balls formed
    and breaded at -1 day, fried at -40 minutes and oven-finished from -20 minutes. A
    fifth, the Crispy Wonton Cups with Sausage & Cheddar ("Wonton Cups"), was added on
    2026-11-05 from its new SOP: shells
    baked and filling made at -1 day, oven to 375°F at -40 minutes, filled at -20 minutes,
    baked from -15 minutes to a 165°F center. The Rustic Eggplant Caponata Crostini
    ("Caponata Crostini") was added the same day: caponata made at -2 days, pine nuts
    toasted at -1 day, caponata out to room temperature at -1 hour, bread toasted from -45
    minutes, topped at -15 minutes, passed at room temperature. So were the Wild Mushroom &
    Gruyère Tarts with Cognac-Thyme Reduction ("Cognac Mushroom Tarts"): pastry thawed and
    stock, cream, filling, and reduction base made at -2 days, cups lined at -1 day, shells
    blind-baked at -4 hours, filled at -45 minutes, baked from -15 minutes to a 165°F
    center. The Curried Sausage Puff Pastry Bites
    ("Sausage Bites") followed the same day, from its new SOP, with precooked cocktail
    smokies: pastry thawed at -2 days, chutney mixed and bites wrapped at -1 day, oven to
    400°F at -45 minutes, egg-washed and baked from -25 minutes to a 165°F smokie
    center. The Lemon Shrimp Cheesecake Tartlets ("Shrimp Tartlets") were added the same day
    from their new SOP, with BEK #138973 61/70 shrimp: shrimp thawed and tartlets baked to a
    150°F center at -1 day, shrimp cooked to 145°F at -2 hours, topped at -30 minutes,
    passed chilled. The first Duck appetizer added after the book's 23, the Sweet Potato
    Sushi Rolls with Cured Smoked Duck ("Sushi Rolls"), came on 2026-11-06 from its new SOP
    (24 passed pieces, three sauces Chef picks from per dinner): sauce made and duck on hand
    at -1 day, rice cooked at -2 1/4 hours and held under a 4-hour time limit, duck sliced
    and sweet potato fries deep-fried from -1 1/4 hours (fryer to 350°F; no air fryer at
    Five Oaks, Chef 2026-11-09), avocado and apple cut and rolls rolled
    from -40 minutes, cut and sauced from -15 minutes, passed at cool room temperature. Its
    8 service-day SOP steps share 6 short rows: the first 10-row draft pushed the heaviest
    menu to 829 pt, and the 6 rows bring it to 727 pt, in line with Duck Wings. It uses a
    house Smoked Duck Breast or a commercial ready-to-eat breast, so it adds no smoking
    tasks. The component is named "Sweet Potato Sushi Rolls" to keep rows short. On
    2026-11-11, at Chef's request, the rolls began finishing with house Duck Skin Crumble, its own component
    from FiveOaks_SOP_Oven_Rendered_Duck_Skin_Crumble: frozen raw skin thawed at -2 days,
    200 g rendered at 275°F and crisped at 325°F at -1 day, fat strained to Base C. The
    crumble is ground in the -40 minute row and goes on last in the -15 minute row, tossed
    with sesame and orange zest, in place of the French-fried onions. The row wording was
    kept short so the heaviest menus print on the same number of pages as before. The
    Blackened Ahi Tuna & Sweet Potato Sushi Rolls ("Tuna Sushi Rolls") joined the Non-duck
    group the same day from their new SOP (24 passed pieces, 360 g tuna, three sauces Chef
    picks from per dinner): tuna thawed with the vacuum bag cut open, spice mixed, and sauce
    made at -1 day; tuna blackened and chilled to 41°F at -4 hours; rice rinsed and cooked
    from -3 1/2 hours and held under a 4-hour time limit; platters chilled, fries cooked, and
    tuna firmed in the freezer from -1 1/4 hours; tuna sliced, avocado and apple cut, and
    rolls rolled from -45 minutes; cut, sauced, and garnished from -15 minutes; passed within
    30 minutes of cutting. Its 10 service-day SOP times share 7 short rows: one row each drew
    the heaviest menu to 751 pt, and the 7 rows bring it to 718 pt, in line with the Wonton
    Cups. On 2026-11-16 Chef asked for "Pickle Ginger" at Day -4 whenever sushi
    is planned: both sushi appetizers now list a Pickled Ginger component (one row, "pickle
    ginger per SOP", from FiveOaks_SOP_Pickled_Ginger in SOP/Sauces). Its SOP plans Day -3
    for a 72-hour pickle; Day -4 has it ready by Day -1. A dinner with both sushi appetizers
    gets one row; each sushi dinner gets its own, though one 500 g batch makes about 10
    courses and keeps 2 weeks. Both sushi appetizers now show "Prep starts 4 days ahead". The Sweet & Spicy Kielbasa Bites ("Kielbasa Bites") joined the Non-duck group the
    same day from their new SOP (40 passed pieces on picks, 700 g smoked kielbasa): coins
    sliced 1.5 cm and the apricot-mustard glaze mixed at -1 day, stored apart; green onions
    sliced and coins browned in 2 batches from -35 minutes; fat poured off and coins glazed
    6-8 minutes to a 165°F center from -20 minutes; picked, garnished, and passed warm. The
    SOP's covered 250°F hold, up to 1 hour, is not scheduled. Its 4 rows put the heaviest
    menu at 696.6 pt with no spill, level with the Sausage Bites. The Cider-Glazed Cocktail
    Sausages ("Cider Sausages") joined the Non-duck group the same day from their new SOP (40
    passed pieces on picks; Chef picked precooked cocktail smokies, about 360 g, with the
    source glaze halved, and dry hard cider): cider glaze base mixed and thyme set aside at
    -1 day; smokies counted, dried, and browned 4-5 minutes from -30 minutes, fat poured off;
    glazed with the thyme and reduced 8-10 minutes to a 165°F center from -20 minutes;
    picked and passed warm. The SOP's covered 250°F hold, up to 45 minutes, and its 2-day
    make-ahead route are not scheduled. Its 4 rows put the heaviest menu at 696.6 pt with no
    spill, level with the Kielbasa Bites. The Southwest Savory Cheesecake Squares
    ("Cheesecake Squares") joined the Non-duck group the same day from their new SOP (one
    8 x 8 in cake cut into 36 squares, each passed chilled on a tortilla chip; Chef chose
    passed squares over the source's 20 wedges; crustless since 11/18, when Chef dropped the
    tortilla-chip base): cream cheese softened, pan lined and sprayed, mix-ins prepped, and
    filling baked to a 150°F center, slow-cooled, and chilled at -1 day; platters chilled, top
    dusted with smoked paprika, edges trimmed, and 36 squares cut at -1 hour; the first 18 set
    on whole chips at -15 minutes and passed chilled, the second 18 chipped when the first
    platter comes back. Its 5 rows put the heaviest menu at 696.6 pt with no spill, level
    with the Kielbasa Bites (the 11/18 crustless rows swept 3,125 menus with 92 spill sheets,
    the same as before the change). The Crab Puff
    Pastry Napoleons ("Crab Napoleons") joined the Non-duck group the same day from their new
    SOP (24 passed napoleons; Chef picked pasteurized lump crab): puff pastry thawed at
    -2 days; 490 g rolled 3 mm, cut into 48 rectangles of 4 x 6 cm, egg-washed, and baked
    pressed under a second pan at -1 day, stored airtight at room temperature, never
    refrigerated; crab drained, picked twice, and folded into the crème fraîche filling at
    -2 hours; the first 12 assembled at -15 minutes and the second 12 as the first platter
    goes out, each passed within 15 minutes of assembly. Its 6 rows put the heaviest menu at
    696.6 pt with no spill, level with the Cheesecake Squares. The Caramelized Onion Baked
    Brie Crostini ("Brie Crostini") joined the Non-duck group the same day from their new SOP
    (36 passed crostini; Chef picked passed crostini over the source's whole baked wheels, a
    stovetop topping at -1 day over its microwave, and two jam variations, fig or the house
    Hot Pepper & Bacon Jam, one per batch): bacon jam in date or a tub thawing at -2 days
    (bacon jam version); onion topping cooked, jam added, chilled, and labeled at -1 day;
    oven to 400°F and 40 baguette slices toasted from -1 hour; 2 cold Brie wheels cut into
    36 wedges and topped on 2 pans of 18 at -30 minutes; first pan baked 5-7 minutes at
    -10 minutes; passed warm within 20 minutes of the oven, the second pan baked as the first
    platter goes out. Its 6 rows put the heaviest menu at 696.6 pt with no spill, level with
    the Crab Napoleons. The Sausage-Stuffed Mushroom Caps ("Stuffed Mushrooms") joined the
    Non-duck group the same day from their new SOP (24 passed caps; Chef swapped whole baby
    bella or brown mushrooms for the source's chestnut mushrooms): 28 mushrooms wiped and
    stemmed, the caps chilled on paper towel, the stems cooked into the sausage filling to
    160°F, and the crumb topping mixed at -1 day; 24 caps filled about 23 g each on a rack
    in a half sheet pan at -1 1/4 hours; oven to 375°F at -55 minutes; crumb topping on and
    baked 22-28 minutes to 165°F at -35 minutes; rested 5 minutes and passed warm within
    20 minutes of the oven. Its 6 rows put the heaviest menu at 696.6 pt with no spill,
    level with the Brie Crostini. The Leek & Walnut Tartlets with Fontina or Brie ("Leek
    Tartlets") joined the Non-duck group the same day from their new SOP (24 passed tartlets
    in ready-made 1 1/2 in shells; Chef swapped Fontina or Brie, one per batch, for the
    source's Taleggio): leek base of 300 g leeks sweated with no color, chilled, and labeled,
    and 60 g walnuts toasted and chopped at -1 day; oven to 375°F, 180 g cheese cut into 72
    pieces, the cream, yolk, and thyme folded into the cold leeks, and 2 pans of 12 shells
    set at -1 hour; the first 12 filled about 9-10 g, topped with 3 cheese pieces, and baked
    to 165°F at -20 minutes; walnuts on and passed warm within 15 minutes of the oven, the
    second 12 baked as the first platter goes out. Its 7 rows put the heaviest menu at
    696.6 pt with no spill, level with the Brie Crostini. The Nest Egg (Coddled Egg, Smoked
    Butter & Mushrooms) ("Nest Egg") joined the Non-duck group on 2026-11-08 from its new SOP
    (12 eggs, 1 per guest, after Ollie Dabbous; Chef picked hand-held passing and the button
    mushrooms as written): butter smoked or bought, 18 eggs topped and the shells boiled,
    peeled, and dried at 225°F, and 340 g mushrooms browned nearly dry in smoked butter and
    33 g chopped and chilled at -1 day; 2 hay trays of 6 on hidden rings and the custard mise
    at -1 hour; water bath on and shells warmed at -20 minutes; custard cooked over the water
    from -15 minutes and pulled at 155-160°F; piped 35 g a shell and passed within 5 minutes
    at 6:00 PM. Its 9 rows put the heaviest menu at 696.6 pt with no spill, level with the
    Leek Tartlets. The Louisiana Boudin Scotch Eggs ("Scotch Eggs") joined the Non-duck
    group on 2026-11-09 from their new SOP (after Tom Kerridge; Chef picked passed
    large-egg halves, 1 per guest, from 7 eggs with the source's 100 g wrap): 8 pasteurized
    large eggs boiled 6 1/2 minutes, iced, and peeled, the pork sausage and boudin filling
    mixed off a test patty, 7 eggs wrapped at 100 g, the Rosemary Dijon mayo bottled, and
    the eggs breaded in flour, egg wash, and dry Paxo at -1 day; fryer to 350°F and oven to
    375°F at -50 minutes; 4 eggs, then 3, fried 4-5 minutes from -30 minutes and
    oven-finished to 160°F in the meat; rested, the check egg cut, and 12 halves sliced at
    -10 minutes; set on mayo dots and passed within 10 minutes at 6:00 PM. Its 8 rows put
    the heaviest menu at 696.6 pt with no spill, level with the Nest Egg. Later that day
    Chef added a ninth row, Paxo ordered at -7 days (a Walmart online order that takes
    about 5 days; skipped when a box is on hand), matching the SOP's Step 1 Order line;
    the sweep stayed at 696.6 pt with no spill. The White Castle-Style Sliders ("Sliders")
    joined the Non-duck group the same day from their new SOP (ChefSteps-inspired steamed
    sliders; Chef picked passed whole sliders at the source size, 1 per guest, on King's
    Hawaiian slider rolls): 907 g 80/20 beef seasoned with 1% salt and 0.5% MSG, rolled into
    2 sheets of 8 x 12 in, scored into 12 squares, punched with 4 holes each, frozen, cut,
    and stacked frozen, and 225 g onion fine-diced at -1 day; oven to 200°F, flat-top on,
    and buns split at -50 minutes; onions sweated without color and held warm at -40
    minutes; 6 frozen patties steamed about 5 minutes to 160°F with the buns steamed over
    them at -25 minutes; batch 1 assembled into the oven, then batch 2 steamed and
    assembled, at -18 minutes; ketchup, pickles, 2 trays of 6, and passed at -5 minutes.
    The SOP's 7 service-day times share 5 rows: 7 rows swept to 718.1 pt with 2 spills, and
    5 rows put the heaviest menu at 696.6 pt with no spill, level with the Scotch Eggs.
    The Hummus Tortilla Cups ("Hummus Cups") joined the Non-duck group the same day from
    their new SOP (24 passed cups, 2 per guest, one 24-cup mini muffin tin; the source gave
    no amounts, so the weights and holds are the SOP's): 24 rounds of 3 in cut from 6 warmed
    8 in flour tortillas, pressed into the tin, brushed with olive oil, baked at 350°F
    8-10 minutes, cooled, and stored airtight at -1 day; cups checked, hummus bagged,
    24 cucumber roses rolled, and basil picked at -1 hour; 10 g hummus piped per cup with
    the rose, basil, and oil drops, into the cooler at -30 minutes; 2 trays of 12 passed at
    6:00 PM and pulled after 30 minutes.
    The Shrimp Toast ("Shrimp Toast") joined the Non-duck group on 2026-11-10 from its new
    SOP (ChefSteps, Tim Chin; Chef picked 24 triangles from 6 toasts, 2 per guest, and
    shokupan as written; BEK #138973 61/70 shrimp): shrimp moved to the walk-in to thaw and
    the shokupan in house at -2 days; shrimp brined, diced, and processed into the mousse,
    and 6 toasts of 1 in shokupan, trimmed to 3 1/2 in squares (Chef, 2026-11-10), built at
    90 g, sesame-coated, and chilled at -1 day;
    3 x 12 in skillets, oil, rack, probe, board, and trays set out at -40 minutes; 6 toasts
    fried 2 per skillet, sesame side first, to 155°F from -25 minutes, on the stove, not the
    house fryer; 3 toasts cut into 12 triangles at -5 minutes, the other 3 kept whole and
    warm; tray 1 passed at 6:00 PM and tray 2 cut and passed when tray 1 comes back. Its
    6 rows put the heaviest menu at 696.6 pt with no spill, level with the Hummus Cups.
    The Crispy Air-Fried Smashed Potatoes ("Smashed Potatoes") joined the Non-duck group
    the same day from their new SOP (ChefSteps; Chef picked 24 passed, 2 per guest, the air
    fryer he is providing for duck season, and three toppings, one per dinner: rosemary-garlic
    only, Lemon-Chive Crème Fraîche, or Southern Comeback Sauce, each per its own SOP):
    850 g baby potatoes simmered, smashed warm to 1/2 in, and chilled uncovered, and the
    chosen sauce made, at -1 day; rosemary-garlic oil, seasoning, liners, and the topping
    bag at -1 hour; air fryer preheated empty to 450°F for a full 10 minutes at -45 minutes;
    the first 12 oiled, seasoned, and air-fried 25-30 minutes from -35 minutes; load 1 out
    and load 2 in, load 1 tossed, topped, and set on tray 1 at -5 minutes; tray 1 passed hot
    at 6:00 PM and tray 2 about 25 minutes later. Its 7 rows put the heaviest menu at
    696.6 pt with no spill, level with the Shrimp Toast.
    The Homemade Hummus with Grilled Vegetables & Pita ("Hummus Board") joined the Non-duck
    group the same day from its new SOP (Pampered Chef; Chef picked 2 shared boards, 1 per 6
    guests, with the source batch at 1x, and grilled zucchini, red bell pepper, and red onion
    with warm grilled pita as the dippers): hummus blended and chilled at -1 day (the SOP
    allows -3); vegetables cut and pitas oiled and salted at -1 1/4 hours, grill lit 15
    minutes later; vegetables seasoned and grilled in 2 batches from -45 minutes; hummus
    into 2 bowls of 300 g at -20 minutes, pita grilled and cut 5 minutes later; 2 boards
    built at -5 minutes; boards out at 6:00 PM and back in 2 hours later. The SOP's 7
    service-day rows run as 5 here: 8 rows put the heaviest menu at 718.1 pt (2 spills),
    and its 6 rows put it at 696.6 pt with no spill, level with the Smashed Potatoes.
    The Shrimp & Crab Dip ("Shrimp & Crab Dip") joined the Non-duck group on 2026-11-11
    from its new SOP (King & Prince Shrimp & Crab Dip, BEK #462073, 4 x 2.5 lb frozen
    packs; Chef picked 2 cast-iron skillets of 10 in, 1 per 6 guests, 8 oz claw crab folded
    in and 8 oz claw crab on top per pack, and house-toasted pita chips): one pack moved to
    the cooler to thaw the morning of -1 day (about 12 hours, per the label), 96 pita chips
    toasted, and the crab checked at -1 day; oven to 400°F and claw crab picked at -1 hour,
    skillets built 15 minutes later; baked covered from -35 minutes, uncovered, stirred,
    and topped with crab 10 minutes later; 165°F center and out at -12 minutes, chips
    warmed; chives on and skillets onto boards at -5 minutes; out at 6:00 PM and back in
    2 hours later. The SOP's 7 service-day rows run as 5 here, and its 6 rows put the
    heaviest menu at 696.6 pt with no spill, level with the Hummus Board. On 2026-11-17 Chef
    set it as a purchased product with no SOP: its only row is now "-4 hours, heat dip to
    serving temperature; add more shrimp and crab" (2:00 PM for a 6:00 PM course).
    The six rows above, the Day -1 thaw and pita chips included, are no longer scheduled.
    The Hushpuppies ("Hushpuppies") joined the Non-duck group on 2026-11-13 from
    FiveOaks_SOP_Hushpuppies, a scratch batter written as a side (it stays in SOP/Side
    Dishes, like the Mushroom & Cheese Arancini); Chef put it in the Non-duck group, at
    6:00 PM, rather than adding a side picker. Chef's SOP calls: half his source batch, 4 per
    guest at 20 g (1 tbsp disher), corn from a 2.5 lb foodservice bag, salt and sugar added.
    Dry mix, onion and jalapeño minced, and 284 g corn into the cooler at -1 day; fryer to
    350°F and corn blotted dry at -1 hour; batter mixed and rested 15 minutes at -50
    minutes; 2 test fries to a 160°F center at -35 minutes; 4-5 batches fried 3-4 minutes,
    salted, and held uncovered at 200°F up to 30 minutes from -30 minutes; out at 6:00 PM in
    2 lined baskets of 24, 1 per 6 guests, or 4 a plate. Its 6 rows put the heaviest menu
    at 697.0 pt with no spill (3,125 single-dinner menus), level with the Shrimp & Crab Dip
    on the same sweep.
    The Fried Oysters with Louisiana Creole Rémoulade ("Fried Oysters") joined the
    Non-duck group on 2026-11-26 (Chef: "Add fried oysters and Louisiana Remoulade to the
    non-duck appetizers"). There is no oyster SOP: Chef picked a purchased frozen breaded
    oyster, fried from frozen per its package, plated 3 per guest with a 30 g rémoulade cup
    (the rémoulade SOP's appetizer portion), and approved the rows from a preview: fryer to
    375°F and the rémoulade folded, tasted, and portioned into 30 g cups at -30 minutes;
    oysters fried per package and held at 200°F up to 15 minutes from -15 minutes; plated
    at 6:00 PM. The rémoulade's own -2 day check and -1 day make rows come with the dish
    and print once on a night that also has the Crab Cakes. Its 3 rows put the heaviest
    menu at 711.8 pt with 3 spill sheets of 112,500 (3,750 single-dinner menus), the 5th
    lightest of the 27 Non-duck dishes on that sweep.
    The Creole Hummus ("Creole Hummus") joined the Non-duck group on 2026-11-29 from its
    new SOP (Chef approved it and said publish): the source's two-can batch (about 940 g,
    60 g a guest) as 2 shared boards, 1 per 6 guests, 360 g a bowl, with pita toasted with
    blackened seasoning and red and green bell pepper and celery crudités. Garlic oil and
    hummus made and chilled at -1 day (the SOP allows -2; it keeps 3 days); crudités and
    garnish cut at -2 hours; oven to 375°F and pita oiled, seasoned, and cut at -1 1/2
    hours, toasted 15 minutes later; hummus into 2 bowls and garnished at -20 minutes;
    2 boards built at -5 minutes; boards out at 6:00 PM and back in 2 hours later. The
    SOP's 8 timeline rows run as 6 here. Its first timed rows ran 49-53 characters and
    wrapped on the Service Timeline once the date suffix was added (28 spill sheets);
    cut to 45 characters or less, they put the heaviest menu at 703.8 pt with 1 spill
    sheet of 112,500 (3,750 single-dinner menus), the 5th lightest of the 28 Non-duck
    dishes on that sweep.
    The Crawfish, Spinach & Artichoke Bread ("Crawfish Bread") joined the Non-duck group
    on 2026-11-29 from FiveOaks_SOP_Crawfish_Spinach_and_Artichoke_Bread (written
    2026-11-05; Chef said publish): 1.5 times the source loaf, 12 plates of 2 pieces cut
    from 3 toasted French bread halves (2 loaves, the 4th half a spare), about 500 g
    filling and 60 g Monterey Jack per half. Crawfish tails into the walk-in to thaw at
    -2 days; filling made and chilled at -1 day (the SOP says use it within 24 hours);
    oven to 400°F and the 3 halves split, garlic-buttered, and toasted at -1 1/2 hours
    (inside the SOP's up-to-4-hours window); oven to 375°F, filling and Jack on at -45
    minutes; baked 15-20 minutes to a 165°F center, broiled, and rested 3 minutes from
    -35 minutes; cut 8 per half and plated 2 a plate with parsley, green onion tops, and
    lemon drops at -10 minutes. Its 6 rows, each timed task 45 characters or less, put
    the heaviest menu at 697.5 pt with no spill (3,750 single-dinner menus).
    The Bacon-Wrapped Quail Bites with Jalapeño ("Quail Bites") joined the Non-duck group
    on 2026-12-03 from FiveOaks_SOP_Bacon_Wrapped_Quail_Bites_with_Jalapeno (written
    2026-11-05, revised to BEK #486080 with its sauces and approved 2026-11-29; Chef said
    add it to the planner): 24 Plantation bacon-wrapped marinated quail breasts, 1 a
    guest, each with a jalapeño round tucked under the bacon and a brown sugar and smoked
    paprika dusting, passed on 2 platters of 12 with a 60 g ramekin each of comeback sauce
    and cilantro lime crema. Quail into the walk-in to thaw at -2 days; comeback sauce per
    its SOP (180 g) and the crème fraîche crema made at -1 day; jalapeños cut, dusting
    mixed, and the breasts tucked, picked, and racked at -1 day (they hold 24 hours); both
    ovens to 400°F, pans out, and the 6 ramekins filled at -45 minutes; dusted, roasted 10
    minutes, turned, and dusted again from -30 minutes, 18-22 minutes in all; probed to
    165°F, rested 3 minutes, and set on 2 platters at -10 minutes. Its 6 rows, each timed
    task 45 characters or less, put the heaviest menu at 697.5 pt with no spill (3,750
    single-dinner menus).
    The Puffed Parmesan Crostini ("Parmesan Crostini") joined the Non-duck group on
    2026-12-07 from FiveOaks_SOP_Puffed_Parmesan_Crostini (written and approved
    2026-12-05; Chef said publish to both): 24 garlic-rubbed baguette crostini, 2 a guest,
    each with a piped 10 g dome of Parmesan base folded into whipped egg whites, baked to
    160°F and passed warm on 2 platters of 12. Slices toasted at 375°F, garlic-rubbed, and
    stored airtight at -1 day (never refrigerated); eggs separated and the Parmesan base
    made at -2 hours; oven to 425°F (400°F convection) and whites out at -45 minutes; base
    out and 2 pans of 12 set at -30 minutes; whites whipped, folded, and piped at -20
    minutes; baked 5-8 minutes to 160°F at -10 minutes, with the SOP's -2 minute probe and
    platters folded into that row; all 24 passed within 5 minutes of the oven at 0 hours.
    Its 7 rows, each timed task 45 characters or less.
    The Lacto-Fermented Tomato Bruschetta ("Bruschetta") joined the Non-duck group on
    2026-12-07 from FiveOaks_SOP_Lacto_Fermented_Tomato_Bruschetta (written 2026-12-05;
    Chef approved it and said publish): the source's 12 large bruschetta, 1 a guest on a
    small plate, grilled sourdough with about 59 g of a 75/25 fermented and fresh cherry
    tomato topping, Parmigiano, micro basil, and finishing oil. Tomatoes salted and jarred
    at -14 days (pH read daily) and into the cooler at -7 days once the pH holds at 4.1 or
    below; garlic roasted and the rest checked at -1 day; bread sliced and wrapped at -8
    hours (the SOP's event morning); pH check and topping mixed without basil at -1 1/2
    hours; grill on, mise, and bread oiled at -45 minutes; bread grilled, garlic-rubbed,
    and salted, and the basil folded in at -15 minutes; plated and served at -5 minutes.
    The SOP's 7 event-day rows merged to 5, each timed task 45 characters or less:
    4,375 single-dinner menus, heaviest 697.0 pt, no spill.
    Their prep
    lists carry Chef's calls: pizza
    and flatbread toppings at -2 days, spinach dip made at -3 days, prosciutto started at
    -21 days.
  - **House Bacon Salad:** unchanged on purpose. Chef keeps tempering the spinach at -1 hour,
    boiling the eggs 10 minutes, and cooking the eggs and bacon on service day, although the
    SOP differs on all three. He'll adjust from experience. Don't flag it.
  - **Bread Pudding:** unchanged on purpose. Bake at -3 days and reheat, Bourbon Caramel
    sauce, whipped cream, even though the bread pudding SOP bakes on service day with its
    own caramel. Don't flag it.

## Style rules

- Five Oaks palette, same as `fiveoaks-sop`. Green `#407060` is used for headings, the
  table header, and the check boxes. Tan `#C49E76` is used only for the rule under the
  title, never for text. Pale green `#F2F5F3` fills alternate rows, and a tan tint fills
  the service bands.
- Headings are set in Oswald and the body in IBM Plex Sans Condensed. Both are installed
  on Chef's Mac, and the generator falls back to Arial faces elsewhere.
- Check boxes are Wingdings `o`. Neither brand font has a Unicode box glyph.
- No em dashes or en dashes anywhere, matching the Five Oaks SOP rule. Use hyphens,
  colons, or ` | `.
- Keep the logo as a body paragraph at the top of each sheet. Never put it in a Header.
