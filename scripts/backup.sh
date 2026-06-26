#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════════
#  backup.sh  –  Backup PostgreSQL chiffré vers S3
#  Usage cron : 0 2 * * * /opt/scripts/backup.sh >> /var/log/backup.log 2>&1
# ═══════════════════════════════════════════════════════════════════════════════

set -euo pipefail   # Arrêt immédiat si une commande échoue

# ── Chargement des variables d'environnement ──────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/../.env"

if [[ -f "$ENV_FILE" ]]; then
    # shellcheck disable=SC1090
    set -a; source "$ENV_FILE"; set +a
fi

# ── Variables ─────────────────────────────────────────────────────────────────
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_DIR="/tmp/backups"
BACKUP_FILE="${BACKUP_DIR}/db_backup_${TIMESTAMP}.sql.gz"
ENCRYPTED_FILE="${BACKUP_FILE}.gpg"
LOG_PREFIX="[BACKUP ${TIMESTAMP}]"

# Vérification des variables requises
: "${DB_NAME:?Variable DB_NAME manquante}"
: "${DB_USER:?Variable DB_USER manquante}"
: "${DB_PASSWORD:?Variable DB_PASSWORD manquante}"
: "${S3_BUCKET:?Variable S3_BUCKET manquante}"
: "${BACKUP_ENCRYPTION_KEY:?Variable BACKUP_ENCRYPTION_KEY manquante}"

# ── Fonctions ─────────────────────────────────────────────────────────────────
log()  { echo "${LOG_PREFIX} INFO  : $*"; }
warn() { echo "${LOG_PREFIX} WARN  : $*" >&2; }
fail() { echo "${LOG_PREFIX} ERROR : $*" >&2; notify_failure "$*"; exit 1; }

notify_failure() {
    # Envoyer une alerte (webhook Slack, email, etc.)
    if [[ -n "${SLACK_WEBHOOK_URL:-}" ]]; then
        curl -s -X POST "$SLACK_WEBHOOK_URL" \
            -H "Content-Type: application/json" \
            -d "{\"text\":\"🚨 BACKUP ÉCHOUÉ : $1\"}" || true
    fi
    warn "Alerte envoyée pour l'échec : $1"
}

cleanup() {
    log "Nettoyage des fichiers temporaires..."
    rm -f "$BACKUP_FILE" "$ENCRYPTED_FILE" 2>/dev/null || true
}
trap cleanup EXIT

# ── 1. Préparation ────────────────────────────────────────────────────────────
log "═══ Démarrage du backup de ${DB_NAME} ═══"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

# ── 2. Dump PostgreSQL compressé ──────────────────────────────────────────────
log "Dump PostgreSQL en cours..."

PGPASSWORD="$DB_PASSWORD" pg_dump \
    --host="${DB_HOST:-localhost}" \
    --port="${DB_PORT:-5432}" \
    --username="$DB_USER" \
    --dbname="$DB_NAME" \
    --format=plain \
    --no-password \
    --verbose 2>/dev/null \
    | gzip -9 > "$BACKUP_FILE" \
    || fail "pg_dump a échoué"

BACKUP_SIZE=$(du -sh "$BACKUP_FILE" | cut -f1)
log "Dump créé : ${BACKUP_FILE} (${BACKUP_SIZE})"

# ── 3. Chiffrement GPG symétrique ─────────────────────────────────────────────
log "Chiffrement en cours..."

gpg --batch \
    --yes \
    --symmetric \
    --cipher-algo AES256 \
    --passphrase "$BACKUP_ENCRYPTION_KEY" \
    --output "$ENCRYPTED_FILE" \
    "$BACKUP_FILE" \
    || fail "Chiffrement GPG échoué"

# Supprimer le fichier non-chiffré immédiatement
rm -f "$BACKUP_FILE"
log "Fichier non-chiffré supprimé"

# ── 4. Upload vers S3 ─────────────────────────────────────────────────────────
S3_PATH="s3://${S3_BUCKET}/postgres/$(date +%Y/%m)/$(basename "$ENCRYPTED_FILE")"
log "Upload vers ${S3_PATH}..."

aws s3 cp "$ENCRYPTED_FILE" "$S3_PATH" \
    --storage-class STANDARD_IA \
    --sse AES256 \
    || fail "Upload S3 échoué"

log "✅ Backup uploadé avec succès"

# ── 5. Rotation des vieux backups (> 30 jours) ───────────────────────────────
log "Rotation : suppression des backups > 30 jours..."
aws s3 ls "s3://${S3_BUCKET}/postgres/" --recursive \
    | awk '{print $4}' \
    | while read -r key; do
        file_date=$(echo "$key" | grep -oP '\d{8}' | head -1 || echo "")
        if [[ -n "$file_date" ]]; then
            days_old=$(( ( $(date +%s) - $(date -d "${file_date}" +%s 2>/dev/null || echo 0) ) / 86400 ))
            if (( days_old > 30 )); then
                aws s3 rm "s3://${S3_BUCKET}/${key}" && log "Supprimé : ${key}"
            fi
        fi
    done

# ── 6. Vérification de l'intégrité du backup ─────────────────────────────────
log "Vérification de l'intégrité..."
gpg --batch \
    --yes \
    --decrypt \
    --passphrase "$BACKUP_ENCRYPTION_KEY" \
    "$ENCRYPTED_FILE" \
    | gzip -t \
    && log "✅ Intégrité vérifiée (backup valide)" \
    || warn "⚠️  Vérification d'intégrité échouée !"

log "═══ Backup terminé avec succès ═══"
