import { LESSONS } from '../lessons.js';
import { setTypeset } from './typeset.js';
import { prefs, savePrefs, onLanguage, toggleLanguage, htmlLang } from './prefs.js';

const REFRESH_MS = 100;

const UI = {
  task: { en: 'Try it', zhTW: '動手試試' },
  done: { en: 'Done', zhTW: '完成' },
  quiz: { en: 'Quick question', zhTW: '想一想' },
  right: { en: 'Correct.', zhTW: '答對了。' },
  wrong: { en: 'Not quite.', zhTW: '不太對。' },
  reference: { en: 'See the full formulas', zhTW: '看完整公式' },
  prev: { en: '‹ Back', zhTW: '‹ 上一課' },
  next: { en: 'Next ›', zhTW: '下一課 ›' },
  finish: { en: 'Free play ›', zhTW: '自由操作 ›' },
};
const t = (text) => text[prefs.language];
const L = (en, zhTW) => (prefs.language === 'en' ? en : zhTW);

/**
 * The Lessons / Playground tabs and the lesson text. A lesson shows only the side-panel controls it
 * names, sets up its own scene, and watches the simulation to tell when its task is done.
 * The current lesson is in the URL (#lesson-3) so it can be linked to.
 */
export function createLessonPanel(ctx, { panel, controls, modal, input }) {
  const lessonCtx = { ...ctx, input };
  const { ui } = ctx;
  const $ = (id) => document.getElementById(id);
  const top = $('lesson-top'), more = $('lesson-more'), nav = $('lesson-nav');
  const ctls = [...panel.querySelectorAll('[data-ctl]')];
  const groups = [...panel.querySelectorAll('.group')];

  let index = -1;       // -1: playground
  let memory = {};      // scratch space of the current lesson, cleared on entry
  let picked = -1;      // chosen quiz option
  let lastRefresh = 0;

  const lesson = () => LESSONS[index];
  const isDone = (l) => prefs.done.includes(l.id);

  function showControls() {
    const inLesson = index >= 0;
    for (const el of ctls) el.classList.toggle('ctl-hidden', inLesson && !lesson().controls.includes(el.dataset.ctl));
    for (const g of groups) g.classList.toggle('ctl-hidden', inLesson && !g.querySelector('[data-ctl]:not(.ctl-hidden)'));
    panel.classList.toggle('in-lesson', inLesson);
    $('tab-lessons').setAttribute('aria-pressed', inLesson);
    $('tab-playground').setAttribute('aria-pressed', !inLesson);
  }

  function renderQuiz() {
    const { quiz } = lesson(), el = more.querySelector('.quiz');
    const answered = picked >= 0, right = picked === quiz.answer;
    el.innerHTML = `<h3>${t(UI.quiz)}</h3><p>${t(quiz.q)}</p>
      <div class="options">${quiz.options.map((o, k) => {
        const cls = k === picked ? (right ? 'right' : 'wrong') : '';
        return `<button type="button" data-option="${k}" class="${cls}" aria-pressed="${k === picked}">${t(o)}</button>`;
      }).join('')}</div>
      <p class="why" role="status">${answered ? `<b>${t(right ? UI.right : UI.wrong)}</b> ${right ? t(quiz.why) : ''}` : ''}</p>`;
  }

  function renderTask() {
    const l = lesson(), ok = isDone(l), el = top.querySelector('.task');
    el.classList.toggle('ok', ok);
    el.innerHTML = `<h3>${ok ? `✓ ${t(UI.done)}` : t(UI.task)}</h3><p>${t(l.task)}</p>${ok ? `<p class="after">${t(l.done)}</p>` : ''}`;
  }

  function renderNav() {
    const last = index === LESSONS.length - 1;
    nav.lang = htmlLang();
    nav.innerHTML = `
      <button type="button" data-go="${index - 1}" ${index === 0 ? 'disabled' : ''}>${t(UI.prev)}</button>
      <span class="dots">${LESSONS.map((l, k) => `<button type="button" data-go="${k}" class="${isDone(l) ? 'ok' : ''}"
        ${k === index ? 'aria-current="step"' : ''} title="${t(l.title)}" aria-label="${k + 1}. ${t(l.title)}${isDone(l) ? ` (${t(UI.done)})` : ''}">${k + 1}</button>`).join('')}</span>
      <button type="button" data-go="${last ? 'playground' : index + 1}" class="${isDone(lesson()) ? 'primary' : ''}">${t(last ? UI.finish : UI.next)}</button>`;
  }

  /** Text of the current lesson; also after a language change, which keeps the lesson's state. */
  function render() {
    if (index < 0) return;
    const l = lesson();
    top.lang = more.lang = htmlLang();
    top.innerHTML = `<h2 tabindex="-1">${t(l.title)}</h2><div class="prose">${t(l.body)}</div><div class="task" role="status"></div>`;
    more.innerHTML = `${l.figure ? '<figure><svg aria-hidden="true"></svg><figcaption></figcaption></figure>' : ''}
      ${l.live ? '<dl class="live"></dl>' : ''}
      ${l.formula ? '<div class="formula"></div>' : ''}
      <div class="quiz"></div>
      <button type="button" class="reference">${t(UI.reference)}</button>`;
    if (l.formula) setTypeset(more.querySelector('.formula'), l.formula);
    renderTask();
    renderQuiz();
    renderNav();
    refresh();
  }

  function refresh() {
    const l = lesson();
    if (l.figure) {
      const fig = l.figure(lessonCtx, memory, L), svg = more.querySelector('svg');
      if (fig) {
        svg.setAttribute('viewBox', `0 0 ${fig.w} ${fig.h}`);
        svg.innerHTML = fig.svg;
        more.querySelector('figcaption').textContent = fig.caption;
      }
    }
    if (l.live) more.querySelector('.live').innerHTML = l.live(lessonCtx, memory, L).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    if (!isDone(l) && l.check(lessonCtx, memory)) {
      prefs.done.push(l.id);
      savePrefs();
      renderTask();
      renderNav();
    }
  }

  function go(k, { focus = true } = {}) {
    index = Math.min(LESSONS.length - 1, Math.max(0, k));
    memory = {};
    picked = -1;
    prefs.mode = 'lessons';
    prefs.lesson = lesson().id;
    savePrefs();
    history.replaceState(null, '', `#lesson-${index + 1}`);
    showControls();
    controls.applySetup(lesson().setup);
    render();
    panel.scrollTop = 0;
    if (focus) top.querySelector('h2').focus({ preventScroll: true });
  }

  function playground() {
    index = -1;
    prefs.mode = 'playground';
    savePrefs();
    history.replaceState(null, '', location.pathname + location.search);
    top.innerHTML = more.innerHTML = nav.innerHTML = '';
    showControls();
    controls.applySetup();
    panel.scrollTop = 0;
  }

  const resume = () => Math.max(0, LESSONS.findIndex((l) => l.id === prefs.lesson));
  const fromHash = () => { const m = /^#lesson-(\d+)$/.exec(location.hash); return m ? Number(m[1]) - 1 : -1; };

  $('tab-lessons').addEventListener('click', () => { if (index < 0) go(resume(), { focus: false }); });
  $('tab-playground').addEventListener('click', () => { if (index >= 0) playground(); });
  $('lesson-language').addEventListener('click', toggleLanguage);
  onLanguage(render);
  nav.addEventListener('click', (e) => {
    const to = e.target.closest('button')?.dataset.go;
    if (to === 'playground') playground();
    else if (to !== undefined) go(Number(to));
  });
  more.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('reference')) { modal.open(lesson().reference); return; }
    picked = Number(b.dataset.option);
    renderQuiz();
    more.querySelector(`[data-option="${picked}"]`).focus();
  });
  window.addEventListener('hashchange', () => { if (fromHash() >= 0) go(fromHash()); });

  return {
    /** Open what the URL asks for, or where the visitor left off. Applies the page's initial state. */
    start() {
      if (fromHash() >= 0) go(fromHash(), { focus: false });
      else if (prefs.mode === 'playground') playground();
      else go(resume(), { focus: false });
    },

    /** Called on frames that changed something. */
    update() {
      if (index < 0) return;
      lesson().track?.(lessonCtx, memory); // every frame, so quick mouse moves are not missed
      const now = performance.now();
      if (ui.playing && now - lastRefresh < REFRESH_MS) return;
      lastRefresh = now;
      refresh();
    },
  };
}
