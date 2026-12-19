'use strict';

// With .nojekyll, GitHub Pages serves Markdown unrendered, so open it in GitHub's rendered view at the same anchor.
{
  const pages = location.hostname.match(/^([^.]+)\.github\.io$/);
  const repo = location.pathname.split('/')[1];
  if (pages && repo) {
    const site = `/${repo}/`;
    for (const link of document.querySelectorAll('a[href]')) {
      const url = new URL(link.href);
      if (url.origin === location.origin && url.pathname.startsWith(site) && url.pathname.endsWith('.md')) {
        link.href = `https://github.com/${pages[1]}/${repo}/blob/main/docs/${url.pathname.slice(site.length)}${url.hash}`;
      }
    }
  }
}
