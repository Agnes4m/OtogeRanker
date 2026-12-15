import { describe, expect, it } from 'vitest';
import { renderCardSvg } from './render.js';
import type { CardData } from './types.js';

const DATA: CardData = {
  game: { gameId: 'maimai', name: 'maimai DX', ratingLabel: 'Rating' },
  playerName: '测试玩家',
  playerScore: { label: 'Rating', value: 15000, display: '15000' },
  source: { kind: 'diving-fish', label: '水鱼查分器', updatedAt: '2026-12-14T00:00:00.000Z', isStale: false },
  scores: [
    { title: 'Test Song', difficulty: 'remaster', level: '14+', rank: 'sss', accuracy: 1.005, rating: 311 },
    { title: 'A & B <song>', difficulty: 'master', level: '13', rank: 's', accuracy: 0.972 },
  ],
};

describe('renderCardSvg', () => {
  it('renders a self-contained SVG with player, score and rows', () => {
    const svg = renderCardSvg(DATA);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('maimai DX');
    expect(svg).toContain('测试玩家');
    expect(svg).toContain('15000');
    expect(svg).toContain('Test Song');
    expect(svg).toContain('100.50%');
    expect(svg).toContain('SSS');
  });

  it('escapes XML-special characters from upstream text', () => {
    const svg = renderCardSvg(DATA);
    expect(svg).toContain('A &amp; B &lt;song&gt;');
    expect(svg).not.toContain('A & B <song>');
  });

  it('caps at 10 rows and handles empty scores', () => {
    const many: CardData = { ...DATA, scores: Array.from({ length: 15 }, (_, i) => ({ title: `S${i}` })) };
    const svg = renderCardSvg(many);
    expect(svg).not.toContain('S10');
    expect(renderCardSvg({ ...DATA, scores: [] })).toContain('No scores');
  });
});
