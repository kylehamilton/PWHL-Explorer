// A link that shows a title and a picture when it is pasted into a message.
// Apps read those from the page itself and ignore everything after the # in an
// address, so tools/share-pages.mjs makes one small page per player, goalie,
// team and game when the site is published. Without those pages (on your own
// computer, or for past seasons) the button copies the plain address.
import { app, isCurrent } from './data.js';
import { h } from './ui.js';

// page can also be a function that returns the address to share.
export function shareButton(title, page, id) {
  const url = () => (typeof page === 'function' ? page() : app.site && isCurrent() ? `${app.site}share/${page}-${id}.html` : location.href);
  const label = h('span', null, 'Share');
  const said = h('span', { class: 'vh', role: 'status' });
  const button = h('button', { type: 'button', class: 'btn', onclick: async () => {
    const link = url();
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title, url: link }); } catch { /* closed without sharing */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      label.textContent = 'Link copied'; said.textContent = 'Link copied';
      setTimeout(() => { label.textContent = 'Share'; said.textContent = ''; }, 2500);
    } catch {
      // Copying is blocked, so show the link to copy by hand.
      const field = h('input', { type: 'text', readonly: true, value: link, 'aria-label': 'Link to this page', class: 'share-link' });
      button.replaceWith(field); field.focus(); field.select();
    }
  } }, label);
  return h('div', { class: 'share' }, button, said);
}
