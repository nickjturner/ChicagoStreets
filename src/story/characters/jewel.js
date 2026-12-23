// jewel.js — profile data for Jewel, Rob's accomplice in Story Mode Week 1.
export const JEWEL_PORTRAIT = new URL('./jewel-portrait.svg', import.meta.url).href;

export const JEWEL_PROFILE = Object.freeze({
  id: 'jewel',
  name: 'Jewel',
  portrait: JEWEL_PORTRAIT,
  outfit: Object.freeze({
    shirt: '#f4f2ec',
    stripe: '#17171c',
    hair: '#5a3a24',
    skin: '#e7b48f',
  }),
});
