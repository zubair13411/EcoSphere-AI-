#!/usr/bin/env bash
# EcoSphere AI — Production Container Verification Script
# Builds the production Dockerfile and runs real Node 22, Python 3.11,
# F06/F07/F20 scientific engine, and Express startup/shutdown checks inside it.
#
# Usage:
#   bash scripts/verify-production-container.sh [IMAGE_TAG]

set -euo pipefail

IMAGE_TAG="${1:-ecosphere-api:phase1-verify}"
CONTAINER_NAME="ecosphere-verify-$$"
HOST_PORT="${VERIFY_HOST_PORT:-3000}"

cleanup() {
  if ! command -v docker >/dev/null 2>&1; then
    return 0
  fi
  if docker ps -a --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
    docker rm -f "${CONTAINER_NAME}" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker CLI is not installed in this environment." >&2
  exit 1
fi

echo "==> [1/6] Building production image: ${IMAGE_TAG}"
docker build -t "${IMAGE_TAG}" .

echo "==> [2/6] Running Node.js 22 runtime smoke test inside container"
docker run --rm "${IMAGE_TAG}" node tests/container/node-runtime-smoke-test.mjs

echo "==> [3/6] Running Python 3.11 runtime smoke test inside container"
docker run --rm "${IMAGE_TAG}" /opt/ecosphere-py/bin/python tests/container/python-runtime-smoke-test.py

echo "==> [4/6] Running F06 / F07 / F20 scientific engine smoke tests inside container"
docker run --rm "${IMAGE_TAG}" /opt/ecosphere-py/bin/python tests/container/scientific-engines-smoke-test.py

echo "==> [5/6] Verifying F06, F07, and F20 native Python unit test suites inside container"
docker run --rm "${IMAGE_TAG}" /opt/ecosphere-py/bin/python -m unittest discover -s src/server/digitalTwin/python -p "test_*.py" -v
docker run --rm "${IMAGE_TAG}" /opt/ecosphere-py/bin/python -m unittest discover -s src/server/impact/python -p "test_*.py" -v
# Run pytest as a module so the /app project root remains on sys.path and
# imports such as scripts.f20_engine resolve in the production container.
docker run --rm "${IMAGE_TAG}" /opt/ecosphere-py/bin/python -m pytest scripts/f20_engine/tests -v

echo "==> [6/6] Verifying Express startup, PORT=3000 binding, /api/v1/health, and SIGTERM shutdown"
docker run -d \
  --name "${CONTAINER_NAME}" \
  -p "127.0.0.1:${HOST_PORT}:3000" \
  -e PORT=3000 \
  -e NODE_ENV=production \
  -e ECOSPHERE_DATA_DIR=/tmp/ecosphere-verify-data \
  "${IMAGE_TAG}" >/dev/null

HEALTH_OK=0
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${HOST_PORT}/api/v1/health" >/tmp/ecosphere-health.json 2>/dev/null; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [ "${HEALTH_OK}" -ne 1 ]; then
  echo "ERROR: Container failed /api/v1/health readiness check." >&2
  docker logs "${CONTAINER_NAME}" >&2 || true
  exit 1
fi

cat /tmp/ecosphere-health.json
echo ""

# Verify graceful shutdown on SIGTERM
docker stop --time 15 "${CONTAINER_NAME}" >/dev/null
EXIT_CODE="$(docker inspect "${CONTAINER_NAME}" --format '{{.State.ExitCode}}')"
echo "Container exited cleanly with code: ${EXIT_CODE}"
if [ "${EXIT_CODE}" -ne 0 ] && [ "${EXIT_CODE}" -ne 143 ]; then
  echo "ERROR: Unexpected non-graceful exit code: ${EXIT_CODE}" >&2
  docker logs "${CONTAINER_NAME}" >&2 || true
  exit 1
fi

echo "==> ALL PRODUCTION CONTAINER CHECKS PASSED."
