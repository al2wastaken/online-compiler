import { defaultLayout, hidePanel, MAX_LAYOUT_PRESETS, movePanel, presetLayout } from '@oc/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Browser, createTestApp, registerVerified, type TestApp } from './helpers';

let t: TestApp;
let ali: Browser;
let veli: Browser;
beforeAll(async () => {
  t = await createTestApp();
  ali = await registerVerified(t, 'ali', 'ali@ornek.com');
  veli = await registerVerified(t, 'veli', 'veli@ornek.com');
});
afterAll(async () => {
  await t?.close();
});

describe('düzen API', () => {
  it('giriş ister', async () => {
    const guest = new Browser(t.app);
    expect((await guest.get('/api/layout')).statusCode).toBe(401);
    expect((await guest.put('/api/layout', { layout: defaultLayout() })).statusCode).toBe(401);
  });

  it('kaydeder, okur ve sıfırlar', async () => {
    expect((await ali.get('/api/layout')).json()).toEqual({ layout: null, presets: [] });
    const layout = hidePanel(movePanel(defaultLayout(), 'terminal', { panel: 'editor' }, 'bottom'), 'files');
    const saved = await ali.put('/api/layout', { layout });
    expect(saved.statusCode).toBe(200);
    expect((await ali.get('/api/layout')).json().layout).toEqual(layout);
    // Başka kullanıcı etkilenmez
    expect((await veli.get('/api/layout')).json().layout).toBeNull();
    expect((await ali.delete('/api/layout')).statusCode).toBe(200);
    expect((await ali.get('/api/layout')).json().layout).toBeNull();
  });

  it('bozuk düzeni reddeder, onarılabileni onarır', async () => {
    expect((await ali.put('/api/layout', { layout: { version: 1, root: 'x' } })).statusCode).toBe(400);
    expect(
      (
        await ali.put('/api/layout', {
          layout: { version: 1, root: { type: 'tabs', panels: ['terminal'], active: 'terminal' } },
        })
      ).statusCode,
    ).toBe(400);
    const repaired = await ali.put('/api/layout', {
      layout: { version: 1, root: { type: 'tabs', panels: ['editor', 'virus'], active: 'virus' }, hidden: ['editor'] },
    });
    expect(repaired.statusCode).toBe(200);
    const layout = repaired.json().layout;
    expect(layout.hidden).toEqual([]);
    expect(JSON.stringify(layout)).not.toContain('virus');
  });

  it('çok büyük gövdeyi reddeder', async () => {
    const huge = { ...defaultLayout(), padding: 'x'.repeat(64 * 1024) };
    expect((await ali.put('/api/layout', { layout: huge })).statusCode).toBe(413);
  });
});

describe('kullanıcı düzenleri', () => {
  it('oluştur, adını değiştir, sil; başkası göremez / silemez', async () => {
    const created = await ali.post('/api/layout/presets', { name: 'Sunum', layout: presetLayout('focus') });
    expect(created.statusCode).toBe(200);
    const id: number = created.json().preset.id;

    expect((await ali.post('/api/layout/presets', { name: 'sunum', layout: defaultLayout() })).statusCode).toBe(409);
    expect((await ali.post('/api/layout/presets', { name: '  ', layout: defaultLayout() })).statusCode).toBe(400);
    expect((await ali.post('/api/layout/presets', { name: 'Bozuk', layout: { version: 1 } })).statusCode).toBe(400);

    expect((await ali.put(`/api/layout/presets/${id}`, { name: 'Ders' })).statusCode).toBe(200);
    expect((await veli.put(`/api/layout/presets/${id}`, { name: 'Ele geçir' })).statusCode).toBe(404);
    expect((await veli.delete(`/api/layout/presets/${id}`)).statusCode).toBe(404);
    expect((await veli.get('/api/layout')).json().presets).toEqual([]);

    const list = (await ali.get('/api/layout')).json().presets;
    expect(list).toEqual([{ id, name: 'Ders', layout: presetLayout('focus') }]);

    expect((await ali.delete(`/api/layout/presets/${id}`)).statusCode).toBe(200);
    expect((await ali.get('/api/layout')).json().presets).toEqual([]);
  });

  it(`en fazla ${MAX_LAYOUT_PRESETS} düzen`, async () => {
    const user = await registerVerified(t, 'zeynep', 'zeynep@ornek.com');
    for (let i = 0; i < MAX_LAYOUT_PRESETS; i++) {
      expect((await user.post('/api/layout/presets', { name: `Düzen ${i}`, layout: defaultLayout() })).statusCode).toBe(
        200,
      );
    }
    const over = await user.post('/api/layout/presets', { name: 'Fazla', layout: defaultLayout() });
    expect(over.statusCode).toBe(400);
  });

  it('misafir düzenlerini içe aktarır, aynı adda olanı atlar', async () => {
    const user = await registerVerified(t, 'ayse', 'ayse@ornek.com');
    await user.post('/api/layout/presets', { name: 'Ödev', layout: defaultLayout() });
    const imported = await user.post('/api/layout/presets/import', {
      presets: [
        { name: 'ödev', layout: presetLayout('vscode') },
        { name: 'Geniş', layout: presetLayout('terminal-left') },
        { name: 'Bozuk', layout: { version: 9 } },
      ],
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json()).toMatchObject({ added: ['Geniş'], skipped: ['ödev'] });
    expect(imported.json().presets.map((p: { name: string }) => p.name)).toEqual(['Ödev', 'Geniş']);
  });
});
