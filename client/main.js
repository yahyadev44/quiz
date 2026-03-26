const { createApp } = Vue;

const socket = io("http://localhost:3000");

createApp({
  data() {
    return {
      screen: "lobby", // halaman yang tampil sekarang
      playerName: "",
      roomCode: "",
      roomCodeInput: "",
      players: [],
      currentQuestion: null,
      answered: false,
      finalScores: [],
      errorMsg: "",
      isHost: false,
    };
  },

  methods: {
    createRoom() {
      if (!this.playerName) {
        this.errorMsg = "Masukkan namamu dulu!";
        return;
      }
      this.isHost = true;
      socket.emit("create-room", this.playerName);
    },

    joinRoom() {
      if (!this.playerName) {
        this.errorMsg = "Masukkan namamu dulu!";
        return;
      }
      socket.emit("join-room", {
        roomCode: this.roomCodeInput.toUpperCase(),
        playerName: this.playerName,
      });
    },

    startGame() {
      socket.emit("start-game", this.roomCode);
    },

    submitAnswer(index) {
      this.answered = true;
      socket.emit("submit-answer", {
        roomCode: this.roomCode,
        answerIndex: index,
      });
    },
  },

  mounted() {
    // Mendengarkan event dari server
    socket.on("room-created", (code) => {
      this.roomCode = code;
      this.screen = "waiting";
    });

    socket.on("joined-room", (code) => {
      this.roomCode = code;
      this.screen = "waiting";
    });

    socket.on("players-updated", (players) => {
      this.players = players;
    });

    socket.on("game-started", (question) => {
      this.currentQuestion = question;
      this.answered = false;
      this.screen = "question";
    });

    socket.on("next-question", (question) => {
      this.currentQuestion = question;
      this.answered = false;
    });

    socket.on("game-over", (scores) => {
      this.finalScores = scores.sort((a, b) => b.score - a.score);
      this.screen = "gameover";
    });

    socket.on("error", (msg) => {
      this.errorMsg = msg;
    });
  },
}).mount("#app");
