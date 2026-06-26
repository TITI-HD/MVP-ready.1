# 🏗️ Ultimate Architecture Boilerplate
### Production-Ready pour MVP & PME — Évolutif vers AWS/Kubernetes

[![CI/CD](https://github.com/your-org/ultimate-arch/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/your-org/ultimate-arch/actions)
[![Security](https://img.shields.io/badge/security-hardened-green)]()
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)]()

---

## ⚡ Démarrage en 1 commande

```bash
cp .env.example .env       # Remplir les variables
docker-compose up --build  # C'est tout.
```

L'API est disponible sur `http://localhost/api/v1/`

---

## 🏛️ Architecture

```
┌─────────────────────────────────────────────────────────┐
│                     Internet                             │
└─────────────────────┬───────────────────────────────────┘
                       │ :80 / :443
              ┌────────▼────────┐
              │   Nginx Proxy   │  Rate limiting, TLS, logs
              └────────┬────────┘
                       │
              ┌────────▼────────┐
              │   API Node.js   │  JWT, validation, bcrypt
              └────────┬────────┘
                       │ Réseau isolé (backend)
          ┌────────────┼────────────┐
          │            │            │
   ┌──────▼──────┐ ┌───▼───┐ ┌────▼────┐
   │  PgBouncer  │ │ Redis │ │  (ext.) │
   │  Pool 25cx  │ │ Cache │ │  Cloud  │
   └──────┬──────┘ └───────┘ └─────────┘
          │
   ┌──────▼──────┐
   │ PostgreSQL  │
   │  + index    │
   └─────────────┘
```

---

## 🔒 Sécurité

| Couche | Mesure |
|--------|--------|
| **Réseau** | Réseau Docker `internal` pour DB/Redis (non exposé) |
| **API** | Helmet, CORS strict, Rate limiting double couche (Nginx + Express) |
| **Auth** | JWT 15min + Refresh Token rotatif, Blacklist via Redis |
| **Mots de passe** | Bcrypt rounds 12, anti-timing attack |
| **DB** | Requêtes paramétrées, pas d'ORM magique qui génère des requêtes dangereuses |
| **Conteneurs** | Utilisateur non-root, image Alpine minimale |
| **CI/CD** | Scan secrets (TruffleHog), audit npm, scan CVE image (Trivy) |
| **Backups** | Chiffrement AES-256 (GPG), double chiffrement S3 SSE |

---

## 📂 Structure

```
ultimate-arch/
├── api/
│   ├── src/
│   │   ├── config/        # DB, Redis, Logger, Express
│   │   ├── middleware/    # Auth JWT, Autorisation
│   │   ├── routes/        # Auth, Users, ...
│   │   └── index.js       # Graceful shutdown
│   ├── Dockerfile         # Multi-stage build
│   └── package.json
├── db/
│   └── migrations/        # SQL exécuté au 1er démarrage
├── nginx/
│   ├── nginx.conf
│   └── conf.d/default.conf
├── scripts/
│   ├── backup.sh          # Backup chiffré → S3
│   └── restore.sh         # Restauration avec confirmation
├── .github/
│   └── workflows/ci-cd.yml
├── docker-compose.yml
└── .env.example
```

---

## 🔄 Pipeline CI/CD

```
Push → Lint + Audit deps + Scan secrets
     → Tests (Postgres + Redis en services)
     → Build image Docker (multi-stage)
     → Scan CVE (Trivy)
     → Deploy zero-downtime (Blue-Green simplifié)
```

**Secrets GitHub requis :**
```
SERVER_HOST          # IP/domaine du serveur
SERVER_USER          # Utilisateur SSH dédié (jamais root)
SSH_PRIVATE_KEY      # Clé SSH avec accès limité
SLACK_WEBHOOK_URL    # Alertes déploiement (optionnel)
CODECOV_TOKEN        # Coverage (optionnel)
```

---

## 💾 Backup Automatisé

```bash
# Installer le cron job sur le serveur
crontab -e
# Ajouter :
0 2 * * * /opt/ultimate-arch/scripts/backup.sh >> /var/log/backup.log 2>&1
```

**Ce que fait le script :**
1. `pg_dump` compressé en gzip
2. Chiffrement AES-256 via GPG
3. Upload S3 avec double chiffrement côté serveur
4. Rotation automatique des backups > 30 jours
5. Vérification d'intégrité post-upload
6. Alerte Slack en cas d'échec

**Restauration en 5 minutes :**
```bash
./scripts/restore.sh           # Lister les backups disponibles
./scripts/restore.sh s3://...  # Restaurer un backup spécifique
```

---

## 📈 Évolutivité

Cette architecture est **Production-Ready pour MVP/PME** (jusqu'à ~10k utilisateurs actifs sur un VPS 4 cœurs).

Pour grandir :
- **DB** → Migrer vers AWS RDS (changer `DATABASE_URL`)
- **Cache** → AWS ElastiCache
- **Conteneurs** → Porter le `docker-compose.yml` vers Kubernetes avec Kompose
- **Zero-downtime réel** → AWS ALB + ECS ou Kubernetes rolling updates

---

## 🌐 API Endpoints

```
POST /api/v1/auth/register   Créer un compte
POST /api/v1/auth/login      Connexion → access + refresh token
POST /api/v1/auth/refresh    Renouveler l'access token
POST /api/v1/auth/logout     Révoquer les tokens
GET  /health                 Health check (monitoring)
```

---

*Construit pour durer. Sécurisé par défaut. Prêt à l'emploi.*
