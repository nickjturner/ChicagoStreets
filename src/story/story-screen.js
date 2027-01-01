// story-screen.js — Story Mode week selector: five episode cards for the active week, with back / forward
// arrows at the top to switch between Week 1 ("The Diamond Heist") and Week 2 ("The Rookie").
// Each week keeps its own sequential unlock progression through story-progress.js. A day with a playable
// mission starts through onStartDay; completed days replay. In Dev Mode the debug row offers RESET
// PROGRESS and UNLOCK ALL. Esc or the backdrop closes the screen; Left / Right switch weeks.
import { nextFocus } from '../menu-focus.js';
import { carPortrait } from '../car-select.js';
import { MODES } from '../modes/mode-manager.js';
import { WEEKS } from './story-config.js';
import {
  loadWeekDayProgress, storeWeekDayProgress, resetWeekDayProgress, completeWeekDay,
  isWeekDayComplete, unlockAllWeekDays, unlockedWeekDayIds,
} from './story-progress.js';

const DAY_MODES = { day1: 'storyDay1', day2: 'storyDay2', day3: 'storyDay3', day4: 'storyDay4', day5: 'storyDay5' };

export class StoryScreen {
  /**
   * @param {{ input: import('../input.js').Input, isDevMode?: () => boolean,
   *   onOpen?: (open: boolean) => void }} deps
   */
  constructor({ input, isDevMode, onOpen, renderer = null, comic = null } = {}) {
    this.input = input;
    this.isDevMode = isDevMode ?? (() => false);
    this.onOpen = onOpen;
    this.renderer = renderer;
    this.comic = comic;
    this.portraits = new Map();
    this.portraitKey = null;
    this.onStartDay = null; // main.js: starts a playable day's mission; returns true when handled
    this.open = false;
    this.weekIndex = 0;
    this.week = WEEKS[this.weekIndex];
    this.weekId = this.week.id;
    this.progress = loadWeekDayProgress(this.weekId);
    this._note = null;

    const el = (this.el = document.createElement('div'));
    el.id = 'story-screen';
    el.innerHTML = `
      <div class="ss-panel" role="dialog" aria-modal="true" aria-labelledby="ss-title">
        <div class="ss-kicker">STORY MODE</div>
        <div class="ss-week-nav">
          <button class="ss-week-arrow ss-week-prev" type="button" aria-label="Previous week"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          <div class="ss-title outline-y" id="ss-title"></div>
          <button class="ss-week-arrow ss-week-next" type="button" aria-label="Next week"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
        <div class="ss-sub outline-w"></div>
        <div class="ss-cards"></div>
        <div class="ss-note outline-w" aria-live="polite"></div>
        <div class="ss-foot">
          <button class="ss-btn ss-reset-week" type="button">RESET WEEK</button>
          <div class="ss-debug">
            <button class="ss-btn ss-reset" type="button">RESET PROGRESS</button>
            <button class="ss-btn ss-unlock-all" type="button">UNLOCK ALL</button>
          </div>
          <button class="ss-btn ss-close" type="button">CLOSE</button>
        </div>
      </div>`;
    document.body.appendChild(el);
    this.panel = el.querySelector('.ss-panel');
    this.titleEl = el.querySelector('.ss-title');
    this.subEl = el.querySelector('.ss-sub');
    this.cardsEl = el.querySelector('.ss-cards');
    this.noteEl = el.querySelector('.ss-note');
    this.debugEl = el.querySelector('.ss-debug');
    this.prevEl = el.querySelector('.ss-week-prev');
    this.nextEl = el.querySelector('.ss-week-next');

    this.cards = [];
    this.buildCards();

    this.prevEl.addEventListener('click', () => this.switchWeek(-1));
    this.nextEl.addEventListener('click', () => this.switchWeek(1));
    el.querySelector('.ss-close').addEventListener('click', () => this.hide());
    el.querySelector('.ss-reset-week').addEventListener('click', () => {
      this.progress = resetWeekDayProgress(this.weekId);
      this.setNote(`WEEK ${this.week.number} RESET`);
      this.refresh();
    });
    el.querySelector('.ss-reset').addEventListener('click', () => {
      for (const w of WEEKS) resetWeekDayProgress(w.id);
      this.progress = loadWeekDayProgress(this.weekId);
      this.setNote('PROGRESS RESET');
      this.refresh();
    });
    el.querySelector('.ss-unlock-all').addEventListener('click', () => {
      this.progress = storeWeekDayProgress(this.weekId, unlockAllWeekDays(this.progress, this.weekId));
      this.setNote('ALL DAYS UNLOCKED');
      this.refresh();
    });
    el.addEventListener('click', (e) => { if (e.target === el) this.hide(); }); // tap outside the panel
  }

  /** Build the five episode card buttons for the active week. */
  buildCards() {
    this.cardsEl.replaceChildren();
    this.cards = this.week.days.map((day) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ss-card';
      b.addEventListener('click', () => this.complete(day.id));
      this.cardsEl.appendChild(b);
      return b;
    });
  }

  toggle() {
    if (this.open) this.hide(); else this.show();
  }

  show() {
    if (this.open) return;
    this.open = true;
    this.progress = loadWeekDayProgress(this.weekId);
    this._note = null;
    this.input.menu = true;
    this.input.intercept = (e) => this.key(e);
    this.el.classList.add('show');
    this.refresh();
    // focus the first unlocked card so the game controller has something to press
    const first = this.cards.find((c) => !c.disabled) ?? this.focusables()[0];
    first?.focus?.({ preventScroll: true });
    this.onOpen?.(true);
  }

  /** Visible, enabled buttons in the panel, in page order. */
  focusables() {
    return [...(this.panel?.querySelectorAll('button') ?? [])].filter((el) => !el.disabled && el.offsetParent !== null);
  }

  /** Game controller: the focus moves the way it's pushed (sideways along a row, wrapping on). */
  gamepadNav(dx, dy) {
    if (!this.open) return;
    const list = this.focusables();
    if (!list.length) return;
    const at = document.activeElement;
    // (nothing focused — a week arrow just ran out: back to the cards)
    const next = list.includes(at) ? nextFocus(list, at, dx, dy) : this.cards.find((c) => !c.disabled) ?? list[0];
    next?.focus({ preventScroll: true });
    next?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  /** Game controller: A presses the focused button. */
  gamepadConfirm() {
    if (!this.open) return;
    const el = document.activeElement;
    if (el && this.panel?.contains?.(el) && el.tagName === 'BUTTON' && !el.disabled) el.click();
  }

  /** Game controller: L1 / R1 change the week, the focus going to its first open day. */
  gamepadWeek(delta) {
    if (!this.open) return;
    const was = this.weekIndex;
    this.switchWeek(delta);
    if (this.weekIndex !== was) (this.cards.find((c) => !c.disabled) ?? this.focusables()[0])?.focus({ preventScroll: true });
  }

  /** Game controller: B closes the story screen. */
  gamepadBack() {
    if (this.open) this.hide();
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    this.input.menu = false;
    this.input.intercept = null;
    this.el.classList.remove('show');
    this.onOpen?.(false);
  }

  /** Switch to another week (bounded; arrows disable at the ends). */
  switchWeek(delta) {
    const next = Math.max(0, Math.min(WEEKS.length - 1, this.weekIndex + delta));
    if (next === this.weekIndex) return;
    this.weekIndex = next;
    this.week = WEEKS[next];
    this.weekId = this.week.id;
    this.progress = loadWeekDayProgress(this.weekId);
    this._note = null;
    this.buildCards();
    this.refresh();
  }

  /** Keys while open (returns true = consumed). */
  key(e) {
    if (e.type !== 'keydown') return true;
    if (e.code === 'Escape' && !e.repeat) this.hide();
    else if (e.code === 'ArrowLeft' && !e.repeat) this.switchWeek(-1);
    else if (e.code === 'ArrowRight' && !e.repeat) this.switchWeek(1);
    e.preventDefault();
    return true;
  }

  setNote(text) {
    this._note = text;
    this.noteEl.textContent = text ?? '';
  }

  /** Reload saved progress for the active week (a mission completed after the screen opened). */
  syncProgress() {
    this.progress = loadWeekDayProgress(this.weekId);
    if (this.open) this.refresh();
  }

  /** An unlocked, unfinished day becomes complete and unlocks the next one. Playable days start their mission. */
  complete(dayId) {
    const devMode = !!this.isDevMode();
    if (!unlockedWeekDayIds(this.progress, this.weekId, { devMode }).includes(dayId)) return;
    const day = this.week.days.find((d) => d.id === dayId);
    if (day?.mission && this.onStartDay?.(day, this.week)) return; // (playable even after completion; the mission marks the day complete)
    if (isWeekDayComplete(this.weekId, dayId, this.progress)) return;
    this.progress = storeWeekDayProgress(this.weekId, completeWeekDay(this.progress, this.weekId, dayId));
    this.setNote(`${this.dayLabel(dayId)} COMPLETE`);
    this.refresh();
  }

  dayLabel(dayId) {
    return this.week.days.find((d) => d.id === dayId)?.title.toUpperCase() ?? '';
  }

  /** Paint the cards, lock states and the Dev Mode debug row for the active week. */
  refresh() {
    const devMode = !!this.isDevMode();
    const week = this.week;
    const unlocked = new Set(unlockedWeekDayIds(this.progress, this.weekId, { devMode }));
    this.titleEl.textContent = `WEEK ${week.number}: ${week.title.toUpperCase()}`;
    this.subEl.textContent = week.summary ?? '';
    this.prevEl.disabled = this.weekIndex <= 0;
    this.nextEl.disabled = this.weekIndex >= WEEKS.length - 1;
    week.days.forEach((day, i) => {
      const b = this.cards[i];
      if (!b) return;
      const done = isWeekDayComplete(this.weekId, day.id, this.progress);
      const open = unlocked.has(day.id);
      b.classList.toggle('locked', !open);
      b.classList.toggle('complete', done);
      b.classList.toggle('unlocked', open && !done);
      b.disabled = !open;
      const vehicle = day.vehicle ?? '—';
      b.setAttribute('aria-label', `${day.title}. ${vehicle}. ${day.beat ?? ''} ${!open ? 'Locked' : done ? 'Complete' : 'Unlocked'}`.trim());
      b.innerHTML = `
        <div class="ss-day outline-w">${day.title.toUpperCase()}</div>
        <div class="ss-portrait"><img alt="${vehicle}" draggable="false"></div>
        <div class="ss-vehicle">${vehicle.toUpperCase()}</div>
        <div class="ss-state">${!open ? 'LOCKED' : done ? '' : 'PLAY'}</div>`;
    });
    this.paintPortraits();
    this.debugEl.classList.toggle('show', devMode);
    this.noteEl.textContent = this._note ?? '';
  }

  /** Draw each day's vehicle once per filter, in the same look as the Mode Select cards. */
  paintPortraits() {
    if (!this.renderer) return;
    const key = this.comic?.enabled ? this.comic.profile : 'off';
    if (this.portraitKey !== key) { this.portraits.clear(); this.portraitKey = key; }
    this.week.days.forEach((day, i) => {
      const img = this.cards[i]?.querySelector('.ss-portrait img');
      if (!img) return;
      let url = this.portraits.get(day.id);
      if (url === undefined) {
        const modeId = day.mode ?? DAY_MODES[day.mission];
        const mode = MODES[modeId];
        if (!mode?.car) { this.portraits.set(day.id, ''); return; }
        url = '';
        try { url = carPortrait(this.renderer, ...mode.car, this.comic, 520, 300, 1.42); } catch (err) { console.warn('story vehicle portrait failed', err); }
        this.portraits.set(day.id, url);
      }
      if (url) img.src = url;
    });
  }
}

