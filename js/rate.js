// Food rating: five words, each meaning how much of the food's calories count as healthy.
import { esc, openSheet } from './ui.js';

export const RATINGS = [
  { score: 0, label: 'Very bad' },
  { score: 25, label: 'Bad' },
  { score: 50, label: 'OK' },
  { score: 75, label: 'Good' },
  { score: 100, label: 'Amazing' },
];

// Nearest word for a stored score (older versions allowed any 0–100 value).
export function ratingLabel(score) {
  if (score == null) return 'Unrated';
  return RATINGS.reduce((best, r) => (Math.abs(r.score - score) < Math.abs(best.score - score) ? r : best)).label;
}

export const ratingStep = (score) => (score == null ? null : Math.round(score / 25)); // 0..4, for colour

export const splitText = (score) => (score == null ? 'Not rated' : `counts ${score}% healthy · ${100 - score}% unhealthy`);

export function rateButtons(key, score) {
  return `<div class="rate-row" role="group" aria-label="How healthy is it?">
    ${RATINGS.map((r, i) => `<button class="rate-btn r${i}${score === r.score ? ' on' : ''}" data-rate="${r.score}" data-key="${esc(key)}" aria-pressed="${score === r.score}">${r.label}</button>`).join('')}
  </div>`;
}

export function ratingPill(score) {
  if (score == null) return '<span class="rate-pill none"><i></i>Unrated</span>';
  return `<span class="rate-pill r${ratingStep(score)}"><i></i>${ratingLabel(score)}</span>`;
}

export const scaleHint = `<div class="rate-scale" aria-hidden="true"><span>Very bad = 0% healthy</span><span>OK = half</span><span>Amazing = 100%</span></div>`;

// Change one food's rating. onPick(score | null) is called once (null = clear).
export function rateSheet(food, onPick) {
  openSheet({
    title: food.name,
    html: `<p class="sheet-sub">How healthy is it? Very bad counts all its calories as unhealthy, OK splits them 50/50, Amazing counts them all as healthy.</p>
      ${rateButtons('sheet', food.score)}
      ${scaleHint}
      <div class="sheet-actions"><button class="btn ghost" data-clear ${food.score == null ? 'disabled' : ''}>Clear rating</button><button class="btn ghost" data-close>Cancel</button></div>`,
    onMount(el, close) {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-rate]');
        if (b) { close(); onPick(+b.dataset.rate); }
        else if (e.target.closest('[data-clear]')) { close(); onPick(null); }
      });
    },
  });
}
