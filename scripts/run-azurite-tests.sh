#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

AZURITE_BIN="$ROOT/.upstream-cache/azurite/node_modules/.bin/azurite"
if [ ! -x "$AZURITE_BIN" ]; then
  echo "Installing Azurite into gitignored .upstream-cache/azurite..."
  mkdir -p "$ROOT/.upstream-cache/azurite"
  npm install --no-audit --no-fund --prefix "$ROOT/.upstream-cache/azurite" azurite >/dev/null
fi

BIN="/tmp/blood-azure-azurite-runner"
trap 'rm -f "$BIN"' EXIT

blood build conformance/emulator -o "$BIN"

python3 - "$BIN" "$AZURITE_BIN" <<'PY'
import base64, json, os, socket, subprocess, sys, tempfile, time

bin_path, az_bin = sys.argv[1], sys.argv[2]

def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]

with tempfile.TemporaryDirectory(prefix="blood-azure-azurite-") as d:
    cert = os.path.join(d, "cert.pem")
    key = os.path.join(d, "key.pem")
    subprocess.check_call([
        "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
        "-keyout", key, "-out", cert, "-days", "1",
        "-subj", "/CN=127.0.0.1",
        "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost",
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    bport, qport, tport = free_port(), free_port(), free_port()
    srv = subprocess.Popen([
        az_bin, "--silent", "--location", d,
        "--blobHost", "127.0.0.1", "--blobPort", str(bport),
        "--queueHost", "127.0.0.1", "--queuePort", str(qport),
        "--tableHost", "127.0.0.1", "--tablePort", str(tport),
        "--oauth", "basic", "--cert", cert, "--key", key,
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        ready = False
        for _ in range(80):
            try:
                with socket.create_connection(("127.0.0.1", bport), timeout=0.2):
                    with socket.create_connection(("127.0.0.1", qport), timeout=0.2):
                        ready = True
                        break
            except OSError:
                time.sleep(0.1)
        if not ready:
            raise RuntimeError("Azurite failed to bind local HTTPS ports")

        def b64u(obj):
            return base64.urlsafe_b64encode(json.dumps(obj).encode()).rstrip(b"=").decode()

        now = int(time.time())
        # Emulator-only dummy JWT (unsigned; accepted only by Azurite --oauth basic)
        dummy_jwt = (
            f"{b64u({'alg': 'none', 'typ': 'JWT'})}."
            f"{b64u({'aud': 'https://storage.azure.com', 'iss': 'https://sts.windows.net/00000000-0000-0000-0000-000000000000/', 'iat': now - 60, 'nbf': now - 60, 'exp': now + 3600, 'scp': 'user_impersonation'})}."
            "emulator-only-dummy-sig"
        )

        blob_base = f"https://127.0.0.1:{bport}/devstoreaccount1"
        queue_base = f"https://127.0.0.1:{qport}/devstoreaccount1"
        r = subprocess.run([bin_path, blob_base, queue_base, cert, dummy_jwt], text=True, capture_output=True)
        sys.stdout.write(r.stdout)
        if r.stderr:
            sys.stderr.write(r.stderr)
        sys.exit(r.returncode)
    finally:
        srv.terminate()
        try:
            srv.wait(timeout=3)
        except subprocess.TimeoutExpired:
            srv.kill()
            srv.wait(timeout=3)
PY
