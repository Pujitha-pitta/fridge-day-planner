# Fridge Day Planner

A fridge-screen dashboard with a family greeting, a clock that follows the selected city's time zone, local weather, and a shared daily schedule. It is built for a Samsung Family Hub's built-in touchscreen browser, and it also works on phones, tablets and desktops.

## Open it on a Samsung Family Hub fridge

Open the Family Hub's built-in browser (if your model provides one) and visit the [live Fridge Day Planner](https://pujitha-pitta.github.io/fridge-day-planner/). Use its full-screen option if available. Set the weather city once; the clock and "today" will follow that city's time zone. The greeting and schedule are saved in that fridge browser.

This repository is a web dashboard, not a Samsung-certified Family Hub app. Samsung says only apps listed in the fridge's Apps menu can be installed; custom Family Hub apps use Samsung's Family Hub development tools and require device/platform-specific packaging and distribution. Whether this page opens in the built-in browser depends on the Family Hub model and software version. See [Samsung's Family Hub developer page](https://developer.samsung.com/family-hub) and [Samsung app availability guidance](https://www.samsung.com/us/support/answer/ANS10006847/).

## Features

**Schedule**
- Browse days and jump back to today; the board moves to the new day at midnight
- Add, edit, complete and remove plans, each with a time and a category
- See what is **now**, what is **next**, and what was **missed**
- **Undo** after removing a plan or clearing completed plans
- Daily progress at a glance
- **Export and import** plans as a JSON file, as a backup or to move them to another screen

**Dashboard**
- Editable family greeting ("Change greeting")
- Live clock and date in the weather city's time zone
- Optional weather by city (choose the right one when several places share a name): current temperature, today's high and low, and a °C / °F switch
- **Dim at night** (10 pm to 6 am) for an always-on screen, which can be turned off

**Built for the fridge**
- Large touch targets and a responsive layout for phones, tablets and landscape screens
- Full-screen and keep-screen-awake buttons
- Installable PWA shell with offline loading; the service worker checks the network first, so updates are picked up without bumping a cache version

## Privacy and limitations

Plans, the greeting and settings are stored in the browser's local storage on this device only. They are not synced between devices, and clearing site data removes them, so use **Export plans** for a backup. The sample plans appear on first use for today and can be edited or removed.

When you set a city, its name is sent to Open-Meteo to find the location, and the coordinates are sent again to fetch the forecast. The app does not request your precise location.

## Run locally

It is a static site with no build step. Serve the folder with any static file server, for example:

```sh
npx serve .
```

The service worker (offline loading) only registers over HTTPS, so it is off when you serve the site over plain `http://localhost`.

## Tech

HTML, CSS, and vanilla JavaScript.
