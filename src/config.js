import { OUR_PLACES } from './geo.js';

const env = process.env;
// Ключи Gemini из разных аккаунтов: GEMINI_API_KEY (можно списком через запятую), GEMINI_API_KEYS,
// а также GEMINI_API_KEY_2 … GEMINI_API_KEY_9
const geminiKeys = [
  ...new Set(
    [env.GEMINI_API_KEY, env.GEMINI_API_KEYS, ...Array.from({ length: 8 }, (_, i) => env[`GEMINI_API_KEY_${i + 2}`])]
      .filter(Boolean)
      .flatMap((v) => v.split(/[\s,;]+/))
      .filter(Boolean),
  ),
];
const keyList = (...vals) => [...new Set(vals.filter(Boolean).flatMap((v) => v.split(/[\s,;]+/)).filter(Boolean))];
const groqKeys = keyList(env.GROQ_API_KEY, env.GROQ_API_KEYS, ...Array.from({ length: 8 }, (_, i) => env[`GROQ_API_KEY_${i + 2}`]));
// Дополнительные OpenAI-совместимые провайдеры: готовые пресеты (ключ — в <NAME>_API_KEY, модели — в <NAME>_MODEL)
// и произвольные через EXTRA_LLMS="имя|https://хост/v1|ключ1,ключ2|модель1,модель2; имя2|…"
// Названия моделей в пресетах — отправная точка: они меняются, при несовпадении бот сам уходит на следующую.
const PRESETS = [
  { name: 'github', env: 'GITHUB_MODELS_TOKEN', baseUrl: 'https://models.github.ai/inference', models: 'openai/gpt-4.1-mini,openai/gpt-4o-mini' },
  { name: 'mistral', env: 'MISTRAL_API_KEY', baseUrl: 'https://api.mistral.ai/v1', models: 'mistral-small-latest,mistral-medium-latest' },
  { name: 'openrouter', env: 'OPENROUTER_API_KEY', baseUrl: 'https://openrouter.ai/api/v1', models: 'deepseek/deepseek-chat-v3.1:free,qwen/qwen3-235b-a22b:free' },
  { name: 'cerebras', env: 'CEREBRAS_API_KEY', baseUrl: 'https://api.cerebras.ai/v1', models: 'gpt-oss-120b,llama-3.3-70b' },
  { name: 'nvidia', env: 'NVIDIA_API_KEY', baseUrl: 'https://integrate.api.nvidia.com/v1', models: 'meta/llama-3.3-70b-instruct' },
  { name: 'sambanova', env: 'SAMBANOVA_API_KEY', baseUrl: 'https://api.sambanova.ai/v1', models: 'Meta-Llama-3.3-70B-Instruct' },
  { name: 'cohere', env: 'COHERE_API_KEY', baseUrl: 'https://api.cohere.ai/compatibility/v1', models: 'command-r-plus' },
];
const extraProviders = [];
for (const pr of PRESETS) {
  const keys = keyList(env[pr.env], env[`${pr.env}S`]);
  if (keys.length) extraProviders.push({ name: pr.name, baseUrl: pr.baseUrl, keys, models: keyList(env[`${pr.name.toUpperCase()}_MODEL`] || pr.models) });
}
for (const entry of (env.EXTRA_LLMS || '').split(';').map((x) => x.trim()).filter(Boolean)) {
  const [name, baseUrl, keys, models] = entry.split('|').map((x) => x?.trim());
  if (name && baseUrl && keys && models) extraProviders.push({ name: name.toLowerCase(), baseUrl: baseUrl.replace(/\/+$/, ''), keys: keyList(keys), models: keyList(models) });
}
const num = (k, d) => (env[k] !== undefined && env[k] !== '' ? Number(env[k]) : d);

export const config = {
  botToken: env.BOT_TOKEN,
  geminiKeys,
  // можно списком через запятую: первая — основная, остальные — запасные
  geminiModels: (env.GEMINI_MODEL || 'gemini-3.5-flash-lite,gemini-flash-lite-latest,gemma-4-26b-a4b-it,gemini-3.1-flash-lite,gemini-3.8-flash')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  grokKey: env.GROK_API_KEY,
  // Groq (не путать с Grok от xAI): быстрый запасной мозг и Whisper для голосовых
  extraProviders,
  // Claude (Anthropic API): быстрый и без суточных квот Gemini; ключ только в переменной окружения, не в коде
  // CLAUDE_ONLY=1: тексты пишет только Claude (Gemini остаётся лишь для распознавания фото, Groq — для голосовых)
  // SMART_DIRECT=1: на прямые обращения к Бате отвечает «умная» модель (ANTHROPIC_SMART_MODEL), фон и самовольные реплики — быстрая
  smartDirect: env.SMART_DIRECT === '1',
  claudeOnly: env.CLAUDE_ONLY === '1',
  anthropicKeys: env.ANTHROPIC_ENABLED === '0' ? [] : keyList(env.ANTHROPIC_API_KEY, env.ANTHROPIC_API_KEYS), // ANTHROPIC_ENABLED=0 — Claude выключен, ключ остаётся в переменных
  anthropicModel: env.ANTHROPIC_MODEL || 'claude-haiku-5-5', // болтовня
  anthropicSmartModel: env.ANTHROPIC_SMART_MODEL || 'claude-sonnet-5-5', // объяснения и аналитика
  groqKeys,
  groqModels: keyList(env.GROQ_MODEL || 'openai/gpt-oss-120b,openai/gpt-oss-20b'),
  groqWhisperModel: env.GROQ_WHISPER_MODEL || 'whisper-large-v3-turbo',
  grokModel: env.GROK_MODEL || 'grok-4-fast',
  // «умный» уровень для прямых вопросов, дальше запасные из geminiModels
  geminiSmartModels: (env.GEMINI_SMART_MODEL || 'gemini-3.5-flash')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  wakeHour: num('WAKE_HOUR', 9), // когда желать доброго утра
  quietFrom: num('QUIET_FROM', 0), // ночная тишина: с … до … (по BOT_TZ)
  quietTo: num('QUIET_TO', 8),
  // Админка: числовые Telegram-ID через запятую (надёжнее всего). Если не заданы, админом становится тот,
  // кто первым напишет боту в личку /admin с ником ADMIN_USERNAME; его ID запоминается и дальше решает только он.
  // кто может добавлять бота в группы: approve — в новом чате молчит, пока админ не разрешит (по умолчанию);
  // owner — сразу выходит, если добавил не админ; open — работает сразу, админу только уведомление
  joinPolicy: ['approve', 'owner', 'open'].includes(env.JOIN_POLICY) ? env.JOIN_POLICY : 'approve',
  adminIds: (env.ADMIN_IDS || '').split(/[\s,;]+/).filter(Boolean).map(Number).filter(Number.isFinite),
  adminUsername: (env.ADMIN_USERNAME ?? 'vladik4638').replace(/^@/, '').toLowerCase(),
  aliases: (env.BOT_ALIASES || 'бот')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  tz: env.BOT_TZ || 'Europe/Kyiv', // бот украинский: время по Киеву
  digestHour: num('DIGEST_HOUR', 22),
  digestMinMessages: num('DIGEST_MIN_MESSAGES', 20),
  dataDir: env.DATA_DIR || './data',
  aiRpm: num('AI_RPM', 12),
  // отдельный запрос-«редактор» выбирает лучшую шутку: качество выше, но запросов вдвое больше (имеет смысл на платном тарифе)
  witJudge: env.WIT_JUDGE === '1',
  mediaEnabled: env.MEDIA_ENABLED !== '0', // расшифровка голосовых и описание фото
  mediaPerHour: num('MEDIA_PER_HOUR', 15), // не больше N разборов медиа в час на чат
  roastCooldownMs: num('ROAST_COOLDOWN_HOURS', 3) * 3600_000,
  // Сам в чат не пишет (ни шуток, ни оживлений, ни итогов); отвечает, когда позвали, и кидает графики света
  selfTalk: env.SELF_TALK === '1',
  // Графики отключений света: https://github.com/Baskerville42/outage-data-ua
  outageRepo: env.OUTAGE_REPO || 'Baskerville42/outage-data-ua',
  outageBranch: env.OUTAGE_BRANCH || 'main',
  outageRegion: env.OUTAGE_REGION || 'dnipro', // dnipro | kyiv | kyiv-region | odesa
  // Тревоги и «где летит»: состояние тревоги по области (открытые API без ключа) и публичные Telegram-каналы (страница t.me/s/<канал>)
  // Тревога именно в вашем городе (район), а не во всей области: берётся из постов канала вида «🔴 Криворізький район — повітряна тривога» / «🟢 … — відбій»
  alertArea: env.ALERT_AREA || 'Криворізький район',
  alertAreaLabel: env.ALERT_AREA_LABEL || 'Кривому Розі', // как писать в сообщениях («у Кривому Розі»)
  alertAreaChannels: (env.ALERT_AREA_CHANNELS || 'oborona_kr').split(/[\s,;]+/).filter(Boolean),
  alertRegion: env.ALERT_REGION || 'Дніпропетровська область',
  alertChannels: (env.ALERT_CHANNELS || 'kpszsu,dnipro_alerts,oborona_kr,IMS_KR_TM').split(/[\s,;]+/).filter(Boolean),
  alertKeywords: (env.ALERT_KEYWORDS || '').split(/\s*,\s*/).filter(Boolean), // дополнительные слова (по умолчанию нет): бот пишет только про ваш город (ALERT_PRIORITY)
  // местные каналы Кривого Рога: «терміново в укриття», «коридор», «ховайтесь» там значит, что угроза над городом, даже без названия города
  alertLocal: (env.ALERT_LOCAL_CHANNELS || 'oborona_kr,IMS_KR_TM').split(/[\s,;]+/).filter(Boolean).map((s) => s.toLowerCase()),
  // главное: всё, где упомянут твой город, идёт отдельным срочным сообщением без лимитов
  alertPriority: (env.ALERT_PRIORITY ? env.ALERT_PRIORITY.split(/\s*,\s*/).filter(Boolean) : OUR_PLACES), // всё, что считается «нашими краями» (см. src/geo.js)
  // Писать только про быстрые угрозы (КАБ, бандероль, ракеты); БпЛА, обновления и «гучно» не пересылать. ALERT_FAST_ONLY=0 вернёт всё
  alertFastOnly: env.ALERT_FAST_ONLY !== '0',
  // источник графиков: auto — Yasno, при сбое репозиторий Baskerville42; yasno — только Yasno; repo — только репозиторий
  outageSource: env.OUTAGE_SOURCE || 'auto',
  yasnoRegion: num('YASNO_REGION', 3), // Дніпро
  yasnoDso: num('YASNO_DSO', 301), // ДнЕМ (ДТЕК Дніпровські електромережі), обслуживает и Кривой Рог
  dtekCity: env.DTEK_CITY || 'м. Кривий Ріг', // город для поиска очереди по адресу
  // старые названия очередей → новые (ДТЕК перешёл на схему 1.1–18.1): «6.2=12.1», несколько через запятую, «4.2=7.1|8.1» — подходят обе; пусто — без переименований
  outageLegacy: Object.fromEntries(
    (env.OUTAGE_LEGACY ?? '1.2=2.1,2.1=3.1,2.2=4.1,3.1=5.1,3.2=6.1,4.1=7.1,4.2=8.1,5.1=9.1,5.2=10.1,6.1=11.1,6.2=12.1')
      .split(/[,;]/)
      .map((x) => x.split('=').map((y) => y.trim()))
      .map(([a, b]) => [a, (b || '').split('|').map((y) => y.trim())])
      .filter(([a, bs]) => /^\d{1,2}\.\d$/.test(a) && bs.length && bs.every((b) => /^\d{1,2}\.\d$/.test(b)))
      .map(([a, bs]) => [`GPV${a}`, bs.map((b) => `GPV${b}`)]),
  ), // значение — массив: у бывшей очереди может быть несколько подходящих новых (7.1|8.1)
  outageTz: env.OUTAGE_TZ || 'Europe/Kyiv', // график публикуется по киевскому времени, не зависит от BOT_TZ
  outageHour: num('OUTAGE_HOUR', 7), // утренняя сводка (по BOT_TZ)
  outageEveningHour: num('OUTAGE_EVENING_HOUR', 20), // вечерняя сводка на завтра
  historyInPrompt: 18,
  maxReplyChars: 500,
};
