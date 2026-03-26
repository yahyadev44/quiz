const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");

const app = express();
app.use(cors());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

// ─────────────────────────────────
// BANK SOAL
// ─────────────────────────────────
const questions = [
  {
    question: "Ibukota Indonesia adalah?",
    options: ["Surabaya", "Jakarta", "Bandung", "Medan"],
    answer: 1,
  },
  {
    question: "Planet terbesar di Tata Surya kita adalah?",
    options: ["Saturnus", "Neptunus", "Jupiter", "Uranus"],
    answer: 2,
  },
  {
    question: "Berapa hasil dari 15 × 8?",
    options: ["110", "120", "130", "140"],
    answer: 1,
  },
  {
    question: "Siapa penemu bola lampu listrik?",
    options: [
      "Nikola Tesla",
      "Albert Einstein",
      "Thomas Edison",
      "Isaac Newton",
    ],
    answer: 2,
  },
  {
    question: "Unsur kimia dengan simbol 'Au' adalah?",
    options: ["Perak", "Emas", "Tembaga", "Aluminium"],
    answer: 1,
  },
  {
    question: "Negara dengan luas wilayah terbesar di dunia?",
    options: ["Amerika Serikat", "Kanada", "China", "Rusia"],
    answer: 3,
  },
  {
    question: "Berapa sisi yang dimiliki segienam (hexagon)?",
    options: ["5", "6", "7", "8"],
    answer: 1,
  },
  {
    question: "Organ tubuh manakah yang memompa darah?",
    options: ["Paru-paru", "Hati", "Jantung", "Ginjal"],
    answer: 2,
  },
];

const QUESTION_TIME = 20;

// ─────────────────────────────────
// ROOMS — struktur data
// ─────────────────────────────────
// rooms[code] = {
//   hostSocketId, players[], currentQuestion, started, finished,
//   createdAt, finishedAt,
//   answeredThisRound (Set), questionStartTime, timer,
//   questionStats[]: { questionIndex, answers: { playerId, playerName, answerIndex, isCorrect, points, timeMs }[] }
// }
const rooms = {};

// socket host yang terhubung ke room
// hostSockets[roomCode] = socketId
const hostSockets = {};

function notifyHost(roomCode, event, data) {
  const hid = hostSockets[roomCode];
  if (hid) io.to(hid).emit(event, data);
}

function fullRoomState(roomCode) {
  const room = rooms[roomCode];
  if (!room) return null;
  return {
    roomCode,
    players: room.players,
    currentQuestion: room.currentQuestion,
    totalQuestions: questions.length,
    started: room.started,
    finished: room.finished,
    createdAt: room.createdAt,
    finishedAt: room.finishedAt,
    questionStats: room.questionStats,
    questions: questions.map((q) => ({
      question: q.question,
      options: q.options,
      answer: q.answer,
    })),
  };
}

function sendNextQuestion(roomCode) {
  const room = rooms[roomCode];
  if (!room) return;

  room.answeredThisRound = new Set();
  room.questionStartTime = Date.now();

  // Inisialisasi stat soal ini
  room.questionStats[room.currentQuestion] = {
    questionIndex: room.currentQuestion,
    answers: [],
  };

  const q = questions[room.currentQuestion];
  const payload = {
    index: room.currentQuestion,
    total: questions.length,
    question: q.question,
    options: q.options,
    timeLimit: QUESTION_TIME,
  };

  io.to(roomCode).emit("new-question", payload);
  notifyHost(roomCode, "host:new-question", payload);

  room.timer = setTimeout(() => endQuestion(roomCode), QUESTION_TIME * 1000);
}

function endQuestion(roomCode) {
  const room = rooms[roomCode];
  if (!room) return;
  clearTimeout(room.timer);

  const correctAnswer = questions[room.currentQuestion].answer;
  io.to(roomCode).emit("question-ended", { correctAnswer });

  const sorted = [...room.players].sort((a, b) => b.score - a.score);
  io.to(roomCode).emit("leaderboard-update", sorted);

  // Kirim statistik soal ini ke host
  notifyHost(roomCode, "host:question-stats", {
    questionIndex: room.currentQuestion,
    stats: room.questionStats[room.currentQuestion],
    correctAnswer,
    leaderboard: sorted,
  });

  room.currentQuestion++;

  if (room.currentQuestion < questions.length) {
    setTimeout(() => sendNextQuestion(roomCode), 3000);
  } else {
    setTimeout(() => {
      room.finished = true;
      room.finishedAt = new Date().toISOString();
      const finalSorted = [...room.players].sort((a, b) => b.score - a.score);
      io.to(roomCode).emit("game-over", finalSorted);
      notifyHost(roomCode, "host:game-over", {
        final: finalSorted,
        room: fullRoomState(roomCode),
      });
    }, 3000);
  }
}

// ─────────────────────────────────
// SOCKET EVENTS
// ─────────────────────────────────
io.on("connection", (socket) => {
  console.log("✅ Terhubung:", socket.id);

  // ── HOST: daftarkan diri sebagai host dashboard ──
  socket.on("host:register", (roomCode) => {
    hostSockets[roomCode] = socket.id;
    socket.join("host:" + roomCode);
    // Kirim state room saat ini (jika sudah ada)
    if (rooms[roomCode]) {
      socket.emit("host:room-state", fullRoomState(roomCode));
    }
    console.log(`📊 Host terhubung ke room ${roomCode}`);
  });

  // ── HOST: minta daftar semua room ──
  socket.on("host:get-all-rooms", () => {
    const summary = Object.entries(rooms).map(([code, r]) => ({
      roomCode: code,
      playerCount: r.players.length,
      started: r.started,
      finished: r.finished,
      currentQuestion: r.currentQuestion,
      totalQuestions: questions.length,
      createdAt: r.createdAt,
    }));
    socket.emit("host:all-rooms", summary);
  });

  // ── HOST: buat room baru ──
  socket.on("host:create-room", () => {
    const roomCode = Math.random().toString(36).substring(2, 7).toUpperCase();
    rooms[roomCode] = {
      hostSocketId: socket.id,
      players: [],
      currentQuestion: 0,
      started: false,
      finished: false,
      createdAt: new Date().toISOString(),
      finishedAt: null,
      answeredThisRound: new Set(),
      questionStartTime: null,
      timer: null,
      questionStats: Array(questions.length)
        .fill(null)
        .map(() => ({ answers: [] })),
    };
    hostSockets[roomCode] = socket.id;
    socket.join("host:" + roomCode);
    socket.emit("host:room-created", {
      roomCode,
      totalQuestions: questions.length,
    });
    console.log(`🏠 Room dibuat: ${roomCode}`);
  });

  // ── HOST: mulai game ──
  socket.on("host:start-game", (roomCode) => {
    const room = rooms[roomCode];
    if (!room || room.started) return;
    if (hostSockets[roomCode] !== socket.id) return; // keamanan
    room.started = true;
    io.to(roomCode).emit("game-starting");
    notifyHost(roomCode, "host:game-started", { roomCode });
    setTimeout(() => sendNextQuestion(roomCode), 2000);
    console.log(`🎮 Game dimulai di room ${roomCode}`);
  });

  // ── HOST: force skip soal ──
  socket.on("host:skip-question", (roomCode) => {
    if (hostSockets[roomCode] === socket.id) endQuestion(roomCode);
  });

  // ── PLAYER: join room ──
  socket.on("join-room", ({ roomCode, playerName }) => {
    const room = rooms[roomCode];
    if (!room) {
      socket.emit("error-msg", "Room tidak ditemukan!");
      return;
    }
    if (room.started) {
      socket.emit("error-msg", "Game sudah dimulai.");
      return;
    }
    if (
      room.players.find(
        (p) => p.name.toLowerCase() === playerName.toLowerCase(),
      )
    ) {
      socket.emit("error-msg", "Nama sudah dipakai pemain lain!");
      return;
    }
    const player = {
      id: socket.id,
      name: playerName,
      score: 0,
      streak: 0,
      joinedAt: new Date().toISOString(),
    };
    room.players.push(player);
    socket.join(roomCode);
    io.to(roomCode).emit("players-updated", room.players);
    socket.emit("joined-room", { roomCode });
    notifyHost(roomCode, "host:player-joined", {
      players: room.players,
      newPlayer: player,
    });
    console.log(`👤 ${playerName} masuk room ${roomCode}`);
  });

  // ── PLAYER: submit jawaban ──
  socket.on("submit-answer", ({ roomCode, answerIndex }) => {
    const room = rooms[roomCode];
    if (!room || !room.started || room.finished) return;
    if (room.answeredThisRound.has(socket.id)) return;

    room.answeredThisRound.add(socket.id);

    const correctAnswer = questions[room.currentQuestion].answer;
    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;

    const elapsed = Date.now() - room.questionStartTime;
    const isCorrect = answerIndex === correctAnswer;
    let points = 0;

    if (isCorrect) {
      const timeBonus = Math.max(0, QUESTION_TIME - elapsed / 1000);
      player.streak++;
      const streakBonus = Math.min(player.streak - 1, 4) * 25;
      points = Math.round(
        500 + (timeBonus / QUESTION_TIME) * 500 + streakBonus,
      );
      player.score += points;
    } else {
      player.streak = 0;
    }

    // Simpan ke stat soal
    const stat = room.questionStats[room.currentQuestion];
    if (stat) {
      stat.answers.push({
        playerId: socket.id,
        playerName: player.name,
        answerIndex,
        isCorrect,
        points,
        timeMs: elapsed,
      });
    }

    socket.emit("answer-result", {
      isCorrect,
      pointsEarned: points,
      streak: player.streak,
      correctAnswer,
    });

    // Realtime update ke host
    notifyHost(roomCode, "host:answer-received", {
      playerName: player.name,
      answerIndex,
      isCorrect,
      points,
      timeMs: elapsed,
      totalAnswered: room.answeredThisRound.size,
      totalPlayers: room.players.length,
    });

    if (room.answeredThisRound.size === room.players.length) {
      clearTimeout(room.timer);
      setTimeout(() => endQuestion(roomCode), 500);
    }
  });

  // ── Disconnect ──
  socket.on("disconnect", () => {
    for (const [code, room] of Object.entries(rooms)) {
      const idx = room.players.findIndex((p) => p.id === socket.id);
      if (idx !== -1) {
        const left = room.players.splice(idx, 1)[0];
        io.to(code).emit("players-updated", room.players);
        notifyHost(code, "host:player-left", {
          players: room.players,
          leftPlayer: left,
        });
        if (room.players.length === 0 && !room.started) {
          clearTimeout(room.timer);
          delete rooms[code];
          delete hostSockets[code];
        }
      }
      if (hostSockets[code] === socket.id) {
        delete hostSockets[code];
      }
    }
    console.log("❌ Disconnect:", socket.id);
  });
});

server.listen(3000, () => console.log("🚀 Server di http://localhost:3000"));
