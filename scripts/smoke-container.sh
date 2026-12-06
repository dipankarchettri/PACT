#!/usr/bin/env bash
set -euo pipefail

image="${1:?Supply the Pact image to test}"
mongo_image="${2:?Supply the MongoDB image}"
prefix="pact-smoke-$$-$RANDOM"
network="$prefix-net"
database="$prefix-db"
app="$prefix-app"
password="pact-ephemeral-smoke-password"

cleanup() {
    local status=$?
    trap - EXIT
    if [[ $status != 0 ]]; then
        docker logs "$app" >&2 || true
        docker logs "$database" >&2 || true
    fi
    docker rm -f -v "$app" "$database" >/dev/null 2>&1 || true
    docker network rm "$network" >/dev/null 2>&1 || true
    exit "$status"
}
trap cleanup EXIT

docker network create --internal "$network" >/dev/null
docker run --detach --name "$database" --network "$network" --network-alias mongodb "$mongo_image" >/dev/null
for attempt in {1..30}; do
    if docker exec "$database" mongosh --quiet --eval 'quit(db.adminCommand({ping: 1}).ok === 1 ? 0 : 1)' >/dev/null 2>&1; then
        break
    fi
    if [[ $attempt == 30 ]]; then
        echo "MongoDB did not become ready" >&2
        exit 1
    fi
    sleep 2
done

docker run --detach --name "$app" --network "$network" --read-only \
    --security-opt no-new-privileges:true --cap-drop ALL \
    --env "ADMIN_PASSWORD=$password" \
    --env MONGODB_URI=mongodb://mongodb:27017/pact_smoke "$image" >/dev/null

for attempt in {1..30}; do
    state=$(docker inspect --format '{{.State.Status}} {{.State.Health.Status}}' "$app")
    if [[ $state == "running healthy" ]]; then
        break
    fi
    if [[ $state == "exited "* || $state == *" unhealthy" || $attempt == 30 ]]; then
        echo "Pact did not become healthy: $state" >&2
        exit 1
    fi
    sleep 2
done

docker exec -i "$app" node - <<'NODE'
const assert = require('node:assert/strict');

async function smokeTest() {
    assert.notEqual(process.getuid(), 0);
    const base = 'http://127.0.0.1:5000';
    const page = await fetch(base + '/admin');
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /<div id="root">/);
    const entry = html.match(/src="([^"]+\.js)"/)?.[1];
    assert.ok(entry, 'The HTML must reference a built client asset');
    assert.equal((await fetch(new URL(entry, base))).status, 200);

    const health = await fetch(base + '/api/health');
    assert.equal(health.status, 200);
    assert.equal((await health.json()).database, 'connected');
    assert.equal((await fetch(base + '/api/unknown')).status, 404);

    const login = await fetch(base + '/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Pact-Request': '1' },
        body: JSON.stringify({ password: process.env.ADMIN_PASSWORD })
    });
    assert.equal(login.status, 200);
    assert.match(login.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
    console.log('Production container smoke checks passed');
}
smokeTest().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
NODE
