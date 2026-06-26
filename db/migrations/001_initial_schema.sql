-- ═══════════════════════════════════════════════════════════════
--  Migration 001 – Schema initial
--  Exécutée automatiquement au premier démarrage PostgreSQL
-- ═══════════════════════════════════════════════════════════════

-- Extension pour UUID natif
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";    -- Recherche full-text optimisée

-- ── Table users ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email         VARCHAR(255)  NOT NULL,
    password_hash VARCHAR(255)  NOT NULL,
    name          VARCHAR(100)  NOT NULL,
    role          VARCHAR(20)   NOT NULL DEFAULT 'user'
                  CHECK (role IN ('user', 'admin', 'moderator')),
    is_active     BOOLEAN       NOT NULL DEFAULT true,
    email_verified BOOLEAN      NOT NULL DEFAULT false,
    last_login_at  TIMESTAMPTZ,
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Contraintes d'intégrité
ALTER TABLE users ADD CONSTRAINT users_email_unique UNIQUE (email);
ALTER TABLE users ADD CONSTRAINT users_email_format
    CHECK (email ~* '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$');

-- ── Index optimisés ───────────────────────────────────────────────────────────
-- Index primaire sur email (recherche de connexion)
CREATE INDEX idx_users_email ON users (email);

-- Index partiel : seulement les users actifs (90% des requêtes)
CREATE INDEX idx_users_active ON users (id) WHERE is_active = true;

-- Index pour recherche par rôle
CREATE INDEX idx_users_role ON users (role);

-- Index GIN pour recherche full-text sur le nom
CREATE INDEX idx_users_name_gin ON users USING GIN (name gin_trgm_ops);

-- ── Trigger : updated_at automatique ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── Audit log (traçabilité des actions sensibles) ─────────────────────────────
CREATE TABLE IF NOT EXISTS audit_logs (
    id         BIGSERIAL    PRIMARY KEY,
    user_id    UUID         REFERENCES users(id) ON DELETE SET NULL,
    action     VARCHAR(100) NOT NULL,
    resource   VARCHAR(100),
    ip_address INET,
    user_agent TEXT,
    metadata   JSONB,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_user_id    ON audit_logs (user_id);
CREATE INDEX idx_audit_created_at ON audit_logs (created_at DESC);
CREATE INDEX idx_audit_action     ON audit_logs (action);

-- Partition automatique par mois pour éviter la croissance infinie
-- (À activer si volume élevé : pg_partman)

-- ── Fonction de nettoyage des vieux logs (> 90 jours) ────────────────────────
CREATE OR REPLACE FUNCTION cleanup_old_audit_logs()
RETURNS void AS $$
BEGIN
    DELETE FROM audit_logs WHERE created_at < NOW() - INTERVAL '90 days';
END;
$$ LANGUAGE plpgsql;

COMMENT ON TABLE users IS 'Table principale des utilisateurs';
COMMENT ON TABLE audit_logs IS 'Journal d''audit immuable des actions sensibles';
