set windows-shell := ["pwsh", "-NoLogo", "-NoProfile", "-Command"]

# Run the test suite.
verify:
    node --test

# Use the screens in a headless browser, all cases or one: just screens receipt
screens case="":
    uv run --with playwright python -X utf8 test/screens.py {{case}}

# Draw the PNG icons again after changing assets/icon.svg.
icons:
    uv run --with playwright python -X utf8 scripts/icons.py

# Serve the app on this machine only, at http://127.0.0.1:8766.
serve:
    npx --yes http-server -a 127.0.0.1 -p 8766 -c-1

# Run the Worker on this machine, at http://127.0.0.1:8787.
worker:
    npx --yes wrangler@4 dev --config worker/wrangler.toml --ip 127.0.0.1 --port 8787

# Publish the Worker to Cloudflare. Needs `npx wrangler@4 login` once.
deploy-worker:
    npx --yes wrangler@4 deploy --config worker/wrangler.toml

# Read one receipt several times through a Worker: just probe <url> <key> 5
probe url code times="5":
    node scripts/probe.mjs "{{url}}" "{{code}}" {{times}}
