#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════════
#  restore.sh  –  Restauration d'un backup depuis S3
#  Usage : ./restore.sh [s3://bucket/path/to/backup.sql.gz.gpg]
#  Sans argument : liste les 10 derniers backups disponibles
# ═══════════════════════════════════════════════════════════════════════════════

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/../.env"
[[ -f "$ENV_FILE" ]] && { set -a; source "$ENV_FILE"; set +a; }

: "${DB_NAME:?}" "${DB_USER:?}" "${DB_PASSWORD:?}" "${S3_BUCKET:?}" "${BACKUP_ENCRYPTION_KEY:?}"

log()  { echo "[RESTORE $(date +%H:%M:%S)] $*"; }
fail() { echo "[RESTORE ERROR] $*" >&2; exit 1; }

# ── Lister les backups si pas d'argument ─────────────────────────────────────
if [[ $# -eq 0 ]]; then
    log "Backups disponibles (10 derniers) :"
    aws s3 ls "s3://${S3_BUCKET}/postgres/" --recursive \
        | sort -r | head -10 \
        | awk '{print NR". s3://'"${S3_BUCKET}"'/"$4}'
    echo ""
    echo "Usage : $0 s3://${S3_BUCKET}/postgres/YYYY/MM/backup.sql.gz.gpg"
    exit 0
fi

S3_PATH="$1"
TMP_DIR=$(mktemp -d)
ENCRYPTED_FILE="${TMP_DIR}/backup.sql.gz.gpg"
DECRYPTED_FILE="${TMP_DIR}/backup.sql.gz"

cleanup() { rm -rf "$TMP_DIR"; }
trap cleanup EXIT

# ── Confirmation de sécurité ──────────────────────────────────────────────────
echo ""
echo "⚠️  ATTENTION : Cette opération va ÉCRASER la base ${DB_NAME}"
echo "   Source : ${S3_PATH}"
read -rp "   Taper 'CONFIRMER' pour continuer : " confirm
[[ "$confirm" == "CONFIRMER" ]] || { echo "Annulé."; exit 0; }

# ── Téléchargement ────────────────────────────────────────────────────────────
log "Téléchargement depuis S3..."
aws s3 cp "$S3_PATH" "$ENCRYPTED_FILE" || fail "Téléchargement échoué"

# ── Déchiffrement ─────────────────────────────────────────────────────────────
log "Déchiffrement..."
gpg --batch --yes --decrypt \
    --passphrase "$BACKUP_ENCRYPTION_KEY" \
    --output "$DECRYPTED_FILE" \
    "$ENCRYPTED_FILE" || fail "Déchiffrement échoué"

# ── Restauration ──────────────────────────────────────────────────────────────
log "Restauration de la base de données..."

# Terminer les connexions actives
PGPASSWORD="$DB_PASSWORD" psql \
    -h "${DB_HOST:-localhost}" -U "$DB_USER" -d postgres \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DB_NAME}' AND pid <> pg_backend_pid();" \
    2>/dev/null || true

PGPASSWORD="$DB_PASSWORD" psql \
    -h "${DB_HOST:-localhost}" -U "$DB_USER" -d postgres \
    -c "DROP DATABASE IF EXISTS ${DB_NAME}_old; ALTER DATABASE ${DB_NAME} RENAME TO ${DB_NAME}_old;" \
    2>/dev/null || true

PGPASSWORD="$DB_PASSWORD" psql \
    -h "${DB_HOST:-localhost}" -U "$DB_USER" -d postgres \
    -c "CREATE DATABASE ${DB_NAME};" || fail "Création DB échouée"

zcat "$DECRYPTED_FILE" | PGPASSWORD="$DB_PASSWORD" psql \
    -h "${DB_HOST:-localhost}" -U "$DB_USER" -d "$DB_NAME" \
    || fail "Restauration SQL échouée"

log "✅ Restauration terminée avec succès"
log "   L'ancienne DB est disponible sous ${DB_NAME}_old"
log "   Supprimer avec : DROP DATABASE ${DB_NAME}_old;"
