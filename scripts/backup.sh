#!/usr/bin/env bash
# Back up the Hearth Postgres database and upload volume.
# Usage: scripts/backup.sh <backup-dir>
# Writes timestamped, gzip-compressed files and exits nonzero on any failure.
set -euo pipefail

usage() {
  echo "usage: $0 <backup-dir>" >&2
  exit 2
}

[ "$#" -eq 1 ] || usage
backup_dir="$1"
[ -n "$backup_dir" ] || usage

: "${DATABASE_URL:?DATABASE_URL must be set}"
: "${UPLOAD_DIR:?UPLOAD_DIR must be set}"

for tool in pg_dump tar gzip; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "backup: required tool '$tool' is not on PATH" >&2
    exit 1
  }
done

[ -d "$UPLOAD_DIR" ] || {
  echo "backup: UPLOAD_DIR '$UPLOAD_DIR' does not exist" >&2
  exit 1
}

umask 077
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p -- "$backup_dir"

db_file="$backup_dir/hearth-db-$timestamp.sql.gz"
uploads_file="$backup_dir/hearth-uploads-$timestamp.tar.gz"
db_tmp="$db_file.partial"
uploads_tmp="$uploads_file.partial"

cleanup() {
  rm -f -- "$db_tmp" "$uploads_tmp"
}
trap cleanup EXIT

echo "backup: dumping database -> $db_file"
pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip -9 >"$db_tmp"

echo "backup: archiving uploads -> $uploads_file"
uploads_parent="$(dirname -- "$UPLOAD_DIR")"
uploads_base="$(basename -- "$UPLOAD_DIR")"
tar -czf "$uploads_tmp" -C "$uploads_parent" "$uploads_base"

mv -f -- "$db_tmp" "$db_file"
mv -f -- "$uploads_tmp" "$uploads_file"
trap - EXIT

echo "backup: complete"
echo "  $db_file"
echo "  $uploads_file"
