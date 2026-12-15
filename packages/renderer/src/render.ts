import type { CardData, CardOptions, ScoreRow } from './types.js';

/** Escape XML-special characters so untrusted upstream text cannot break the SVG. */
function esc(value: string | number | undefined | null): string {
  const s = value == null ? '' : String(value);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const DIFFICULTY_COLORS: Record<string, string> = {
  basic: '#4caf50',
  advanced: '#f5a623',
  expert: '#e85c5c',
  master: '#9b59b6',
  remaster: '#e91e9e',
  utage: '#ff7043',
};

function difficultyColor(row: ScoreRow): string {
  const key = (row.difficulty ?? '').toLowerCase().replace('re:', '').replace('re', '');
  return DIFFICULTY_COLORS[key] ?? '#78909c';
}

function accuracyText(row: ScoreRow): string {
  if (typeof row.accuracy !== 'number') return '';
  return `${(row.accuracy * 100).toFixed(2)}%`;
}

function ratingText(row: ScoreRow): string {
  return typeof row.rating === 'number' ? String(row.rating) : '';
}

const TOP_PAD = 112;
const ROW_HEIGHT = 34;
const BOTTOM_PAD = 24;

/**
 * Render uniform card data into a self-contained SVG string.
 * Pure function: no DOM, no platform APIs — identical output on every shell.
 */
export function renderCardSvg(data: CardData, options: CardOptions = {}): string {
  const width = options.width ?? 720;
  const topN = data.scores.slice(0, 10);
  const height = TOP_PAD + Math.max(topN.length, 1) * ROW_HEIGHT + BOTTOM_PAD;
  const parts: string[] = [];

  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<title>${esc(data.playerName)} - ${esc(data.game.name)}</title>`,
    `<defs><linearGradient id="orHead" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0" stop-color="#1b2a4a"/><stop offset="1" stop-color="#2d1b4a"/></linearGradient></defs>`,
    `<rect width="100%" height="100%" fill="#10131c"/>`,
    `<rect width="100%" height="86" fill="url(#orHead)"/>`,
    `<text x="24" y="38" fill="#ffffff" font-family="sans-serif" font-size="22" font-weight="700">${esc(data.game.name)}</text>`,
    `<text x="24" y="66" fill="#c9d4ea" font-family="sans-serif" font-size="14">${esc(data.playerName)} · ${esc(data.source.label)}</text>`,
    `<text x="${width - 24}" y="56" fill="#ffe082" font-family="sans-serif" font-size="28" font-weight="700" text-anchor="end">${esc(data.playerScore.display)}</text>`,
  );

  topN.forEach((row, i) => {
    const y = TOP_PAD + i * ROW_HEIGHT;
    const color = difficultyColor(row);
    const acc = accuracyText(row);
    const rt = ratingText(row);
    const meta = [esc(row.level), row.rank ? esc(row.rank).toUpperCase() : '', acc]
      .filter(Boolean)
      .join(' · ');
    parts.push(
      `<rect x="20" y="${y - 22}" width="${width - 40}" height="${ROW_HEIGHT - 4}" rx="6" fill="#1a2030"/>`,
      `<rect x="20" y="${y - 22}" width="4" height="${ROW_HEIGHT - 4}" rx="2" fill="${color}"/>`,
      `<text x="34" y="${y}" fill="#eef2fa" font-family="sans-serif" font-size="15">${esc(row.title)}</text>`,
      `<text x="${width - 24}" y="${y}" fill="#aab6cf" font-family="sans-serif" font-size="13" text-anchor="end">${meta}</text>`,
    );
    if (rt) {
      parts.push(
        `<text x="${width - 190}" y="${y}" fill="${color}" font-family="sans-serif" font-size="13" text-anchor="end">${esc(rt)}</text>`,
      );
    }
  });

  if (topN.length === 0) {
    parts.push(
      `<text x="${width / 2}" y="${TOP_PAD + 10}" fill="#7d89a5" font-family="sans-serif" font-size="16" text-anchor="middle">No scores</text>`,
    );
  }

  parts.push(`</svg>`);
  return parts.join('\n');
}
