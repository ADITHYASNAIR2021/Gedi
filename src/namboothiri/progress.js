import { NIGHTS } from './game.js';
import { POWER_BY_ID, addCharge, newCharges } from './powers.js';

const KEY = 'namboothiri.save.v1';
export const POWER_KEY = 'namboothiri.charges.v1';
const nonnegative = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;

export function loadProgress() {
  let data;
  try { data = JSON.parse(localStorage.getItem(KEY)); } catch { /* Start fresh if storage is unavailable. */ }
  return {
    unlocked: Math.min(NIGHTS.length - 1, nonnegative(data?.unlocked)),
    bests: NIGHTS.map((_, i) => nonnegative(data?.bests?.[i])),
  };
}

export function recordNight(run, session) {
  const stored = loadProgress();
  const progress = {
    unlocked: Math.max(stored.unlocked, session.unlocked),
    bests: stored.bests.map((score, i) => Math.max(score, session.bests[i])),
  };
  const best = run.score > progress.bests[run.level];
  if (best) progress.bests[run.level] = run.score;
  if (run.outcome === 'cleared') progress.unlocked = Math.max(progress.unlocked, Math.min(NIGHTS.length - 1, run.level + 1));
  try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch { /* This visit can still continue. */ }
  return { progress, best };
}

export function loadCharges(fallback) {
  try {
    const saved = localStorage.getItem(POWER_KEY);
    return newCharges(saved === null ? fallback : JSON.parse(saved));
  } catch {
    return newCharges(fallback);
  }
}

export function saveCharges(charges) {
  try { localStorage.setItem(POWER_KEY, JSON.stringify(charges)); } catch { /* Keep this visit playable. */ }
}

export function buyCharge(charges, budget, id) {
  const power = POWER_BY_ID[id];
  if (!power || budget < power.cost || !addCharge(charges, id)) return budget;
  return budget - power.cost;
}
