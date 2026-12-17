import { describe, expect, it } from 'vitest';
import {
  LAYOUT_PRESETS,
  PANEL_IDS,
  allPanels,
  defaultLayout,
  findGroup,
  hidePanel,
  layoutBytes,
  MAX_LAYOUT_BYTES,
  movePanel,
  parseLayout,
  presetLayout,
  sameLayout,
  setActive,
  setSizes,
  showPanel,
  validatePresetName,
  visibleTree,
  type Layout,
  type LayoutNode,
  type PanelId,
} from '../src/layout';

type VisibleNode = NonNullable<ReturnType<typeof visibleTree>>;
const visiblePanels = (node: VisibleNode): PanelId[] =>
  node.type === 'tabs' ? node.panels : node.children.flatMap((c) => visiblePanels(c.node));
const sorted = (ids: PanelId[]) => [...ids].sort();

/** Her panel tam bir kez, her bölmede boy sayısı çocuk sayısına eşit ve toplam ~100. */
function expectValid(layout: Layout) {
  expect(sorted(allPanels(layout.root))).toEqual(sorted([...PANEL_IDS]));
  function walk(node: LayoutNode) {
    if (node.type === 'tabs') {
      expect(node.panels).toContain(node.active);
      return;
    }
    expect(node.children.length).toBeGreaterThanOrEqual(2);
    expect(node.sizes).toHaveLength(node.children.length);
    expect(node.sizes.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 0);
    for (const child of node.children) {
      if (child.type === 'split') expect(child.direction).not.toBe(node.direction);
      walk(child);
    }
  }
  walk(layout.root);
  expect(layout.hidden).not.toContain('editor');
}

describe('hazır düzenler', () => {
  it.each(Object.keys(LAYOUT_PRESETS))('%s geçerli ve sınırın altında', (id) => {
    const layout = presetLayout(id as keyof typeof LAYOUT_PRESETS);
    expectValid(layout);
    expect(parseLayout(layout)).toEqual(layout);
    expect(layoutBytes(layout)).toBeLessThan(MAX_LAYOUT_BYTES);
  });

  it('presetLayout kopya döndürür', () => {
    const a = presetLayout('vscode');
    a.hidden.push('files');
    expect(presetLayout('vscode').hidden).toEqual([]);
  });
});

describe('parseLayout', () => {
  it('bozuk değerleri reddeder', () => {
    for (const value of [
      null,
      1,
      'x',
      [],
      {},
      { version: 2, root: defaultLayout().root },
      { version: 1, root: { type: 'x' } },
    ]) {
      expect(parseLayout(value)).toBeNull();
    }
  });

  it('editörü olmayan düzeni reddeder', () => {
    expect(
      parseLayout({ version: 1, root: { type: 'tabs', panels: ['terminal'], active: 'terminal' }, hidden: [] }),
    ).toBeNull();
  });

  it('bilinmeyen ve tekrarlanan panelleri atar, eksikleri ekler', () => {
    const layout = parseLayout({
      version: 1,
      root: {
        type: 'split',
        direction: 'row',
        sizes: [50, 50],
        children: [
          { type: 'tabs', panels: ['editor', 'hacker', 'editor'], active: 'hacker' },
          { type: 'tabs', panels: ['terminal'], active: 'terminal' },
        ],
      },
      hidden: ['editor', 'terminal', 'terminal', 'nope'],
    })!;
    expectValid(layout);
    expect(findGroup(layout, 'chat')!.node.panels).toContain('terminal');
    expect(findGroup(layout, 'files')!.node.panels).toContain('editor');
    expect(layout.hidden).toEqual(['terminal']);
  });

  it('tek çocuklu ve iç içe aynı yönlü bölmeleri sadeleştirir, boyları ölçekler', () => {
    const layout = parseLayout({
      version: 1,
      root: {
        type: 'split',
        direction: 'row',
        sizes: [1, 3],
        children: [
          {
            type: 'split',
            direction: 'column',
            sizes: [10],
            children: [{ type: 'tabs', panels: ['editor'], active: 'editor' }],
          },
          {
            type: 'split',
            direction: 'row',
            sizes: [1, 1],
            children: [
              { type: 'tabs', panels: ['terminal', 'chat', 'figures'], active: 'chat' },
              { type: 'tabs', panels: ['workspaces', 'files'], active: 'files' },
            ],
          },
        ],
      },
      hidden: [],
    })!;
    expectValid(layout);
    expect(layout.root.type).toBe('split');
    const root = layout.root as Extract<LayoutNode, { type: 'split' }>;
    expect(root.children).toHaveLength(3);
    expect(root.sizes).toEqual([25, 37.5, 37.5]);
  });

  it('çok derin ağacı reddeder', () => {
    let node: unknown = { type: 'tabs', panels: ['editor'], active: 'editor' };
    for (let i = 0; i < 10; i++)
      node = { type: 'split', direction: i % 2 ? 'row' : 'column', sizes: [1], children: [node] };
    expect(parseLayout({ version: 1, root: node, hidden: [] })).toBeNull();
  });

  it('geçersiz yakınlaştırmayı atar', () => {
    const layout = parseLayout({ ...defaultLayout(), zoom: { editor: 1.25, terminal: 7, chat: 1 } })!;
    expect(layout.zoom).toEqual({ editor: 1.25 });
  });
});

describe('gizleme', () => {
  it('panel yerini koruyarak gizlenir ve geri gelir', () => {
    const start = defaultLayout();
    const hidden = hidePanel(start, 'files');
    expect(hidden.hidden).toEqual(['files']);
    expect(visiblePanels(visibleTree(hidden)!)).not.toContain('files');
    const shown = showPanel(hidden, 'files');
    expect(sameLayout(shown, start)).toBe(true);
  });

  it('editör gizlenemez', () => {
    const start = defaultLayout();
    expect(hidePanel(start, 'editor')).toBe(start);
  });

  it('gizli paneli gösterince grubunda öne gelir', () => {
    const layout = showPanel(hidePanel(defaultLayout(), 'chat'), 'chat');
    expect(findGroup(layout, 'chat')!.node.active).toBe('chat');
  });
});

describe('visibleTree', () => {
  it('görünen paneli kalmayan dalı çıkarır ve tek çocuğu yukarı taşır', () => {
    let layout = defaultLayout();
    layout = hidePanel(hidePanel(layout, 'workspaces'), 'files');
    const tree = visibleTree(layout, ['figures'])!;
    expect(tree.type).toBe('split');
    if (tree.type !== 'split') return;
    // kenar çubuğu çıktı: editör ve terminal grubu kaldı, asıl sıraları 1 ve 2
    expect(tree.children.map((c) => c.index)).toEqual([1, 2]);
    expect(tree.children[1]!.node).toMatchObject({ type: 'tabs', panels: ['terminal', 'chat'], path: [2, 0] });
  });

  it('etkin panel gizliyse ilk görüneni seçer', () => {
    const layout = hidePanel(setActive(defaultLayout(), 'chat'), 'chat');
    const tree = visibleTree(layout, ['figures'])!;
    expect(tree.type === 'split' && tree.children[2]!.node).toMatchObject({ panels: ['terminal'], active: 'terminal' });
  });
});

describe('movePanel', () => {
  it('ortaya bırakınca sekme olur', () => {
    const layout = movePanel(defaultLayout(), 'figures', { panel: 'editor' }, 'center');
    expectValid(layout);
    expect(findGroup(layout, 'editor')!.node).toEqual({
      type: 'tabs',
      panels: ['editor', 'figures'],
      active: 'figures',
    });
  });

  it('alta bırakınca editör ve terminal alt alta olur (VS Code tarzı)', () => {
    let layout = movePanel(defaultLayout(), 'terminal', { panel: 'editor' }, 'bottom');
    layout = movePanel(layout, 'chat', { panel: 'terminal' }, 'center');
    expectValid(layout);
    const editor = findGroup(layout, 'editor')!;
    const terminal = findGroup(layout, 'terminal')!;
    expect(editor.path.slice(0, -1)).toEqual(terminal.path.slice(0, -1));
    expect(terminal.node.panels).toEqual(['terminal', 'chat']);
  });

  it('aynı yönlü bölmede kardeş olarak eklenir', () => {
    const layout = movePanel(defaultLayout(), 'figures', { panel: 'editor' }, 'right');
    expectValid(layout);
    const root = layout.root as Extract<LayoutNode, { type: 'split' }>;
    expect(root.children).toHaveLength(4);
    expect(root.children[2]).toEqual({ type: 'tabs', panels: ['figures'], active: 'figures' });
  });

  it('köke bırakınca bütün bir kenara yerleşir', () => {
    const layout = movePanel(defaultLayout(), 'terminal', { root: true }, 'bottom');
    expectValid(layout);
    const root = layout.root as Extract<LayoutNode, { type: 'split' }>;
    expect(root.direction).toBe('column');
    expect(root.children[1]).toEqual({ type: 'tabs', panels: ['terminal'], active: 'terminal' });
  });

  it('gizli paneli taşıyınca görünür olur', () => {
    const layout = movePanel(hidePanel(defaultLayout(), 'figures'), 'figures', { panel: 'editor' }, 'left');
    expect(layout.hidden).not.toContain('figures');
  });

  it('kendi üzerine bırakmak değişiklik yapmaz', () => {
    const start = defaultLayout();
    expect(movePanel(start, 'editor', { panel: 'editor' }, 'left')).toBe(start);
    expect(movePanel(start, 'terminal', { panel: 'terminal' }, 'center')).toBe(start);
  });

  it('grubundaki tek panel değilse kendi grubunun kenarına ayrılır', () => {
    const layout = movePanel(defaultLayout(), 'chat', { panel: 'terminal' }, 'right');
    expectValid(layout);
    expect(findGroup(layout, 'chat')!.node.panels).toEqual(['chat']);
    expect(findGroup(layout, 'terminal')!.node.panels).toEqual(['terminal']);
  });

  it('art arda rastgele taşımalar her zaman geçerli düzen üretir', () => {
    const positions = ['left', 'right', 'top', 'bottom', 'center'] as const;
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    let layout = defaultLayout();
    for (let i = 0; i < 300; i++) {
      const panel = PANEL_IDS[random(PANEL_IDS.length)]!;
      const target = random(8) === 0 ? ({ root: true } as const) : { panel: PANEL_IDS[random(PANEL_IDS.length)]! };
      layout = movePanel(layout, panel, target, positions[random(positions.length)]!);
      expectValid(layout);
      expect(parseLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
      expect(layoutBytes(layout)).toBeLessThan(MAX_LAYOUT_BYTES);
    }
  });
});

describe('setSizes', () => {
  it('verilen çocukların boyunu değiştirir ve toplamı 100 tutar', () => {
    const layout = setSizes(defaultLayout(), [], { 0: 30, 1: 35 });
    const root = layout.root as Extract<LayoutNode, { type: 'split' }>;
    expect(root.sizes.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);
    expect(root.sizes[0]).toBeGreaterThan(root.sizes[1]! - 10);
  });

  it('geçersiz yolu yok sayar', () => {
    const start = defaultLayout();
    expect(setSizes(start, [9, 9], { 0: 1 })).toBe(start);
  });
});

describe('validatePresetName', () => {
  it('adı denetler', () => {
    expect(validatePresetName('Sunum düzeni')).toBeNull();
    expect(validatePresetName('  ')).not.toBeNull();
    expect(validatePresetName('x'.repeat(41))).not.toBeNull();
    expect(validatePresetName('a\u0007b')).not.toBeNull();
  });
});
