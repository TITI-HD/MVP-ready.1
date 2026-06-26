const Redis  = require("ioredis");
const logger = require("./logger");

const redis = new Redis(process.env.REDIS_URL, {
  maxRetriesPerRequest: 3,
  retryStrategy: (times) => Math.min(times * 100, 3000),
  lazyConnect: true,
  enableOfflineQueue: false,
});

redis.on("error",       (err) => logger.error("Erreur Redis", { error: err.message }));
redis.on("reconnecting", ()   => logger.warn("Redis : reconnexion en cours..."));
redis.on("ready",        ()   => logger.info("Redis prêt"));

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Met en cache une valeur JSON avec TTL
 */
const setCache = async (key, value, ttlSeconds = 300) => {
  await redis.set(`cache:${key}`, JSON.stringify(value), "EX", ttlSeconds);
};

/**
 * Récupère une valeur du cache
 */
const getCache = async (key) => {
  const raw = await redis.get(`cache:${key}`);
  return raw ? JSON.parse(raw) : null;
};

/**
 * Invalide une clé de cache
 */
const deleteCache = async (key) => {
  await redis.del(`cache:${key}`);
};

/**
 * Stocke un refresh token avec TTL (7 jours)
 */
const setRefreshToken = async (userId, token, ttlSeconds = 7 * 24 * 3600) => {
  await redis.set(`refresh:${userId}`, token, "EX", ttlSeconds);
};

const getRefreshToken    = (userId) => redis.get(`refresh:${userId}`);
const deleteRefreshToken = (userId) => redis.del(`refresh:${userId}`);

module.exports = Object.assign(redis, {
  setCache, getCache, deleteCache,
  setRefreshToken, getRefreshToken, deleteRefreshToken,
});
