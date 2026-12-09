#!/bin/sh
# Container start: hand the static files (JS, CSS, fonts) to Caddy, compressed ONCE here so that
# serving them to 1000 phones at the same moment costs Caddy no CPU and almost no memory.
set -e
if [ -d /static-out ]; then
  rm -rf /static-out/_next.new
  mkdir -p /static-out/_next.new
  cp -r .next/static /static-out/_next.new/static
  find /static-out/_next.new/static -type f \( -name '*.js' -o -name '*.css' \) -exec gzip -9 -k {} \;
  rm -rf /static-out/_next
  mv /static-out/_next.new /static-out/_next
fi
node scripts/migrate.mjs
exec node_modules/.bin/next start -p 3000 -H 0.0.0.0
