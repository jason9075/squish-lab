import { modalCopy } from '../explain.js';
import { setTypeset } from './typeset.js';
import { prefs, onLanguage, toggleLanguage, htmlLang } from './prefs.js';

/** The 💡 math reference: every formula in one place, with a section index. */
export function createModal({ modal, content, nav, openBtn, closeBtn, langBtn }) {
  let returnFocus = null;

  function goTo(k) {
    content.querySelectorAll('h3')[k]?.scrollIntoView({ block: 'start' });
  }

  async function render() {
    content.lang = nav.lang = htmlLang();
    const ready = setTypeset(content, modalCopy[prefs.language]);
    nav.replaceChildren(...[...content.querySelectorAll('h3')].map((h, k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = h.textContent;
      b.addEventListener('click', () => goTo(k));
      return b;
    }));
    await ready;
  }

  /** Open the reference, at section `k` (counted from 0) if given. */
  async function open(k = 0) {
    returnFocus = document.activeElement;
    modal.hidden = false;
    closeBtn.focus();
    await render();
    goTo(k); // after typesetting, which changes the heights above the section
  }

  function close() {
    if (modal.hidden) return;
    modal.hidden = true;
    returnFocus?.focus?.();
  }

  openBtn.addEventListener('click', () => open());
  closeBtn.addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  modal.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    // keep the focus inside the dialog
    const items = [...modal.querySelectorAll('button')], last = items.length - 1;
    const at = items.indexOf(document.activeElement);
    if (e.shiftKey ? at === 0 : at === last) { e.preventDefault(); items[e.shiftKey ? last : 0].focus(); }
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  langBtn.addEventListener('click', toggleLanguage);
  onLanguage(() => { if (!modal.hidden) render(); });

  return { isOpen: () => !modal.hidden, open };
}
