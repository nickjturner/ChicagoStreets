// calendar.js — the Chicago calendar month every seasonal touch follows (preview another with ?month=1 … 12, or
// the debug panel's MONTH: debug-mode.js):
// winter snow and "dibs" (December–February), summer dining (May–September), the park's summer events,
// St Patrick's Day and the holidays (easter-eggs.js).
import { chicagoDate } from './time-of-day.js';
import { ACTIVE } from './debug-mode.js';

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
export const MONTH = Number(params.get('month')) || ACTIVE.month || chicagoDate().month;
export const WINTER = MONTH === 12 || MONTH === 1 || MONTH === 2;
export const SUMMER = MONTH >= 5 && MONTH <= 9;

/**
 * Reusable world-event trigger: Sunday football tailgates at the South Lot from September 1 through
 * New Year's Day (January 1 inclusive). Weekday is the Chicago calendar day's (UTC-noon trick avoids
 * DST edges). A forced preview month (?month= or the debug panel) turns the event on when that month
 * is in the window (and ?day=, if given, must fall on a Sunday).
 */
export function isTailgateTime(date = chicagoDate()) {
  const flag = params.get('tailgate');
  if (flag === '1' || flag === 'on' || flag === 'true') return true; // test override: ?tailgate=1
  if (flag === '0' || flag === 'off' || flag === 'false') return false; // test override: ?tailgate=0
  const forced = Number(params.get('month')) || ACTIVE.month || 0;
  const month = forced || date.month, day = forced ? (Number(params.get('day')) || 0) : date.day;
  const inWindow = month === 9 || month === 10 || month === 11 || month === 12 || (month === 1 && (forced ? !day || day === 1 : day === 1));
  if (!inWindow) return false;
  if (forced && !day) return true; // preview month: show the event
  return new Date(Date.UTC(date.year, month - 1, day || 1)).getUTCDay() === 0;
}
