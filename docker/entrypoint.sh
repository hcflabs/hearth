#!/bin/sh
set -eu

# Apply pending database migrations before serving traffic. Node 22 can run
# the TypeScript migration runner directly, so the runtime image does not need
# the `tsx` build tooling.
echo "hearth: applying database migrations"
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types \
  src/server/db/migrate.ts

echo "hearth: starting server on port ${PORT:-3000}"
exec "$@"
