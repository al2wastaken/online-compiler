import { describe, expect, it } from 'vitest';
import { formatShortDate, groupConversations } from './chat-helpers.ts';

describe('groupConversations', () => {
  const now = new Date('2026-12-17T15:00:00');

  it('sabitlenmiş ve tarih gruplarını doğru sırada ayırır', () => {
    const items = [
      { id: 1, updated: '2026-12-01T10:00:00', pinned: true },
      { id: 2, updated: '2026-12-17T14:30:00', pinned: false },
      { id: 3, updated: '2026-12-16T09:00:00', pinned: false },
      { id: 4, updated: '2026-12-12T12:00:00', pinned: false },
      { id: 5, updated: '2026-11-01T08:00:00', pinned: false },
    ];
    const groups = groupConversations(items, now);
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ['Sabitlenmiş', [1]],
      ['Bugün', [2]],
      ['Dün', [3]],
      ['Son 7 gün', [4]],
      ['Daha eski', [5]],
    ]);
  });
});

describe('formatShortDate', () => {
  const now = new Date('2026-12-17T15:00:00');

  it('bugün saat, dün Dün, önceki günler gün+ay döner', () => {
    expect(formatShortDate('2026-12-17T09:05:00', now)).toMatch(/09[:.]05/);
    expect(formatShortDate('2026-12-16T22:00:00', now)).toBe('Dün');
    expect(formatShortDate('2026-12-10T10:00:00', now)).toContain('10');
  });
});
