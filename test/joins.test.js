import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'joins-'));
process.env.ADMIN_IDS = '777';

const { onMyChatMember, blocked } = await import('../src/joins.js');
const { readLog, historyPage, historyHtml } = await import('../src/chatlog.js');
const { chat, remember } = await import('../src/store.js');
const { app } = await import('../src/respond.js');

const sent = [];
const left = [];
app.id = 1;
app.telegram = {
  sendMessage: async (id, text, o) => (sent.push({ id, text, o }), { message_id: sent.length }),
  callApi: async () => 42,
  leaveChat: async (id) => left.push(id),
};

const upd = (chatId, from, was, now) => ({ myChatMember: { chat: { id: chatId, type: 'supergroup', title: 'Левая группа' }, from, old_chat_member: { status: was }, new_chat_member: { status: now } } });

test('бота добавил чужой: молчит, админ получает уведомление с кнопками', async () => {
  sent.length = 0;
  await onMyChatMember(upd(-1001, { id: 5, first_name: 'Вася', username: 'vasya' }, 'left', 'member'));
  const st = chat(-1001);
  assert.equal(blocked(st), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, 777);
  assert.match(sent[0].text, /жду твоего разрешения/);
  assert.match(sent[0].text, /Вася \(@vasya\)/);
  assert.match(sent[0].text, /участников: 42/);
  const data = sent[0].o.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.ok(data.includes('a:apv:-1001'));
  assert.ok(data.includes('a:hs:-1001'));
});

test('бота добавил админ: работает сразу', async () => {
  await onMyChatMember(upd(-1002, { id: 777, first_name: 'Влад' }, 'left', 'member'));
  assert.equal(blocked(chat(-1002)), false);
});

test('старые чаты (approved не задан) работают как раньше', () => {
  assert.equal(blocked(chat(-1003)), false);
});

test('бота убрали: админ узнаёт', async () => {
  sent.length = 0;
  await onMyChatMember(upd(-1001, { id: 5, first_name: 'Вася' }, 'member', 'kicked'));
  assert.match(sent[0].text, /Меня убрали из «Левая группа»/);
});

test('полный журнал чата: не обрезается, имена кликабельные, страницы', () => {
  const st = chat(-1004);
  st.title = 'Тест';
  remember(st, { id: 1, uid: 9, name: 'Оля', username: 'olya', text: 'привет <всем>', ts: Date.UTC(2026, 11, 3, 10, 0) });
  remember(st, { id: 2, uid: 10, name: 'Петя', text: 'здарова', ts: Date.UTC(2026, 11, 3, 10, 1) });
  for (let i = 0; i < 300; i++) remember(st, { id: 10 + i, uid: 11, name: 'Вася', text: `сообщение ${i} `.repeat(5), ts: Date.UTC(2026, 11, 3, 11, 0) + i * 1000 });
  const log = readLog(-1004, st);
  assert.equal(log.length, 302);
  const last = historyPage(log, 'Тест', 0);
  assert.ok(last.pages > 1);
  assert.ok(last.html.length < 4096);
  assert.match(last.html, /сообщение 299/);
  const first = historyPage(log, 'Тест', last.pages - 1);
  assert.match(first.html, /<a href="https:\/\/t\.me\/olya">Оля<\/a>: привет &lt;всем&gt;/);
  assert.match(first.html, /<a href="tg:\/\/user\?id=10">Петя<\/a>/);
  const html = historyHtml(log, 'Тест');
  assert.match(html, /302 сообщений/);
  assert.match(html, /@olya/);
});
