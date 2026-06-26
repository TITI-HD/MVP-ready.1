const express   = require("express");
const bcrypt    = require("bcryptjs");
const jwt       = require("jsonwebtoken");
const { body, validationResult } = require("express-validator");
const { v4: uuidv4 } = require("uuid");

const db     = require("../config/database");
const redis  = require("../config/redis");
const logger = require("../config/logger");
const { authenticate } = require("../middleware/auth");

const router = express.Router();

// ── Helpers ───────────────────────────────────────────────────────────────────
const generateTokens = (userId, role) => {
  const accessToken = jwt.sign(
    { sub: userId, role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "15m", algorithm: "HS256", issuer: "ultimate-arch" }
  );
  const refreshToken = jwt.sign(
    { sub: userId },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: "7d", algorithm: "HS256", issuer: "ultimate-arch" }
  );
  return { accessToken, refreshToken };
};

const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ errors: errors.array().map(e => ({ field: e.path, msg: e.msg })) });
  }
  next();
};

// ── POST /register ────────────────────────────────────────────────────────────
router.post("/register", [
  body("email").isEmail().normalizeEmail().withMessage("Email invalide"),
  body("password")
    .isLength({ min: 8 })
    .matches(/^(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#$%^&*])/)
    .withMessage("Mot de passe trop faible (8+ chars, maj, chiffre, symbole)"),
  body("name").trim().isLength({ min: 2, max: 100 }).escape(),
  validate,
], async (req, res, next) => {
  try {
    const { email, password, name } = req.body;

    // Vérifier si l'email existe déjà
    const existing = await db.query("SELECT id FROM users WHERE email = $1", [email]);
    if (existing.rows.length > 0) {
      // Message générique pour ne pas révéler si l'email est enregistré
      return res.status(409).json({ error: "Impossible de créer ce compte" });
    }

    const hashedPassword = await bcrypt.hash(password, parseInt(process.env.BCRYPT_ROUNDS, 10) || 12);
    const userId = uuidv4();

    await db.query(
      "INSERT INTO users (id, email, password_hash, name, role) VALUES ($1, $2, $3, $4, $5)",
      [userId, email, hashedPassword, name, "user"]
    );

    logger.info("Nouvel utilisateur enregistré", { userId, email });
    res.status(201).json({ message: "Compte créé avec succès" });

  } catch (err) { next(err); }
});

// ── POST /login ───────────────────────────────────────────────────────────────
router.post("/login", [
  body("email").isEmail().normalizeEmail(),
  body("password").notEmpty(),
  validate,
], async (req, res, next) => {
  try {
    const { email, password } = req.body;

    const result = await db.query(
      "SELECT id, password_hash, role, is_active FROM users WHERE email = $1",
      [email]
    );

    const user = result.rows[0];

    // Timing-safe : toujours hasher même si user inexistant (anti-timing attack)
    const dummyHash = "$2b$12$invalidhashtopreventtimingattack.invalidhashpart";
    const isValid   = user
      ? await bcrypt.compare(password, user.password_hash)
      : await bcrypt.compare(password, dummyHash).then(() => false);

    if (!user || !isValid || !user.is_active) {
      logger.warn("Tentative de connexion échouée", { email, ip: req.ip });
      return res.status(401).json({ error: "Email ou mot de passe incorrect" });
    }

    const { accessToken, refreshToken } = generateTokens(user.id, user.role);
    await redis.setRefreshToken(user.id, refreshToken);

    logger.info("Connexion réussie", { userId: user.id });

    res.json({
      accessToken,
      refreshToken,
      expiresIn: process.env.JWT_EXPIRES_IN || "15m",
    });

  } catch (err) { next(err); }
});

// ── POST /refresh ─────────────────────────────────────────────────────────────
router.post("/refresh", async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ error: "Refresh token manquant" });

    const payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET, {
      algorithms: ["HS256"],
      issuer: "ultimate-arch",
    });

    const storedToken = await redis.getRefreshToken(payload.sub);
    if (storedToken !== refreshToken) {
      return res.status(401).json({ error: "Refresh token invalide ou révoqué" });
    }

    const userResult = await db.query("SELECT id, role FROM users WHERE id = $1", [payload.sub]);
    if (!userResult.rows[0]) return res.status(401).json({ error: "Utilisateur introuvable" });

    const user = userResult.rows[0];
    const tokens = generateTokens(user.id, user.role);
    await redis.setRefreshToken(user.id, tokens.refreshToken);  // Rotation du refresh token

    res.json(tokens);

  } catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Refresh token invalide" });
    }
    next(err);
  }
});

// ── POST /logout ──────────────────────────────────────────────────────────────
router.post("/logout", authenticate, async (req, res, next) => {
  try {
    const token = req.headers.authorization.slice(7);

    // Blacklister l'access token jusqu'à son expiration naturelle
    const decoded = jwt.decode(token);
    const ttl = decoded.exp - Math.floor(Date.now() / 1000);
    if (ttl > 0) await redis.set(`blacklist:${token}`, "1", "EX", ttl);

    // Révoquer le refresh token
    await redis.deleteRefreshToken(req.user.id);

    logger.info("Déconnexion", { userId: req.user.id });
    res.json({ message: "Déconnexion réussie" });

  } catch (err) { next(err); }
});

module.exports = router;
