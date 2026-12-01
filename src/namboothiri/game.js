import { POWERUPS, POWER_BY_ID, LURE_RADIUS, ROOM, WAVE_SPEED, addCharge, bladeAngles, bladeSwing, nearSegment, newCharges, wavePath } from './powers.js';

export const { width: WIDTH, height: HEIGHT, origin: SHOT_ORIGIN } = ROOM;
const FACE = { x: 133, y: 521 };
const CHARGE_START = .43;
const CHARGE_END = .76;
const SHOT_COOLDOWN = .25;
const SUPPLY_AMMO = 3;
const NIGHT_CARRIERS = [
  { 1: 'wave', 5: 'slow' },
  { 1: 'lantern', 7: 'saber' },
  { 1: 'twin', 5: 'wave', 9: 'saber' },
];

export const NIGHTS = [
  { name: 'Lights Out', detail: 'Steady fliers and ammo carriers', duration: 34, interval: 3.6, batch: 1, flights: ['steady', 'steady', 'steady', 'sweep'] },
  { name: 'Ceiling Fan', detail: 'Darters and armored mosquitoes', duration: 38, interval: 2.9, batch: 1, flights: ['sweep', 'dart', 'sweep'] },
  { name: 'Monsoon Night', detail: 'Swarm leaders and low passes', duration: 42, interval: 3.4, batch: 2, flights: ['sweep', 'dart', 'dart'] },
  { name: 'Endless Buzz', detail: 'Escalating swarms', duration: Infinity, ammo: 15, interval: 2.9, cap: 4, batch: 2, flights: ['dart', 'sweep', 'dart', 'steady'] },
].map((night, level) => {
  if (night.duration === Infinity) return night;
  const roster = [];
  let shots = 0;
  for (let time = .55; time <= night.duration - 5.5;) {
    const pressure = Math.floor(time * 3 / night.duration);
    const group = groupTypes(night, level, roster.length, pressure);
    roster.push({ time, pressure, group });
    shots += group.length + Number(group.includes('armored'));
    time += spawnInterval(night, pressure);
  }
  return { ...night, roster, ammo: Math.ceil(shots * 1.2) };
});

export const SPECIAL_NOTICES = {
  supply: 'Gold carrier · +3 ammo when zapped',
  dart: 'Darter · fire during its pause',
  armored: 'Armored mosquito · break the shell, then zap',
  leader: 'Swarm leader · zap it to bunch up its followers',
  ceiling: 'Ceiling swarm · a good angle for Sine Wave',
  sweep: 'One-sided swarm · in Light Saber range',
  low: 'Low pass from both sides · try Twin Blades',
};

function spawnInterval(night, pressure) {
  return Math.max(night.duration === Infinity ? 1.35 : 2.15, night.interval - pressure * .33);
}

function groupTypes(night, level, index, pressure, limit = Infinity) {
  const surge = level === 0 ? pressure >= 2 && index % 3 === 2 : pressure > 0 && index % 2 === 1;
  const leader = level >= 2 && index % 4 === 3 && limit >= 3;
  if (leader) return ['leader', 'follower', 'follower'];
  const ceilingPair = level === 1 && index === 1;
  const group = Array(Math.min(limit, night.batch + Number(surge || ceilingPair))).fill('normal');
  if (index % 4 === 2) group[0] = 'supply';
  if (level >= 1 && index >= 4 && index % 4 === 0) group[0] = 'armored';
  if (night.duration === Infinity && index % 4 === 1 && group.length > 1) group[1] = 'supply';
  const powerDrop = night.duration === Infinity && index % 4 === 1
    ? POWERUPS[Math.floor(index / 4) % POWERUPS.length].id
    : NIGHT_CARRIERS[level]?.[index];
  const slot = group.indexOf('normal');
  if (powerDrop && slot !== -1) group[slot] = powerDrop;
  return group;
}

const FLIGHTS = {
  steady: { width: 39, height: 21, speed: 1.25, hover: 4.8, warning: .72, dive: .92 },
  sweep: { width: 144, height: 33, speed: 2.05, hover: 4.35, warning: .64, dive: .79 },
  dart: { width: 96, height: 59, speed: 2.65, hover: 3.75, warning: .59, dive: .7 },
};

export function chargeState(held) {
  return {
    fill: Math.min(1, held / CHARGE_END),
    ready: held >= CHARGE_START && held <= CHARGE_END,
    past: held > CHARGE_END,
  };
}

export function aimDirection(target) {
  const x = target.x - SHOT_ORIGIN.x;
  const y = Math.min(-8, target.y - SHOT_ORIGIN.y);
  const length = Math.hypot(x, y);
  return { x: x / length, y: y / length };
}

function orbit(bug, age) {
  const phase = age * bug.speed + bug.phase;
  const isDart = bug.flight === 'dart';
  const heading = isDart ? phase - .47 * Math.sin(phase * 2) : phase;
  return {
    x: bug.xHome + Math.sin(heading) * bug.width,
    y: bug.yHome + Math.sin(heading * (isDart ? 1.5 : .79) + bug.phase) * bug.height,
    facing: Math.cos(heading) < 0 ? -1 : 1,
    dashReady: isDart && Math.cos(phase * 2) > .9,
  };
}

function move(bug, time) {
  const age = time - bug.born - bug.delay;
  const warningAge = age - bug.hover;
  if (age < bug.entry) {
    const start = orbit(bug, 0);
    const p = 1 - (1 - age / bug.entry) ** 2;
    return { x: bug.edge + (start.x - bug.edge) * p, y: start.y - Math.sin(p * Math.PI) * 34, facing: bug.side };
  }
  if (warningAge < 0) return { ...orbit(bug, age - bug.entry), warning: false };
  const perch = orbit(bug, bug.hover - bug.entry);
  const facing = Math.sign(FACE.x - perch.x) || 1;
  if (warningAge < bug.warningTime) {
    return { ...perch, x: perch.x + Math.sin(age * 47) * 3 * Math.sin(warningAge * Math.PI / bug.warningTime), facing, warning: true };
  }
  const p = Math.min(1, (warningAge - bug.warningTime) / bug.dive) ** 1.5;
  return {
    x: perch.x + (FACE.x - perch.x) * p + Math.sin(p * Math.PI) * 19 * facing,
    y: perch.y + (FACE.y - perch.y) * p,
    facing, warning: true,
  };
}

export class NightRun {
  constructor(level, random = Math.random, charges) {
    this.level = level;
    this.night = NIGHTS[level];
    this.random = random;
    this.time = 0;
    this.nextSpawn = .55;
    this.lastShot = -Infinity;
    this.score = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.hits = 0;
    this.shots = 0;
    this.landedShots = 0;
    this.bites = 0;
    this.ammo = this.night.ammo;
    this.spawned = 0;
    this.groups = 0;
    this.bugs = [];
    this.charges = newCharges(charges);
    this.powers = {};
    this.lastPower = -Infinity;
    this.seenSpecials = new Set();
    this.outcome = null;
    this.lossCause = null;
  }

  get wave() {
    const { duration } = this.night;
    if (duration === Infinity) return 1 + Math.floor(this.time / 12);
    return Math.min(3, 1 + Math.floor(this.time * 3 / duration));
  }

  get readyToFire() {
    return !this.outcome && this.ammo > 0 && this.time - this.lastShot >= SHOT_COOLDOWN;
  }

  get hasAttack() {
    return POWERUPS.some(power => power.attack && (this.charges[power.id] || this.powers[power.id]));
  }

  spawn(events) {
    const { night } = this;
    const pressure = Math.min(7, this.wave - 1);
    if (night.roster) {
      const { time, group, pressure: groupPressure } = night.roster[this.groups];
      this.spawnGroup(group, time, groupPressure, events);
      this.nextSpawn = night.roster[this.groups]?.time ?? Infinity;
      return;
    }
    const available = night.cap + Math.min(pressure, 4) - this.bugs.length;
    if (available > 0) {
      const group = groupTypes(night, this.level, this.groups, pressure, available);
      this.spawnGroup(group, this.time, pressure, events);
      this.nextSpawn = this.time + spawnInterval(night, pressure);
    } else {
      this.nextSpawn = this.time + .2;
    }
  }

  spawnGroup(group, time, pressure, events) {
    const groupIndex = this.groups++;
    const entrySide = groupIndex % 2 === 0 ? 1 : -1;
    const leaderId = group[0] === 'leader' ? this.spawned : null;
    const ceiling = this.level === 1 && groupIndex === 1;
    const sweep = this.level === 2 && groupIndex === 0;
    const low = this.level >= 2 && groupIndex % 4 === 1;
    let newCarrier;
    for (const [i, type] of group.entries()) {
      const powerDrop = POWER_BY_ID[type]?.id;
      const kind = powerDrop ? 'power' : type;
      const id = this.spawned++;
      const side = i % 2 && leaderId === null && !sweep ? -entrySide : entrySide;
      const flight = this.level === 0 && pressure === 0 ? 'steady' : this.night.flights[id % this.night.flights.length];
      const profile = FLIGHTS[flight];
      const steady = flight === 'steady';
      const speedUp = this.level * .13 + pressure * .09;
      let yHome = id === 0 && steady ? 248 : 140 + this.random() * 153 + i * 19;
      if (ceiling) yHome = 107 + i * 21;
      if (sweep) yHome = 342 + i * 32;
      if (low) yHome = 432 + i * 12;
      const bug = {
        id, side, flight, kind, powerDrop, supply: kind === 'supply', hp: kind === 'armored' ? 2 : 1,
        leaderId: kind === 'follower' ? leaderId : null, formation: i === 1 ? -1 : 1,
        born: time + i * .16, edge: side === 1 ? -26 : WIDTH + 26, delay: 0, pullX: 0, pullY: 0,
        xHome: steady ? 130 + id % 3 * 77 : 210 - side * (flight === 'dart' ? 46 : 12),
        yHome,
        width: low ? Math.min(92, profile.width) : profile.width,
        height: low ? Math.min(24, profile.height) : profile.height,
        phase: steady ? 0 : -side * Math.PI / 2 + (i === 2 ? .75 : 0),
        speed: profile.speed * (1 + speedUp),
        entry: Math.max(.36, .85 - this.level * .05 - pressure * .045),
        hover: Math.max(1.65, profile.hover + i * .26 - this.level * .18 - pressure * .24),
        warningTime: Math.max(.29, profile.warning - this.level * .045 - pressure * .049),
        dive: Math.max(.32, profile.dive - this.level * .05 - pressure * .057),
      };
      Object.assign(bug, move(bug, bug.born));
      this.bugs.push(bug);
      const special = kind === 'normal' && flight === 'dart' ? 'dart' : kind;
      if (SPECIAL_NOTICES[special] && !this.seenSpecials.has(special)) {
        this.seenSpecials.add(special);
        events.push({ type: 'special', special });
      }
      if (powerDrop && !this.seenSpecials.has(powerDrop)) {
        this.seenSpecials.add(powerDrop);
        newCarrier = powerDrop;
      }
    }
    if (newCarrier) events.push({ type: 'carrier', powerDrop: newCarrier });
    const tactic = ceiling && this.charges.wave ? 'ceiling'
      : sweep && this.charges.saber ? 'sweep'
      : low && this.charges.twin ? 'low' : null;
    if (tactic && !newCarrier && !this.seenSpecials.has(tactic)) {
      this.seenSpecials.add(tactic);
      events.push({ type: 'special', special: tactic });
    }
  }

  canUsePower(id) {
    return !this.outcome && this.charges[id] > 0 && !this.powers[id] && this.time - this.lastPower >= .3;
  }

  usePower(id, target) {
    if (!this.canUsePower(id)) return null;
    const direction = aimDirection(target);
    const effect = { id, born: this.time, duration: 0 };
    switch (id) {
      case 'wave': {
        const path = wavePath(direction);
        Object.assign(effect, path, { index: 0, duration: path.distance / WAVE_SPEED + .16 });
        break;
      }
      case 'saber':
      case 'twin':
        Object.assign(effect, bladeSwing(id, direction, this.time));
        break;
      case 'lantern':
        Object.assign(effect, { x: Math.max(15, Math.min(WIDTH - 15, target.x)), y: Math.max(15, Math.min(SHOT_ORIGIN.y - 35, target.y)), duration: 2 });
        break;
      case 'slow':
        effect.duration = 3;
        for (const bug of this.bugs) {
          if (this.time >= bug.born && bug.x > 0 && bug.x < WIDTH && bug.y > 0 && bug.y < HEIGHT) {
            bug.slowUntil = this.time + effect.duration;
          }
        }
        break;
    }
    if (POWER_BY_ID[id].attack) effect.struck = new Set();
    this.charges[id]--;
    this.lastPower = this.time;
    this.powers[id] = effect;
    return effect;
  }

  moveBugs(previous, dt, events) {
    const lantern = this.powers.lantern;
    for (const bug of this.bugs) {
      if (this.time < bug.born) continue;
      const wasWarning = bug.warning;
      const slowed = Math.max(0, Math.min(dt, (bug.slowUntil ?? 0) - previous));
      const clustered = Math.max(0, Math.min(dt, (bug.clusterUntil ?? 0) - previous));
      const lured = lantern && this.time - lantern.born < lantern.duration
        && Math.hypot(bug.x - lantern.x, bug.y - lantern.y) <= LURE_RADIUS;
      bug.delay += Math.max(slowed * .65, clustered * .82, lured ? dt * .66 : 0);
      Object.assign(bug, move(bug, this.time));
      const leader = bug.leaderId === null ? null : this.bugs.find(other => other.id === bug.leaderId);
      if (leader && !leader.warning && !bug.warning && this.time - bug.born > bug.entry) {
        const spread = bug.formation * (36 + Math.sin(this.time * 5) * 6);
        bug.x = Math.max(14, Math.min(WIDTH - 14, leader.x + spread));
        bug.y = leader.y + 22 + bug.formation * 12;
      }
      const goal = lured ? lantern : clustered ? bug.cluster : null;
      const blend = 1 - Math.exp(-dt * (goal ? 7 : bug.warning ? 11 : 4));
      bug.pullX += ((goal ? goal.x - bug.x : 0) - bug.pullX) * blend;
      bug.pullY += ((goal ? goal.y - bug.y : 0) - bug.pullY) * blend;
      bug.x += bug.pullX;
      bug.y += bug.pullY;
      if (!wasWarning && bug.warning) events.push({ type: 'warning', x: bug.x, y: bug.y });
    }
  }

  strike(bug, perfect, power = false) {
    if ((bug.hp ?? 1) > 1) {
      bug.hp--;
      this.score += 25;
      return { bug, points: 25, cracked: true, supplyAmmo: 0 };
    }
    bug.defeated = true;
    if (bug.kind === 'leader') {
      for (const other of this.bugs) {
        if (other.leaderId !== bug.id || other.defeated) continue;
        other.leaderId = null;
        other.clusterUntil = this.time + .9;
        other.cluster = { x: bug.x + other.formation * 13, y: bug.y + 9 };
      }
    }
    this.streak++;
    this.hits++;
    const points = (power ? 125 : perfect ? 150 : 100) + Math.min(this.streak - 1, 9) * 15;
    const supplyAmmo = bug.supply ? SUPPLY_AMMO : 0;
    const powerDrop = bug.powerDrop;
    const chargeGained = Boolean(powerDrop && addCharge(this.charges, powerDrop));
    this.score += points;
    this.ammo += supplyAmmo;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    return { bug, points, supplyAmmo, powerDrop, chargeGained };
  }

  advancePowers(previous, events) {
    for (const effect of Object.values(this.powers)) {
      if (effect.struck) {
        const lastIndex = effect.index;
        let angles;
        if (effect.id === 'wave') {
          const front = (this.time - effect.born) * WAVE_SPEED;
          while (effect.index < effect.points.length - 1 && effect.points[effect.index].distance < front) effect.index++;
        } else if (this.time >= effect.born + effect.windup && previous <= effect.born + effect.windup + effect.sweep) {
          const before = bladeAngles(effect, previous);
          const after = bladeAngles(effect, this.time);
          angles = [];
          for (const [i, end] of after.entries()) {
            const steps = Math.max(1, Math.ceil(Math.abs(end - before[i]) / .055));
            for (let step = 0; step <= steps; step++) angles.push(before[i] + (end - before[i]) * step / steps);
          }
        }
        if (angles || effect.index > lastIndex) {
          for (const bug of this.bugs) {
            if (bug.defeated || bug.born > this.time || bug.x < 5 || bug.x > WIDTH - 5 || effect.struck.has(bug.id)) continue;
            let hit = false;
            if (angles) {
              const x = bug.x - SHOT_ORIGIN.x;
              const y = bug.y - SHOT_ORIGIN.y;
              if (x * x + y * y <= (effect.reach + 17) ** 2) {
                hit = angles.some(angle => nearSegment(x, y, 0, 0, Math.cos(angle) * effect.reach, Math.sin(angle) * effect.reach, 17));
              }
            } else {
              for (let i = lastIndex; i < effect.index && !hit; i++) {
                const a = effect.points[i];
                const b = effect.points[i + 1];
                hit = nearSegment(bug.x, bug.y, a.x, a.y, b.x, b.y, 18);
              }
            }
            if (!hit) continue;
            effect.struck.add(bug.id);
            events.push({ type: 'power-hit', id: effect.id, hit: this.strike(bug, false, true) });
          }
        }
      }
      if (this.time - effect.born >= effect.duration) delete this.powers[effect.id];
    }
  }

  update(dt) {
    if (this.outcome) return [];
    const events = [];
    const previousTime = this.time;
    const previousWave = this.wave;
    const { duration } = this.night;
    this.time = previousTime < duration ? Math.min(previousTime + dt, duration) : previousTime + dt;
    if (this.wave > previousWave) events.push({ type: 'wave', number: this.wave, faster: this.wave <= 8 });
    while (this.time >= this.nextSpawn) this.spawn(events);
    this.moveBugs(previousTime, this.time - previousTime, events);
    this.advancePowers(previousTime, events);
    this.bugs = this.bugs.filter(bug => {
      if (bug.defeated) return false;
      if (this.time - bug.born - bug.delay < bug.hover + bug.warningTime + bug.dive) return true;
      if (this.bites < 3) {
        this.bites++;
        this.streak = 0;
        events.push({ type: 'bite', x: FACE.x, y: FACE.y, first: this.bites === 1 });
      }
      return false;
    });
    const lastSwarmGone = this.nextSpawn === Infinity && !this.bugs.length;
    if (this.bites >= 3) {
      this.outcome = 'lost';
      this.lossCause = 'bites';
    } else if (this.time >= duration && lastSwarmGone) {
      this.outcome = 'cleared';
    } else if (this.ammo === 0 && !lastSwarmGone && !this.hasAttack) {
      this.outcome = 'lost';
      this.lossCause = 'ammo';
    }
    if (this.outcome) events.push({ type: this.outcome });
    return events;
  }

  shoot(target, held, aimPadding = 0) {
    if (!this.readyToFire) return null;
    const direction = aimDirection(target);
    const perfect = chargeState(held).ready;
    const candidates = [];
    for (const bug of this.bugs) {
      if (bug.x < 5 || bug.x > WIDTH - 5 || bug.born > this.time) continue;
      const x = bug.x - SHOT_ORIGIN.x;
      const y = bug.y - SHOT_ORIGIN.y;
      const distance = x * direction.x + y * direction.y;
      const offset = Math.abs(x * direction.y - y * direction.x);
      if (distance > 0 && offset <= (perfect ? 33 : 18) + aimPadding) candidates.push({ bug, distance });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    const previousStreak = this.streak;
    this.lastShot = this.time;
    this.shots++;
    this.ammo--;
    const hits = candidates.slice(0, perfect ? 2 : 1).map(({ bug, distance }) => ({ ...this.strike(bug, perfect), distance }));
    this.bugs = this.bugs.filter(bug => !bug.defeated);
    const doubleRefund = Number(hits.filter(hit => !hit.cracked).length === 2);
    this.ammo += doubleRefund;
    if (hits.length) this.landedShots++;
    else this.streak = 0;
    const ammoGained = hits.reduce((ammo, hit) => ammo + hit.supplyAmmo, doubleRefund);
    return { direction, perfect, hits, ammoGained, doubleRefund, bigCombo: Math.floor(this.streak / 5) > Math.floor(previousStreak / 5) };
  }
}
