import dotenv from "dotenv";
dotenv.config();
import express from "express";
import http from "http";
import { Server } from "socket.io";
import { v4 as uuidv4 } from "uuid";
import cors from "cors"; 
import redis from "./redis.js";

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: "*" }
});
app.use(cors());

/* -------------------- SOCKET CONNECTION -------------------- */

io.on("connection", async (socket) => {
  const { name, role } = socket.handshake.query;
  console.log("role", role);

  
  /* 🔥 CLEAN UP STALE PARTICIPANTS — ADD THIS FIRST */
  const sockets = await io.fetchSockets();
  const activeSocketIds = new Set(sockets.map(s => s.id));

  const allParticipants = await redis.hgetall("participants");

  for (const socketId of Object.keys(allParticipants)) {
    if (!activeSocketIds.has(socketId)) {
      await redis.hdel("participants", socketId);
    }
  }

  // Role must always exist
  if (!role || (role !== "teacher" && role !== "student")) {
    socket.disconnect();
    return;
  }

  // Name required ONLY for students
  if (role === "student" && (!name || !name.trim())) {
    socket.disconnect();
    return;
  }

  // Assign socket properties
  socket.role = role;
  socket.name = role === "teacher" ? "Teacher" : name.trim();

  // Teachers join teachers room (kept as-is, no logic change requested)
  if (role === "teacher") {
    socket.join("teachers");
  }

  // ✅ Store ONLY students as participants
  if (socket.role === "student") {
  
    await redis.hset(
      "participants",
      socket.id,
      JSON.stringify({
        name: socket.name,
        role: socket.role
      })
    );

    await broadcastParticipants();
  }

  /* ---------------- STUDENT REGISTRATION ---------------- */

  socket.on("submit_answer", async (option) => {
    const poll = await redis.hgetall("poll:active");
    if (!poll.pollId || poll.isActive !== "true") return;

    const pollId = poll.pollId;

    const alreadyAnswered = await redis.sismember(
      `poll:${pollId}:answered`,
      socket.id
    );
    if (alreadyAnswered) return;

    await redis.hincrby(`poll:${pollId}:answers`, option, 1);
    await redis.sadd(`poll:${pollId}:answered`, socket.id);

    // ✅ Broadcast live results to EVERYONE
    const results = await redis.hgetall(`poll:${pollId}:answers`);
    io.emit("live_poll", results);
  });

  /* ---------------- TEACHER: CREATE POLL ---------------- */

  socket.on("create_poll", async ({ question, options }) => {
    if (socket.role !== "teacher") return;

    const activePollExists = await redis.exists("poll:active");

    if (activePollExists) {
      const pollId = await redis.hget("poll:active", "pollId");
      const total = await redis.hlen("participants");
      const answered = await redis.scard(`poll:${pollId}:answered`);
      console.log("total", total, "answered", answered);

      if (answered < total) {
        socket.emit("error", "Previous poll still active");
        return;
      }
      await redis.del(
      "poll:active",
      `poll:${pollId}:answers`,
      `poll:${pollId}:answered`
    );
    }

    const pollId = uuidv4();

    await redis.hset("poll:active", {
      pollId,
      question,
      options: JSON.stringify(options),
      isActive: "true",
      startedAt: Date.now()
    });

    for (const opt of options) {
      await redis.hset(`poll:${pollId}:answers`, opt, 0);
    }

    await redis.expire("poll:active", 60);

    io.emit("poll_started", { question, options });

    startPollTimeout(pollId);
  });

  /* ---------------- TEACHER: KICK PARTICIPANT ---------------- */

  socket.on("kick_participant", async (targetSocketId) => {
    if (socket.role !== "teacher") return;

    const targetSocket = io.sockets.sockets.get(targetSocketId);
    if (!targetSocket) return;

    targetSocket.emit("kicked", {
      reason: "Removed by teacher"
    });

    targetSocket.disconnect(true);

    await redis.hdel("participants", targetSocketId);
    await broadcastParticipants();
  });

  /* ---------------- DISCONNECT ---------------- */

  socket.on("disconnect", async () => {
    console.log("DISCONNECTING",socket.id);
      await redis.hdel("participants", socket.id);
      await broadcastParticipants();
    
  });
  socket.on("disconnecting", async () => {
        console.log("DISCONNECTING",socket.id);
      await redis.hdel("participants", socket.id);
      await broadcastParticipants();
    
  });
});


/* ---------------- POLL TIMEOUT ---------------- */

function startPollTimeout(pollId) {
  setTimeout(async () => {
    const exists = await redis.exists("poll:active");
    if (exists) {
      await endPoll(pollId);
    }
  }, 60000);
}

/* ---------------- END POLL ---------------- */

async function endPoll(pollId) {
  const results = await redis.hgetall(`poll:${pollId}:answers`);

  io.emit("final_poll", results);

  await redis.del("poll:active");
}

/* ---------------- PARTICIPANT BROADCAST ---------------- */

async function broadcastParticipants() {
  const all = await redis.hgetall("participants");

  const participants = Object.entries(all).map(
    ([socketId, data]) => ({
      socketId,
      ...JSON.parse(data)
    })
  );

  io.emit("participants_update", participants);
}

/* ---------------- SERVER START ---------------- */

/* ---------------- GET ACTIVE POLL API ---------------- */

app.get("/poll/active", async (req, res) => {
  const poll = await redis.hgetall("poll:active");

  if (!poll || !poll.isActive) {
    return res.status(204).send();
  }

  res.json({
    pollId: poll.pollId,
    question: poll.question,
    options: JSON.parse(poll.options),
    timeLeft: Math.max(
      0,
      60 - Math.floor((Date.now() - Number(poll.startedAt)) / 1000)
    )
  });
});

/* ---------------- GET POLL RESULTS API ---------------- */
app.get("/poll/results", async (req, res) => {
  const poll = await redis.hgetall("poll:active");
  if (!poll || !poll.pollId) {
    return res.status(204).send();
  }

  const results = await redis.hgetall(`poll:${poll.pollId}:answers`);
  res.json(results);
});


/* ---------------- GET PARTICIPANTS API ---------------- */
app.get("/participants", async (req, res) => {
  const all = await redis.hgetall("participants");

  const participants = Object.entries(all).map(
    ([socketId, data]) => ({
      socketId,
      ...JSON.parse(data)
    })
  );

  res.json(participants);
});


/* ---------------- CHECK DUPLICATE STUDENT NAME ---------------- */

app.get("/participants/check-name", async (req, res) => {
  const { name } = req.query;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: "Name is required" });
  }

  const allParticipants = await redis.hgetall("participants");

  const nameAlreadyExists = Object.values(allParticipants).some((data) => {
    try {
      const parsed = JSON.parse(data);
      return parsed.name.toLowerCase() === name.trim().toLowerCase();
    } catch {
      return false;
    }
  });

  res.json({
    exists: nameAlreadyExists
  });
});

/* ---------------- CHECK IF ANY POLL IS ACTIVE ---------------- */
app.get("/poll/is-active", async (req, res) => {
  const poll = await redis.hgetall("poll:active");

  // No active poll metadata
  if (!poll || !poll.pollId || poll.isActive !== "true") {
    return res.json({ active: false });
  }

  const pollId = poll.pollId;

  // Fetch counts
  const totalParticipants = await redis.hlen("participants");
  const totalAnswered = await redis.scard(`poll:${pollId}:answered`);

  // ✅ If everyone has answered, poll is effectively inactive
  if (totalParticipants > 0 && totalParticipants === totalAnswered) {
    return res.json({ active: false });
  }

  // Otherwise poll is active
  return res.json({
    active: true,
    pollId,
    totalParticipants,
    totalAnswered
  });
});





server.listen(3000, () => {
  console.log("Server running on port 3000");
});
