import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  setSearchQuery,
} from '@codemirror/search';
import { EditorSelection, type Extension } from '@codemirror/state';
import { EditorView, type Command, type Panel, type ViewUpdate } from '@codemirror/view';

// Monaco'daki gibi editörün sağ üstünde açılan arama / değiştirme kutusu (Ctrl+F, Ctrl+H).
// CodeMirror'ın arama motorunu kullanır; yalnızca görünüşü ve Türkçe metinleri bizim.

/** Bu kadar eşleşmeden sonra sayılmaz ("1000+"). */
const COUNT_LIMIT = 1000;

const widgets = new WeakMap<EditorView, FindWidget>();

function svg(path: string): string {
  return `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

const ICONS = {
  chevron: svg('<path d="M6 4l4 4-4 4"/>'),
  up: svg('<path d="M8 13V3M4 7l4-4 4 4"/>'),
  down: svg('<path d="M8 3v10M4 9l4 4 4-4"/>'),
  close: svg('<path d="M4 4l8 8M12 4l-8 8"/>'),
  replace: svg('<path d="M3 5h7M7 2l3 3-3 3M13 11H6M9 8l-3 3 3 3"/>'),
  replaceAll: svg('<path d="M2 4h6M2 7h6M10 9l3 3-3 3M2 12h11"/>'),
};

class FindWidget implements Panel {
  readonly dom: HTMLElement;
  readonly top = true;
  private readonly findInput: HTMLInputElement;
  private readonly replaceInput: HTMLInputElement;
  private readonly count: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly options: Record<'caseSensitive' | 'wholeWord' | 'regexp', HTMLButtonElement>;
  private query: SearchQuery;
  private replaceOpen = false;

  constructor(private readonly view: EditorView) {
    this.query = getSearchQuery(view.state);
    widgets.set(view, this);

    const button = (label: string, title: string, onClick: () => void, cls = 'oc-find-btn') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.innerHTML = label; // yalnızca sabit SVG/metin
      b.addEventListener('mousedown', (e) => e.preventDefault()); // odak yazı kutusunda kalsın
      b.addEventListener('click', onClick);
      return b;
    };
    const input = (placeholder: string, label: string) => {
      const i = document.createElement('input');
      i.type = 'text';
      i.className = 'oc-find-input';
      i.placeholder = placeholder;
      i.setAttribute('aria-label', label);
      i.spellcheck = false;
      i.autocomplete = 'off';
      return i;
    };

    this.dom = document.createElement('div');
    this.dom.className = 'oc-find';
    this.dom.setAttribute('role', 'search');
    this.dom.addEventListener('keydown', (e) => this.onKey(e));

    this.toggle = button(ICONS.chevron, 'Değiştirmeyi aç/kapat (Ctrl+H)', () => this.setReplace(!this.replaceOpen), 'oc-find-toggle');

    this.findInput = input('Bul', 'Aranacak metin');
    this.findInput.setAttribute('main-field', 'true');
    this.findInput.value = this.query.search;
    this.findInput.addEventListener('input', () => this.commit(true));

    this.options = {
      caseSensitive: button('Aa', 'Büyük/küçük harfe duyarlı (Alt+C)', () => this.flip('caseSensitive'), 'oc-find-opt'),
      wholeWord: button('<u>ab</u>', 'Tam kelime (Alt+W)', () => this.flip('wholeWord'), 'oc-find-opt'),
      regexp: button('.*', 'Düzenli ifade (Alt+R)', () => this.flip('regexp'), 'oc-find-opt'),
    };
    const findField = document.createElement('div');
    findField.className = 'oc-find-field';
    findField.append(this.findInput, this.options.caseSensitive, this.options.wholeWord, this.options.regexp);

    this.count = document.createElement('span');
    this.count.className = 'oc-find-count';
    this.count.setAttribute('aria-live', 'polite');

    const findRow = document.createElement('div');
    findRow.className = 'oc-find-row';
    findRow.append(
      findField,
      this.count,
      button(ICONS.up, 'Önceki eşleşme (Shift+Enter)', () => findPrevious(this.view)),
      button(ICONS.down, 'Sonraki eşleşme (Enter)', () => findNext(this.view)),
      button(ICONS.close, 'Kapat (Esc)', () => closeSearchPanel(this.view)),
    );

    this.replaceInput = input('Değiştir', 'Yerine yazılacak metin');
    this.replaceInput.value = this.query.replace;
    this.replaceInput.addEventListener('input', () => this.commit(false));
    const replaceRow = document.createElement('div');
    replaceRow.className = 'oc-find-row oc-find-replace';
    const replaceField = document.createElement('div');
    replaceField.className = 'oc-find-field';
    replaceField.append(this.replaceInput);
    replaceRow.append(
      replaceField,
      button(ICONS.replace, 'Değiştir (Enter)', () => replaceNext(this.view)),
      button(ICONS.replaceAll, 'Tümünü değiştir (Ctrl+Alt+Enter)', () => replaceAll(this.view)),
    );

    const rows = document.createElement('div');
    rows.className = 'oc-find-rows';
    rows.append(findRow, replaceRow);
    this.dom.append(this.toggle, rows);

    this.setReplace(false);
    this.syncOptions();
    this.updateCount();
  }

  mount(): void {
    this.findInput.select();
  }

  update(update: ViewUpdate): void {
    for (const tr of update.transactions) {
      for (const effect of tr.effects) {
        if (effect.is(setSearchQuery) && !effect.value.eq(this.query)) {
          // Ctrl+F seçili metinle yeniden açıldı veya sorgu dışarıdan değişti
          this.query = effect.value;
          this.findInput.value = this.query.search;
          this.replaceInput.value = this.query.replace;
          this.syncOptions();
        }
      }
    }
    if (update.docChanged || update.selectionSet || update.transactions.some((tr) => tr.effects.some((e) => e.is(setSearchQuery)))) {
      this.updateCount();
    }
  }

  destroy(): void {
    widgets.delete(this.view);
  }

  setReplace(open: boolean): void {
    this.replaceOpen = open;
    this.dom.classList.toggle('is-replace', open);
    this.toggle.setAttribute('aria-expanded', String(open));
  }

  /** Değiştir satırını açar. Aranacak metin boşsa önce onu yazmak gerekir: odak arama kutusuna gider (VS Code gibi). */
  focusReplace(): void {
    this.setReplace(true);
    const target = this.findInput.value ? this.replaceInput : this.findInput;
    target.focus();
    target.select();
  }

  private flip(option: 'caseSensitive' | 'wholeWord' | 'regexp'): void {
    this.query = new SearchQuery({ ...this.spec(), [option]: !this.query[option] });
    this.view.dispatch({ effects: setSearchQuery.of(this.query) });
    this.syncOptions();
    this.jumpFromSelection();
  }

  private spec() {
    const q = this.query;
    return { search: q.search, caseSensitive: q.caseSensitive, regexp: q.regexp, wholeWord: q.wholeWord, replace: q.replace, literal: q.literal };
  }

  /** Yazı kutularındaki değerlerle sorguyu günceller; aranan metin değiştiyse ilk eşleşmeye gider (yazdıkça ara). */
  private commit(jump: boolean): void {
    const query = new SearchQuery({ ...this.spec(), search: this.findInput.value, replace: this.replaceInput.value });
    if (query.eq(this.query)) return;
    this.query = query;
    this.view.dispatch({ effects: setSearchQuery.of(query) });
    if (jump) this.jumpFromSelection();
  }

  /** İmlecin bulunduğu yerden itibaren ilk eşleşmeyi seçer (yoksa baştan). */
  private jumpFromSelection(): void {
    if (!this.query.valid) return;
    const state = this.view.state;
    const start = state.selection.main.from;
    let match = this.query.getCursor(state, start).next();
    if (match.done) match = this.query.getCursor(state).next();
    if (match.done) return;
    const { from, to } = match.value;
    this.view.dispatch({
      selection: EditorSelection.single(from, to),
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
      userEvent: 'select.search',
    });
  }

  private syncOptions(): void {
    for (const key of ['caseSensitive', 'wholeWord', 'regexp'] as const) {
      this.options[key].classList.toggle('is-on', this.query[key]);
      this.options[key].setAttribute('aria-pressed', String(this.query[key]));
    }
  }

  private updateCount(): void {
    const query = this.query;
    this.dom.classList.remove('is-empty');
    if (!query.search) {
      this.count.textContent = '';
      return;
    }
    if (!query.valid) {
      this.count.textContent = 'Geçersiz ifade';
      this.dom.classList.add('is-empty');
      return;
    }
    const state = this.view.state;
    const selection = state.selection.main;
    let total = 0;
    let current = 0;
    for (const cursor = query.getCursor(state); ; ) {
      const next = cursor.next();
      if (next.done) break;
      total++;
      if (next.value.from === selection.from && next.value.to === selection.to) current = total;
      if (total >= COUNT_LIMIT) break;
    }
    if (total === 0) {
      this.count.textContent = 'Sonuç yok';
      this.dom.classList.add('is-empty');
      return;
    }
    const totalText = total >= COUNT_LIMIT ? `${COUNT_LIMIT}+` : String(total);
    this.count.textContent = current ? `${current} / ${totalText}` : `${totalText} sonuç`;
  }

  private onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeSearchPanel(this.view);
      this.view.focus();
    } else if (e.key === 'Enter' && target === this.findInput) {
      e.preventDefault();
      (e.shiftKey ? findPrevious : findNext)(this.view);
    } else if (e.key === 'Enter' && target === this.replaceInput) {
      e.preventDefault();
      (e.ctrlKey && e.altKey ? replaceAll : replaceNext)(this.view);
    } else if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const option = ({ c: 'caseSensitive', w: 'wholeWord', r: 'regexp' } as const)[e.key.toLowerCase() as 'c' | 'w' | 'r'];
      if (option) {
        e.preventDefault();
        this.flip(option);
      }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      this.focusReplace();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      this.findInput.select();
    }
  }
}

/** Ctrl+H: arama kutusunu değiştirme satırı açık olarak açar. */
export const openReplacePanel: Command = (view) => {
  openSearchPanel(view);
  widgets.get(view)?.focusReplace();
  return true;
};

export const findWidget: Extension = [
  search({ top: true, createPanel: (view) => new FindWidget(view) }),
  // Kutu editörün üstüne yüzer; CodeMirror'ın üst panel alanı yer kaplamasın
  EditorView.theme({
    '.cm-panels.cm-panels-top': { position: 'absolute', top: '0', right: '18px', left: 'auto', border: 'none', background: 'transparent', zIndex: '20' },
  }),
];
