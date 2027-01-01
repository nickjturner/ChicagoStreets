// day1-phone-script.js — editable cell phone script for Week 2, Day 1 (Tour Coach).
// Triggers: start (full screen, fan-group thread with GPS preview of the Hilton),
// midway (top banner, fan group), end (full screen, fan group). All messages come from the fan group.
export const WEEK2_DAY1_PHONE_SCRIPT = Object.freeze({
  dayId: 'w2-d1',
  contacts: Object.freeze({
    fans: Object.freeze({
      name: 'Fan Group',
      initials: 'FG',
    }),
  }),
  triggers: Object.freeze({
    start: Object.freeze({
      mode: 'full',
      thread: 'fans',
      sender: 'fans',
      message: "Morning charter: Pick up the football fans at the Hilton on S Michigan and take them to the stadium tailgate ahead of today's game.",
      button: 'ACCEPT',
      card: Object.freeze({
        title: 'The Hilton → Stadium Tailgate',
        address: 'The Hilton, 720 S Michigan Ave → S Special Olympics Dr Drop-Off',
        mapRadius: 450,
      }),
    }),
    midway: Object.freeze({
      mode: 'banner',
      thread: 'fans',
      sender: 'fans',
      ms: 11000,
      message: 'Fans are excited to see rookie Dwayne Nelson today—keep the ride smooth.',
    }),
    end: Object.freeze({
      mode: 'full',
      thread: 'fans',
      sender: 'fans',
      ms: 11000,
      message: 'Drop-off complete. Fans are heading into the tailgate.',
      button: 'CONTINUE',
    }),
  }),
});
