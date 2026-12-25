'use strict';
// Only reads the selected tab's in-memory metadata. No renderer, disk or network reads.
function tabShareText(tab) {
  const raw = tab && (tab.lazy || tab.url);
  if (typeof raw !== 'string' || raw.length > 8192 ||
      !/^https?:\/\//i.test(raw) || /[\u0000-\u0020\u007f\\]/.test(raw)) return '';
  let url;
  try { url = new URL(raw); } catch { return ''; }
  if (!url.hostname || url.username || url.password) return '';
  const title = (typeof tab.title === 'string' ? tab.title.slice(0, 4096) : '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return (Array.from(title).slice(0, 200).join('').trim() || url.hostname) + '\n' + url.href;
}
module.exports = { tabShareText };
