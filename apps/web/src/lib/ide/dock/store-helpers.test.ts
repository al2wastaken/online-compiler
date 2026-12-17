import { defaultLayout, MAX_LAYOUT_PRESETS, presetLayout } from '@oc/shared';
import { describe, expect, it } from 'vitest';
import {
  importSummaryMessage,
  migrateOldLayout,
  OLD_LAYOUT_KEYS,
  parseLocalPresets,
  presetNameError,
} from './store-helpers.ts';

describe('migrateOldLayout', () => {
  it('eski oc-workspace-panel gizliyse workspaces ve files panellerini gizler ve anahtarları siler', () => {
    const store = new Map<string, string>([
      ['oc-workspace-panel', JSON.stringify({ hidden: true, position: 'left' })],
      ['oc--split-s', '240'],
      ['oc--split-x', '50'],
    ]);
    const layout = migrateOldLayout(
      (k) => store.get(k) ?? null,
      (k) => store.delete(k),
    );
    expect(layout.hidden).toContain('workspaces');
    expect(layout.hidden).toContain('files');
    for (const key of OLD_LAYOUT_KEYS) expect(store.has(key)).toBe(false);
  });

  it('bozuk eski veri varsa varsayılan düzene düşer', () => {
    const removed: string[] = [];
    const layout = migrateOldLayout(
      () => '{bozuk',
      (k) => removed.push(k),
    );
    expect(layout).toEqual(defaultLayout());
    expect(removed).toEqual([...OLD_LAYOUT_KEYS]);
  });
});

describe('parseLocalPresets', () => {
  it('geçerli presetleri okur, bozuk ve yinelenenleri atlar', () => {
    const raw = JSON.stringify([
      { id: 'g1', name: 'Kodlama', layout: presetLayout('vscode') },
      { id: 'g2', name: 'kodlama', layout: presetLayout('focus') }, // yinelenen ad
      { id: 'g3', name: '   ', layout: defaultLayout() }, // boş ad
      { id: 'g4', name: 'Bozuk', layout: { version: 99 } }, // geçersiz düzen
      { id: 'g5', name: 'Odak', layout: presetLayout('focus') },
    ]);
    const list = parseLocalPresets(raw);
    expect(list.map((p) => p.name)).toEqual(['Kodlama', 'Odak']);
    expect(list[0]?.id).toBe('g1');
  });

  it('en fazla MAX_LAYOUT_PRESETS kadar okur', () => {
    const items = Array.from({ length: MAX_LAYOUT_PRESETS + 3 }, (_, i) => ({
      id: `g${i}`,
      name: `Düzen ${i + 1}`,
      layout: defaultLayout(),
    }));
    expect(parseLocalPresets(JSON.stringify(items))).toHaveLength(MAX_LAYOUT_PRESETS);
  });
});

describe('presetNameError', () => {
  const list = [{ id: 1, name: 'Benim Düzenim', layout: defaultLayout() }];

  it('aynı adı reddeder ama kendi kimliğini istisna tutar', () => {
    expect(presetNameError(list, 'benim düzenim')).toContain('zaten var');
    expect(presetNameError(list, 'benim düzenim', 1)).toBeNull();
    expect(presetNameError(list, 'Yeni')).toBeNull();
  });
});

describe('importSummaryMessage', () => {
  it('aktarılan yoksa null döner', () => {
    expect(importSummaryMessage([], ['A'])).toBeNull();
  });

  it('tek ve çoklu aktarım mesajlarını doğru üretir', () => {
    expect(importSummaryMessage(['Kodlama'], [])).toContain('"Kodlama"');
    expect(importSummaryMessage(['A', 'B'], ['C'])).toContain('2 düzen');
    expect(importSummaryMessage(['A', 'B'], ['C'])).toContain('1 tanesi atlandı');
  });
});
