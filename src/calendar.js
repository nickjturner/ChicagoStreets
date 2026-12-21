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
