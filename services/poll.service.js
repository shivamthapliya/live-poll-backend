import redis from "../redis.js";
import { v4 as uuidv4 } from "uuid";

export const submitAnswer = async (io, socket, option) => {
  const poll = await redis.hgetall("poll:active");
  if (!poll?.pollId || poll.isActive !== "true") return;

  const answered = await redis.sismember(
    `poll:${poll.pollId}:answered`,
    socket.id
  );
  if (answered) return;

  await redis.hincrby(`poll:${poll.pollId}:answers`, option, 1);
  await redis.sadd(`poll:${poll.pollId}:answered`, socket.id);

  const results = await redis.hgetall(`poll:${poll.pollId}:answers`);
  io.emit("live_poll", results);
};

export const startPoll = async (io, socket, { question, options }) => {
  if (socket.role !== "teacher") return;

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

  setTimeout(async () => {
    const exists = await redis.exists("poll:active");
    if (exists) {
      const results = await redis.hgetall(`poll:${pollId}:answers`);
      io.emit("final_poll", results);
      await redis.del("poll:active");
    }
  }, 60000);
};
