import redis from "../redis.js";

export const getParticipants = async (req, res) => {
  const all = await redis.hgetall("participants");

  const participants = Object.entries(all).map(([socketId, data]) => ({
    socketId,
    ...JSON.parse(data)
  }));

  res.json(participants);
};

export const checkDuplicateName = async (req, res) => {
  const { name } = req.query;
  if (!name?.trim()) {
    return res.status(400).json({ error: "Name is required" });
  }

  const all = await redis.hgetall("participants");

  const exists = Object.values(all).some((data) => {
    const parsed = JSON.parse(data);
    return parsed.name.toLowerCase() === name.toLowerCase();
  });

  res.json({ exists });
};
