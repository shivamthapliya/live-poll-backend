import redis from "../redis.js";

export const getActivePoll = async (req, res) => {
  const poll = await redis.hgetall("poll:active");

  if (!poll || !poll.isActive) return res.status(204).send();

  res.json({
    pollId: poll.pollId,
    question: poll.question,
    options: JSON.parse(poll.options),
    timeLeft: Math.max(
      0,
      60 - Math.floor((Date.now() - Number(poll.startedAt)) / 1000)
    )
  });
};

export const getPollResults = async (req, res) => {
  const poll = await redis.hgetall("poll:active");
  if (!poll?.pollId) return res.status(204).send();

  const results = await redis.hgetall(`poll:${poll.pollId}:answers`);
  res.json(results);
};

export const isPollActive = async (req, res) => {
  const poll = await redis.hgetall("poll:active");
  if (!poll?.pollId || poll.isActive !== "true") {
    return res.json({ active: false });
  }

  const totalParticipants = await redis.hlen("participants");
  const totalAnswered = await redis.scard(`poll:${poll.pollId}:answered`);

  if (totalParticipants === totalAnswered) {
    return res.json({ active: false });
  }

  res.json({
    active: true,
    pollId: poll.pollId,
    totalParticipants,
    totalAnswered
  });
};
