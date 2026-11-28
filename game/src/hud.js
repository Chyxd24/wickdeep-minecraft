// The HUD is DOM, not canvas: sharp text at any resolution, and the accessible parts
// stay readable. It only writes a value when that value changed, because this runs
// every animation frame beside the renderer.

import { B, HOTBAR, blockOf } from './blocks.js';

const els = {};
const slots = [];
let last = {};

function cache() {
  els.hud = document.getElementById('hud');
  els.wickFill = document.getElementById('wick-fill');
  els.wickValue = document.getElementById('wick-value');
  els.goal = document.querySelector('.hud-goal');
  els.goalKicker = document.getElementById('goal-kicker');
  els.goalText = document.getElementById('goal-text');
  els.depth = document.getElementById('depth-value');
  els.threat = document.getElementById('threat-value');
  els.threatWrap = els.threat.closest('.threat');
  els.crosshair = document.getElementById('crosshair');
  els.target = document.getElementById('target-label');
  els.toasts = document.getElementById('toasts');
  els.compassArrow = document.getElementById('compass-arrow');
  els.compassText = document.getElementById('compass-text');
  els.warning = document.getElementById('gloam-warning');
  els.hotbar = document.getElementById('hotbar');
}

const rgb = (color) => `rgb(${Math.round(color[0] * 255)}, ${Math.round(color[1] * 255)}, ${Math.round(color[2] * 255)})`;

export class HUD {
  constructor() {
    cache();
    this.buildHotbar();
  }

  buildHotbar() {
    els.hotbar.innerHTML = '';
    HOTBAR.forEach((item, index) => {
      const def = blockOf(item.block);
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.setAttribute('role', 'option');
      slot.setAttribute('aria-label', `${item.label}, key ${index + 1}`);

      const key = document.createElement('span');
      key.className = 'slot-key';
      key.textContent = String(index + 1);

      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = `linear-gradient(150deg, ${rgb(def.color)}, ${rgb(def.speckle ?? def.color)})`;
      if (def.emissive) swatch.style.setProperty('--swatch-glow', `rgba(${Math.round(def.color[0] * 255)}, ${Math.round(def.color[1] * 255)}, ${Math.round(def.color[2] * 255)}, 0.55)`);

      const name = document.createElement('span');
      name.className = 'slot-name';
      name.textContent = item.label;

      const count = document.createElement('span');
      count.className = 'slot-count';
      count.textContent = '0';

      slot.append(key, swatch, name, count);
      els.hotbar.append(slot);
      slots.push({ root: slot, count });
    });
  }

  setVisible(visible) {
    els.hud.hidden = !visible;
  }

  update(state) {
    const root = document.documentElement;
    if (state.wick !== undefined && Math.round(state.wick) !== last.wick) {
      last.wick = Math.round(state.wick);
      els.wickValue.textContent = String(last.wick);
      els.wickFill.style.width = `${Math.max(0, Math.min(100, state.wick))}%`;
      root.style.setProperty('--wick', String(Math.max(0, Math.min(100, state.wick)).toFixed(1)));
      els.wickFill.style.filter = state.wick < 26 ? 'saturate(1.5) brightness(0.72)' : 'none';
    }

    if (state.banked !== undefined) {
      const carried = state.carried ?? 0;
      const goalDone = state.banked >= state.goal;
      if (last.banked !== state.banked || last.carried !== carried || last.goalDone !== goalDone) {
        last.banked = state.banked;
        last.carried = carried;
        last.goalDone = goalDone;
        els.goalText.innerHTML = `<b>${state.banked}</b> / ${state.goal} banked${carried ? ` &nbsp;·&nbsp; +${carried} carried` : ''}`;
        els.goalKicker.textContent = goalDone
          ? 'the gate is open'
          : carried > 0
            ? 'return to the gate — press E'
            : 'carry the embers home';
        els.goal.classList.toggle('complete', goalDone);
      }
    }

    if (state.depth !== undefined && state.depth !== last.depth) {
      last.depth = state.depth;
      els.depth.textContent = String(state.depth);
    }

    if (state.threat !== undefined) {
      const level = state.threat;
      const label = level < 0.05 ? 'calm' : level < 0.25 ? 'stirring' : level < 0.55 ? 'awake' : 'hungry';
      if (label !== last.threatLabel) {
        last.threatLabel = label;
        els.threat.textContent = label;
        els.threatWrap.classList.toggle('hot', level >= 0.3);
      }
      root.style.setProperty('--threat', String(Math.min(1, level * 1.1).toFixed(3)));
      els.warning.hidden = level < 0.34;
    }

    if (state.targetName !== undefined && state.targetName !== last.targetName) {
      last.targetName = state.targetName;
      els.target.textContent = state.targetName;
      els.target.style.opacity = state.targetName ? '0.85' : '0';
    }

    if (state.mine !== undefined && Math.abs((state.mine || 0) - (last.mine || 0)) > 0.01) {
      last.mine = state.mine || 0;
      els.crosshair.style.setProperty('--mine', String(last.mine));
    }

    if (state.compass !== undefined) {
      const deg = Math.round(state.compass);
      if (deg !== last.compass) {
        last.compass = deg;
        els.compassArrow.style.transform = `rotate(${deg}deg)`;
      }
    }
    if (state.gateDistance !== undefined && Math.round(state.gateDistance) !== last.gate) {
      last.gate = Math.round(state.gateDistance);
      els.compassText.textContent = `gate — ${last.gate}m`;
    }

    if (state.counts) {
      HOTBAR.forEach((item, i) => {
        const count = state.counts[item.key] ?? 0;
        if (count !== slots[i].lastCount) {
          slots[i].lastCount = count;
          slots[i].count.textContent = String(count);
          slots[i].root.classList.toggle('empty', count <= 0);
        }
      });
    }

    if (state.active !== undefined && state.active !== last.active) {
      last.active = state.active;
      slots.forEach((slot, i) => slot.root.classList.toggle('active', i === state.active));
    }
  }

  toast(message, kind = '') {
    while (els.toasts.children.length >= 3) els.toasts.firstElementChild.remove();
    const node = document.createElement('div');
    node.className = `toast ${kind}`.trim();
    node.textContent = message;
    els.toasts.append(node);
    setTimeout(() => {
      node.classList.add('out');
      setTimeout(() => node.remove(), 420);
    }, 4200);
  }

  reset() {
    last = {};
    els.toasts.innerHTML = '';
  }
}
