const app    = require("./config/app");
const logger = require("./config/logger");
const db     = require("./config/database");
const redis  = require("./config/redis");

const PORT = process.env.PORT || 3000;

async function bootstrap() {
  try {
    // Vérification des connexions avant de démarrer
    await db.connect();
    logger.info("✅ PostgreSQL connecté via PgBouncer");

    await redis.ping();
    logger.info("✅ Redis connecté");

    const server = app.listen(PORT, () => {
      logger.info(`🚀 API démarrée sur le port ${PORT} [${process.env.NODE_ENV}]`);
    });

    // ── Graceful Shutdown ──────────────────────────────────────
    const shutdown = async (signal) => {
      logger.warn(`⚠️  Signal ${signal} reçu – arrêt propre en cours...`);
      server.close(async () => {
        await db.end();
        await redis.quit();
        logger.info("🔒 Connexions fermées proprement. Bye.");
        process.exit(0);
      });
      // Force quit après 10s si ça bloque
      setTimeout(() => process.exit(1), 10_000);
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT",  () => shutdown("SIGINT"));

  } catch (err) {
    logger.error("❌ Impossible de démarrer l'API", { error: err.message });
    process.exit(1);
  }
}

bootstrap();
