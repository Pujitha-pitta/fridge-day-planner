// Merge logic for phone sync. Pure functions with no DOM or network access, so they
// run in the browser and in Node tests.
//
// A document is { plans: { 'YYYY-MM-DD': [plan, ...] }, household: { name, updatedAt } | null,
// members: { list: [{ id, name, color }], updatedAt } | null,
// recurring: [rule, ...] }. A rule ({ id, title, time, category, repeat, start, end?, person?,
// updatedAt, deleted? }) makes a plan appear on every matching day; like plans, rules merge
// one by one with the newest change winning.
// Every plan carries an id and an updatedAt time. Removing a plan leaves a tombstone
// ({ ..., deleted: true }) so the removal also reaches the other devices. For each
// plan id the newest version wins, so edits made on different devices at different
// times are all kept instead of one device overwriting the other.
(function (root) {
  'use strict';

  const TOMBSTONE_MS = 30 * 24 * 60 * 60 * 1000;

  function normalizePlan(plan) {
    const out = {
      id: plan.id,
      time: plan.time,
      title: plan.title,
      category: plan.category,
      done: plan.done === true,
      updatedAt: Number(plan.updatedAt) || 0
    };
    if (typeof plan.person === 'string' && plan.person) out.person = plan.person;
    if (plan.deleted === true) out.deleted = true;
    return out;
  }

  function normalizeRule(rule) {
    const out = {
      id: rule.id,
      title: rule.title,
      time: rule.time,
      category: rule.category,
      repeat: rule.repeat,
      start: rule.start,
      updatedAt: Number(rule.updatedAt) || 0
    };
    if (rule.end) out.end = rule.end;
    if (typeof rule.person === 'string' && rule.person) out.person = rule.person;
    if (rule.deleted === true) out.deleted = true;
    return out;
  }

  // A shopping list item: { id, text, done, updatedAt, deleted? }. Merged like plans.
  function normalizeItem(item) {
    const out = { id: item.id, text: item.text, done: item.done === true, updatedAt: Number(item.updatedAt) || 0 };
    if (item.deleted === true) out.deleted = true;
    return out;
  }

  function byId(a, b) {
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }

  // True when plan `a` should replace plan `b`. Symmetric, so merge order never matters.
  function stamp(plan) {
    return Number(plan.updatedAt) || 0;
  }

  function wins(a, b, norm = normalizePlan) {
    // Compare normalised times: a plan with no updatedAt counts as 0, never as "undefined".
    if (stamp(a) !== stamp(b)) return stamp(a) > stamp(b);
    if (Boolean(a.deleted) !== Boolean(b.deleted)) return Boolean(a.deleted);
    return JSON.stringify(norm(a)) > JSON.stringify(norm(b));
  }

  function mergeById(a, b, norm) {
    const merged = new Map();
    for (const item of [...a, ...b]) {
      const current = merged.get(item.id);
      if (!current || wins(item, current, norm)) merged.set(item.id, item);
    }
    return [...merged.values()].sort(byId);
  }

  function mergePlanLists(a, b) {
    return mergeById(a, b, normalizePlan);
  }

  function mergeRules(a, b) {
    return mergeById(a || [], b || [], normalizeRule);
  }

  function mergeShopping(a, b, now) {
    return mergeById(a || [], b || [], normalizeItem)
      .filter(item => !(item.deleted && stamp(item) > 0 && now - stamp(item) > TOMBSTONE_MS));
  }

  function mergeDays(local, remote, now) {
    const result = {};
    const keys = new Set([...Object.keys(local || {}), ...Object.keys(remote || {})]);
    for (const key of [...keys].sort()) {
      result[key] = mergePlanLists((local && local[key]) || [], (remote && remote[key]) || [])
        .filter(plan => !(plan.deleted && stamp(plan) > 0 && now - stamp(plan) > TOMBSTONE_MS));
    }
    return result;
  }

  function mergeHousehold(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
    return a.name >= b.name ? a : b;
  }

  function normalizeMembers(members) {
    if (!members || !Array.isArray(members.list)) return null;
    return {
      list: members.list.map(m => ({ id: m.id, name: m.name, color: m.color })),
      updatedAt: Number(members.updatedAt) || 0
    };
  }

  // The whole family list is one value: the most recently edited copy wins.
  function mergeMembers(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    if (stamp(a) !== stamp(b)) return stamp(a) > stamp(b) ? a : b;
    return JSON.stringify(normalizeMembers(a)) >= JSON.stringify(normalizeMembers(b)) ? a : b;
  }

  function mergeDocs(local, remote, now) {
    return {
      plans: mergeDays(local.plans, remote.plans, now),
      household: mergeHousehold(local.household, remote.household),
      members: mergeMembers(local.members, remote.members),
      recurring: mergeRules(local.recurring, remote.recurring),
      shopping: mergeShopping(local.shopping, remote.shopping, now)
    };
  }

  // A stable string for a document, used to tell whether two copies are identical.
  function canonical(doc) {
    const days = {};
    for (const key of Object.keys(doc.plans || {}).sort()) {
      days[key] = doc.plans[key].map(normalizePlan).sort(byId);
    }
    const household = doc.household ? { name: doc.household.name, updatedAt: Number(doc.household.updatedAt) || 0 } : null;
    const recurring = (doc.recurring || []).map(normalizeRule).sort(byId);
    const shopping = (doc.shopping || []).map(normalizeItem).sort(byId);
    return JSON.stringify({ plans: days, household, members: normalizeMembers(doc.members), recurring, shopping });
  }

  // The plain object that is stored remotely.
  function toWire(doc) {
    return JSON.parse(canonical(doc));
  }

  const api = { TOMBSTONE_MS, mergePlanLists, mergeDays, mergeHousehold, mergeMembers, mergeRules, mergeShopping, mergeDocs, canonical, toWire };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FridgeSync = api;
}(typeof self !== 'undefined' ? self : this));
