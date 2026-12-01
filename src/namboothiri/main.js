import { createPreferences } from '../core/preferences.js';
import { HEIGHT, NIGHTS, SHOT_ORIGIN, SPECIAL_NOTICES, WIDTH, NightRun, chargeState } from './game.js';
import { MAX_CHARGES, POWERUPS, POWER_BY_ID } from './powers.js';
import { POWER_KEY, buyCharge, loadCharges, loadProgress, recordNight, saveCharges } from './progress.js';
import { createRoomPainter } from './scene.js';
import { createSound } from './sound.js';

const $ = id => document.getElementById(id);
const canvas = $('room');
const ctx = canvas.getContext('2d');
const TOUCH_AIM_PADDING = 6;
const MENU_BUGS = [{ x: 328, y: 107, facing: -1 }, { x: 94, y: 414, facing: 1 }];

if (ctx) boot();
else {
  $('menu-panel').hidden = true;
  $('error-panel').hidden = false;
}

function boot() {
  const preferences = createPreferences();
  const settings = preferences.settings;
  const sound = createSound(settings);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const paint = createRoomPainter(() => {
    if (state.screen !== 'play') draw();
  });
  const scoreFormat = new Intl.NumberFormat('en-IN');
  const symbols = ['☾', '✺', '☂', '∞'];
  const preferenceButtons = [...document.querySelectorAll('[data-preference]')];
  const arrows = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
  const keys = new Set();
  const panels = new Map(['menu', 'pause', 'result'].map(name => [name, $(name + '-panel')]));
  const overlay = $('overlay');
  const state = {
    screen: 'menu',
    progress: loadProgress(),
    inventory: loadCharges(),
    rewardAmmo: 0,
    armed: null,
    run: null,
    target: { x: 202, y: 271 },
    pointer: null,
    keyboardAim: false,
    chargeAt: null,
    effects: [],
    reactionAt: -Infinity,
    mood: null,
    moodUntil: 0,
    noticeUntil: 0,
  };
  const score = $('score');
  const ammo = $('ammo');
  const ammoHud = $('ammo-hud');
  const clock = $('clock');
  const clockLabel = $('clock-label');
  const timeFill = $('time-fill');
  const hearts = $('hearts');
  const pauseButton = $('pause');
  const reaction = $('reaction');
  const combo = $('combo');
  const waveNotice = $('wave-notice');
  const meter = $('charging');
  const chargeLabel = $('charge-label');
  const chargeFill = $('charge-fill');
  const hint = $('hint-text');
  const powerRail = $('power-rail');
  const shopList = $('shop-list');
  const powerShop = $('power-shop');
  const shopBalance = $('shop-balance');
  let previousFrame = 0;
  let frameId = 0;
  let strokeTime = 0;
  let lastBites = -1;

  const setText = (element, text) => {
    const next = String(text);
    if (element.textContent !== next) element.textContent = next;
  };

  const powerControls = POWERUPS.map((power, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'power-button';
    button.style.setProperty('--power-color', power.color);
    button.title = `${power.name} · ${power.detail}`;
    button.setAttribute('aria-keyshortcuts', String(i + 1));
    const icon = document.createElement('span');
    icon.className = 'power-icon';
    icon.textContent = power.icon;
    icon.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'power-name';
    name.textContent = power.short;
    const count = document.createElement('span');
    count.className = 'power-count';
    count.setAttribute('aria-hidden', 'true');
    button.append(icon, name, count);
    button.addEventListener('click', () => selectPower(power.id));
    powerRail.append(button);

    const offer = document.createElement('button');
    offer.type = 'button';
    offer.className = 'shop-offer';
    offer.style.setProperty('--power-color', power.color);
    const offerCopy = document.createElement('span');
    const offerTitle = document.createElement('strong');
    offerTitle.textContent = power.name;
    const offerDetail = document.createElement('small');
    offerDetail.textContent = power.detail;
    offerCopy.append(offerTitle, offerDetail);
    const price = document.createElement('span');
    price.className = 'shop-price';
    const owned = document.createElement('small');
    owned.className = 'shop-owned';
    const offerCost = document.createElement('span');
    offerCost.className = 'shop-cost';
    offerCost.append(price, owned);
    offer.append(icon.cloneNode(true), offerCopy, offerCost);
    offer.addEventListener('click', () => purchase(power.id));
    shopList.append(offer);
    return { power, button, count, offer, price, owned };
  });

  function syncPowers() {
    const { run, armed } = state;
    for (const { power: { id, name }, button, count } of powerControls) {
      const amount = run.charges[id];
      const disabled = state.screen !== 'play' || (armed !== id && !run.canUsePower(id));
      const pressed = String(armed === id);
      if (button.disabled !== disabled) button.disabled = disabled;
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
      if (count.textContent !== String(amount)) {
        count.textContent = amount;
        button.setAttribute('aria-label', `${name}, ${amount} ${amount === 1 ? 'charge' : 'charges'}`);
      }
    }
  }

  function syncShop() {
    const { rewardAmmo, inventory } = state;
    setText(shopBalance, `${rewardAmmo} ${rewardAmmo === 1 ? 'round' : 'rounds'} left`);
    for (const { power: { id, cost, name }, offer, price, owned } of powerControls) {
      const full = inventory[id] >= MAX_CHARGES;
      const unavailable = full || rewardAmmo < cost;
      offer.setAttribute('aria-disabled', String(unavailable));
      setText(price, full ? 'Full' : `${cost} ammo`);
      setText(owned, `${inventory[id]}/${MAX_CHARGES} held`);
      offer.setAttribute('aria-label', `${name}, ${cost} ammo, ${inventory[id]} of ${MAX_CHARGES} charges held`);
    }
    setText($('shop-note'), 'Bought charges carry into later nights.');
  }

  function purchase(id) {
    if (state.screen !== 'result' || state.run.outcome !== 'cleared') return;
    state.inventory = loadCharges(state.inventory);
    const remaining = buyCharge(state.inventory, state.rewardAmmo, id);
    if (remaining !== state.rewardAmmo) {
      state.rewardAmmo = remaining;
      saveCharges(state.inventory);
      sound.play('refill');
    }
    syncShop();
  }

  function renderPreferences() {
    for (const button of preferenceButtons) button.setAttribute('aria-pressed', String(settings[button.dataset.preference]));
  }

  function renderNights() {
    const list = $('night-list');
    list.replaceChildren();
    for (const [i, night] of NIGHTS.entries()) {
      const accessible = i <= state.progress.unlocked;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'night-button';
      button.disabled = !accessible;
      if (i === state.progress.unlocked) button.classList.add('recommended');
      const symbol = document.createElement('span');
      symbol.className = 'night-symbol';
      symbol.setAttribute('aria-hidden', 'true');
      symbol.textContent = symbols[i];
      const description = document.createElement('span');
      description.className = 'night-copy';
      const name = document.createElement('strong');
      name.textContent = night.name;
      const detail = document.createElement('small');
      detail.textContent = `${night.detail} · ${night.ammo}${night.roster ? '' : ' starting'} ammo`;
      description.append(name, detail);
      const badge = document.createElement('span');
      badge.className = 'night-record';
      badge.textContent = !accessible ? 'Locked' : state.progress.bests[i] ? `Best ${scoreFormat.format(state.progress.bests[i])}` : 'Play ↗';
      button.append(symbol, description, badge);
      button.addEventListener('click', () => start(i));
      list.append(button);
    }
  }

  function show(screen, focus = true) {
    state.screen = screen;
    document.body.dataset.screen = screen;
    overlay.hidden = screen === 'play';
    overlay.scrollTop = 0;
    powerRail.hidden = screen !== 'play' && screen !== 'pause';
    for (const [name, panel] of panels) panel.hidden = screen !== name;
    pauseButton.disabled = screen !== 'play';
    canvas.tabIndex = screen === 'play' ? 0 : -1;
    if (focus) (screen === 'play' ? canvas : $(screen + '-title')).focus({ preventScroll: true });
  }

  function prepareLoop() {
    previousFrame = performance.now();
    frameId = requestAnimationFrame(frame);
  }

  function stopLoop() {
    cancelAnimationFrame(frameId);
    sound.threat(0);
  }

  function clearInput() {
    const activePointer = state.pointer;
    state.pointer = null;
    state.chargeAt = null;
    keys.clear();
    if (activePointer !== null && canvas.hasPointerCapture(activePointer)) canvas.releasePointerCapture(activePointer);
  }

  function showMenu(focus = true) {
    stopLoop();
    clearInput();
    state.run = null;
    state.armed = null;
    state.effects = [];
    state.mood = null;
    reaction.hidden = true;
    renderNights();
    renderPreferences();
    show('menu', focus);
    syncHud(null);
    draw();
    if (!reducedMotion.matches) prepareLoop();
  }

  function start(level) {
    if (level > state.progress.unlocked) return;
    stopLoop();
    clearInput();
    sound.unlock();
    state.inventory = loadCharges(state.inventory);
    state.run = new NightRun(level, Math.random, state.inventory);
    state.armed = null;
    state.target = { x: 202, y: 271 };
    state.keyboardAim = false;
    state.effects = [];
    state.mood = null;
    state.reactionAt = -Infinity;
    state.noticeUntil = 0;
    reaction.hidden = true;
    show('play');
    draw();
    prepareLoop();
  }

  function pause() {
    if (state.screen !== 'play') return;
    stopLoop();
    clearInput();
    state.armed = null;
    show('pause');
    draw();
  }

  function resume() {
    if (state.screen !== 'pause' || document.hidden) return;
    sound.unlock();
    show('play');
    prepareLoop();
  }

  function finish() {
    stopLoop();
    clearInput();
    const { run } = state;
    const { progress, best } = recordNight(run, state.progress);
    state.progress = progress;
    const cleared = run.outcome === 'cleared';
    const outOfAmmo = run.lossCause === 'ammo';
    const endless = run.night.duration === Infinity;
    const previousNight = `${run.night.name} · ${formatTime(run.time)}`;
    const nextNight = NIGHTS[run.level + 1];
    setText($('result-night'), previousNight);
    setText($('result-title'), cleared ? 'Night cleared!' : outOfAmmo ? 'Out of ammo' : 'The mosquitoes win.');
    setText($('result-detail'), cleared ? `${nextNight.name} is unlocked.` : outOfAmmo
      ? 'Save a shot for the gold-winged carriers.'
      : 'Three bites. So much for sleep.');
    setText($('result-score'), scoreFormat.format(run.score));
    setText($('result-best'), best ? 'New personal best' : 'Score');
    setText($('result-hits'), run.hits);
    setText($('result-accuracy'), `${run.shots ? Math.round(run.landedShots / run.shots * 100) : 0}%`);
    setText($('result-streak'), run.bestStreak);
    $('next-night').hidden = !cleared || endless;
    if (cleared && !endless) $('next-night').setAttribute('aria-label', `Play ${nextNight.name}`);
    $('retry').classList.toggle('primary', !cleared);
    state.armed = null;
    state.rewardAmmo = cleared ? run.ammo : 0;
    state.inventory = loadCharges(state.inventory);
    powerShop.hidden = !cleared;
    if (cleared) syncShop();
    reaction.hidden = true;
    show('result');
  }

  function formatTime(seconds) {
    const whole = Math.max(0, Math.floor(seconds));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  }

  function syncHud(charge) {
    const { run } = state;
    const duration = run?.night.duration ?? NIGHTS[0].duration;
    const time = run?.time ?? 0;
    const bites = run?.bites ?? 0;
    const rounds = run?.ammo ?? NIGHTS[0].ammo;
    const endless = duration === Infinity;
    setText(score, scoreFormat.format(run?.score ?? 0));
    setText(ammo, rounds);
    ammoHud.classList.toggle('low', rounds <= 3);
    setText(clockLabel, !run ? 'Time left' : time >= duration ? 'Last swarm' : `Wave ${run.wave}${endless ? '' : '/3'}`);
    setText(clock, formatTime(endless ? time : Math.ceil(duration - time)));
    timeFill.style.transform = `scaleX(${endless ? 1 : Math.max(0, 1 - time / duration)})`;
    if (lastBites !== bites) {
      const remaining = 3 - bites;
      hearts.setAttribute('aria-label', `${remaining} ${remaining === 1 ? 'bite' : 'bites'} remaining`);
      [...hearts.children].forEach((heart, i) => heart.classList.toggle('spent', i >= remaining));
      lastBites = bites;
    }
    combo.hidden = !run || run.streak < 2 || state.screen !== 'play';
    if (!combo.hidden) setText(combo, `${run.streak}× streak`);
    waveNotice.hidden = state.screen !== 'play' || time >= state.noticeUntil;
    meter.hidden = !charge;
    if (charge) {
      meter.dataset.ready = String(charge.ready);
      chargeFill.style.transform = `scaleX(${charge.fill})`;
      setText(chargeLabel, charge.ready ? 'Release now!' : charge.past ? 'Quick shot ready' : 'Charging');
    }
    let hintText = 'Hold to charge · Drag to aim · Release to zap';
    if (state.screen === 'play') {
      if (state.armed) hintText = `${POWER_BY_ID[state.armed].name} · ${state.keyboardAim ? 'Aim and press Space' : 'Aim and release'}`;
      else if (rounds === 0) hintText = run.hasAttack ? 'Out of rounds · Use a power-up' : 'Out of rounds';
      else if (state.keyboardAim) hintText = 'Arrow keys aim · Space fires · 1–5 selects powers';
    }
    setText(hint, hintText);
    if (state.screen === 'play' || state.screen === 'pause') syncPowers();
  }

  function draw() {
    const { run } = state;
    const motionTime = reducedMotion.matches ? null : strokeTime;
    ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
    if (!run) {
      paint(ctx, { time: 1.3, strokeTime: motionTime, bugs: MENU_BUGS });
      return;
    }
    const charge = state.chargeAt === null || state.armed ? null : chargeState(run.time - state.chargeAt);
    syncHud(charge);
    if (!reaction.hidden && run.time - state.reactionAt > 1.55) reaction.hidden = true;
    paint(ctx, {
      level: run.level, time: run.time, strokeTime: motionTime, bugs: run.bugs, target: state.target, charge, effects: state.effects,
      powers: run.powers, armed: state.armed,
      mood: run.time < state.moodUntil ? state.mood : null,
      keyboardAim: state.keyboardAim && state.screen === 'play',
    });
  }

  function addEffect(effect) {
    if (state.effects.length >= 28) state.effects.shift();
    state.effects.push({ ...effect, born: state.run.time });
  }

  function notice(message, duration = 1.75) {
    setText(waveNotice, message);
    state.noticeUntil = state.run.time + duration;
  }

  function persistInventory() {
    state.inventory = state.run.charges;
    saveCharges(state.inventory);
  }

  function showHit(hit, color) {
    const { x, y } = hit.bug;
    addEffect({ type: 'hit', x, y, color: hit.cracked ? '#c7d8ef' : color, label: hit.cracked ? 'SHELL CRACKED' : `+${hit.points}`, duration: .55 });
    if (hit.supplyAmmo) {
      addEffect({ type: 'hit', x: Math.min(WIDTH - 50, Math.max(50, x)), y: y + 34, color: '#c2f6c9', label: '+3 AMMO', duration: .82 });
    }
    if (hit.powerDrop) {
      const power = POWER_BY_ID[hit.powerDrop];
      const label = hit.chargeGained ? `+1 ${power.name}` : `${power.name} full`;
      addEffect({ type: 'hit', x: Math.min(WIDTH - 80, Math.max(80, x)), y: y + 34, color: power.color, label, duration: .9 });
      notice(label);
    }
  }

  function announceReaction() {
    if (!settings.voice || state.run.time - state.reactionAt < 4.5) return;
    state.reactionAt = state.run.time;
    reaction.textContent = settings.theri ? 'Maa ka bhosada!' : 'Aiyyo!';
    reaction.hidden = false;
  }

  function frame(now) {
    const dt = Math.min(.05, Math.max(0, (now - previousFrame) / 1000));
    previousFrame = now;
    if (!reducedMotion.matches) strokeTime += dt;
    if (state.screen === 'menu') {
      draw();
      frameId = requestAnimationFrame(frame);
      return;
    }
    if (state.screen !== 'play') return;
    if (state.keyboardAim) {
      const move = dt * 265;
      const x = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'));
      const y = Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'));
      state.target.x = Math.min(WIDTH - 8, Math.max(8, state.target.x + x * move));
      state.target.y = Math.min(SHOT_ORIGIN.y - 12, Math.max(12, state.target.y + y * move));
    }
    const { run } = state;
    let impactSound;
    let gainedCharge = false;
    for (const event of run.update(dt)) {
      if (event.type === 'bite') {
        addEffect({ ...event, color: '#ff9c88', label: 'BITE!', duration: .62 });
        state.mood = 'bite';
        state.moodUntil = run.time + .36;
        sound.play('bite');
        if (event.first) announceReaction();
      }
      if (event.type === 'cleared') sound.play('cleared');
      if (event.type === 'wave') notice(`Wave ${event.number} · ${event.faster ? 'Faster flights' : 'Swarm incoming'}`);
      if (event.type === 'special') notice(SPECIAL_NOTICES[event.special], 2.6);
      if (event.type === 'carrier') {
        const power = POWER_BY_ID[event.powerDrop];
        notice(`${power.carrier} · Zap for ${power.name}`, 2.6);
      }
      if (event.type === 'power-hit') {
        showHit(event.hit, POWER_BY_ID[event.id].color);
        gainedCharge ||= event.hit.chargeGained;
        if (event.hit.supplyAmmo) impactSound = 'refill';
        else impactSound ??= event.hit.cracked ? 'armor' : 'hit';
      }
    }
    if (gainedCharge) {
      persistInventory();
      sound.play('pickup');
    } else if (impactSound) sound.play(impactSound);
    state.effects = state.effects.filter(effect => run.time - effect.born < effect.duration);
    const threats = run.bugs.some(bug => bug.warning);
    sound.threat(threats ? .02 : run.bugs.length ? .006 + run.bugs.length * .001 : 0);
    if (run.outcome) finish();
    draw();
    if (!run.outcome) frameId = requestAnimationFrame(frame);
  }

  function beginAim() {
    if (state.chargeAt !== null || (!state.armed && state.run.ammo === 0)) return;
    sound.unlock();
    state.chargeAt = state.run.time;
  }

  function activatePower(id) {
    const { run } = state;
    run.charges = loadCharges(run.charges);
    const effect = run.usePower(id, state.target);
    state.armed = null;
    if (!effect) return;
    persistInventory();
    sound.play(id);
    notice(POWER_BY_ID[id].name, effect.duration);
  }

  function selectPower(id) {
    if (state.screen !== 'play' || !state.run.canUsePower(id)) return;
    clearInput();
    canvas.focus({ preventScroll: true });
    sound.unlock();
    if (state.armed === id) state.armed = null;
    else if (POWER_BY_ID[id].aim) state.armed = id;
    else activatePower(id);
    draw();
  }

  function releaseShot(touch = false) {
    if (state.chargeAt === null) return;
    const { run } = state;
    const held = run.time - state.chargeAt;
    state.chargeAt = null;
    if (state.armed) {
      activatePower(state.armed);
      syncHud(null);
      return;
    }
    const shot = run.shoot(state.target, held, touch ? TOUCH_AIM_PADDING : 0);
    if (!shot) return;
    const { direction, perfect, hits, ammoGained } = shot;
    const reach = hits.length ? hits[hits.length - 1].distance + 16 : 650;
    addEffect({ type: 'spark', direction, perfect, reach, duration: .24 });
    sound.play(perfect ? 'perfect' : 'shot');
    const gainedCharge = hits.some(hit => hit.chargeGained);
    if (gainedCharge) {
      persistInventory();
      sound.play('pickup');
    } else if (ammoGained) sound.play('refill');
    else if (hits.length) sound.play(hits.some(hit => hit.cracked) ? 'armor' : 'hit');
    for (const hit of hits) showHit(hit, perfect ? '#ffdd8d' : '#e2d2fe');
    if (hits.some(hit => hit.powerDrop)) syncHud(null);
    if (shot.doubleRefund) addEffect({ type: 'hit', x: 210, y: 435, color: '#ffda86', label: 'DOUBLE ZAP · +1 AMMO', duration: .75 });
    if (shot.bigCombo) announceReaction();
    state.mood = 'shot';
    state.moodUntil = run.time + .23;
  }

  function pointAt(event) {
    const rect = canvas.getBoundingClientRect();
    state.target.x = Math.max(0, Math.min(WIDTH, (event.clientX - rect.left) / rect.width * WIDTH));
    state.target.y = Math.max(0, Math.min(SHOT_ORIGIN.y - 7, (event.clientY - rect.top) / rect.height * HEIGHT));
  }

  canvas.addEventListener('pointerdown', event => {
    if (state.screen !== 'play' || state.pointer !== null || state.chargeAt !== null || event.button !== 0) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    state.pointer = event.pointerId;
    state.keyboardAim = false;
    keys.clear();
    pointAt(event);
    beginAim();
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId === state.pointer) pointAt(event);
  });
  canvas.addEventListener('pointerup', event => {
    if (event.pointerId !== state.pointer) return;
    pointAt(event);
    state.pointer = null;
    releaseShot(event.pointerType === 'touch');
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => {
      if (event.pointerId === state.pointer) clearInput();
    });
  }
  canvas.addEventListener('blur', clearInput);
  canvas.addEventListener('contextmenu', event => event.preventDefault());

  document.addEventListener('keydown', event => {
    if (event.code === 'Escape' && state.screen === 'play' && state.armed && !event.repeat) {
      clearInput();
      state.armed = null;
      return;
    }
    if (['Escape', 'KeyP'].includes(event.code) && !event.repeat) {
      if (state.screen === 'play') pause();
      else if (state.screen === 'pause') resume();
      return;
    }
    if (document.activeElement !== canvas || state.screen !== 'play' || state.pointer !== null) return;
    if (/^Digit[1-5]$/.test(event.code) && !event.repeat) {
      event.preventDefault();
      state.keyboardAim = true;
      selectPower(POWERUPS[Number(event.code.slice(-1)) - 1].id);
      return;
    }
    if (arrows.has(event.code)) {
      event.preventDefault();
      state.keyboardAim = true;
      keys.add(event.code);
    } else if (event.code === 'Space') {
      event.preventDefault();
      state.keyboardAim = true;
      if (!event.repeat) beginAim();
    }
  });
  document.addEventListener('keyup', event => {
    keys.delete(event.code);
    if (event.code === 'Space' && state.screen === 'play' && state.pointer === null && state.keyboardAim) {
      event.preventDefault();
      releaseShot();
    }
  });
  window.addEventListener('blur', pause);
  window.addEventListener('pagehide', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('storage', event => {
    if (event.key !== POWER_KEY && event.key !== null) return;
    state.inventory = loadCharges();
    if (state.run) state.run.charges = state.inventory;
    if (state.screen === 'result' && !powerShop.hidden) syncShop();
  });
  reducedMotion.addEventListener('change', () => {
    if (state.screen === 'play') return;
    draw();
    if (state.screen !== 'menu') return;
    if (reducedMotion.matches) cancelAnimationFrame(frameId);
    else prepareLoop();
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    preferences.refresh();
    const stored = loadProgress();
    state.progress.unlocked = Math.max(state.progress.unlocked, stored.unlocked);
    state.progress.bests = state.progress.bests.map((best, i) => Math.max(best, stored.bests[i]));
    if (state.screen === 'menu') {
      renderNights();
      renderPreferences();
    }
  });

  pauseButton.addEventListener('click', pause);
  $('resume').addEventListener('click', resume);
  $('paused-retry').addEventListener('click', () => start(state.run.level));
  $('retry').addEventListener('click', () => start(state.run.level));
  $('next-night').addEventListener('click', () => start(state.run.level + 1));
  $('paused-menu').addEventListener('click', () => showMenu());
  $('result-menu').addEventListener('click', () => showMenu());
  for (const button of preferenceButtons) {
    button.addEventListener('click', () => {
      const key = button.dataset.preference;
      preferences.set(key, !settings[key]);
      renderPreferences();
    });
  }

  if ('ResizeObserver' in window) {
    new ResizeObserver(([entry]) => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.min(WIDTH * 2, Math.round(entry.contentRect.width * ratio)));
      const height = Math.max(1, Math.min(HEIGHT * 2, Math.round(entry.contentRect.height * ratio)));
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      draw();
    }).observe(canvas);
  }
  showMenu(false);
}
