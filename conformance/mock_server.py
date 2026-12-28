#!/usr/bin/env python3
"""Local 127.0.0.1 mock OAuth2 + ARM HTTP server for blood-azure Phase 1 vertical slice."""

import http.server
import json
import socketserver
import sys
import threading
import urllib.parse

STATS = {
    "token_hits": 0,
    "arm_hits": 0,
    "retry_429_hits": 0,
}
LOCK = threading.Lock()
EXPECTED_TOKEN = "mock-jwt-token-v1"


class MockAzureHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send_json(self, status, payload, extra_headers=None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("x-ms-request-id", "mock-req-id-001")
        self.send_header("x-ms-correlation-request-id", "mock-corr-id-001")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/mock-tenant-1/oauth2/v2.0/token":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length).decode("utf-8")
            form = urllib.parse.parse_qs(raw)
            if (
                form.get("grant_type") == ["client_credentials"]
                and form.get("client_id") == ["mock-client-1"]
                and form.get("client_secret") == ["mock-secret-never-logged"]
                and form.get("scope") == ["https://management.azure.com/.default"]
            ):
                with LOCK:
                    STATS["token_hits"] += 1
                self._send_json(200, {
                    "token_type": "Bearer",
                    "expires_in": 3600,
                    "access_token": EXPECTED_TOKEN,
                })
            else:
                self._send_json(401, {
                    "error": "invalid_client",
                    "error_description": "Invalid client credentials",
                })
            return
        self._send_json(404, {"error": {"code": "NotFound", "message": "Unknown POST path"}})

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/__stats":
            with LOCK:
                snap = dict(STATS)
            self._send_json(200, snap)
            return

        auth = self.headers.get("Authorization", "")
        if auth != f"Bearer {EXPECTED_TOKEN}":
            self._send_json(401, {"error": {"code": "AuthenticationFailed", "message": "Missing or invalid bearer token"}})
            return

        with LOCK:
            STATS["arm_hits"] += 1

        qs = urllib.parse.parse_qs(parsed.query)
        host = self.headers.get("Host", f"127.0.0.1:{self.server.server_address[1]}")

        if parsed.path.endswith("/resourcegroups/rg-demo"):
            self._send_json(200, {
                "id": "/subscriptions/00000000-0000-0000-0000-000000000001/resourceGroups/rg-demo",
                "name": "rg-demo",
                "type": "Microsoft.Resources/resourceGroups",
                "location": "eastus",
                "properties": {"provisioningState": "Succeeded"},
            })
        elif parsed.path.endswith("/resourcegroups/rg-retry"):
            with LOCK:
                first = STATS["retry_429_hits"] == 0
                if first:
                    STATS["retry_429_hits"] += 1
            if first:
                self._send_json(
                    429,
                    {"error": {"code": "TooManyRequests", "message": "Rate limit hit"}},
                    extra_headers={"x-ms-retry-after-ms": "10"},
                )
            else:
                self._send_json(200, {
                    "id": "/subscriptions/00000000-0000-0000-0000-000000000001/resourceGroups/rg-retry",
                    "name": "rg-retry",
                    "location": "westus2",
                    "properties": {"provisioningState": "Succeeded"},
                })
        elif parsed.path.endswith("/resourcegroups/rg-notfound"):
            self._send_json(404, {
                "error": {
                    "code": "ResourceGroupNotFound",
                    "message": "Resource group 'rg-notfound' could not be found.",
                }
            })
        elif parsed.path.endswith("/resourcegroups/rg-unauth"):
            self._send_json(401, {
                "error": {
                    "code": "AuthenticationFailed",
                    "message": "Authentication failed.",
                }
            })
        elif parsed.path.endswith("/resourcegroups/rg-huge"):
            body = b'{"name":"rg-huge","location":"eastus","pad":"' + (b"X" * 65536) + b'"}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass
        elif parsed.path.endswith("/resourcegroups"):
            if qs.get("$filter") == ["evil"]:
                self._send_json(200, {
                    "value": [{"name": "rg-ok", "location": "eastus"}],
                    "nextLink": "https://evil.example/steal",
                })
            elif qs.get("$skiptoken") == ["page2"]:
                self._send_json(200, {
                    "value": [{"name": "rg-page2-c", "location": "centralus"}],
                })
            else:
                next_url = f"http://{host}{parsed.path}?api-version=2025-04-01&%24skiptoken=page2"
                self._send_json(200, {
                    "value": [
                        {"name": "rg-page1-a", "location": "eastus"},
                        {"name": "rg-page1-b", "location": "westus"},
                    ],
                    "nextLink": next_url,
                })
        else:
            self._send_json(404, {"error": {"code": "NotFound", "message": f"Unknown path {parsed.path}"}})


class ReusableServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 0
    srv = ReusableServer(("127.0.0.1", port), MockAzureHandler)
    actual_port = srv.server_address[1]
    print(f"READY http://127.0.0.1:{actual_port}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.shutdown()
        srv.server_close()


if __name__ == "__main__":
    main()
