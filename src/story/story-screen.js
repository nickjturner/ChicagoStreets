// story-screen.js — greybox Story Mode screen: five episode cards for Week 1 ("The Diamond Heist").
// Each card shows the day, the episode title and the vehicle label. Day 1 is unlocked and starts its Taxi
// mission through onStartDay; the other days are greybox click-complete for now. Finishing a day unlocks
// the next one through story-progress.js. In Dev Mode the debug row offers RESET PROGRESS and UNLOCK ALL.
// Esc or the backdrop closes the screen.
import { carPortrait } from '../car-select.js';
import { MODES } from '../modes/mode-manager.js';
import {
  STORY_DAYS, STORY_WEEK, completeDay, isDayComplete, loadDayProgress,
  resetDayProgress, storeDayProgress, unlockAllDays, unlockedDayIds,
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
    this.progress = loadDayProgress();
    this._note = null;

    const el = (this.el = document.createElement('div'));
    el.id = 'story-screen';
    el.innerHTML = `
      <div class="ss-panel" role="dialog" aria-modal="true" aria-labelledby="ss-title">
        <div class="ss-kicker">STORY MODE</div>
        <div class="ss-title outline-y" id="ss-title">WEEK 1: THE DIAMOND HEIST</div>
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
    this.subEl = el.querySelector('.ss-sub');
    this.cardsEl = el.querySelector('.ss-cards');
    this.noteEl = el.querySelector('.ss-note');
    this.debugEl = el.querySelector('.ss-debug');

    this.cards = STORY_DAYS.map((day) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ss-card';
      b.addEventListener('click', () => this.complete(day.id));
      this.cardsEl.appendChild(b);
      return b;
    });

    el.querySelector('.ss-close').addEventListener('click', () => this.hide());
    el.querySelector('.ss-reset-week').addEventListener('click', () => {
      this.progress = storeDayProgress(resetDayProgress());
      this.setNote('WEEK 1 RESET');
      this.refresh();
    });
    el.querySelector('.ss-reset').addEventListener('click', () => {
      this.progress = storeDayProgress(resetDayProgress());
      this.setNote('PROGRESS RESET');
      this.refresh();
    });
    el.querySelector('.ss-unlock-all').addEventListener('click', () => {
      this.progress = storeDayProgress(unlockAllDays(this.progress));
      this.setNote('ALL DAYS UNLOCKED');
      this.refresh();
    });
    el.addEventListener('click', (e) => { if (e.target === el) this.hide(); }); // tap outside the panel
    this.subEl.textContent = STORY_WEEK.summary ?? '';
  }

  toggle() {
    if (this.open) this.hide(); else this.show();
  }

  show() {
    if (this.open) return;
    this.open = true;
    this.progress = loadDayProgress();
    this._note = null;
    this.input.menu = true;
    this.input.intercept = (e) => this.key(e);
    this.el.classList.add('show');
    this.refresh();
    this.onOpen?.(true);
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    this.input.menu = false;
    this.input.intercept = null;
    this.el.classList.remove('show');
    this.onOpen?.(false);
  }

  /** Keys while open (returns true = consumed). */
  key(e) {
    if (e.type !== 'keydown') return true;
    if (e.code === 'Escape' && !e.repeat) this.hide();
    e.preventDefault();
    return true;
  }

  setNote(text) {
    this._note = text;
    this.noteEl.textContent = text ?? '';
  }

  /** Reload saved progress (the Day 1 mission completed after the screen opened). */
  syncProgress() {
    this.progress = loadDayProgress();
    if (this.open) this.refresh();
  }

  /** Greybox completion: an unlocked, unfinished day becomes complete and unlocks the next one. Completed days replay. */
  complete(dayId) {
    const devMode = !!this.isDevMode();
    if (!unlockedDayIds(this.progress, { devMode }).includes(dayId)) return;
    const day = STORY_DAYS.find((d) => d.id === dayId);
    if (day?.mission && this.onStartDay?.(day)) return; // (playable even after completion; the mission marks the day complete)
    if (isDayComplete(dayId, this.progress)) return;
    this.progress = storeDayProgress(completeDay(this.progress, dayId));
    this.setNote(`${this.dayLabel(dayId)} COMPLETE`);
    this.refresh();
  }

  dayLabel(dayId) {
    return STORY_DAYS.find((d) => d.id === dayId)?.title.toUpperCase() ?? '';
  }

  /** Paint the cards, lock states and the Dev Mode debug row. */
  refresh() {
    const devMode = !!this.isDevMode();
    const unlocked = new Set(unlockedDayIds(this.progress, { devMode }));
    STORY_DAYS.forEach((day, i) => {
      const b = this.cards[i];
      const done = isDayComplete(day.id, this.progress);
      const open = unlocked.has(day.id);
      b.classList.toggle('locked', !open);
      b.classList.toggle('complete', done);
      b.classList.toggle('unlocked', open && !done);
      b.disabled = !open;
      const vehicle = day.vehicle ?? '—';
      b.setAttribute('aria-label', `${day.title}. ${vehicle}. ${!open ? 'Locked' : done ? 'Complete' : 'Unlocked'}`);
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
    STORY_DAYS.forEach((day, i) => {
      const img = this.cards[i].querySelector('.ss-portrait img');
      if (!img) return;
      let url = this.portraits.get(day.id);
      if (url === undefined) {
        const mode = MODES[DAY_MODES[day.mission]];
        if (!mode?.car) return;
        url = '';
        try { url = carPortrait(this.renderer, ...mode.car, this.comic, 520, 300, 1.42); } catch (err) { console.warn('story vehicle portrait failed', err); }
        this.portraits.set(day.id, url);
      }
      if (url) img.src = url;
    });
  }
}
