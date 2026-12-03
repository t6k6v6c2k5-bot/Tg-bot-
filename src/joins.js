import { config } from './config.js';
import { chat, save, chatLink } from './store.js';
import { app } from './respond.js';
import { adminIdList, isAdminId } from './owner.js';

// Контроль чатов: бот сообщает админу, куда и кто его добавил, и (по умолчанию) молчит в новом чате, пока админ не разрешит.
// Чаты, где бот был до этой функции, считаются разрешёнными (approved не задан).

/** Бот в этом чате ничего не делает (ждёт разрешения админа). Историю при этом пишем, чтобы админ видел, что там происходит. */
export const blocked = (st) => st?.approved === false;

const who = (u) => (u ? `${u.first_name || ''}${u.last_name ? ' ' + u.last_name : ''}`.trim() + (u.username ? ` (@${u.username})` : '') + ` · ID ${u.id}` : 'неизвестно');
const btn = (text, data) => ({ text, callback_data: data });

export function joinKeyboard(id, st) {
  const link = chatLink(id, st);
  return {
    inline_keyboard: [
      ...(blocked(st) ? [[btn('✅ Разрешить работать', `a:apv:${id}`)]] : []),
      [btn('👀 Что пишут', `a:hs:${id}`), btn('🔗 Ссылка-приглашение', `a:inv:${id}`)],
      [btn('⚙️ Карточка чата', `a:c:${id}`), btn('🚪 Выйти', `a:lv:${id}`)],
      ...(link ? [[{ text: '🔗 Открыть (если ты участник)', url: link }]] : []),
    ],
  };
}

async function notifyAdmins(text, kb) {
  for (const id of adminIdList()) {
    await app.telegram.sendMessage(id, text, kb ? { reply_markup: kb } : {}).catch((e) => console.warn('[joins] не смог написать админу', id, e.message));
  }
}

/** Событие my_chat_member: бота добавили в чат или убрали из него */
export async function onMyChatMember(ctx) {
  const u = ctx.myChatMember || ctx.update?.my_chat_member;
  if (!u || !['group', 'supergroup', 'channel'].includes(u.chat.type)) return;
  const id = u.chat.id;
  const st = chat(id);
  if (u.chat.title) st.title = u.chat.title;
  if (u.chat.username) st.username = u.chat.username;
  const was = u.old_chat_member?.status;
  const now = u.new_chat_member?.status;
  const inside = (s) => ['member', 'administrator', 'creator', 'restricted'].includes(s);
  const by = u.from;

  if (!inside(was) && inside(now)) {
    const byAdmin = isAdminId(by?.id);
    st.addedBy = by ? { id: by.id, name: by.first_name, username: by.username } : null;
    st.addedAt = Date.now();
    delete st.kickedAt;
    const count = await app.telegram.callApi('getChatMemberCount', { chat_id: id }).catch(() => null);
    if (count) st.memberCount = count;
    if (config.joinPolicy === 'owner' && !byAdmin) {
      save();
      console.log(`[joins] добавили в «${st.title}» (${id}), добавил не админ — выхожу`);
      await app.telegram.leaveChat(id).catch(() => {});
      return notifyAdmins(`🚪 Меня добавили в «${st.title || id}», но добавил не ты, поэтому я сразу вышел.\nКто добавил: ${who(by)}\nУчастников: ${count ?? '?'}`);
    }
    st.approved = byAdmin || config.joinPolicy === 'open' ? true : false;
    save();
    console.log(`[joins] добавили в «${st.title}» (${id}) · ${who(by)} · ${st.approved ? 'работаю' : 'жду разрешения'}`);
    const head = st.approved ? '➕ Меня добавили в чат' : '⏳ Меня добавили в новый чат. Пока молчу и ничего не делаю, жду твоего разрешения';
    return notifyAdmins(
      [
        head,
        `💬 ${st.title || id}${u.chat.username ? ` (@${u.chat.username})` : ''}`,
        `Тип: ${u.chat.type === 'channel' ? 'канал' : 'группа'} · участников: ${count ?? '?'}`,
        `Кто добавил: ${who(by)}`,
        `Мои права: ${now === 'administrator' ? 'админ' : 'обычный участник'}`,
      ].join('\n'),
      joinKeyboard(id, st),
    );
  }

  if (inside(was) && !inside(now)) {
    st.kickedAt = Date.now();
    save();
    console.log(`[joins] убрали из «${st.title}» (${id}) · ${who(by)}`);
    if (by?.id !== app.id) await notifyAdmins(`➖ Меня убрали из «${st.title || id}».\nКто: ${who(by)}`);
  }
}

/** Последние сообщения людей в чате: для админа, который сам туда зайти не может */
export function historyText(st, n = 20) {
  const msgs = st.history.filter((m) => !m.bot).slice(-n);
  if (!msgs.length) return `👀 «${st.title || ''}»: пока ни одного сообщения не видел.`;
  const t = (ts) => new Intl.DateTimeFormat('ru-RU', { timeZone: config.outageTz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(ts);
  const lines = msgs.map((m) => `${t(m.ts)} ${m.name}: ${String(m.text || '').replace(/\s+/g, ' ').slice(0, 200)}`);
  let text = `👀 Последние ${msgs.length} сообщ. в «${st.title || ''}»:\n\n${lines.join('\n')}`;
  if (text.length > 3900) text = text.slice(0, 3900) + '…';
  return text;
}
