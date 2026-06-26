const { Pool } = require("pg");
const logger   = require("./logger");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,               // PgBouncer gère la vraie limite, on reste conservateur ici
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: true } : false,
});

pool.on("error", (err) => {
  logger.error("Erreur inattendue sur le pool PG", { error: err.message });
});

// ── Helpers de requête sécurisés ─────────────────────────────────────────────

/**
 * Exécute une requête paramétrée (protection injection SQL native)
 * @param {string} text  – Requête SQL avec $1, $2, ...
 * @param {Array}  params – Valeurs
 */
const query = async (text, params = []) => {
  const start = Date.now();
  try {
    const result = await pool.query(text, params);
    const duration = Date.now() - start;
    if (duration > 1000) {
      logger.warn("Requête lente détectée", { duration, query: text });
    }
    return result;
  } catch (err) {
    logger.error("Erreur requête DB", { error: err.message, query: text });
    throw err;
  }
};

/**
 * Exécute plusieurs opérations dans une transaction atomique
 * @param {Function} fn – async (client) => { ... }
 */
const withTransaction = async (fn) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
};

module.exports = {
  query,
  withTransaction,
  connect: () => pool.connect(),
  end: () => pool.end(),
};
