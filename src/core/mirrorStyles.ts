/** Mirror only owned nodes; theme changes and Vite HMR replace rather than accumulate styles. */
export function mirrorStyles(source: Document, target: Document): () => void {
  let copies: Node[] = [];
  const sync = () => {
    copies.forEach((node) => node.parentNode?.removeChild(node));
    copies = [...source.querySelectorAll('link[rel="stylesheet"], style')].map((node) => {
      const copy = node.cloneNode(true);
      target.head.append(copy);
      return copy;
    });
    target.documentElement.lang = source.documentElement.lang;
    const theme = source.documentElement.getAttribute('data-theme');
    if (theme === null) target.documentElement.removeAttribute('data-theme');
    else target.documentElement.setAttribute('data-theme', theme);
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(source.head, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
  });
  observer.observe(source.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'lang'],
  });
  return () => {
    observer.disconnect();
    copies.forEach((node) => node.parentNode?.removeChild(node));
  };
}
