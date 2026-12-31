#!/bin/sh
set -eu

# Apply pending database migrations before serving traffic.
echo "hearth: applying database migrations"
npm run db:migrate

echo "hearth: starting server on port ${PORT:-3000}"
exec "$@"
