const HERE = import.meta.url;
const SHELL = new URL('./', HERE).href;
const ASKED = 'at';
const ALONE = 'alone';

const framed = window.parent !== window;
const asked = new URLSearchParams(location.search);
const alone = Boolean(window.studioTool) || navigator.webdriver || asked.has(ALONE);

function tell() {
  window.parent.postMessage({ studio: ASKED, href: location.href, title: document.title }, location.origin);
}

function telling(change) {
  return function told(...given) {
    const result = change.apply(this, given);
    tell();
    return result;
  };
}

if (framed) {
  history.replaceState = telling(history.replaceState);
  history.pushState = telling(history.pushState);
  window.addEventListener('hashchange', tell);
  window.addEventListener('popstate', tell);
  tell();
} else if (!alone) location.replace(`${SHELL}#${location.pathname}${location.search}${location.hash}`);
