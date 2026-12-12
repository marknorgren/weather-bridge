"""Read-only production gate. Never print remote payloads or request exceptions."""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from http.client import HTTPException
from pathlib import Path

from scripts.smoke import Smoke

TOOLS = {"search_cities", "get_weather", "get_hourly_forecast", "get_active_alerts"}
ATTEMPTS = 13
LIMIT = 2 * 1024 * 1024


class Failure(RuntimeError):
    pass


def origin(endpoint):
    # Only publish an HTTPS origin from the trusted stack. Reject paths and credentials.
    if len(endpoint) > 262 or not re.fullmatch(r"https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}/?", endpoint):
        raise Failure("Invalid deployment endpoint")
    return endpoint.rstrip("/")


def guard_state(report, explicit):
    if report is None and not explicit:
        return "preserved"
    if (not report or report.get("mode") != "running" or report.get("stopped") is not False
            or report.get("distributionEnabled") is not True):
        raise Failure("Guard did not confirm a running distribution")
    return "running"


def publish():
    outcome = json.loads(Path("target/aws-deployment/release-outcome.json").read_text())
    endpoint = origin(outcome["endpoint"])
    state = guard_state(outcome["resume"], outcome["explicit"])
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print(f"endpoint={endpoint}\nguard={state}", file=output)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise Failure("Unexpected production redirect")


def fetch(url, body=None, headers=None):
    req = urllib.request.Request(url, headers=headers or {},
                                 data=None if body is None else json.dumps(body).encode())
    try:
        response = urllib.request.build_opener(NoRedirect).open(req, timeout=50 if "/v1/" in url else 10)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        raw = response.read(LIMIT + 1)
        if len(raw) > LIMIT:
            raise Failure("Oversized production response")
        try:
            return response.status, json.loads(raw)
        except ValueError:
            return response.status, {}


def verify(endpoint, revision, request=fetch):
    if not re.fullmatch("[0-9a-f]{40}", revision):
        raise Failure("Invalid release revision")
    for attempt in range(ATTEMPTS):
        try:
            status, health = request(endpoint + "/healthz")
            if status == 200 and health.get("status") == "ok":
                status, version = request(endpoint + "/version")
                if status == 200 and version.get("revision") == revision and version.get("version"):
                    break
        except (OSError, HTTPException):
            pass
        if attempt == ATTEMPTS - 1:
            raise Failure("HTTPS readiness or release revision mismatch after propagation window")
        time.sleep(30)

    smoke = Smoke(None, None)
    headers, init = smoke.mcp_setup()
    status, reply = request(endpoint + "/mcp", init, headers)
    if status != 200 or reply.get("result", {}).get("capabilities", {}).get("tools") is None:
        raise Failure("MCP initialization failed")
    status, reply = request(endpoint + "/mcp", smoke.rpc("tools/list", id=2), headers)
    tools = reply.get("result", {}).get("tools", [])
    if status != 200 or len(tools) != len(TOOLS) or {tool["name"] for tool in tools} != TOOLS:
        raise Failure("MCP discovery did not return the four expected tools")

    status, body = request(endpoint + "/v1/weather?city=Seattle%2C%20WA")
    if status != 200:
        if any(e.get("code") in ("UPSTREAM_UNAVAILABLE", "UPSTREAM_TIMEOUT") for e in body.get("errors", [])):
            raise Failure("Weather upstream unavailable or timed out")
        raise Failure("Weather request failed")
    data = body.get("data", {})
    current = data.get("current") or {}
    if (data.get("location", {}).get("name") != "Seattle, WA" or not data.get("forecast")
            or not current.get("observedAt") or not current.get("station")
            or (current.get("temperature") or {}).get("value") is None):
        raise Failure("Seattle observation or forecast missing")
    if current.get("stale") is not False or data.get("alertsStatus") != "checked":
        raise Failure("Seattle observation stale or alert check unavailable")


def run():
    if sys.argv[1:] == ["--publish"]:
        publish()
        return
    state = os.environ["GUARD_STATE"]
    if state == "preserved":
        summary("Guard stop preserved. Public checks skipped. Service is not verified live.")
    elif state == "running":
        revision = os.environ["RELEASE_REVISION"]
        verify(origin(os.environ["ENDPOINT"]), revision)
        summary(f"Guard running. HTTPS, health, revision `{revision}`, four MCP tools and Seattle weather passed.")
    else:
        raise Failure("Missing guard outcome")


def summary(message):
    print(message)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as output:
        print(message, file=output)


if __name__ == "__main__":
    try:
        run()
    except Failure as error:
        summary(str(error))
        sys.exit(1)
    except (OSError, HTTPException, ValueError, TypeError, AttributeError, KeyError, RecursionError):
        summary("Production check failed due to transport, configuration or malformed response.")
        sys.exit(1)
