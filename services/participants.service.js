import redis from "../redis.js";

export const broadcastParticipants = async (io) => {
  const all = await redis.hgetall("participants");

  const participants = Object.entries(all).map(([socketId, data]) => ({
    socketId,
    ...JSON.parse(data)
  }));

  io.emit("participants_update", participants);
};

export const cleanupStaleParticipants = async (io) => {
  const sockets = await io.fetchSockets();
  const activeIds = new Set(sockets.map(s => s.id));

  const all = await redis.hgetall("participants");
  for (const id of Object.keys(all)) {
    if (!activeIds.has(id)) {
      await redis.hdel("participants", id);
    }
  }
};
