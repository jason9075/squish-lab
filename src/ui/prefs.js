// What the page remembers between visits: language, last lesson, finished lessons.
// Storage can be blocked or full; the page then just starts fresh each time.

const KEY = 'squish-lab';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { /* start fresh */ }

export const prefs = {
  language: saved.language ?? (navigator.language?.toLowerCase().startsWith('zh') ? 'zhTW' : 'en'),
  mode: saved.mode === 'playground' ? 'playground' : 'lessons',
  lesson: typeof saved.lesson === 'string' ? saved.lesson : '',
  done: Array.isArray(saved.done) ? saved.done : [],
};

export function savePrefs() {
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* not remembered */ }
}

const listeners = [];
/** fn() runs after the language changed. */
export const onLanguage = (fn) => listeners.push(fn);
export function toggleLanguage() {
  prefs.language = prefs.language === 'en' ? 'zhTW' : 'en';
  savePrefs();
  for (const fn of listeners) fn();
}
export const htmlLang = () => (prefs.language === 'en' ? 'en' : 'zh-Hant');
