// Merge logic for phone sync. Pure functions with no DOM or network access, so they
// run in the browser and in Node tests.
//
// A document is { plans: { 'YYYY-MM-DD': [plan, ...] }, household: { name, updatedAt } | null,
// members: { list: [{ id, name, color }], updatedAt } | null }.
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

  function byId(a, b) {
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }

  // True when plan `a` should replace plan `b`. Symmetric, so merge order never matters.
  function stamp(plan) {
    return Number(plan.updatedAt) || 0;
  }

  function wins(a, b) {
    // Compare normalised times: a plan with no updatedAt counts as 0, never as "undefined".
    if (stamp(a) !== stamp(b)) return stamp(a) > stamp(b);
    if (Boolean(a.deleted) !== Boolean(b.deleted)) return Boolean(a.deleted);
    return JSON.stringify(normalizePlan(a)) > JSON.stringify(normalizePlan(b));
  }

  function mergePlanLists(a, b) {
    const merged = new Map();
    for (const plan of [...a, ...b]) {
      const current = merged.get(plan.id);
      if (!current || wins(plan, current)) merged.set(plan.id, plan);
    }
    return [...merged.values()].sort(byId);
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
      members: mergeMembers(local.members, remote.members)
    };
  }

  // A stable string for a document, used to tell whether two copies are identical.
  function canonical(doc) {
    const days = {};
    for (const key of Object.keys(doc.plans || {}).sort()) {
      days[key] = doc.plans[key].map(normalizePlan).sort(byId);
    }
    const household = doc.household ? { name: doc.household.name, updatedAt: Number(doc.household.updatedAt) || 0 } : null;
    return JSON.stringify({ plans: days, household, members: normalizeMembers(doc.members) });
  }

  // The plain object that is stored remotely.
  function toWire(doc) {
    return JSON.parse(canonical(doc));
  }

  const api = { TOMBSTONE_MS, mergePlanLists, mergeDays, mergeHousehold, mergeMembers, mergeDocs, canonical, toWire };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FridgeSync = api;
}(typeof self !== 'undefined' ? self : this));
