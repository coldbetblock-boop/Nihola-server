import express from 'express';
import fs from 'fs';
import path from 'path';

const app = express();
const PORT = process.env.PORT || 3000;
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const PIN_CODE = process.env.PIN_CODE || '2027';
const OWNER_ID = 787565751;
const PARTNER_ID = 8549740949;
const ALLOWED_IDS = new Set([OWNER_ID, PARTNER_ID]);

const DATA_FILE = path.resolve('./nihola-state.json');

app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function defaultState() {
  return {
    messages: [],
    gifts: [],
    diamonds: { [String(OWNER_ID)]: 0, [String(PARTNER_ID)]: 0 },
    streaks: { [String(OWNER_ID)]: 0, [String(PARTNER_ID)]: 0, gamesPlayed: 0 },
    online: {}
  };
}

function loadState() {
  try {
    if (!fs.existsSync(DATA_FILE)) return defaultState();
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return { ...defaultState(), ...parsed };
  } catch {
    return defaultState();
  }
}

let state = loadState();
function saveState() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
  } catch {}
}

function formatTime() {
  return new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function isSafeHttps(url) {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

app.get('/', (req, res) => {
  res.json({ ok: true, service: 'nihola-server' });
});

app.post('/api/auth', (req, res) => {
  const { userId, name, pin } = req.body || {};
  const uid = Number(userId);
  if (String(pin || '').trim() !== String(PIN_CODE)) {
    return res.status(401).json({ error: 'Неверный PIN-код' });
  }
  if (!ALLOWED_IDS.has(uid)) {
    return res.status(403).json({ error: 'Доступ ограничен' });
  }
  const role = uid === OWNER_ID ? 'admin' : 'partner';
  state.online[String(uid)] = { name: String(name || 'Игрок').slice(0, 40), seenAt: Date.now() };
  saveState();
  res.json({ ok: true, role });
});

app.get('/api/sync', (req, res) => {
  const uid = Number(req.query.userId || OWNER_ID);
  if (!ALLOWED_IDS.has(uid)) {
    return res.status(403).json({ error: 'Доступ ограничен' });
  }
  res.json({
    ok: true,
    messages: state.messages,
    gifts: state.gifts,
    diamonds: state.diamonds,
    streaks: state.streaks,
    online: state.online
  });
});

app.post('/api/chat', (req, res) => {
  const { userId, sender, text, channel, mediaType, mediaUrl, ts } = req.body || {};
  const uid = Number(userId);
  if (!ALLOWED_IDS.has(uid)) {
    return res.status(403).json({ error: 'Доступ ограничен' });
  }
  const cleanText = String(text || '').trim().slice(0, 1000);
  const safeUrl = mediaUrl && isSafeHttps(mediaUrl) ? String(mediaUrl).trim() : null;
  if (!cleanText && !safeUrl) {
    return res.status(400).json({ error: 'Пустое сообщение' });
  }
  const msg = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId: uid,
    sender: String(sender || 'Игрок').slice(0, 40),
    text: cleanText,
    channel: channel === 'game' ? 'game' : 'main',
    mediaType: safeUrl ? (mediaType === 'video' ? 'video' : 'gif') : null,
    mediaUrl: safeUrl,
    ts: Number(ts) || Date.now(),
    time: formatTime()
  };
  state.messages.push(msg);
  if (state.messages.length > 300) state.messages = state.messages.slice(-300);
  saveState();
  res.json({ ok: true, message: msg });
});

app.post('/api/chat/clear', (req, res) => {
  const { userId, channel } = req.body || {};
  const uid = Number(userId);
  if (!ALLOWED_IDS.has(uid)) {
    return res.status(403).json({ error: 'Доступ ограничен' });
  }
  if (channel === 'all') {
    state.messages = [];
  } else if (channel === 'game' || channel === 'main') {
    state.messages = state.messages.filter(m => m.channel !== channel);
  }
  saveState();
  res.json({ ok: true });
});

app.post('/api/gift', (req, res) => {
  const { userId, giftTitle, price } = req.body || {};
  const uid = Number(userId);
  const cost = Math.max(1, Number(price) || 0);
  if (!ALLOWED_IDS.has(uid)) {
    return res.status(403).json({ error: 'Доступ ограничен' });
  }
  const current = state.diamonds[String(uid)] ?? 0;
  if (current < cost) {
    return res.status(400).json({ error: 'Недостаточно бриллиантов' });
  }
  state.diamonds[String(uid)] = current - cost;
  const gift = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    from: uid === OWNER_ID ? 'Владелец' : 'Нихола',
    giftTitle: String(giftTitle || 'Подарок').slice(0, 60),
    price: cost,
    time: formatTime()
  };
  state.gifts.push(gift);
  saveState();
  res.json({ ok: true, gift, diamonds: state.diamonds });
});

app.post('/api/admin/diamonds', (req, res) => {
  const { adminId, targetUserId, amount } = req.body || {};
  if (Number(adminId) !== OWNER_ID) {
    return res.status(403).json({ error: 'Только для администратора' });
  }
  const target = String(Number(targetUserId));
  const delta = Number(amount) || 0;
  state.diamonds[target] = Math.max(0, (state.diamonds[target] ?? 0) + delta);
  saveState();
  res.json({ ok: true, diamonds: state.diamonds });
});

app.post('/api/streak/win', (req, res) => {
  const { userId, winnerId } = req.body || {};
  const uid = Number(userId);
  const wid = Number(winnerId || userId);
  if (!ALLOWED_IDS.has(uid)) {
    return res.status(403).json({ error: 'Доступ ограничен' });
  }
  state.streaks[String(wid)] = (state.streaks[String(wid)] ?? 0) + 1;
  state.streaks.gamesPlayed = (state.streaks.gamesPlayed ?? 0) + 1;
  saveState();
  res.json({ ok: true, streaks: state.streaks });
});

app.post('/api/invite', async (req, res) => {
  const { userId, name } = req.body || {};
  const uid = Number(userId);
  if (!ALLOWED_IDS.has(uid)) {
    return res.status(403).json({ error: 'Доступ ограничен' });
  }
  const targetId = uid === OWNER_ID ? PARTNER_ID : OWNER_ID;
  if (!BOT_TOKEN) {
    return res.json({ ok: true, note: 'BOT_TOKEN не задан на сервере' });
  }
  try {
    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: targetId,
        text: `${name || 'Игрок'} зовёт в игру в «Зимнем выпуске»!`
      })
    });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Не удалось отправить уведомление' });
  }
});

app.listen(PORT, () => {
  console.log(`nihola-server listening on ${PORT}`);
});
