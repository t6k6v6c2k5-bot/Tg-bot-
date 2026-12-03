import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

// Полная история сообщений группы с момента, как бот в ней (для админа, который сам туда зайти не может).
// Хранится построчно (JSON Lines) в DATA_DIR/chatlog/<id чата>.jsonl на Volume и не обрезается.
// Для чатов, где бот был до появления журнала, журнал начинается с того, что осталось в памяти (st.history).

const dir = () => path.join(config.dataDir, 'chatlog');
const file = (id) => path.join(dir(), `${id}.jsonl`);
const pick = (m) => ({ ts: m.ts, uid: m.uid, name: m.name, username: m.username, text: m.text, ...(m.bot ? { bot: true } : {}) });

export function appendLog(id, st, entry) {
  if (!(id < 0)) return; // только группы
  try {
    fs.mkdirSync(dir(), { recursive: true });
    const f = file(id);
    if (!fs.existsSync(f)) {
      // первый раз: переносим всё, что бот уже помнит (включая это сообщение)
      fs.writeFileSync(f, st.history.map((m) => JSON.stringify(pick(m))).join('\n') + '\n');
      return;
    }
    fs.appendFileSync(f, JSON.stringify(pick(entry)) + '\n');
  } catch (e) {
    console.error('[chatlog]', id, e.message);
  }
}

export function readLog(id, st = null) {
  try {
    return fs
      .readFileSync(file(id), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return (st?.history || []).map(pick); // журнала ещё нет
  }
}

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Ссылка на человека: публичный ник открывается у всех, иначе профиль по ID (tg://user) */
export const userUrl = (m) => (m.username ? `https://t.me/${m.username}` : m.uid ? `tg://user?id=${m.uid}` : null);
const nameHtml = (m) => {
  const n = esc(m.bot ? `🤖 ${m.name}` : m.name || 'аноним');
  const u = m.bot ? null : userUrl(m);
  return u ? `<a href="${esc(u)}">${n}</a>` : `<b>${n}</b>`;
};
const fmt = (ts, o) => new Intl.DateTimeFormat('ru-RU', { timeZone: config.outageTz, ...o }).format(ts);

/**
 * Страница истории для Telegram (HTML). page 0 — самые свежие сообщения, 1 — перед ними и т. д.
 * @returns {{html:string, page:number, pages:number, total:number}}
 */
export function historyPage(entries, title, page = 0, limit = 3500) {
  // режем с конца на страницы, чтобы каждая влезла в одно сообщение Telegram
  const pages = [];
  let cur = [];
  let len = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    const m = entries[i];
    const line = `<i>${fmt(m.ts, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</i> ${nameHtml(m)}: ${esc(String(m.text || '').replace(/\s+/g, ' ').slice(0, 400))}`;
    if (len + line.length > limit && cur.length) {
      pages.push(cur);
      cur = [];
      len = 0;
    }
    cur.unshift(line);
    len += line.length + 1;
  }
  if (cur.length) pages.push(cur);
  if (!pages.length) return { html: `👀 «${esc(title)}»: сообщений пока нет.`, page: 0, pages: 0, total: 0 };
  const p = Math.min(Math.max(0, page), pages.length - 1);
  const head = `👀 <b>${esc(title)}</b> · стр. ${pages.length - p} из ${pages.length} · всего сообщений ${entries.length}`;
  return { html: `${head}\n\n${pages[p].join('\n')}`, page: p, pages: pages.length, total: entries.length };
}

/** Вся история одним HTML-файлом (открывается в браузере; имена кликабельные) */
export function historyHtml(entries, title) {
  const rows = entries
    .map((m) => {
      const u = m.bot ? null : userUrl(m);
      const who = u ? `<a href="${esc(u)}">${esc(m.name || 'аноним')}</a>` : `<b>${esc(m.bot ? `🤖 ${m.name}` : m.name || 'аноним')}</b>`;
      return `<div class="m${m.bot ? ' bot' : ''}"><span class="t">${fmt(m.ts, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span> ${who}${m.username ? ` <span class="u">@${esc(m.username)}</span>` : ''}<div class="x">${esc(m.text || '')}</div></div>`;
    })
    .join('\n');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:15px/1.45 system-ui,sans-serif;margin:0;padding:16px;background:#fff;color:#111}h1{font-size:18px}.m{padding:8px 0;border-bottom:1px solid #eee}.t{color:#888;font-size:12px}.u{color:#888;font-size:12px}.x{white-space:pre-wrap;margin-top:2px}.bot .x{color:#555}a{color:#2a6fdb;text-decoration:none;font-weight:600}
@media(prefers-color-scheme:dark){body{background:#111;color:#eee}.m{border-color:#222}.bot .x{color:#aaa}a{color:#6aa5ff}}</style></head>
<body><h1>${esc(title)} · ${entries.length} сообщений</h1>${rows}</body></html>`;
}
