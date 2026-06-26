const jwt    = require("jsonwebtoken");
const redis  = require("../config/redis");
const logger = require("../config/logger");

/**
 * Middleware d'authentification JWT
 * Vérifie le token et blackliste les tokens révoqués (logout)
 */
const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Token manquant" });
    }

    const token = authHeader.slice(7);

    // Vérifier si le token est blacklisté (déconnexion)
    const isBlacklisted = await redis.get(`blacklist:${token}`);
    if (isBlacklisted) {
      return res.status(401).json({ error: "Token révoqué" });
    }

    const payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "ultimate-arch",
    });

    req.user = { id: payload.sub, role: payload.role };
    next();

  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Token expiré", code: "TOKEN_EXPIRED" });
    }
    logger.warn("Tentative d'accès avec token invalide", {
      ip: req.ip,
      error: err.message,
    });
    return res.status(401).json({ error: "Token invalide" });
  }
};

/**
 * Middleware d'autorisation par rôle
 */
const authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user?.role)) {
    logger.warn("Tentative d'accès non autorisée", {
      userId: req.user?.id,
      role: req.user?.role,
      required: roles,
      path: req.path,
    });
    return res.status(403).json({ error: "Accès refusé" });
  }
  next();
};

module.exports = { authenticate, authorize };
