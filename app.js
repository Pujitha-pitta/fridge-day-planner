const STORAGE_KEY = 'dayboard-plans-v1';
const WEATHER_KEY = 'fridge-day-planner-weather-v1';
const HOUSEHOLD_KEY = 'fridge-day-planner-household-v1';
const NIGHT_KEY = 'fridge-day-planner-night-v1';
const UNITS_KEY = 'fridge-day-planner-units-v1';
const DEFAULT_HOUSEHOLD = 'Pitta\u2019s Family';
const CATEGORY_LABELS = { home: 'Home', work: 'Work', food: 'Food', fun: 'Fun' };
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const starterPlans = [
  { id: 'sample-1', time: '08:00', title: 'Slow breakfast together', category: 'food', done: false },
  { id: 'sample-2', time: '09:30', title: 'Focus time', category: 'work', done: false },
  { id: 'sample-3', time: '12:30', title: 'Make lunch', category: 'food', done: false },
  { id: 'sample-4', time: '16:00', title: 'A little fresh air', category: 'fun', done: false },
  { id: 'sample-5', time: '18:30', title: 'Tidy up for tomorrow', category: 'home', done: false }
];

const schedule = document.querySelector('#schedule');
const dateLabel = document.querySelector('#selected-date');
const emptyState = document.querySelector('#empty-state');
const form = document.querySelector('#add-form');
const appStatus = document.querySelector('#app-status');
const saveError = document.querySelector('#save-error');

// "Today" follows the weather city's time zone (when one is set) so the clock
// and the schedule always agree about which day it is.
let weatherPlace = readSavedPlace();
let selectedDay = todayDate();
let lastToday = dayKey(selectedDay);
let plansByDay = loadPlans();

function dayKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function makeId() {
  if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function todayDate() {
  const now = new Date();
  const zone = weatherPlace && weatherPlace.timezone;
  if (zone) {
    try {
      const parts = {};
      for (const part of new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)) parts[part.type] = part.value;
      return new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
    } catch {
      if (Number.isFinite(weatherPlace.utcOffsetSeconds)) {
        const shifted = new Date(now.getTime() + weatherPlace.utcOffsetSeconds * 1000);
        return new Date(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
      }
    }
  }
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

// Drop anything in storage that the app could not render safely.
function cleanPlan(plan) {
  if (!plan || typeof plan !== 'object') return null;
  const title = typeof plan.title === 'string' ? plan.title.trim().slice(0, 80) : '';
  if (!title || !TIME_PATTERN.test(plan.time)) return null;
  return {
    id: typeof plan.id === 'string' && plan.id ? plan.id : makeId(),
    time: plan.time,
    title,
    category: Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, plan.category) ? plan.category : 'home',
    done: plan.done === true
  };
}

function sanitizePlans(saved) {
  const result = {};
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return result;
  for (const [key, plans] of Object.entries(saved)) {
    if (DAY_PATTERN.test(key) && Array.isArray(plans)) result[key] = plans.map(cleanPlan).filter(Boolean);
  }
  return result;
}

function loadPlans() {
  try {
    return sanitizePlans(JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch {
    // Unreadable or unavailable storage: start with an empty board.
    return {};
  }
}

function savePlans() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plansByDay));
    saveError.hidden = true;
  } catch {
    saveError.textContent = 'Plans could not be saved on this screen (storage is full or blocked). They will be lost if the page reloads.';
    saveError.hidden = false;
  }
}

// Reading never writes: starter plans are only stored once someone changes the day.
function plansFor(key) {
  if (Array.isArray(plansByDay[key])) return plansByDay[key];
  return key === lastToday ? starterPlans.map(plan => ({ ...plan })) : [];
}

function currentPlans() {
  return plansFor(dayKey(selectedDay));
}

// options.announce: text for screen readers. options.undo: toast text; shows an Undo button.
function changePlans(change, options = {}) {
  const key = dayKey(selectedDay);
  const before = plansFor(key).map(plan => ({ ...plan }));
  plansByDay[key] = change(plansFor(key).map(plan => ({ ...plan })));
  savePlans();
  render();
  if (options.announce) announce(options.announce);
  if (options.undo) {
    showToast(options.undo, () => {
      plansByDay[key] = before;
      savePlans();
      render();
    });
  }
}

function announce(message) {
  appStatus.textContent = '';
  setTimeout(() => { appStatus.textContent = message; }, 50);
}

const toast = document.querySelector('#toast');
const toastText = document.querySelector('#toast-text');
const toastUndo = document.querySelector('#toast-undo');
let toastTimer = null;
let toastAction = null;

function hideToast() {
  clearTimeout(toastTimer);
  toastAction = null;
  toast.hidden = true;
}

function showToast(text, undo) {
  toastText.textContent = text;
  toastAction = undo || null;
  toastUndo.hidden = !undo;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 8000);
}

toastUndo.addEventListener('click', () => {
  const action = toastAction;
  hideToast();
  if (action) {
    action();
    announce('Undone');
  }
});

function formatTime(value) {
  const [hours, minutes] = value.split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

function render() {
  dateLabel.dateTime = dayKey(selectedDay);
  dateLabel.textContent = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(selectedDay);
  const plans = [...currentPlans()].sort((a, b) => a.time.localeCompare(b.time));
  schedule.replaceChildren();
  emptyState.hidden = plans.length > 0;

  for (const plan of plans) {
    const row = document.createElement('article');
    row.className = `plan${plan.done ? ' done' : ''}`;
    row.dataset.time = plan.time;
    row.dataset.done = String(plan.done);
    const time = document.createElement('time');
    time.className = 'plan-time';
    time.dateTime = plan.time;
    time.textContent = formatTime(plan.time);

    const main = document.createElement('div');
    main.className = 'plan-main';
    const dot = document.createElement('span');
    dot.className = `category-dot ${plan.category}`;
    dot.setAttribute('aria-hidden', 'true');
    const title = document.createElement('span');
    title.className = 'plan-title';
    title.textContent = plan.title;
    const tag = document.createElement('span');
    tag.className = 'plan-tag';
    tag.textContent = CATEGORY_LABELS[plan.category] || 'Home';
    main.append(dot, title, tag);

    const actions = document.createElement('div');
    actions.className = 'plan-actions';
    const check = document.createElement('button');
    check.className = 'check-button';
    check.type = 'button';
    check.setAttribute('aria-label', `${plan.done ? 'Mark incomplete' : 'Complete'}: ${plan.title}`);
    check.textContent = plan.done ? '✓' : '';
    check.addEventListener('click', () => updatePlan(plan.id, { done: !plan.done }));
    const edit = document.createElement('button');
    edit.className = 'edit-button';
    edit.type = 'button';
    edit.setAttribute('aria-label', `Edit: ${plan.title}`);
    edit.textContent = '✎';
    edit.addEventListener('click', () => {
      document.querySelector('#edit-id').value = plan.id;
      document.querySelector('#edit-title').value = plan.title;
      document.querySelector('#edit-time').value = plan.time;
      document.querySelector('#edit-category').value = plan.category;
      openDialog(document.querySelector('#edit-dialog'));
      document.querySelector('#edit-title').focus();
    });
    const remove = document.createElement('button');
    remove.className = 'delete-button';
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove: ${plan.title}`);
    remove.textContent = '×';
    remove.addEventListener('click', () => removePlan(plan.id));
    actions.append(check, edit, remove);
    row.append(time, main, actions);
    schedule.append(row);
  }

  markTimeline();
  const completed = plans.filter(plan => plan.done).length;
  const count = plans.length;
  document.querySelector('#task-count').textContent = `${count} ${count === 1 ? 'plan' : 'plans'}`;
  document.querySelector('#progress-fill').style.width = count ? `${completed / count * 100}%` : '0%';
  document.querySelector('#progress-label').textContent = count && completed === count ? 'All done — lovely work!' : completed ? `${completed} of ${count} done` : 'A fresh start';
}

function updatePlan(id, changes) {
  const announcement = changes.done === true ? 'Marked done' : changes.done === false ? 'Marked not done' : '';
  changePlans(plans => plans.map(plan => plan.id === id ? { ...plan, ...changes } : plan), { announce: announcement });
}

function removePlan(id) {
  changePlans(plans => plans.filter(plan => plan.id !== id), { undo: 'Plan removed', announce: 'Plan removed' });
}

// Mark what is happening now, what is next and what was missed. Only touches
// classes, so it is cheap to run every minute and never re-announces the list.
function markTimeline() {
  const viewingToday = dayKey(selectedDay) === lastToday;
  const nowMinutes = viewingToday ? minutesNow() : null;
  let nextFound = false;
  for (const row of schedule.children) {
    row.classList.remove('now', 'next', 'overdue');
    if (nowMinutes === null || row.dataset.done === 'true') continue;
    const [hours, minutes] = row.dataset.time.split(':').map(Number);
    const planMinutes = hours * 60 + minutes;
    if (planMinutes <= nowMinutes && nowMinutes - planMinutes < 60) row.classList.add('now');
    else if (planMinutes < nowMinutes) row.classList.add('overdue');
    else if (!nextFound) {
      row.classList.add('next');
      nextFound = true;
    }
  }
}

document.querySelector('#previous-day').addEventListener('click', () => { selectedDay.setDate(selectedDay.getDate() - 1); render(); });
document.querySelector('#next-day').addEventListener('click', () => { selectedDay.setDate(selectedDay.getDate() + 1); render(); });
document.querySelector('#go-today').addEventListener('click', () => { selectedDay = todayDate(); render(); });

form.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(form);
  const title = String(data.get('title')).trim();
  const time = String(data.get('time'));
  if (!title || !TIME_PATTERN.test(time)) return;
  const category = String(data.get('category'));
  changePlans(plans => [...plans, { id: makeId(), time, title, category, done: false }], { announce: `Added: ${title}` });
  form.reset();
  document.querySelector('#task-time').value = '09:00';
  document.querySelector('#task-title').focus();
});

document.querySelector('#clear-done').addEventListener('click', () => {
  if (!currentPlans().some(plan => plan.done)) {
    announce('No completed plans to clear');
    return;
  }
  changePlans(plans => plans.filter(plan => !plan.done), { undo: 'Completed plans cleared', announce: 'Completed plans cleared' });
});

document.querySelector('#edit-form').addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const id = String(data.get('id'));
  const title = String(data.get('title')).trim();
  const time = String(data.get('time'));
  if (!title || !TIME_PATTERN.test(time)) return;
  const category = String(data.get('category'));
  closeDialog(document.querySelector('#edit-dialog'));
  changePlans(plans => plans.map(plan => plan.id === id ? { ...plan, title, time, category } : plan), { announce: 'Plan updated' });
});

document.querySelector('#cancel-edit').addEventListener('click', () => {
  closeDialog(document.querySelector('#edit-dialog'));
});

// Household greeting
const householdName = document.querySelector('#household-name');
const householdDialog = document.querySelector('#household-dialog');
const householdInput = document.querySelector('#household-input');

function loadHousehold() {
  try {
    const saved = (localStorage.getItem(HOUSEHOLD_KEY) || '').trim().slice(0, 40);
    return saved || DEFAULT_HOUSEHOLD;
  } catch {
    return DEFAULT_HOUSEHOLD;
  }
}
householdName.textContent = loadHousehold();

document.querySelector('#edit-household').addEventListener('click', () => {
  householdInput.value = householdName.textContent;
  openDialog(householdDialog);
  householdInput.focus();
});
document.querySelector('#cancel-household').addEventListener('click', () => closeDialog(householdDialog));
document.querySelector('#household-form').addEventListener('submit', event => {
  event.preventDefault();
  setHousehold(householdInput.value);
  closeDialog(householdDialog);
});

function setHousehold(value) {
  const name = String(value).trim().slice(0, 40) || DEFAULT_HOUSEHOLD;
  householdName.textContent = name;
  try {
    if (name === DEFAULT_HOUSEHOLD) localStorage.removeItem(HOUSEHOLD_KEY);
    else localStorage.setItem(HOUSEHOLD_KEY, name);
  } catch {
    announce('The greeting could not be saved on this screen.');
  }
}

function readSetting(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeSetting(key, value) {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

// Current time of day in the clock's time zone, as minutes since midnight.
function minutesNow() {
  const now = new Date();
  const zone = weatherPlace && weatherPlace.timezone;
  if (zone) {
    try {
      const parts = {};
      for (const part of new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now)) parts[part.type] = part.value;
      return (Number(parts.hour) % 24) * 60 + Number(parts.minute);
    } catch {
      if (Number.isFinite(weatherPlace.utcOffsetSeconds)) {
        const shifted = new Date(now.getTime() + weatherPlace.utcOffsetSeconds * 1000);
        return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
      }
    }
  }
  return now.getHours() * 60 + now.getMinutes();
}

// Export and import plans as a JSON file (a backup, or a way to move plans between screens)
document.querySelector('#export-plans').addEventListener('click', () => {
  const payload = { app: 'fridge-day-planner', version: 1, exportedOn: lastToday, household: householdName.textContent, plans: plansByDay };
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  link.download = `fridge-plans-${lastToday}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  announce('Plans exported');
});

const importFile = document.querySelector('#import-file');
document.querySelector('#import-plans').addEventListener('click', () => importFile.click());
importFile.addEventListener('change', () => {
  const file = importFile.files && importFile.files[0];
  importFile.value = '';
  if (!file) return;
  if (file.size > 2000000) {
    showToast('That file is too large to be a plan export.', null);
    return;
  }
  const reader = new FileReader();
  reader.addEventListener('load', () => {
    let payload;
    try { payload = JSON.parse(String(reader.result)); } catch { payload = null; }
    if (!payload || payload.app !== 'fridge-day-planner' || !payload.plans || typeof payload.plans !== 'object') {
      showToast('That file is not a Fridge Day Planner export.', null);
      return;
    }
    const imported = sanitizePlans(payload.plans);
    const days = Object.keys(imported).length;
    const previousPlans = plansByDay;
    const previousName = householdName.textContent;
    plansByDay = { ...plansByDay, ...imported };
    if (typeof payload.household === 'string' && payload.household.trim()) setHousehold(payload.household);
    savePlans();
    render();
    showToast(`Imported ${days} ${days === 1 ? 'day' : 'days'} of plans`, () => {
      plansByDay = previousPlans;
      setHousehold(previousName);
      savePlans();
      render();
    });
  });
  reader.addEventListener('error', () => showToast('That file could not be read.', null));
  reader.readAsText(file);
});

// Night dimming: soften the screen between 10 pm and 6 am (in the clock's time zone)
const nightButton = document.querySelector('#night-button');
let nightMode = readSetting(NIGHT_KEY) !== 'off';

function syncNightButton() {
  nightButton.setAttribute('aria-pressed', String(nightMode));
  nightButton.textContent = `Dim at night: ${nightMode ? 'on' : 'off'}`;
}

function applyNight() {
  const hour = Math.floor(minutesNow() / 60);
  document.body.classList.toggle('night', nightMode && (hour >= 22 || hour < 6));
}

nightButton.addEventListener('click', () => {
  nightMode = !nightMode;
  writeSetting(NIGHT_KEY, nightMode ? 'on' : 'off');
  syncNightButton();
  applyNight();
});
syncNightButton();

// Temperature units
const unitButton = document.querySelector('#unit-button');
let useFahrenheit = readSetting(UNITS_KEY) === 'f';
let lastWeather = null;

function formatTemperature(celsius) {
  return Math.round(useFahrenheit ? celsius * 9 / 5 + 32 : celsius);
}

function renderWeatherValues() {
  unitButton.textContent = useFahrenheit ? '°F' : '°C';
  const temperature = document.querySelector('#weather-temperature');
  const range = document.querySelector('#weather-range');
  if (!lastWeather) {
    temperature.textContent = '--°';
    range.textContent = '';
    return;
  }
  temperature.textContent = `${formatTemperature(lastWeather.temperature)}°${useFahrenheit ? 'F' : 'C'}`;
  range.textContent = Number.isFinite(lastWeather.high) && Number.isFinite(lastWeather.low)
    ? `High ${formatTemperature(lastWeather.high)}° · Low ${formatTemperature(lastWeather.low)}°`
    : '';
}

unitButton.addEventListener('click', () => {
  useFahrenheit = !useFahrenheit;
  writeSetting(UNITS_KEY, useFahrenheit ? 'f' : 'c');
  renderWeatherValues();
});
renderWeatherValues();

// Fridge-side display controls
const fullscreenButton = document.querySelector('#fullscreen-button');
const awakeButton = document.querySelector('#awake-button');
let wakeLock = null;
let keepAwakeRequested = false;

function syncFullscreenButton() {
  const active = Boolean(document.fullscreenElement);
  fullscreenButton.setAttribute('aria-pressed', String(active));
  fullscreenButton.textContent = active ? 'Exit full screen' : 'Full screen';
}

fullscreenButton.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else appStatus.textContent = 'Full screen is not available in this browser.';
  } catch {
    appStatus.textContent = 'Full screen could not be started. Try your browser’s full screen option.';
  }
});
document.addEventListener('fullscreenchange', syncFullscreenButton);

function syncAwakeButton() {
  awakeButton.setAttribute('aria-pressed', String(keepAwakeRequested));
  awakeButton.textContent = keepAwakeRequested ? 'Screen awake' : 'Keep screen awake';
}

async function requestScreenWakeLock() {
  if (!('wakeLock' in navigator)) {
    keepAwakeRequested = false;
    syncAwakeButton();
    appStatus.textContent = 'This browser cannot keep the screen awake. Change the device display timeout in its settings.';
    return;
  }
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    syncAwakeButton();
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
      if (keepAwakeRequested && document.visibilityState === 'visible') requestScreenWakeLock();
    }, { once: true });
  } catch {
    keepAwakeRequested = false;
    syncAwakeButton();
    appStatus.textContent = 'The browser could not keep the screen awake. Change the device display timeout in its settings.';
  }
}

awakeButton.addEventListener('click', async () => {
  keepAwakeRequested = !keepAwakeRequested;
  if (!keepAwakeRequested && wakeLock) {
    const currentLock = wakeLock;
    wakeLock = null;
    await currentLock.release();
  } else if (keepAwakeRequested) {
    await requestScreenWakeLock();
  }
  syncAwakeButton();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && keepAwakeRequested && !wakeLock) requestScreenWakeLock();
  if (document.visibilityState === 'visible') tickClock();
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./service-worker.js', { updateViaCache: 'none' }).then(registration => registration.update()).catch(() => {
    appStatus.textContent = 'Offline support could not be enabled in this browser.';
  });
}

// Weather, clock and day rollover
const weatherDialog = document.querySelector('#weather-dialog');
const weatherForm = document.querySelector('#weather-form');
const weatherStatus = document.querySelector('#weather-status');

function readSavedPlace() {
  try {
    const stored = JSON.parse(localStorage.getItem(WEATHER_KEY));
    if (stored && Number.isFinite(stored.latitude) && Number.isFinite(stored.longitude)) {
      return {
        name: String(stored.name || ''),
        admin1: String(stored.admin1 || ''),
        country: String(stored.country || ''),
        latitude: stored.latitude,
        longitude: stored.longitude,
        timezone: typeof stored.timezone === 'string' ? stored.timezone : '',
        utcOffsetSeconds: Number.isFinite(stored.utcOffsetSeconds) ? stored.utcOffsetSeconds : 0
      };
    }
  } catch {
    try { localStorage.removeItem(WEATHER_KEY); } catch { /* storage unavailable */ }
  }
  return null;
}

function renderClock() {
  const now = new Date();
  const clock = document.querySelector('#clock-time');
  const zoneLabel = document.querySelector('#clock-zone');
  const options = { hour: 'numeric', minute: '2-digit' };
  if (weatherPlace && weatherPlace.timezone) options.timeZone = weatherPlace.timezone;
  try {
    clock.textContent = new Intl.DateTimeFormat(undefined, options).format(now);
  } catch {
    if (weatherPlace && Number.isFinite(weatherPlace.utcOffsetSeconds)) {
      const shifted = new Date(now.getTime() + weatherPlace.utcOffsetSeconds * 1000);
      const hour24 = shifted.getUTCHours();
      const hour12 = hour24 % 12 || 12;
      clock.textContent = hour12 + ':' + String(shifted.getUTCMinutes()).padStart(2, '0') + (hour24 >= 12 ? ' PM' : ' AM');
    } else {
      clock.textContent = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(now);
    }
  }
  if (zoneLabel) zoneLabel.textContent = weatherPlace && weatherPlace.timezone ? weatherPlace.timezone : '';
}

// If the board was showing "today" and the day changes, move to the new day.
// A day the user browsed to on purpose is left alone.
function syncToday() {
  const now = todayDate();
  const key = dayKey(now);
  if (key === lastToday) return;
  const following = dayKey(selectedDay) === lastToday;
  lastToday = key;
  if (following) selectedDay = now;
  render();
}

let clockTimer = null;
function tickClock() {
  renderClock();
  syncToday();
  markTimeline();
  applyNight();
  clearTimeout(clockTimer);
  // Fire just after each minute starts so the displayed time is never stale.
  clockTimer = setTimeout(tickClock, 60000 - (Date.now() % 60000) + 50);
}

function openDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}
function closeDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

function weatherForCode(code) {
  if (code === 0) return ['☀', 'Clear'];
  if (code === 1 || code === 2) return ['⛅', 'Partly cloudy'];
  if (code === 3) return ['☁', 'Overcast'];
  if (code === 45 || code === 48) return ['🌫', 'Foggy'];
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return ['🌧', 'Rain'];
  if ([71, 73, 75, 77, 85, 86].includes(code)) return ['❄', 'Snow'];
  if ([95, 96, 99].includes(code)) return ['⛈', 'Thunderstorms'];
  return ['🌤', 'Conditions updated'];
}

function showWeatherPlace(place) {
  weatherPlace = place;
  lastWeather = null;
  renderWeatherValues();
  document.querySelector('#weather-location').textContent = place ? [place.name, place.admin1, place.country].filter(Boolean).join(', ') : '';
  renderClock();
  syncToday();
}

async function updateWeather() {
  const place = weatherPlace;
  if (!place) return;
  const description = document.querySelector('#weather-description');
  description.textContent = 'Updating forecast…';
  try {
    const params = new URLSearchParams({
      latitude: place.latitude,
      longitude: place.longitude,
      current: 'temperature_2m,weather_code',
      daily: 'temperature_2m_max,temperature_2m_min',
      forecast_days: '1',
      temperature_unit: 'celsius',
      timezone: 'auto'
    });
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!response.ok) throw new Error('Weather request failed');
    const payload = await response.json();
    const current = payload.current;
    if (!current || !Number.isFinite(current.temperature_2m)) throw new Error('Weather response was incomplete');
    // The city may have changed while this request was in flight.
    if (place !== weatherPlace) return;
    if (payload.timezone) {
      place.timezone = payload.timezone;
      place.utcOffsetSeconds = payload.utc_offset_seconds;
      try { localStorage.setItem(WEATHER_KEY, JSON.stringify(place)); } catch { /* storage unavailable */ }
      renderClock();
      syncToday();
    }
    const [icon, label] = weatherForCode(current.weather_code);
    document.querySelector('#weather-icon').textContent = icon;
    const daily = payload.daily || {};
    lastWeather = { temperature: current.temperature_2m, high: daily.temperature_2m_max && daily.temperature_2m_max[0], low: daily.temperature_2m_min && daily.temperature_2m_min[0] };
    renderWeatherValues();
    description.textContent = label;
  } catch {
    if (place !== weatherPlace) return;
    // Don't leave an old temperature sitting next to an error message.
    document.querySelector('#weather-icon').textContent = '–';
    lastWeather = null;
    renderWeatherValues();
    description.textContent = 'Weather unavailable. Your schedule still works.';
  }
}

const weatherResults = document.querySelector('#weather-results');

async function chooseCity(result) {
  const place = { name: result.name, admin1: result.admin1 || '', country: result.country || '', latitude: result.latitude, longitude: result.longitude, timezone: result.timezone || '', utcOffsetSeconds: 0 };
  try { localStorage.setItem(WEATHER_KEY, JSON.stringify(place)); } catch { /* storage unavailable */ }
  weatherResults.hidden = true;
  weatherResults.replaceChildren();
  showWeatherPlace(place);
  closeDialog(weatherDialog);
  await updateWeather();
}

// Refresh the forecast as soon as the connection returns after being offline.
window.addEventListener('online', updateWeather);

document.querySelector('#set-weather').addEventListener('click', () => {
  document.querySelector('#weather-city').value = weatherPlace?.name || '';
  weatherStatus.textContent = '';
  weatherResults.hidden = true;
  weatherResults.replaceChildren();
  openDialog(weatherDialog);
});
document.querySelector('#cancel-weather').addEventListener('click', () => closeDialog(weatherDialog));
weatherForm.addEventListener('submit', async event => {
  event.preventDefault();
  const city = String(new FormData(weatherForm).get('city')).trim();
  if (city.length < 2) {
    weatherStatus.textContent = 'Enter at least two characters.';
    return;
  }
  weatherStatus.textContent = 'Finding the city…';
  const button = weatherForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    weatherResults.hidden = true;
    weatherResults.replaceChildren();
    const params = new URLSearchParams({ name: city, count: '5', language: 'en', format: 'json' });
    const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`);
    if (!response.ok) throw new Error('City search failed');
    const payload = await response.json();
    const results = Array.isArray(payload.results) ? payload.results.filter(item => Number.isFinite(item.latitude) && Number.isFinite(item.longitude)) : [];
    if (!results.length) {
      weatherStatus.textContent = 'We couldn’t find that city. Try a nearby larger town.';
      return;
    }
    if (results.length === 1) {
      await chooseCity(results[0]);
      return;
    }
    // Several places share this name: let the household pick the right one, since
    // the choice sets the clock's time zone and the forecast.
    weatherStatus.textContent = 'Which one do you mean?';
    for (const result of results) {
      const item = document.createElement('li');
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.className = 'city-choice';
      choice.textContent = [result.name, result.admin1, result.country].filter(Boolean).join(', ');
      choice.addEventListener('click', () => chooseCity(result));
      item.append(choice);
      weatherResults.append(item);
    }
    weatherResults.hidden = false;
    weatherResults.querySelector('button').focus();
  } catch {
    weatherStatus.textContent = 'Could not reach the weather service. Please try again.';
  } finally {
    button.disabled = false;
  }
});

render();
if (weatherPlace) showWeatherPlace(weatherPlace);
tickClock();
updateWeather();
setInterval(updateWeather, 30 * 60 * 1000);
