export const POWERUPS = [
  { id: 'wave', name: 'Sine Wave', carrier: 'Wavewing', short: 'Wave', icon: '∿', color: '#a9f3ff', cost: 3, aim: true, attack: true, detail: 'Pierces swarms and bounces twice.' },
  { id: 'saber', name: 'Light Saber', carrier: 'Bladeback', short: 'Saber', icon: '╱', color: '#b8ffd2', cost: 4, aim: true, attack: true, detail: 'Sweep a long blade across one side.' },
  { id: 'twin', name: 'Twin Blades', carrier: 'Twinwing', short: 'Twin', icon: '⚔︎', color: '#ffb0d5', cost: 5, aim: true, attack: true, detail: 'Wind up, then swing two blades outward.' },
  { id: 'lantern', name: 'Lantern Lure', carrier: 'Glowwing', short: 'Lure', icon: '✦', color: '#ffe1a0', cost: 2, aim: true, detail: 'Draw nearby mosquitoes together for 2 seconds.' },
  { id: 'slow', name: 'Slow Swarm', carrier: 'Duskwing', short: 'Slow', icon: '◷', color: '#c9baff', cost: 3, detail: 'Slow mosquitoes on screen for 3 seconds.' },
];

export const POWER_BY_ID = Object.fromEntries(POWERUPS.map(power => [power.id, power]));
export const MAX_CHARGES = 3;
export const TOOL_LENGTH = 28;
export const LURE_RADIUS = 165;
export const WAVE_SPEED = 900;
export const WAVE_TRAIL = 125;
export const ROOM = { width: 420, height: 660, origin: { x: 229, y: 531 } };

export function newCharges(saved) {
  return Object.fromEntries(POWERUPS.map(({ id }) => {
    const value = saved?.[id];
    return [id, Number.isSafeInteger(value) ? Math.min(MAX_CHARGES, Math.max(0, value)) : 0];
  }));
}

export function addCharge(charges, id) {
  if (typeof charges[id] !== 'number' || charges[id] >= MAX_CHARGES) return false;
  charges[id]++;
  return true;
}

const { width, height, origin } = ROOM;

// Trace the full ribbon once. Each leg ends on the wall, even where the sine
// would otherwise stray outside the room. Rendering and collision use this path.
export function wavePath(direction) {
  const points = [{ ...origin, distance: 0 }];
  let { x, y } = origin;
  let { x: dx, y: dy } = direction;
  let distance = 0;
  let contacts = 0;
  for (let leg = 0; leg < 3; leg++) {
    const side = dx > 0 ? (width - x) / dx : dx < 0 ? -x / dx : Infinity;
    const vertical = dy > 0 ? (height - y) / dy : dy < 0 ? -y / dy : Infinity;
    const length = Math.min(side, vertical);
    const count = Math.max(1, Math.ceil(length / 7));
    for (let i = 1; i <= count; i++) {
      const step = length * i / count;
      const px = x + dx * step;
      const py = y + dy * step;
      const room = Math.max(0, Math.min(px, width - px, py, height - py));
      const offset = Math.sin((distance + step) * .049) * Math.min(26, room, step, length - step);
      points.push({ x: px - dy * offset, y: py + dx * offset, distance: distance + step });
    }
    x += dx * length;
    y += dy * length;
    distance += length;
    if (vertical <= side && dy > 0) break;
    contacts++;
    if (side <= vertical + .00001) dx = -dx;
    if (vertical <= side + .00001) dy = -dy;
  }
  return { points, distance, contacts };
}

export function bladeAngles(effect, time) {
  const progress = Math.max(0, Math.min(1, (time - effect.born - effect.windup) / effect.sweep));
  const amount = progress * progress * (3 - 2 * progress);
  if (effect.id === 'saber') return [effect.angle - .83 + 1.66 * amount];
  const spread = .15 + 1.38 * amount;
  return [effect.angle - spread, effect.angle + spread];
}

export function bladeSwing(id, direction, born) {
  const angle = Math.atan2(direction.y, direction.x);
  if (id === 'saber') {
    return { id, born, angle: Math.max(-Math.PI + .83, Math.min(-.83, angle)), reach: width * .6, windup: 0, sweep: .55, duration: .72 };
  }
  return { id, born, angle: Math.max(-1.8, Math.min(-1.34, angle)), reach: TOOL_LENGTH * 5, windup: .22, sweep: .48, duration: .84 };
}

export function nearSegment(x, y, ax, ay, bx, by, radius) {
  const dx = bx - ax;
  const dy = by - ay;
  const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return (x - ax - u * dx) ** 2 + (y - ay - u * dy) ** 2 <= radius ** 2;
}
