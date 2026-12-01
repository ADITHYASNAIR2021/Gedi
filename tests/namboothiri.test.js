import assert from 'node:assert/strict';
import test from 'node:test';
import { createPreferences } from '../src/core/preferences.js';
import { NightRun, NIGHTS, SHOT_ORIGIN, WIDTH, aimDirection, chargeState } from '../src/namboothiri/game.js';
import { MAX_CHARGES, POWERUPS, TOOL_LENGTH, bladeAngles, wavePath } from '../src/namboothiri/powers.js';
import { buyCharge, loadCharges, loadProgress, recordNight, saveCharges } from '../src/namboothiri/progress.js';

test('quick shots hit one mosquito, gold shots can hit two, and misses reset the streak', () => {
  const run = new NightRun(0);
  const aim = { x: SHOT_ORIGIN.x, y: 100 };
  run.bugs = [{ id: 1, x: aim.x, y: 420 }, { id: 2, x: aim.x + 25, y: 230 }];
  assert.equal(run.shoot(aim, .14).hits.length, 1);
  assert.equal(run.score, 100);
  assert.equal(run.shoot(aim, .56), null);
  run.time += .26;
  run.bugs.push({ id: 3, x: aim.x - 23, y: 295 }, { id: 4, x: aim.x + 28, y: 172 });
  const goldShot = run.shoot(aim, .56);
  assert.equal(goldShot.perfect, true);
  assert.equal(goldShot.ammoGained, 1);
  assert.deepEqual(goldShot.hits.map(hit => hit.bug.id), [3, 2]);
  assert.equal(run.score, 100 + 165 + 180);
  assert.equal(run.streak, 3);
  run.time += .26;
  assert.equal(run.shoot(aim, .9).hits.length, 0);
  assert.equal(run.streak, 0);
  assert.equal(run.bestStreak, 3);
  assert.equal(chargeState(.42).ready, false);
  assert.equal(chargeState(.43).ready, true);
  assert.equal(chargeState(.77).past, true);
});

test('mosquitoes signal a dive before a bite, and the third bite ends the run once', () => {
  const run = new NightRun(0, () => .5);
  const relevantEvents = [];
  for (let i = 0; i < 1500 && !run.outcome; i++) {
    relevantEvents.push(...run.update(.02).filter(event => ['warning', 'bite', 'lost'].includes(event.type)).map(event => event.type));
  }
  assert.deepEqual(relevantEvents, ['warning', 'bite', 'warning', 'bite', 'warning', 'bite', 'lost']);
  assert.equal(run.bites, 3);
  assert.equal(run.lossCause, 'bites');
  assert.equal(run.shoot({ x: 80, y: 220 }, .56), null);
  assert.deepEqual(run.update(1), []);
});

test('touch padding forgives a small aim offset without changing the shot score', () => {
  const run = new NightRun(0);
  const aim = { x: SHOT_ORIGIN.x, y: 120 };
  run.bugs = [{ id: 1, x: aim.x + 22, y: 260 }];
  assert.equal(run.shoot(aim, .2).hits.length, 0);
  run.time += .26;
  assert.equal(run.shoot(aim, .2, 6).hits.length, 1);
  assert.equal(run.score, 100);
});

test('a final shot can replenish ammo before a dry clip ends the night', () => {
  const run = new NightRun(0);
  const aim = { x: SHOT_ORIGIN.x, y: 180 };
  assert.equal(run.ammo, NIGHTS[0].ammo);
  run.ammo = 1;
  run.bugs = [{ id: 1, x: aim.x, y: 220, supply: true }];
  const refill = run.shoot(aim, .1);
  assert.equal(refill.ammoGained, 3);
  assert.equal(run.ammo, 3);
  for (let shot = 0; shot < 3; shot++) {
    run.update(.26);
    assert.equal(run.shoot(aim, .1).ammoGained, 0);
  }
  assert.equal(run.ammo, 0);
  assert.equal(run.shoot(aim, .56), null);
  assert.deepEqual(run.update(.01), [{ type: 'lost' }]);
  assert.equal(run.lossCause, 'ammo');
  assert.deepEqual(run.update(.02), []);
});

function survive(run, until, perfect = true) {
  let nextShot = 0;
  while (run.time < until && !run.outcome) {
    run.update(.02);
    if (run.time < nextShot) continue;
    const targets = run.bugs.filter(bug => bug.x > 30 && bug.x < 390 && run.time - bug.born > (perfect ? .7 : .42));
    const target = targets.sort((a, b) => a.born + a.hover - b.born - b.hover)[0];
    if (target && run.shoot(target, perfect ? .56 : .1)) nextShot = run.time + (perfect ? .56 : .28);
  }
}

test('the campaign remains clearable while Monsoon rewards charged doubles', () => {
  const totals = [];
  let monsoonReserve;
  for (const [level, night] of NIGHTS.slice(0, 3).entries()) {
    const run = new NightRun(level, () => .5);
    survive(run, night.duration);
    assert.equal(run.outcome, 'cleared');
    assert.equal(run.time, night.duration);
    assert.equal(run.bites, 0);
    assert.ok(run.ammo > 0);
    const roster = night.roster.flatMap(entry => entry.group);
    const shots = roster.length + roster.filter(kind => kind === 'armored').length;
    assert.equal(run.spawned, roster.length);
    assert.equal(night.ammo, Math.ceil(shots * 1.2));
    totals.push(run.hits);
    if (level === 2) monsoonReserve = run.ammo;
  }
  assert.ok(totals[0] < totals[1] && totals[1] < totals[2]);
  const quickShots = new NightRun(2, () => .5);
  survive(quickShots, quickShots.night.duration, false);
  assert.equal(quickShots.outcome, 'cleared');
  assert.ok(quickShots.ammo < monsoonReserve);
});

test('Endless Buzz speeds up and sends larger groups as waves advance', () => {
  const run = new NightRun(3, () => .5);
  const initialAmmo = run.ammo;
  run.update(.55);
  const first = run.bugs[0];
  assert.equal(run.bugs.length, 2);
  assert.equal(first.flight, 'dart');
  const late = new NightRun(3, () => .5);
  late.time = 47.98;
  late.groups = 1;
  assert.deepEqual(late.update(.04).filter(event => event.type === 'wave'), [{ type: 'wave', number: 5, faster: true }]);
  assert.equal(late.ammo, initialAmmo);
  assert.equal(late.bugs.length, 3);
  assert.ok(late.bugs[0].speed > first.speed);
  assert.ok(late.bugs[0].warningTime < first.warningTime);
  survive(run, 36);
  assert.equal(run.outcome, null);
  assert.equal(run.wave, 4);
});

function stillBug(id, x, y, extra = {}) {
  return {
    id, x, y, xHome: x, yHome: y, flight: 'steady', phase: 0, width: 0, height: 0, speed: 1,
    born: -1, entry: .1, hover: 90, warningTime: .7, dive: .9, delay: 0, pullX: 0, pullY: 0,
    leaderId: null, ...extra,
  };
}

test('the campaign introduces all five power carriers and Endless Buzz rotates their drops', () => {
  const discovered = new Set();
  for (const level of [0, 1, 2, 3]) {
    const run = new NightRun(level, () => .5);
    const carriers = [];
    for (let group = 0; group < (run.night.roster?.length ?? POWERUPS.length * 4); group++) {
      run.bugs = [];
      const events = run.update(run.nextSpawn - run.time + .001);
      for (const bug of run.bugs.filter(bug => bug.kind === 'power')) {
        assert.equal(bug.hp, 1);
        assert.equal(bug.supply, false);
        if (!carriers.includes(bug.powerDrop)) {
          assert.ok(events.some(event => event.type === 'carrier' && event.powerDrop === bug.powerDrop));
        }
        carriers.push(bug.powerDrop);
        if (level < 3) discovered.add(bug.powerDrop);
      }
    }
    if (level === 0) assert.equal(carriers[0], 'wave');
    if (level === 3) assert.deepEqual(carriers, POWERUPS.map(power => power.id));
  }
  assert.deepEqual([...discovered].sort(), POWERUPS.map(power => power.id).sort());
});

test('a carrier adds its own charge immediately, respects capacity, and can rescue the last round', () => {
  const target = { x: SHOT_ORIGIN.x, y: 200 };
  const run = new NightRun(0, () => .5, { slow: MAX_CHARGES });
  run.ammo = 2;
  run.bugs = [stillBug(1, target.x, target.y, { powerDrop: 'slow' })];
  assert.equal(run.shoot(target, .1).hits[0].chargeGained, false);
  assert.equal(run.charges.slow, MAX_CHARGES);
  run.update(.26);
  run.bugs = [stillBug(2, target.x, target.y, { powerDrop: 'wave' })];
  const shot = run.shoot(target, .1);
  assert.equal(shot.hits[0].powerDrop, 'wave');
  assert.equal(shot.hits[0].chargeGained, true);
  assert.equal(run.ammo, 0);
  run.update(.025);
  assert.equal(run.outcome, null);
  assert.ok(run.usePower('wave', target));
  assert.equal(run.charges.wave, 0);
});

test('Sine Wave pierces on the way out and after bouncing twice, then releases the power slot', () => {
  const run = new NightRun(0, () => .5, { wave: 2 });
  run.nextSpawn = 90;
  run.ammo = 0;
  const target = { x: 400, y: 300 };
  const { points, contacts } = wavePath(aimDirection(target));
  assert.equal(contacts, 3);
  const contactsAt = points.flatMap((point, i) => Math.min(Math.abs(point.x), Math.abs(point.x - WIDTH), Math.abs(point.y)) < .0001 ? [i] : []);
  assert.equal(contactsAt.length, 3);
  const near = points[12];
  const far = points[contactsAt[1] + 18];
  run.bugs = [stillBug(1, near.x, near.y, { powerDrop: 'saber' }), stillBug(2, far.x, far.y, { supply: true })];
  const wave = run.usePower('wave', target);
  assert.equal(run.charges.wave, 1);
  assert.equal(run.usePower('wave', target), null);
  const hits = [];
  while (run.time <= wave.duration + .02) {
    hits.push(...run.update(.02).filter(event => event.type === 'power-hit'));
  }
  assert.deepEqual(hits.map(event => event.hit.bug.id), [1, 2]);
  assert.equal(hits[0].hit.chargeGained, true);
  assert.equal(run.charges.saber, 1);
  assert.equal(run.ammo, 3);
  assert.equal(run.outcome, null);
  assert.equal(run.canUsePower('wave'), true);
});

test('blade arcs have distinct reach and armor needs a separate strike', () => {
  const run = new NightRun(0, () => .5, { saber: 1, twin: 1 });
  run.nextSpawn = 90;
  const target = { x: SHOT_ORIGIN.x, y: 160 };
  const armor = stillBug(0, SHOT_ORIGIN.x, SHOT_ORIGIN.y - 230, { kind: 'armored', hp: 2 });
  run.bugs = [armor];
  const saber = run.usePower('saber', target);
  assert.equal(saber.reach, WIDTH * .6);
  for (let i = 0; i < 40; i++) run.update(.02);
  assert.equal(armor.hp, 1);
  assert.equal(run.hits, 0);
  assert.equal(run.shoot(target, .56).hits[0].cracked, undefined);
  const twin = run.usePower('twin', target);
  assert.equal(twin.reach, TOOL_LENGTH * 5);
  const [left, right] = bladeAngles(twin, twin.born + .5);
  run.bugs = [left, right].map((angle, i) => stillBug(i + 1, SHOT_ORIGIN.x + Math.cos(angle) * 105, SHOT_ORIGIN.y + Math.sin(angle) * 105));
  for (let i = 0; i < 10; i++) run.update(.02);
  assert.equal(run.bugs.length, 2);
  for (let i = 0; i < 25; i++) run.update(.02);
  assert.equal(run.hits, 3);
});

test('Slow Swarm affects existing targets and Lantern Lure groups nearby mosquitoes', () => {
  const run = new NightRun(0, () => .5, { lantern: 1, slow: 1 });
  run.nextSpawn = 90;
  const center = { x: 210, y: 230 };
  const near = stillBug(1, 130, 230);
  const far = stillBug(2, 400, 230);
  run.bugs = [near, far];
  run.usePower('slow', center);
  const late = stillBug(3, 30, 255);
  run.bugs.push(late);
  run.update(.31);
  const lure = run.usePower('lantern', center);
  assert.equal(lure.duration, 2);
  for (let i = 0; i < 30; i++) run.update(.02);
  assert.ok(near.x > 200);
  assert.equal(far.x, 400);
  assert.ok(far.delay > .5);
  assert.equal(late.delay, 0);
  while (run.time < 4) run.update(.02);
  assert.deepEqual(run.powers, {});
  assert.ok(near.x < 135);
});

test('zapping a swarm leader briefly clusters both surviving followers', () => {
  const run = new NightRun(2, () => .5);
  run.nextSpawn = 90;
  const leader = stillBug(1, SHOT_ORIGIN.x, 210, { kind: 'leader' });
  const followers = [145, 313].map((x, i) => stillBug(i + 2, x, 240, { leaderId: 1, formation: i ? 1 : -1 }));
  run.bugs = [leader, ...followers];
  assert.equal(run.shoot(leader, .1).hits[0].bug, leader);
  for (let i = 0; i < 18; i++) run.update(.02);
  assert.equal(run.bugs.length, 2);
  assert.ok(Math.abs(followers[0].x - followers[1].x) < 40);
  assert.ok(followers.every(bug => bug.leaderId === null));
});

test('night scores and unlocks persist separately from Gedi saves and shared preferences', () => {
  const previousStorage = globalThis.localStorage;
  const gedi = JSON.stringify({ best: 780, settings: { sound: false, voice: true, theri: false } });
  const storage = new Map([['gedi.save.v1', gedi]]);
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  try {
    const first = createPreferences();
    const second = createPreferences();
    assert.equal(first.settings.theri, false);
    assert.equal(first.settings.sound, false);
    first.set('theri', true);
    second.set('voice', false);
    first.refresh();
    assert.equal(first.settings.theri, true);
    assert.equal(first.settings.voice, false);
    const progress = loadProgress();
    const win = recordNight({ level: 0, score: 1000, outcome: 'cleared' }, progress);
    assert.equal(win.best, true);
    recordNight({ level: 1, score: 600, outcome: 'lost' }, win.progress);
    assert.deepEqual(loadProgress(), { unlocked: 1, bests: [1000, 600, 0, 0] });
    const charges = loadCharges();
    assert.equal(buyCharge(charges, 3, 'twin'), 3);
    assert.equal(buyCharge(charges, 4, 'wave'), 1);
    assert.equal(charges.wave, 1);
    assert.equal(buyCharge(charges, 15, 'wave'), 12);
    assert.equal(buyCharge(charges, 12, 'wave'), 9);
    assert.equal(buyCharge(charges, 9, 'wave'), 9);
    saveCharges(charges);
    assert.equal(loadCharges().wave, 3);
    assert.equal(storage.get('gedi.save.v1'), gedi);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});
