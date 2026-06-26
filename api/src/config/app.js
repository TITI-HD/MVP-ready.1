const express    = require("express");
const helmet     = require("helmet");
const cors       = require("cors");
const compression = require("compression");
const morgan     = require("morgan");
const rateLimit  = require("express-rate-limit");
const logger     = require("./logger");

const authRoutes = require("../routes/auth");
const userRoutes = require("../routes/users");

const app = express();

// ── Sécurité HTTP Headers ────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
}));

// ── CORS ─────────────────────────────────────────────────────────────────────
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "").split(",").filter(Boolean);
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error(`CORS bloqué pour: ${origin}`));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
}));

// ── Parsing & Compression ─────────────────────────────────────────────────────
app.use(compression());
app.use(express.json({ limit: "10kb" }));   // Limite la taille des payloads
app.use(express.urlencoded({ extended: false, limit: "10kb" }));

// ── Rate Limiting Global ──────────────────────────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,   // 15 minutes
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Trop de requêtes. Réessayez dans 15 minutes." },
});
app.use(globalLimiter);

// Rate limiter strict pour l'auth (anti brute-force)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: "Trop de tentatives de connexion." },
  skipSuccessfulRequests: true,
});

// ── Logging HTTP ──────────────────────────────────────────────────────────────
app.use(morgan("combined", {
  stream: { write: (msg) => logger.http(msg.trim()) },
  skip: (req) => req.url === "/health",   // Pas de spam sur le health check
}));

// ── Health Check ──────────────────────────────────────────────────────────────
app.get("/health", (_, res) => res.json({ status: "ok", ts: new Date().toISOString() }));

// ── Routes ────────────────────────────────────────────────────────────────────
app.use("/api/v1/auth",  authLimiter, authRoutes);
app.use("/api/v1/users", userRoutes);

// ── 404 ───────────────────────────────────────────────────────────────────────
app.use((_, res) => res.status(404).json({ error: "Route introuvable" }));

// ── Error Handler Global ──────────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  logger.error("Erreur API", {
    status,
    message: err.message,
    path: req.path,
    ip: req.ip,
    // Ne jamais logguer le body complet (données sensibles)
    body: status < 500 ? undefined : "[redacted]",
  });

  // En prod, ne pas exposer les détails des erreurs 5xx
  const message = status >= 500 && process.env.NODE_ENV === "production"
    ? "Erreur interne du serveur"
    : err.message;

  res.status(status).json({ error: message });
});

module.exports = app;
