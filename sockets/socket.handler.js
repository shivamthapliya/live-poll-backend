import { v4 as uuidv4 } from "uuid";
import redis from "../redis.js";
import {
  broadcastParticipants,
  cleanupStaleParticipants
} from "../services/participants.service.js";
import {
  startPoll,
  submitAnswer,
  endPollIfExpired
} from "../services/poll.service.js";

export default function setupSocket(io) {
  io.on("connection", async (socket) => {
    const { role, name } = socket.handshake.query;

    await cleanupStaleParticipants(io);

    if (!role || (role !== "teacher" && role !== "student")) {
      return socket.disconnect();
    }

    if (role === "student" && !name?.trim()) {
      return socket.disconnect();
    }

    socket.role = role;
    socket.name = role === "teacher" ? "Teacher" : name.trim();

    if (role === "teacher") socket.join("teachers");

    if (role === "student") {
      await redis.hset(
        "participants",
        socket.id,
        JSON.stringify({ name: socket.name, role })
      );
      await broadcastParticipants(io);
    }

    socket.on("submit_answer", (opt) =>
      submitAnswer(io, socket, opt)
    );

    socket.on("create_poll", (data) =>
      startPoll(io, socket, data)
    );

    socket.on("kick_participant", async (id) => {
      if (socket.role !== "teacher") return;

      const target = io.sockets.sockets.get(id);
      if (!target) return;

      target.emit("kicked");
      target.disconnect(true);

      await redis.hdel("participants", id);
      await broadcastParticipants(io);
    });

    socket.on("disconnect", async () => {
      await redis.hdel("participants", socket.id);
      await broadcastParticipants(io);
    });
  });
}
