set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

default:
    just --list

# Install Node.js dependencies
install:
    npm install

# Run typecheck and tests (cross-OS safe)
verify:
    npm run typecheck
    npm test

# Start Fastify backend server
serve:
    npm run dev

# Seed Dunder Mifflin operational twin data
seed:
    npm run seed

# Run end-to-end CLI demo scenario
demo:
    npm run demo

# Pre-Phase-2 dependency smoke test (highs MILP, Fastify, Zod, @google/genai, mqtt, unpdf)
smoke-spike:
    npm run smoke-spike
