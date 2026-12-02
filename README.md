# Daily Goals

**Live app:** https://johnlivingstein.github.io/daily-goals/ (open in Safari → Share → Add to Home Screen)

A daily goal-tracking web app for iPhone. It installs to the Home Screen as a PWA, works offline, and keeps every piece of data on the device. There is no account and no server.

## Put it on your iPhone

The app is a folder of static files, so it only needs HTTPS hosting. GitHub Pages is free and permanent:

1. On github.com, create a new **public** repository, for example `daily-goals`. Pages on private repos needs a paid plan. Only the code is public; your data never leaves your phone.
2. Choose **Add file → Upload files** and drag in everything in this folder, keeping the subfolders (`css/`, `js/`, `icons/`). Commit.
3. Go to **Settings → Pages → Build and deployment**, choose *Deploy from a branch* with `main` and `/ (root)`, then click Save.
4. After a minute the app is live at `https://<your-username>.github.io/daily-goals/`.
5. Open that address in **Safari** on your iPhone, tap **Share → Add to Home Screen**, and launch it from the new icon.

> The Home Screen app keeps its own storage, separate from Safari. Do your logging in the installed app. If you already logged days in Safari, use **More → Back up data** there and **Restore from backup** in the installed app.

To try it on a computer first, run `python3 -m http.server 8080` in this folder and open http://localhost:8080.

## Using it

- **Today**: the day score is at the top, with a 7-day mini chart beside it. Tap +15/+30/+60 to add minutes. Tap a value to set an exact total. Every save shows a toast with **Undo**.
- **Workout day toggle**: it alternates automatically from the most recent day you logged. On rest days the workout is left out of scoring.
- **Bedtime / screen time**: log them on the day they belong to. The next morning a "Finish yesterday" card lets you fill in last night's values. The day rolls over at **4:00 AM**.
- **History**: a calendar colored by score plus a list of past days. Tap any day to view or edit it. Past days are scored with the task settings they were saved with. A day whose settings differ from today's shows a "Use current settings for this day" link.
- **Trends**: 7, 30 or 90 days of score, each task against its target, and phone time and bedtime against their limits. Tap a chart for exact values, or open "Show data" for a table.
- **More**: add, edit, reorder or delete tasks; change the bedtime goal and phone allowance; import food; back up and restore.

## Cronometer import

1. On cronometer.com, open **Export Data** in your account settings. Pick a date range and export the **Servings** file ("Food & Recipe Entries", `servings.csv`). Menu names can vary slightly between Cronometer versions.
2. Save the CSV to Files. In the app, tap **Import from Cronometer** on the eating card, or under More, and choose the file.
3. Rate each new food **Very bad, Bad, OK, Good or Amazing**. Foods you've rated before keep their rating automatically.

If the app can't tell which column holds calories, for example because the file uses an unexpected label or kilojoules, it asks you to tap the right column once and remembers it for later imports.

Notes on how imports behave:

- **The rating sets how much of the food's calories count as healthy:** Very bad 0%, Bad 25%, OK 50%, Good 75%, Amazing 100%. The rest counts as unhealthy. For example, 400 kcal of a Good food adds 300 healthy and 100 unhealthy. The day's healthy % is computed from these totals.
- Unrated foods count toward neither side until you rate them. The day shows a reminder while any remain.
- Re-importing dates you've already imported **replaces** those days' food data, so nothing is double-counted.
- **More → My foods** lists every food with its rating. Tap one to change it, and every day it appears on is rescored. You can sort by name, calories or rating.
- Manual healthy/unhealthy calories are still available. They are *added on top of* any imported data for that day.

### Getting calories from screenshots (via a Claude chat)

Cronometer's CSV export has no calories, so its days are scored by counting items. For real calories, screenshot your Cronometer diary, which shows each food's calories, and have Claude turn the screenshots into an import file:

1. Screenshot the diary for the day. Make sure the date is visible, and take as many screenshots as it takes to show every entry.
2. Open a Claude chat, attach the screenshots, and paste this prompt:

   > Here are screenshots of my Cronometer diary. Make a CSV file named `cronometer-YYYY-MM-DD.csv` (using the diary's date) with exactly these columns: `Day,Time,Group,Food Name,Amount,Energy (kcal)`. Write one row per food entry. `Day` is the diary date as YYYY-MM-DD. Copy `Food Name` exactly as shown, including brand names and commas, and put double quotes around any field that contains a comma. Copy `Amount` as shown. `Energy (kcal)` is that entry's calories as a plain number. Leave `Time` and `Group` empty if they aren't shown. Don't skip, merge or invent entries, and don't include totals, targets or summary rows. If anything is cut off or unreadable, list it for me instead of guessing.

3. Save the CSV Claude gives you to Files. In Goals, tap **Cronometer** on the eating card and choose the file. Rate any new foods; foods you've rated before keep their ratings.

Importing a day again replaces it, so the calorie file overrides that day's item-count import.

## Special days

Tap **+ Special day** on any day when life gets in the way. Pick what happened and how long it lasted, and the app previews exactly what changes before you save.

- **Time away lowers that day's targets in proportion.** The app assumes a 16-hour waking day, so 4 hours out means targets drop 25%. Targets never drop below 25% of normal.
- **Long or all-day events make tasks optional.** Out 8 hours or more makes done/not-done tasks (like Workout) optional. A full day (Holiday, Sick day) makes the timed goals optional too. Optional tasks count only when doing them raises your score, so **a special day can never lower your score**. A test checks this on 500 random days.
- **Each kind of day adds its own leeway:**

| Kind | Eating target | Bedtime goal | Phone allowance |
|---|---|---|---|
| Out with partner, family or friends | −10 points | +15 min per hour, up to +1 h 30 | — |
| Concert or show | −5 points | +30 min per hour, up to +2 h 30 | +15 min per hour, up to +1 h |
| Shopping day | −10 points | — | +10 min per hour, up to +45 min |
| Holiday | −20 points | +1 h | +1 h |
| Sick day | −15 points | — | +2 h |
| Something else | — | +15 min per hour, up to +1 h | — |

Several events on one day add their time together (capped at a full day), and the largest leeway applies. Each special day stores its adjustments with that day, so tuning these numbers later won't change days you've already logged.

## Backups

**More → Back up data** opens the iPhone share sheet. Choose **Save to Files**, ideally to iCloud Drive. **Restore from backup** replaces everything on the device with the contents of the file, after asking you to confirm. Back up now and then: if you delete the Home Screen app, its data is deleted too.

## Scoring (as implemented)

| Piece | Formula |
|---|---|
| Credit | c = actual ÷ target (eating: healthy% ÷ target%; done = 1/0). c ≤ 1 → c; c > 1 → 1 + 0.3·(1 − e^(−1.5(c−1))) |
| Base | 10 × Σ(weight × credit) ÷ Σ(weights of the day's active tasks); weight = priority × difficulty |
| Phone penalty | W<sub>phone</sub> · 2.0 · x² ÷ (x² + 1.5²), x = hours over allowance |
| Late bedtime | W<sub>bed</sub> · 1.5 · x² ÷ (x² + 60²), x = minutes after goal (after midnight = late) |
| Early bedtime bonus | W<sub>bed</sub> · 0.5 · (1 − e^(−minutes early ÷ 30)) |
| Day score | base + bonus − penalties, clamped to 0–10, one decimal |

W<sub>phone</sub> and W<sub>bed</sub> are the habit weights, set under **More → Habits** (×1, ×1.5, ×2, ×3 or ×4). They default to **×2**, so screen time can cost up to −4.0, a late bedtime up to −3.0, and an early bedtime earns up to +1.0. Weight changes apply from today; past days keep the weight they were scored with.

Your worked example (rest day: work 240, read 30, meditate 0, 75% healthy, 3.5 h phone, bed 30 min late) scores **8.1** at ×1 and **7.2** at the default ×2 (9.0 − 1.2 − 0.6). Both cases are covered by the tests.

## Updating the app

Edit the files and bump `VERSION` in `sw.js` (for example `v1` → `v2`), then upload the changed files. The installed app loads the new version from cache on its next launch after that, so open it twice.

## Development

- Plain HTML, CSS and ES modules with no build step and no dependencies.
- `js/scoring.js` holds the pure score math, `js/cronometer.js` the CSV parser, and `js/store.js` the state, IndexedDB persistence (mirrored to localStorage), day snapshots and import/backup.
- `js/views/*` contains the screens, and `sw.js` handles offline caching.
- Run the tests with `npm test` (Node 18+). They cover the scoring curves, the worked example, 4 AM rollover, CSV parsing, the every-other-day default, settings snapshots, re-import and backup validation. Nothing needs to be installed.
