import express from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const OWNER_ID = Number(process.env.OWNER_ID || 787565751);
const PARTNER_ID = Number(process.env.PARTNER_ID || 8549740949);
const PIN_CODE = String(process.env.PIN_CODE || '2027');

const state = {
  messages: [],
  gifts: [],
  diamonds: {
    [String(OWNER_ID)]: 50,
    [String(PARTNER_ID)]: 50
  },
  streaks: {
    [String(OWNER_ID)]: 0,
    [String(PARTNER_ID)]: 0,
    gamesPlayed: 0
  },
  lastInviteAt: 0,
  online: {}
};

function isAllowedUser(userId) {
  const id = Number(userId);
  return id === OWNER_ID || id === PARTNER_ID;
}

async function sendTelegramMessage(chatId, text) {
  if (!BOT_TOKEN || !chatId) return;
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text })
  });
}

app.post('/api/auth', (req, res) => {
  const { userId, name, pin } = req.body || {};
  if (String(pin) !== PIN_CODE) {
    return res.status(401).json({ ok: false, error: 'Неверный PIN-код' });
  }
  if (!isAllowedUser(userId)) {
    return res.status(403).json({ ok: false, error: 'Доступ закрыт' });
  }
  const id = Number(userId);
  state.online[String(id)] = {
    name: name || (id === OWNER_ID ? 'Админ' : 'Нихола'),
    seenAt: Date.now()
  };
  res.json({ ok: true, role: id === OWNER_ID ? 'admin' : 'partner' });
});

app.get('/api/sync', (req, res) => {
  const userId = Number(req.query.userId);
  if (!isAllowedUser(userId)) return res.status(403).json({ ok: false });

  state.online[String(userId)] = {
    ...(state.online[String(userId)] || {}),
    seenAt: Date.now()
  };

  res.json({
    ok: true,
    messages: state.messages.slice(-120),
    gifts: state.gifts.slice(-60),
    diamonds: state.diamonds,
    streaks: state.streaks,
    online: state.online
  });
});

app.post('/api/chat', (req, res) => {
  const { userId, sender, text, channel } = req.body || {};
  if (!isAllowedUser(userId) || !text?.trim()) return res.status(400).json({ ok: false });

  const msg = {
    id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    sender: sender || (Number(userId) === OWNER_ID ? 'Админ' : 'Нихола'),
    text: String(text).trim().slice(0, 500),
    channel: channel === 'game' ? 'game' : 'main',
    time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  };
  state.messages.push(msg);
  res.json({ ok: true, msg });
});

app.post('/api/gift', async (req, res) => {
  const { userId, giftTitle, price } = req.body || {};
  const id = Number(userId);
  const cost = Number(price || 0);
  if (!isAllowedUser(id) || !giftTitle || cost <= 0) return res.status(400).json({ ok: false });

  const current = state.diamonds[String(id)] || 0;
  if (current < cost) {
    return res.status(400).json({ ok: false, error: 'Недостаточно бриллиантов' });
  }

  state.diamonds[String(id)] = current - cost;
  const senderName = id === OWNER_ID ? 'Админ' : 'Нихола';
  const gift = {
    id: Date.now(),
    from: senderName,
    giftTitle,
    price: cost,
    time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  };
  state.gifts.push(gift);

  const targetId = id === OWNER_ID ? PARTNER_ID : OWNER_ID;
  await sendTelegramMessage(targetId, `💎 «Нихола»: подарок «${giftTitle}» (${cost} 💎) от ${senderName}`);
  res.json({ ok: true, gift, diamonds: state.diamonds });
});

app.post('/api/admin/diamonds', (req, res) => {
  const { adminId, targetUserId, amount } = req.body || {};
  if (Number(adminId) !== OWNER_ID) return res.status(403).json({ ok: false, error: 'Только для админа' });

  const target = Number(targetUserId);
  const delta = Number(amount);
  if (!isAllowedUser(target) || !Number.isFinite(delta)) {
    return res.status(400).json({ ok: false, error: 'Неверные данные' });
  }

  const key = String(target);
  state.diamonds[key] = Math.max(0, (state.diamonds[key] || 0) + delta);
  res.json({ ok: true, diamonds: state.diamonds });
});

app.post('/api/streak/win', (req, res) => {
  const { userId, winnerId } = req.body || {};
  if (!isAllowedUser(userId) || !isAllowedUser(winnerId)) return res.status(403).json({ ok: false });

  const wKey = String(Number(winnerId));
  const lKey = String(Number(winnerId) === OWNER_ID ? PARTNER_ID : OWNER_ID);
  state.streaks[wKey] = (state.streaks[wKey] || 0) + 1;
  state.streaks[lKey] = 0;
  state.streaks.gamesPlayed += 1;
  res.json({ ok: true, streaks: state.streaks });
});

app.post('/api/invite', async (req, res) => {
  const { userId, name } = req.body || {};
  if (!isAllowedUser(userId)) return res.status(403).json({ ok: false });

  const now = Date.now();
  if (now - state.lastInviteAt < 30_000) {
    return res.status(429).json({ ok: false, error: 'Подожди 30 секунд' });
  }
  state.lastInviteAt = now;
  await sendTelegramMessage(OWNER_ID, `♟️ ${name || 'Нихола'} зовёт играть в «Нихола»!`);
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`Nihola server running on ${PORT}`));
