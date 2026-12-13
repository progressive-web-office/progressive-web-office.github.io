# Web Office — main entry points. Run `just` to list recipes.

set shell := ["bash", "-euo", "pipefail", "-c"]

# List available recipes
default:
    @just --list

# Install dependencies from the lockfile
install:
    npm ci

# Start the development server
dev:
    npm run dev

# Type-check the sources (strict mode)
typecheck:
    npm run typecheck

# Run the unit tests
test:
    npm test

# Run the unit tests in watch mode
test-watch:
    npm run test:watch

# Production build into dist/
build:
    npm run build

# Serve the production build locally
preview: build
    npm run preview

# End-to-end smoke tests in a real browser (Playwright)
e2e: build
    npm run test:e2e

# Integration tests against a real QRShare build (needs bun and git).
# Clones/updates QRShare in ../QRShare-for-tests, builds and serves it.
e2e-qrshare port='3100': build
    #!/usr/bin/env bash
    set -euo pipefail
    dir=../QRSharix-for-tests
    if [ -d "$dir/.git" ]; then git -C "$dir" pull --ff-only -q; else git clone -q --depth 1 https://github.com/QRSharix/qrsharix.github.io "$dir"; fi
    (cd "$dir" && bun install --frozen-lockfile && bun run build)
    (cd "$dir" && PORT={{port}} bun run scripts/serve.ts) & server=$!
    trap 'kill $server' EXIT
    sleep 2
    QRSHARE_URL=http://localhost:{{port}}/ npx playwright test e2e/qrshare.integration.spec.ts

# Build the documentation, llms.txt and llms-full.txt (fails on warnings)
docs:
    #!/usr/bin/env bash
    set -euo pipefail
    log=$(mktemp)
    npm run docs:build 2>&1 | tee "$log"
    if grep -Eiq '(^|[^a-z])warn(ing)?' "$log"; then
        echo "error: documentation build emitted warnings" >&2
        exit 1
    fi

# Publish specs/spec.md (working copy) into docs/requirements.md
sync-spec:
    node scripts/sync-requirements.mjs

# Write the synthetic test sets of the pseudonymisation to a folder (to open them by hand)
pseudo-fixtures dir='/tmp/pseudo-fixtures':
    node tests/pseudo-fixtures.ts {{dir}}

# Live-preview the documentation
docs-dev:
    npm run docs:dev

# Regenerate the PNG app icons from public/icon.svg
icons:
    CHROMIUM_PATH="${CHROMIUM_PATH:-}" node scripts/render-icons.mjs

# Run the Python cells of the lab example again and store their output and figures
template-figures:
    python3 scripts/template-figures.py

# REUSE compliance: every file has its copyright and licence (REUSE.toml, LICENSES/)
reuse:
    uvx reuse lint

# Everything to run before committing
check: typecheck test build docs reuse

# Remove build outputs
clean:
    rm -rf dist docs/.vitepress/dist docs/.vitepress/cache test-results playwright-report

# Test the public Rust API from an adjacent checkout of pwo-ink-geometry.
ink-test:
    cargo test --locked --offline --target-dir target/ink-geometry --manifest-path ../pwo-ink-geometry/Cargo.toml

# Rebuild the module from the exact published source revision recorded by PWO.
ink-wasm:
    test "$(git -C ../pwo-ink-geometry rev-parse HEAD)" = "$(cat src/ink-geometry/revision)"
    cargo +1.98.1 build --locked --offline --release --features web-abi --target wasm32-unknown-unknown --target-dir target/ink-geometry --manifest-path ../pwo-ink-geometry/Cargo.toml
    node -e "const fs = require('node:fs'); fs.writeFileSync('src/ink-geometry/distance.wasm.b64', fs.readFileSync('target/ink-geometry/wasm32-unknown-unknown/release/pwo_ink_geometry.wasm').toString('base64') + '\n')"
