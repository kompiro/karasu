/**
 * SVG files that act on the page they are expanded into (#4501). As an `<image>` each of
 * them is a picture and does nothing. `beacon` is an address a request would show up at;
 * a script marks the page by setting `window.pwned`.
 */
export const hostileSvgs = (beacon: string): Record<string, string> => {
  const svg = (content: string, attributes = "") =>
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `viewBox="0 0 24 24"${attributes}><rect width="24" height="24" fill="#00f"/>${content}</svg>`;
  const mark = "(window.top||window).pwned=1;window.pwned=1";
  return {
    script: svg(`<script>${mark}</script>`),
    "script-src": svg(`<script href="${beacon}/script.js"/>`),
    onload: svg("", ` onload="${mark}"`),
    onerror: svg(`<image href="x:" onerror="${mark}"/>`),
    onbegin: svg(`<animate attributeName="x" dur="1s" onbegin="${mark}"/>`),
    "foreign-html": svg(
      `<foreignObject width="24" height="24"><img xmlns="http://www.w3.org/1999/xhtml" src="x:" onerror="${mark}"/></foreignObject>`,
    ),
    "foreign-iframe": svg(
      `<foreignObject width="24" height="24"><iframe xmlns="http://www.w3.org/1999/xhtml" src="${beacon}/frame"/></foreignObject>`,
    ),
    "javascript-link": svg(
      `<a href="javascript:${mark}" xlink:href="javascript:${mark}"><rect width="24" height="24"/></a>`,
    ),
    "remote-image": svg(`<image href="${beacon}/image.png" width="1" height="1"/>`),
    css: svg(
      `<style>@import url("${beacon}/style.css"); rect, body, text { fill: red; display: none }</style>`,
    ),
  };
};
