// KaTeX and Prism, loaded on first use.
let libs = null;

function loadLibs() {
  libs ??= Promise.all([
    import('katex/dist/contrib/auto-render'),
    import('prismjs'),
    import('katex/dist/katex.min.css'),
  ]).then(async ([autoRender, prism]) => {
    const Prism = prism.default;
    globalThis.Prism = Prism; // language components register themselves on the global
    await import('prismjs/components/prism-javascript.js');
    return { renderMathInElement: autoRender.default, Prism };
  });
  return libs;
}

/** Put html into el, then render its $…$ / $$…$$ math and highlight its code blocks. */
export async function setTypeset(el, html) {
  el.innerHTML = html;
  const { renderMathInElement, Prism } = await loadLibs();
  // a later call may have replaced the content meanwhile; typesetting whatever is there now is harmless
  renderMathInElement(el, {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '$', right: '$', display: false },
    ],
  });
  Prism.highlightAllUnder(el);
}
