/* Static hosts serve directory indexes without a server-side redirect. */
(() => {
  'use strict';

  if (location.protocol === 'file:') {
    // A browser opening an extracted copy needs the actual file, not a directory listing.
    for (const link of document.querySelectorAll('a[href]')) {
      const url = new URL(link.href);
      if (url.protocol === 'file:' && url.pathname.endsWith('/')) {
        url.pathname += 'index.html';
        link.href = url.href;
      }
    }
  } else if (location.pathname.endsWith('/index.html')) {
    const url = new URL(location.href);
    url.pathname = url.pathname.slice(0, -'index.html'.length);
    history.replaceState(history.state, '', url);
  }

  const redirect = document.querySelector('a[data-redirect]');
  if (redirect) {
    const destination = new URL(redirect.href);
    destination.search = location.search;
    if (!destination.hash) destination.hash = location.hash;
    location.replace(destination.href);
  }
})();
