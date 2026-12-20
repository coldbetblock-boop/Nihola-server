const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const DATA_FILE = path.join(__dirname, 'data.json');
const ROOM_ID = 'private_room_2027';

// Начальная расстановка шашек:
// 0 = пусто, 1 = белая шашка, 2 = белая дамка, 3 = чёрная шашка, 4 = чёрная дамка
function createInitialBoard() {
  const board = Array.from({ length: 8 }, () => Array(8).fill(0));
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 1) {
        if (r < 3) board[r][c] = 3;      // чёрные сверху
        else if (r > 4) board[r][c] = 1; // белые снизу
      }
    }
  }
  return board;
}

function loadState() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.board) && Array.isArray(parsed.messages)) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Ошибка чтения data.json:', err.message);
  }
  return {
    board: createInitialBoard(),
    turn: 'white', // 'white' | 'black'
    mustContinue: null, // { r, c } если идёт серия взятий
    messages: [],
    winner: null
  };
}

let state = loadState();

function saveState() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(state), 'utf8');
  } catch (err) {
    console.error('Ошибка записи data.json:', err.message);
  }
}

app.get('/', (req, res) => {
  res.send('Nihola server is running');
});

app.get('/health', (req, res) => {
  res.json({ ok: true, messagesCount: state.messages.length, turn: state.turn });
});

io.on('connection', (socket) => {
  socket.join(ROOM_ID);

  // Сразу отправляем актуальное состояние подключившемуся игроку
  socket.emit('state_sync', state);

  // Новый ход с клиента (проверяем и сохраняем на сервере)
  socket.on('make_move', (payload) => {
    if (!payload || !Array.isArray(payload.board)) return;
    state.board = payload.board;
    state.turn = payload.turn === 'black' ? 'black' : 'white';
    state.mustContinue = payload.mustContinue || null;
    state.winner = payload.winner || null;
    saveState();
    io.to(ROOM_ID).emit('state_sync', state);
  });

  // Сброс / новая игра
  socket.on('reset_game', () => {
    state.board = createInitialBoard();
    state.turn = 'white';
    state.mustContinue = null;
    state.winner = null;
    saveState();
    io.to(ROOM_ID).emit('state_sync', state);
  });

  // Новое сообщение в чате
  socket.on('chat_message', (msg) => {
    if (!msg || !msg.text || typeof msg.text !== 'string') return;
    const text = msg.text.trim().slice(0, 1000);
    if (!text) return;

    const cleanMsg = {
      id: Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      sender: msg.sender === 'black' ? 'black' : 'white',
      name: (msg.name || (msg.sender === 'black' ? 'Игрок 2' : 'Игрок 1')).slice(0, 30),
      text,
      time: new Date().toLocaleTimeString('ru-RU', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Tashkent'
      })
    };

    state.messages.push(cleanMsg);
    if (state.messages.length > 300) {
      state.messages = state.messages.slice(-300);
    }
    saveState();
    io.to(ROOM_ID).emit('new_message', cleanMsg);
  });

  // Очистка чата только по явной кнопке
  socket.on('clear_chat', () => {
    state.messages = [];
    saveState();
    io.to(ROOM_ID).emit('state_sync', state);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
