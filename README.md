# Fridge Day Planner

A fridge-screen dashboard with a family greeting, a clock that follows the selected city's time zone, local weather, and a shared daily schedule. It is built for a Samsung Family Hub's built-in touchscreen browser, and it also works on phones, tablets and desktops.

## Open it on a Samsung Family Hub fridge

Open the Family Hub's built-in browser (if your model provides one) and visit the [live Fridge Day Planner](https://pujitha-pitta.github.io/fridge-day-planner/). Use its full-screen option if available. Set the weather city once; the clock and "today" will follow that city's time zone. The greeting and schedule are saved in that fridge browser.

This repository is a web dashboard, not a Samsung-certified Family Hub app. Samsung says only apps listed in the fridge's Apps menu can be installed; custom Family Hub apps use Samsung's Family Hub development tools and require device/platform-specific packaging and distribution. Whether this page opens in the built-in browser depends on the Family Hub model and software version. See [Samsung's Family Hub developer page](https://developer.samsung.com/family-hub) and [Samsung app availability guidance](https://www.samsung.com/us/support/answer/ANS10006847/).

## Use it on any fridge

The planner is a web page, so what matters is whether the screen has a web browser.

| Your fridge | What to do |
| --- | --- |
| Screen with a web browser | Open the live site in it. |
| Screen without a browser, or no screen | Mount a phone or tablet on the fridge door (a magnetic holder works) and open the site there. Install it to the home screen, and use **Keep screen awake**. |
| Any fridge, from your phone | Open the site on your phone and turn on **Sync** to share it with the household. |

A fridge without a browser cannot open a web page, and nothing in this project can change that.

Older browsers: the page is written to work from about Chrome 69 onwards, with plainer spacing and sizing where newer styling is missing. On a browser that is too old to run it, a message says so. This has been checked by simulating the missing features, not on a real old fridge browser.

## Features

**Schedule**
- Browse days and jump back to today; the board moves to the new day at midnight
- Add, edit, complete and remove plans, each with a time and a category
- See what is **now**, what is **next**, and what was **missed**
- **Undo** after removing a plan or clearing completed plans
- Daily progress at a glance
- **Phone sync** (optional): share one plan between the fridge and phones, joined with a QR code
- **Repeating plans:** choose “Every day”, “Weekdays” or “Every week” when adding a plan; it then appears on each matching day, can be ticked off or removed for a single day, and can be edited or stopped from the “Repeating plans” list (changes apply from today on; earlier days keep the old version). Repeats sync to phones too
- **Shopping list:** a shared list with tick-off, remove with undo and “Clear bought items”; it syncs to phones too
- **Family colours:** give each person a name and a colour (up to 8), choose who a plan is for, and filter the board by person; the list syncs to phones too
- **Export and import** plans as a JSON file, as a backup or to move them to another screen

**Dashboard**
- Editable family greeting ("Change greeting")
- Live clock and date in the weather city's time zone
- Optional weather by city (choose the right one when several places share a name): current temperature, today's high and low, and a °C / °F switch
- **Dark mode** that follows the phone or fridge's light/dark setting (**Theme: auto**), or can be forced dark or light from the header button
- **Dim at night** (10 pm to 6 am) for an always-on screen, which can be turned off

**Built for the fridge**
- Large touch targets and a responsive layout for phones, tablets and landscape screens
- Full-screen and keep-screen-awake buttons
- Installable PWA shell with offline loading; the service worker checks the network first, so updates are picked up without bumping a cache version

## Phone sync (optional)

With sync on, the fridge and your family's phones share one plan: anyone can add, tick off or remove plans, and everything updates within about 15 seconds. Changes made while offline are kept and merged when the connection returns. Two people editing at the same time do not overwrite each other, because plans are merged one by one and the newest change to each plan wins.

Sync is off until you connect your own free [Supabase](https://supabase.com) project, so your family's data lives in your database and not on anyone else's.

1. Create a Supabase project.
2. Open **SQL Editor**, paste in [`supabase/setup.sql`](supabase/setup.sql) and run it.
3. Open **Project Settings → API** and copy the **Project URL** and the public **anon** (or publishable) key into [`sync-config.js`](sync-config.js).
4. Deploy the site. A **Sync** button now appears in the header.
5. On the fridge, tap **Sync → Start syncing this screen**. It shows a QR code and a household code. On a phone, scan the QR code, or open the site and enter the code under **Join**. Scanning opens an invite screen that shows the household on the phone next to the one in the invite, and nothing changes until you tap **Join**. If the phone already started its own sync, joining switches it: its plans are replaced by the invite's plans, while its shopping list, family colours and repeating plans are kept and added.

How it stays private: the database has no readable tables. The only way in is two functions that each need the household's secret 128-bit code, so there is nothing to browse or guess. The code is in the invite link's `#` fragment, which browsers never send to a server. Anyone who has the code can read and edit that household's plans, so share it only with your household. **Stop syncing here** disconnects a screen and keeps its local plans; the copy in the database stays until you delete the row.

## Privacy and limitations

Without sync, plans, the greeting and settings are stored in the browser's local storage on this device only. Clearing site data removes them, so use **Export plans** for a backup. The sample plans appear on first use for today and can be edited or removed. With sync on, plans and the greeting are also stored in your Supabase database; settings such as the city, units and night dimming stay on each device.

When you set a city, its name is sent to Open-Meteo to find the location, and the coordinates are sent again to fetch the forecast. The app does not request your precise location.

Sync needs a browser on the fridge. A fridge with no web browser cannot open this page at all, but phones can still use it.

## Run locally

It is a static site with no build step. Serve the folder with any static file server, for example:

```sh
npx serve .
```

The service worker (offline loading) only registers over HTTPS, so it is off when you serve the site over plain `http://localhost`.

## Tests

GitHub Actions runs the same checks on every push to `main` and on every pull request (see `.github/workflows/test.yml`).

The sync merge logic and the QR code generator have automated tests. They need Node 20 or later and no installs:

```sh
node --test
```

## Tech

HTML, CSS, and vanilla JavaScript. Phone sync talks to Supabase over plain `fetch`, with no libraries.
