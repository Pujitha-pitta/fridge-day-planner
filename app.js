const STORAGE_KEY = 'dayboard-plans-v1';
const WEATHER_KEY = 'fridge-day-planner-weather-v1';
const HOUSEHOLD_KEY = 'fridge-day-planner-household-v1';
const HOUSEHOLD_AT_KEY = 'fridge-day-planner-household-at-v1';
const MEMBERS_KEY = 'fridge-day-planner-members-v1';
const MEMBER_COLORS = { green: 'Green', blue: 'Blue', orange: 'Orange', pink: 'Pink', purple: 'Purple', teal: 'Teal', red: 'Red', gold: 'Gold' };
const MAX_MEMBERS = 8;
const RULES_KEY = 'fridge-day-planner-recurring-v1';
const SHOPPING_KEY = 'fridge-day-planner-shopping-v1';
const MAX_SHOPPING_ITEMS = 100;
const REPEAT_LABELS = { daily: 'Every day', weekdays: 'Weekdays', weekly: 'Every week' };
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
  const clean = {
    id: typeof plan.id === 'string' && plan.id ? plan.id : makeId(),
    time: plan.time,
    title,
    category: Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, plan.category) ? plan.category : 'home',
    done: plan.done === true,
    // When this plan last changed (ms). Phone sync keeps the newest version of each plan.
    updatedAt: Number.isFinite(plan.updatedAt) && plan.updatedAt > 0 ? Math.floor(plan.updatedAt) : 0
  };
  // Who the plan is for: the id of a family member. Unknown ids simply show no colour.
  if (typeof plan.person === 'string' && plan.person) clean.person = plan.person.slice(0, 40);
  // A removed plan stays as a tombstone so the removal reaches the other devices too.
  if (plan.deleted === true) clean.deleted = true;
  return clean;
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

// Write to this screen's storage without telling the sync service.
function persistPlans() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plansByDay));
    saveError.hidden = true;
  } catch {
    saveError.textContent = 'Plans could not be saved on this screen (storage is full or blocked). They will be lost if the page reloads.';
    saveError.hidden = false;
  }
}

// A change made on this screen: store it, then sync it to the other devices.
function savePlans() {
  persistPlans();
  scheduleSync();
}

// Repeating plans. A rule makes a plan appear on every matching day. Each day's plan has the
// id rec-<rule id>-<day>, so every device builds the same plan and phone sync merges them.
// Like starter plans, these appear without being stored; they are stored once edited.
const OCCURRENCE_ID = /^rec-(.+)-(\d{4}-\d{2}-\d{2})$/;

function cleanRule(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 80) : '';
  if (typeof raw.id !== 'string' || !raw.id || !title) return null;
  if (!TIME_PATTERN.test(raw.time) || !DAY_PATTERN.test(raw.start)) return null;
  if (!Object.prototype.hasOwnProperty.call(REPEAT_LABELS, raw.repeat)) return null;
  const rule = {
    id: raw.id.slice(0, 40),
    title,
    time: raw.time,
    category: Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, raw.category) ? raw.category : 'home',
    repeat: raw.repeat,
    start: raw.start,
    updatedAt: Number.isFinite(raw.updatedAt) && raw.updatedAt > 0 ? Math.floor(raw.updatedAt) : 0
  };
  if (typeof raw.end === 'string' && DAY_PATTERN.test(raw.end)) rule.end = raw.end;
  if (typeof raw.person === 'string' && raw.person) rule.person = raw.person.slice(0, 40);
  if (raw.deleted === true) rule.deleted = true;
  return rule;
}

function cleanRules(list) {
  return Array.isArray(list) ? list.map(cleanRule).filter(Boolean).slice(0, 200) : [];
}

function loadRules() {
  try {
    return cleanRules(JSON.parse(localStorage.getItem(RULES_KEY)));
  } catch {
    return [];
  }
}
let rules = loadRules();

function persistRules() {
  try {
    localStorage.setItem(RULES_KEY, JSON.stringify(rules));
  } catch {
    announce('Repeating plans could not be saved on this screen.');
  }
}

function keyToDate(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function ruleMatches(rule, key) {
  if (rule.deleted || key < rule.start || (rule.end && key > rule.end)) return false;
  const weekday = keyToDate(key).getDay();
  if (rule.repeat === 'daily') return true;
  if (rule.repeat === 'weekdays') return weekday >= 1 && weekday <= 5;
  return weekday === keyToDate(rule.start).getDay();
}

function occurrencesFor(key) {
  return rules.filter(rule => ruleMatches(rule, key)).map(rule => {
    const plan = { id: `rec-${rule.id}-${key}`, time: rule.time, title: rule.title, category: rule.category, done: false, updatedAt: 0 };
    if (rule.person) plan.person = rule.person;
    return plan;
  });
}

// The day's repeating plans that have not been stored yet (so not edited or removed).
function pendingOccurrences(key, stored) {
  const known = new Set(stored.map(plan => plan.id));
  return occurrencesFor(key).filter(plan => !known.has(plan.id));
}

// Reading never writes: starter plans are only stored once someone changes the day.
function plansFor(key) {
  if (Array.isArray(plansByDay[key])) return plansByDay[key];
  return key === lastToday ? starterPlans.map(plan => ({ ...plan, updatedAt: 0 })) : [];
}

// The plans people see: removed plans (tombstones) are hidden.
function visiblePlans(key) {
  const stored = plansFor(key);
  return [...stored.filter(plan => !plan.deleted), ...pendingOccurrences(key, stored)].map(plan => ({ ...plan }));
}

function currentPlans() {
  return visiblePlans(dayKey(selectedDay));
}

// Make a day show exactly `nextVisible`. Plans that changed get a new updatedAt, and
// plans that disappeared become tombstones, so phone sync can tell what happened.
function commitDay(key, nextVisible) {
  const stored = plansFor(key);
  const pending = new Map(pendingOccurrences(key, stored).map(plan => [plan.id, plan]));
  const previousById = new Map(stored.map(plan => [plan.id, plan]));
  const now = Date.now();
  const nextIds = new Set();
  const result = [];
  for (const plan of nextVisible) {
    nextIds.add(plan.id);
    const previous = previousById.get(plan.id);
    const base = previous || pending.get(plan.id);
    const unchanged = base && !base.deleted && base.time === plan.time && base.title === plan.title
      && base.category === plan.category && base.done === plan.done && (base.person || '') === (plan.person || '');
    const changed = { id: plan.id, time: plan.time, title: plan.title, category: plan.category, done: plan.done, updatedAt: now };
    if (plan.person) changed.person = plan.person;
    // An untouched repeating plan stays unstored; one that was changed is stored from now on.
    if (!unchanged) result.push(changed);
    else if (previous) result.push(previous);
  }
  for (const previous of stored) {
    if (nextIds.has(previous.id)) continue;
    result.push(previous.deleted ? previous : { ...previous, deleted: true, updatedAt: now });
  }
  // A repeating plan that was removed needs a tombstone, or it would come back.
  for (const [id, occurrence] of pending) {
    if (!nextIds.has(id)) result.push({ ...occurrence, deleted: true, updatedAt: now });
  }
  plansByDay[key] = result;
}

// options.announce: text for screen readers. options.undo: toast text; shows an Undo button.
function changePlans(change, options = {}) {
  const key = dayKey(selectedDay);
  const before = visiblePlans(key);
  commitDay(key, change(visiblePlans(key)));
  savePlans();
  render();
  if (options.announce) announce(options.announce);
  if (options.undo) {
    showToast(options.undo, () => {
      commitDay(key, before);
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
  const plans = [...currentPlans()].filter(plan => !personFilter || plan.person === personFilter).sort((a, b) => a.time.localeCompare(b.time));
  schedule.replaceChildren();
  emptyState.hidden = plans.length > 0;
  const filteredFor = memberById(personFilter);
  emptyState.textContent = filteredFor ? `No plans for ${filteredFor.name} on this day.` : 'No plans on the board yet. Add one below to get started.';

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
    const occurrence = OCCURRENCE_ID.exec(plan.id);
    const repeatRule = occurrence && rules.find(rule => rule.id === occurrence[1]);
    if (repeatRule) {
      const repeat = document.createElement('span');
      repeat.className = 'plan-repeat';
      const glyph = document.createElement('span');
      glyph.setAttribute('aria-hidden', 'true');
      glyph.textContent = '↻ ';
      repeat.append(glyph, REPEAT_LABELS[repeatRule.repeat]);
      main.append(repeat);
    }
    const person = memberById(plan.person);
    if (person) {
      row.classList.add('has-person', `person-${person.color}`);
      const chip = document.createElement('span');
      chip.className = 'person-chip';
      chip.textContent = person.name;
      main.append(chip);
    }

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
      document.querySelector('#edit-person').value = chosenPerson(plan.person);
      document.querySelector('#edit-repeat-note').hidden = !OCCURRENCE_ID.test(plan.id);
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
  const person = chosenPerson(String(data.get('person') || ''));
  const repeat = String(data.get('repeat') || '');
  if (Object.prototype.hasOwnProperty.call(REPEAT_LABELS, repeat)) {
    // A repeating plan is a rule starting on the day being viewed, not a stored plan.
    const rule = cleanRule({ id: makeId(), title, time, category, repeat, start: dayKey(selectedDay), updatedAt: Date.now(), ...(person ? { person } : {}) });
    rules = [...rules, rule];
    persistRules();
    scheduleSync();
    render();
    announce(`Added repeating plan: ${title}`);
  } else {
    changePlans(plans => [...plans, { id: makeId(), time, title, category, done: false, ...(person ? { person } : {}) }], { announce: `Added: ${title}` });
  }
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
  const person = chosenPerson(String(data.get('person') || ''));
  changePlans(plans => plans.map(plan => {
    if (plan.id !== id) return plan;
    const next = { ...plan, title, time, category };
    if (person) next.person = person; else delete next.person;
    return next;
  }), { announce: 'Plan updated' });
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
let householdUpdatedAt = Number(readSetting(HOUSEHOLD_AT_KEY)) || 0;

document.querySelector('#edit-household').addEventListener('click', () => {
  householdInput.value = householdName.textContent;
  openDialog(householdDialog);
  householdInput.focus();
});
document.querySelector('#cancel-household').addEventListener('click', () => closeDialog(householdDialog));
document.querySelector('#household-form').addEventListener('submit', event => {
  event.preventDefault();
  setHousehold(householdInput.value);
  scheduleSync();
  closeDialog(householdDialog);
});

// updatedAt is when the greeting was last changed (0 = never changed on any device).
function setHousehold(value, updatedAt = Date.now()) {
  const name = String(value).trim().slice(0, 40) || DEFAULT_HOUSEHOLD;
  householdName.textContent = name;
  householdUpdatedAt = updatedAt;
  try {
    localStorage.setItem(HOUSEHOLD_KEY, name);
    localStorage.setItem(HOUSEHOLD_AT_KEY, String(updatedAt));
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

// Family members: each person gets a name and a colour, and a plan can be for one person.
const familyDialog = document.querySelector('#family-dialog');
const familyRows = document.querySelector('#family-rows');
const addMemberButton = document.querySelector('#add-member');
const personFilterBar = document.querySelector('#person-filter');
let personFilter = '';

// Whatever comes from storage, a file or the server is cleaned before it is used.
function cleanMembers(raw) {
  if (!raw || !Array.isArray(raw.list)) return null;
  const seen = new Set();
  const list = [];
  for (const item of raw.list) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.slice(0, 40) : '';
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 20) : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    list.push({ id, name, color: Object.prototype.hasOwnProperty.call(MEMBER_COLORS, item.color) ? item.color : 'green' });
    if (list.length === MAX_MEMBERS) break;
  }
  return { list, updatedAt: Number.isFinite(raw.updatedAt) && raw.updatedAt > 0 ? Math.floor(raw.updatedAt) : 0 };
}

function loadMembers() {
  try {
    return cleanMembers(JSON.parse(localStorage.getItem(MEMBERS_KEY))) || { list: [], updatedAt: 0 };
  } catch {
    return { list: [], updatedAt: 0 };
  }
}
let members = loadMembers();

function memberById(id) {
  return id ? members.list.find(member => member.id === id) || null : null;
}

function chosenPerson(id) {
  return memberById(id) ? id : '';
}

// updatedAt is when the list last changed (0 = never edited on any device).
function setMembers(list, updatedAt = Date.now()) {
  members = cleanMembers({ list, updatedAt });
  try {
    localStorage.setItem(MEMBERS_KEY, JSON.stringify(members));
  } catch {
    announce('The family list could not be saved on this screen.');
  }
  if (personFilter && !memberById(personFilter)) personFilter = '';
  refreshPersonControls();
  render();
}

function refreshPersonControls() {
  const some = members.list.length > 0;
  for (const select of document.querySelectorAll('#task-person, #edit-person, #rule-person')) {
    const current = select.value;
    select.replaceChildren(new Option('Anyone', ''), ...members.list.map(member => new Option(member.name, member.id)));
    select.value = memberById(current) ? current : '';
  }
  document.querySelector('#task-person').hidden = !some;
  document.querySelector('#edit-person-field').hidden = !some;
  document.querySelector('#rule-person-field').hidden = !some;

  personFilterBar.replaceChildren();
  personFilterBar.hidden = !some;
  if (!some) return;
  const choice = (id, label, color) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `person-chip-button${color ? ` person-${color}` : ''}`;
    button.setAttribute('aria-pressed', String(personFilter === id));
    button.textContent = label;
    button.addEventListener('click', () => {
      personFilter = id;
      refreshPersonControls();
      render();
    });
    return button;
  };
  personFilterBar.append(choice('', 'Everyone', ''), ...members.list.map(member => choice(member.id, member.name, member.color)));
}

function familyRow(member) {
  const row = document.createElement('div');
  row.className = 'family-row';
  row.dataset.id = member.id;
  const swatch = document.createElement('span');
  swatch.className = `swatch person-${member.color}`;
  swatch.setAttribute('aria-hidden', 'true');
  const name = document.createElement('input');
  name.maxLength = 20;
  name.placeholder = 'Name';
  name.value = member.name;
  name.setAttribute('aria-label', 'Name');
  const color = document.createElement('select');
  color.setAttribute('aria-label', 'Colour');
  for (const [key, label] of Object.entries(MEMBER_COLORS)) color.append(new Option(label, key));
  color.value = member.color;
  color.addEventListener('change', () => { swatch.className = `swatch person-${color.value}`; });
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'delete-button';
  remove.textContent = '×';
  remove.setAttribute('aria-label', 'Remove this person');
  remove.addEventListener('click', () => {
    row.remove();
    addMemberButton.disabled = familyRows.children.length >= MAX_MEMBERS;
  });
  row.append(swatch, name, color, remove);
  return row;
}

document.querySelector('#edit-family').addEventListener('click', () => {
  familyRows.replaceChildren(...members.list.map(familyRow));
  addMemberButton.disabled = familyRows.children.length >= MAX_MEMBERS;
  openDialog(familyDialog);
  const first = familyRows.querySelector('input');
  (first || addMemberButton).focus();
});

addMemberButton.addEventListener('click', () => {
  const used = new Set([...familyRows.querySelectorAll('select')].map(select => select.value));
  const color = Object.keys(MEMBER_COLORS).find(key => !used.has(key)) || 'green';
  const row = familyRow({ id: makeId(), name: '', color });
  familyRows.append(row);
  addMemberButton.disabled = familyRows.children.length >= MAX_MEMBERS;
  row.querySelector('input').focus();
});

document.querySelector('#cancel-family').addEventListener('click', () => closeDialog(familyDialog));
document.querySelector('#family-form').addEventListener('submit', event => {
  event.preventDefault();
  const list = [];
  for (const row of familyRows.children) {
    const name = row.querySelector('input').value.trim();
    if (name) list.push({ id: row.dataset.id, name, color: row.querySelector('select').value });
  }
  closeDialog(familyDialog);
  if (JSON.stringify(list) === JSON.stringify(members.list)) return;
  setMembers(list);
  scheduleSync();
});
refreshPersonControls();

// Shopping list: a shared list that syncs to phones like plans do.
const shoppingList = document.querySelector('#shopping-list');
const shoppingInput = document.querySelector('#shopping-input');
const clearBoughtButton = document.querySelector('#clear-bought');

function cleanItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, 60) : '';
  if (typeof raw.id !== 'string' || !raw.id || !text) return null;
  const item = {
    id: raw.id.slice(0, 40),
    text,
    done: raw.done === true,
    updatedAt: Number.isFinite(raw.updatedAt) && raw.updatedAt > 0 ? Math.floor(raw.updatedAt) : 0
  };
  if (raw.deleted === true) item.deleted = true;
  return item;
}

function cleanItems(list) {
  return Array.isArray(list) ? list.map(cleanItem).filter(Boolean).slice(0, 400) : [];
}

function loadShopping() {
  try {
    return cleanItems(JSON.parse(localStorage.getItem(SHOPPING_KEY)));
  } catch {
    return [];
  }
}
let shopping = loadShopping();

function persistShopping() {
  try {
    localStorage.setItem(SHOPPING_KEY, JSON.stringify(shopping));
  } catch {
    announce('The shopping list could not be saved on this screen.');
  }
}

function visibleItems() {
  return shopping.filter(item => !item.deleted).sort((a, b) => Number(a.done) - Number(b.done) || a.updatedAt - b.updatedAt);
}

function renderShopping() {
  const items = visibleItems();
  shoppingList.replaceChildren(...items.map(item => {
    const row = document.createElement('li');
    row.className = `shopping-item${item.done ? ' done' : ''}`;
    const check = document.createElement('button');
    check.type = 'button';
    check.className = 'check-button';
    check.textContent = item.done ? '✓' : '';
    check.setAttribute('aria-label', `${item.done ? 'Not bought yet' : 'Bought'}: ${item.text}`);
    check.addEventListener('click', () => changeItem(item.id, { done: !item.done }));
    const text = document.createElement('span');
    text.className = 'shopping-text';
    text.textContent = item.text;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'delete-button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Remove: ${item.text}`);
    remove.addEventListener('click', () => removeItems([item.id], 'Item removed'));
    row.append(check, text, remove);
    return row;
  }));
  const toBuy = items.filter(item => !item.done).length;
  document.querySelector('#shopping-count').textContent = items.length ? `${toBuy} to buy` : 'Nothing needed yet';
  clearBoughtButton.hidden = !items.some(item => item.done);
}

function saveShopping() {
  persistShopping();
  scheduleSync();
  renderShopping();
}

function changeItem(id, changes) {
  const now = Date.now();
  shopping = shopping.map(item => item.id === id ? { ...item, ...changes, updatedAt: now } : item);
  saveShopping();
}

function removeItems(ids, message) {
  const gone = new Set(ids);
  const now = Date.now();
  shopping = shopping.map(item => gone.has(item.id) && !item.deleted ? { ...item, deleted: true, updatedAt: now } : item);
  saveShopping();
  announce(message);
  showToast(message, () => {
    const back = Date.now();
    shopping = shopping.map(item => gone.has(item.id) && item.deleted ? { id: item.id, text: item.text, done: item.done, updatedAt: back } : item);
    saveShopping();
  });
}

document.querySelector('#shopping-form').addEventListener('submit', event => {
  event.preventDefault();
  const text = shoppingInput.value.trim().slice(0, 60);
  if (!text) {
    shoppingInput.value = '';
    return;
  }
  if (visibleItems().length >= MAX_SHOPPING_ITEMS) {
    announce('The shopping list is full');
    return;
  }
  shopping = [...shopping, { id: makeId(), text, done: false, updatedAt: Date.now() }];
  shoppingInput.value = '';
  saveShopping();
  announce(`Added to the shopping list: ${text}`);
  shoppingInput.focus();
});

clearBoughtButton.addEventListener('click', () => {
  const bought = visibleItems().filter(item => item.done).map(item => item.id);
  if (bought.length) removeItems(bought, 'Bought items cleared');
});
renderShopping();

// Repeating plans: list the rules and let people stop them.
const repeatsDialog = document.querySelector('#repeats-dialog');
const repeatRows = document.querySelector('#repeat-rows');

function describeRule(rule) {
  const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(keyToDate(rule.start));
  const how = rule.repeat === 'weekly' ? `Every ${dayName}` : REPEAT_LABELS[rule.repeat];
  return `${how} at ${formatTime(rule.time)}`;
}

function renderRepeats() {
  repeatRows.replaceChildren();
  const active = rules.filter(rule => !rule.deleted && !(rule.end && rule.end < lastToday));
  if (!active.length) {
    const none = document.createElement('p');
    none.className = 'privacy-note';
    none.textContent = 'No repeating plans yet. Choose how often a plan repeats when you add it.';
    repeatRows.append(none);
    return;
  }
  for (const rule of active) {
    const row = document.createElement('div');
    row.className = 'repeat-row';
    const title = document.createElement('strong');
    title.textContent = rule.title;
    const detail = document.createElement('span');
    detail.className = 'privacy-note';
    detail.textContent = describeRule(rule);
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.className = 'today-button';
    stop.textContent = 'Stop repeating';
    stop.setAttribute('aria-label', `Stop repeating: ${rule.title}`);
    stop.addEventListener('click', () => {
      stopRule(rule.id);
      renderRepeats();
    });
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'today-button';
    edit.textContent = 'Edit';
    edit.setAttribute('aria-label', `Edit repeating plan: ${rule.title}`);
    edit.addEventListener('click', () => openRuleEdit(rule));
    const buttons = document.createElement('div');
    buttons.className = 'repeat-buttons';
    buttons.append(edit, stop);
    row.append(title, detail, buttons);
    repeatRows.append(row);
  }
}

// Stops the plan from today on. Earlier days keep it, so past days still look the same.
function stopRule(id, quiet = false) {
  const rule = rules.find(item => item.id === id);
  if (!rule) return;
  const now = Date.now();
  const yesterday = keyToDate(lastToday);
  yesterday.setDate(yesterday.getDate() - 1);
  const end = dayKey(yesterday);
  const next = end < rule.start ? { ...rule, deleted: true, updatedAt: now } : { ...rule, end, updatedAt: now };
  rules = rules.map(item => item.id === id ? next : item);
  // Days from today on that already stored this plan (it was edited) lose it too.
  for (const key of Object.keys(plansByDay)) {
    if (key < lastToday) continue;
    plansByDay[key] = plansByDay[key].map(plan => plan.id.startsWith(`rec-${id}-`) && !plan.deleted ? { ...plan, deleted: true, updatedAt: now } : plan);
  }
  persistRules();
  persistPlans();
  scheduleSync();
  render();
  if (!quiet) announce('Repeating plan stopped');
}

function firstMatchOnOrAfter(fromKey, weekday) {
  const date = keyToDate(fromKey);
  while (date.getDay() !== weekday) date.setDate(date.getDate() + 1);
  return dayKey(date);
}

// Change a repeating plan from today on. Earlier days keep the old version, so the old rule
// ends and a new rule takes over (a weekly plan stays on its weekday unless it is made
// daily or weekdays).
function replaceRule(id, fields) {
  const old = rules.find(item => item.id === id);
  if (!old) return;
  const from = old.start > lastToday ? old.start : lastToday;
  const weekday = keyToDate(old.repeat === 'weekly' ? old.start : from).getDay();
  const start = fields.repeat === 'weekly' ? firstMatchOnOrAfter(from, weekday) : from;
  stopRule(id, true);
  const rule = cleanRule({ id: makeId(), ...fields, start, updatedAt: Date.now() });
  if (!rule) return;
  rules = [...rules, rule];
  persistRules();
  scheduleSync();
  render();
  announce('Repeating plan updated');
}

const ruleDialog = document.querySelector('#rule-dialog');

function openRuleEdit(rule) {
  document.querySelector('#rule-id').value = rule.id;
  document.querySelector('#rule-title').value = rule.title;
  document.querySelector('#rule-time').value = rule.time;
  document.querySelector('#rule-category').value = rule.category;
  document.querySelector('#rule-repeat').value = rule.repeat;
  document.querySelector('#rule-person').value = chosenPerson(rule.person);
  closeDialog(repeatsDialog);
  openDialog(ruleDialog);
  document.querySelector('#rule-title').focus();
}

document.querySelector('#cancel-rule').addEventListener('click', () => closeDialog(ruleDialog));
document.querySelector('#rule-form').addEventListener('submit', event => {
  event.preventDefault();
  const title = document.querySelector('#rule-title').value.trim();
  const time = document.querySelector('#rule-time').value;
  if (!title || !TIME_PATTERN.test(time)) return;
  const person = chosenPerson(document.querySelector('#rule-person').value);
  closeDialog(ruleDialog);
  replaceRule(document.querySelector('#rule-id').value, {
    title,
    time,
    category: document.querySelector('#rule-category').value,
    repeat: document.querySelector('#rule-repeat').value,
    ...(person ? { person } : {})
  });
});

document.querySelector('#manage-repeats').addEventListener('click', () => {
  renderRepeats();
  openDialog(repeatsDialog);
});
document.querySelector('#close-repeats').addEventListener('click', () => closeDialog(repeatsDialog));

// Export and import plans as a JSON file (a backup, or a way to move plans between screens)
document.querySelector('#export-plans').addEventListener('click', () => {
  const exportedPlans = {};
  for (const key of Object.keys(plansByDay)) {
    exportedPlans[key] = visiblePlans(key).map(plan => ({ id: plan.id, time: plan.time, title: plan.title, category: plan.category, done: plan.done, ...(plan.person ? { person: plan.person } : {}) }));
  }
  const payload = { app: 'fridge-day-planner', version: 1, exportedOn: lastToday, household: householdName.textContent, members: members.list, recurring: rules.filter(rule => !rule.deleted).map(({ updatedAt, deleted, ...rule }) => rule), shopping: visibleItems().map(({ id, text, done }) => ({ id, text, done })), plans: exportedPlans };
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
    const previousVisible = {};
    for (const key of Object.keys(imported)) previousVisible[key] = visiblePlans(key);
    const previousName = householdName.textContent;
    const previousMembers = members.list;
    const previousRules = rules;
    const previousShoppingIds = new Set(shopping.map(item => item.id));
    // Imported days replace the same days here; the replaced plans become tombstones
    // so phone sync removes them from the other devices as well.
    for (const key of Object.keys(imported)) commitDay(key, imported[key].filter(plan => !plan.deleted));
    if (typeof payload.household === 'string' && payload.household.trim()) setHousehold(payload.household);
    const importedMembers = cleanMembers({ list: payload.members, updatedAt: Date.now() });
    if (importedMembers && importedMembers.list.length) setMembers(importedMembers.list);
    const knownRules = new Set(rules.map(rule => rule.id));
    const newRules = cleanRules(payload.recurring).filter(rule => !knownRules.has(rule.id)).map(rule => ({ ...rule, updatedAt: Date.now() }));
    if (newRules.length) {
      rules = [...rules, ...newRules];
      persistRules();
    }
    const knownItems = new Set(shopping.map(item => item.id));
    const newItems = cleanItems(payload.shopping).filter(item => !knownItems.has(item.id)).map(item => ({ ...item, updatedAt: Date.now() }));
    if (newItems.length) {
      shopping = [...shopping, ...newItems];
      persistShopping();
      renderShopping();
    }
    savePlans();
    scheduleSync();
    render();
    showToast(`Imported ${days} ${days === 1 ? 'day' : 'days'} of plans`, () => {
      for (const key of Object.keys(previousVisible)) commitDay(key, previousVisible[key]);
      setHousehold(previousName);
      if (shopping.some(item => !previousShoppingIds.has(item.id) && !item.deleted)) {
        shopping = shopping.map(item => previousShoppingIds.has(item.id) ? item : { ...item, deleted: true, updatedAt: Date.now() });
        persistShopping();
        renderShopping();
      }
      if (rules !== previousRules) {
        // Rules added by the import are removed again, with a tombstone so phones drop them too.
        const keep = new Set(previousRules.map(rule => rule.id));
        rules = rules.map(rule => keep.has(rule.id) ? rule : { ...rule, deleted: true, updatedAt: Date.now() });
        persistRules();
      }
      if (JSON.stringify(previousMembers) !== JSON.stringify(members.list)) setMembers(previousMembers);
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
  document.querySelector('#weather-city').value = (weatherPlace && weatherPlace.name) || '';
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

// ---------------------------------------------------------------------------
// Phone sync (Supabase). Inert unless sync-config.js has a URL and a key.
// Each device keeps its own copy; copies are merged plan by plan (see sync-core.js),
// so the fridge and phones can all edit, even offline, without overwriting each other.
// ---------------------------------------------------------------------------
const SYNC_KEY = 'fridge-day-planner-sync-v1';
const SYNC_POLL_MS = 15000;
const CODE_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const CODE_PATTERN = /^[a-z2-7]{26}$/;
const syncConfig = window.FRIDGE_SYNC || {};
const syncAvailable = Boolean(syncConfig.url && syncConfig.anonKey && window.FridgeSync && window.crypto && typeof crypto.getRandomValues === 'function');
const syncButton = document.querySelector('#sync-button');
const syncDialog = document.querySelector('#sync-dialog');
const syncMessage = document.querySelector('#sync-message');
const syncJoinInput = document.querySelector('#sync-join-code');
const syncInvite = document.querySelector('#sync-invite');
// The household code from a scanned QR code or invite link, waiting for the person to confirm.
let pendingInvite = null;
let syncCode = syncAvailable ? readSyncCode() : null;
let syncState = 'off';
let syncBusy = false;
let syncQueued = false;
let syncTimer = null;
let lastSyncedAt = 0;

function readSyncCode() {
  const code = readSetting(SYNC_KEY);
  return code && CODE_PATTERN.test(code) ? code : null;
}

// Accepts a code typed with spaces, dashes or capitals; returns '' when it is not valid.
function normalizeCode(text) {
  const code = String(text).toLowerCase().replace(/[\s-]/g, '');
  return CODE_PATTERN.test(code) ? code : '';
}

function newCode() {
  const bytes = new Uint8Array(26);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => CODE_ALPHABET[byte & 31]).join('');
}

function formatCode(code) {
  return code.match(/.{1,5}/g).join('-');
}

function inviteLink(code) {
  return `${location.origin}${location.pathname}#join=${code}`;
}

function localDoc() {
  return {
    plans: plansByDay,
    household: householdUpdatedAt > 0 ? { name: householdName.textContent, updatedAt: householdUpdatedAt } : null,
    members: members.updatedAt > 0 ? members : null,
    recurring: rules,
    shopping
  };
}

// Whatever comes back from the server is treated as untrusted and cleaned first.
function remoteDoc(data) {
  const doc = { plans: {}, household: null, members: null, recurring: [], shopping: [] };
  if (data && typeof data === 'object') {
    doc.plans = sanitizePlans(data.plans);
    doc.members = cleanMembers(data.members);
    doc.recurring = cleanRules(data.recurring);
    doc.shopping = cleanItems(data.shopping);
    const household = data.household;
    if (household && typeof household.name === 'string' && household.name.trim() && Number.isFinite(household.updatedAt)) {
      doc.household = { name: household.name.trim().slice(0, 40), updatedAt: household.updatedAt };
    }
  }
  return doc;
}

async function syncRpc(name, body) {
  const headers = { apikey: syncConfig.anonKey, 'Content-Type': 'application/json' };
  // Legacy anon keys are JWTs and go in Authorization too; newer publishable keys are not JWTs.
  if (syncConfig.anonKey.startsWith('eyJ')) headers.Authorization = `Bearer ${syncConfig.anonKey}`;
  const response = await fetch(`${syncConfig.url.replace(/\/+$/, '')}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`Sync request failed (${response.status})`);
  return response.json();
}

function applyMerged(merged) {
  let changed = false;
  if (FridgeSync.canonical({ plans: merged.plans }) !== FridgeSync.canonical({ plans: plansByDay })) {
    plansByDay = merged.plans;
    persistPlans();
    changed = true;
  }
  if (merged.household && merged.household.updatedAt > householdUpdatedAt) {
    setHousehold(merged.household.name, merged.household.updatedAt);
    changed = true;
  }
  if (FridgeSync.canonical({ plans: {}, recurring: merged.recurring }) !== FridgeSync.canonical({ plans: {}, recurring: rules })) {
    rules = cleanRules(merged.recurring);
    persistRules();
    changed = true;
  }
  if (FridgeSync.canonical({ plans: {}, shopping: merged.shopping }) !== FridgeSync.canonical({ plans: {}, shopping })) {
    shopping = cleanItems(merged.shopping);
    persistShopping();
    renderShopping();
    changed = true;
  }
  if (merged.members && merged.members.updatedAt > members.updatedAt) {
    setMembers(merged.members.list, merged.members.updatedAt);
    changed = true;
  }
  if (changed) render();
}

async function syncNow() {
  if (!syncAvailable || !syncCode) return;
  if (syncBusy) {
    syncQueued = true;
    return;
  }
  syncBusy = true;
  setSyncState('syncing');
  let synced = false;
  try {
    for (let attempt = 0; attempt < 4 && !synced; attempt++) {
      const rows = await syncRpc('get_household', { p_code: syncCode });
      const row = Array.isArray(rows) && rows.length ? rows[0] : null;
      const remote = remoteDoc(row && row.data);
      const merged = FridgeSync.mergeDocs(localDoc(), remote, Date.now());
      applyMerged(merged);
      if (row && FridgeSync.canonical(merged) === FridgeSync.canonical(remote)) {
        synced = true;
        break;
      }
      const saved = await syncRpc('put_household', { p_code: syncCode, p_data: FridgeSync.toWire(merged), p_expected_version: row ? Number(row.version) : 0 });
      // null means another device saved first: read again, merge, retry.
      if (saved !== null && saved !== undefined) synced = true;
    }
    if (synced) lastSyncedAt = Date.now();
    setSyncState(synced ? 'ok' : 'offline');
  } catch {
    setSyncState('offline');
  } finally {
    syncBusy = false;
    if (syncQueued) {
      syncQueued = false;
      scheduleSync(300);
    }
  }
}

function scheduleSync(delay = 1500) {
  if (!syncAvailable || !syncCode) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, delay);
}

function syncStateText() {
  if (syncState === 'syncing') return 'Syncing…';
  if (syncState === 'offline') return 'Can’t reach the sync service. Changes stay on this screen and will sync when it is back.';
  if (syncState === 'ok') return `Up to date${lastSyncedAt ? ` · last synced ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(lastSyncedAt))}` : ''}`;
  return 'Not syncing';
}

function setSyncState(state) {
  syncState = state;
  const labels = { off: 'Sync: off', syncing: 'Sync: syncing…', ok: 'Sync: on', offline: 'Sync: offline' };
  syncButton.textContent = labels[state] || labels.off;
  syncButton.setAttribute('aria-pressed', String(Boolean(syncCode)));
  document.querySelector('#sync-state').textContent = syncStateText();
}

// Only the first few characters of a household code are ever shown next to a choice,
// enough to tell two households apart without displaying the whole secret.
function codeHint(code) {
  return `${code.slice(0, 5)}…`;
}

function renderInvite() {
  document.querySelector('#sync-invite-yours').textContent = syncCode
    ? `This screen: household ${codeHint(syncCode)}`
    : 'This screen: not syncing yet';
  document.querySelector('#sync-invite-theirs').textContent = `Invite: household ${codeHint(pendingInvite)}`;
  document.querySelector('#sync-invite-text').textContent = syncCode
    ? 'This screen is in a different household, so nothing is shared yet. Joining switches it: the plans on this screen are replaced by the invite’s plans. Your shopping list, family colours and repeating plans stay and are added to it.'
    : 'Joining links this screen with the invite’s household. The plans here and there are combined.';
}

function renderSyncDialog() {
  const joined = Boolean(syncCode);
  const inviting = Boolean(pendingInvite);
  syncInvite.hidden = !inviting;
  document.querySelector('#sync-off').hidden = joined || inviting;
  document.querySelector('#sync-on').hidden = !joined || inviting;
  if (inviting) {
    renderInvite();
    return;
  }
  if (!joined) return;
  document.querySelector('#sync-code').textContent = formatCode(syncCode);
  const qr = document.querySelector('#sync-qr');
  try {
    qr.innerHTML = window.QR ? QR.toSvg(QR.encode(inviteLink(syncCode))) : '';
  } catch {
    qr.innerHTML = '';
  }
  qr.hidden = !qr.innerHTML;
  document.querySelector('#sync-state').textContent = syncStateText();
}

function joinHousehold(code) {
  if (syncCode && syncCode !== code) {
    // Moving to a different household: leave the old household's plans behind.
    plansByDay = {};
    persistPlans();
    setHousehold(DEFAULT_HOUSEHOLD, 0);
  }
  syncCode = code;
  writeSetting(SYNC_KEY, code);
  syncMessage.textContent = '';
  renderSyncDialog();
  render();
  setSyncState('syncing');
  syncNow();
}

function initSync() {
  syncButton.hidden = !syncAvailable;
  if (!syncAvailable) return;
  setSyncState(syncCode ? 'syncing' : 'off');

  syncButton.addEventListener('click', () => {
    syncMessage.textContent = '';
    renderSyncDialog();
    openDialog(syncDialog);
  });
  document.querySelector('#close-sync').addEventListener('click', () => closeDialog(syncDialog));
  // Closing the window, even with Esc, cancels an invite that was not confirmed.
  syncDialog.addEventListener('close', () => {
    if (pendingInvite) {
      pendingInvite = null;
      renderSyncDialog();
    }
  });
  document.querySelector('#sync-invite-join').addEventListener('click', () => {
    const code = pendingInvite;
    pendingInvite = null;
    if (code) joinHousehold(code);
  });
  document.querySelector('#sync-invite-keep').addEventListener('click', () => {
    pendingInvite = null;
    renderSyncDialog();
    syncMessage.textContent = syncCode
      ? 'Kept. This screen stays in its own household.'
      : 'Not joined. This screen is still not syncing.';
  });
  document.querySelector('#sync-start').addEventListener('click', () => joinHousehold(newCode()));
  document.querySelector('#sync-join').addEventListener('click', () => {
    const code = normalizeCode(syncJoinInput.value);
    if (!code) {
      syncMessage.textContent = 'That code doesn’t look right. It has 26 letters and numbers.';
      return;
    }
    syncJoinInput.value = '';
    joinHousehold(code);
  });
  document.querySelector('#sync-copy').addEventListener('click', async () => {
    const link = inviteLink(syncCode);
    try {
      await navigator.clipboard.writeText(link);
      syncMessage.textContent = 'Invite link copied. Open it on a phone to join.';
    } catch {
      syncMessage.textContent = `Copy this link: ${link}`;
    }
  });
  document.querySelector('#sync-stop').addEventListener('click', () => {
    syncCode = null;
    try { localStorage.removeItem(SYNC_KEY); } catch { /* storage unavailable */ }
    clearTimeout(syncTimer);
    setSyncState('off');
    renderSyncDialog();
    syncMessage.textContent = 'This screen no longer syncs. Its plans stay here.';
  });

  // Opened from an invite link or QR code: #join=<code>. The code stays in the URL fragment,
  // which the browser never sends to any server.
  const match = /^#join=([A-Za-z2-7-]+)$/.exec(location.hash);
  if (match) {
    const code = normalizeCode(match[1]);
    history.replaceState(null, '', location.pathname + location.search);
    syncMessage.textContent = '';
    if (!code) {
      syncMessage.textContent = 'That invite link doesn’t look right. Ask for a new one.';
      renderSyncDialog();
      openDialog(syncDialog);
    } else if (code === syncCode) {
      syncMessage.textContent = 'This screen is already in that household.';
      renderSyncDialog();
      openDialog(syncDialog);
    } else {
      pendingInvite = code;
      renderSyncDialog();
      openDialog(syncDialog);
      document.querySelector('#sync-invite-join').focus();
    }
  }

  if (syncCode) syncNow();
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, SYNC_POLL_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  window.addEventListener('online', () => syncNow());
}

render();
initSync();
if (weatherPlace) showWeatherPlace(weatherPlace);
tickClock();
updateWeather();
setInterval(updateWeather, 30 * 60 * 1000);

// Tells compat.js that the app started.
window.plannerReady = true;
