set windows-shell := ["pwsh", "-NoLogo", "-NoProfile", "-Command"]

# Run the test suite.
verify:
    node --test

# Run the Worker on this machine, at http://127.0.0.1:8787.
worker:
    npx --yes wrangler@4 dev --config worker/wrangler.toml --ip 127.0.0.1 --port 8787

# Publish the Worker to Cloudflare. Needs `npx wrangler@4 login` once.
deploy-worker:
    npx --yes wrangler@4 deploy --config worker/wrangler.toml

# Read one receipt several times through a Worker: just probe <url> <key> 5
probe url code times="5":
    node scripts/probe.mjs "{{url}}" "{{code}}" {{times}}
