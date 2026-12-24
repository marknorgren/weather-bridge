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
    print(f"endpoint={endpoint}\nguard={state}")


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


class WeatherUnavailable(Failure):
    """The API answered, but NWS data could not be verified."""


def retry(operation):
    for attempt in range(3):
        try:
            result = operation()
            status, _ = result
            if attempt == 2 or (status != 429 and not 500 <= status < 600):
                return result
        except (OSError, HTTPException, WeatherUnavailable):
            if attempt == 2:
                raise
        time.sleep(3)


def verify(endpoint, revision, request=None):
    if request is None:
        request = fetch
    if not re.fullmatch("[0-9a-f]{40}", revision):
        raise Failure("Invalid release revision")
    # Reserve time for MCP and weather retries within the 13-minute workflow.
    deadline = time.monotonic() + 450
    for attempt in range(ATTEMPTS):
        try:
            status, health = request(endpoint + "/healthz")
            if status == 200 and health.get("status") == "ok":
                status, version = request(endpoint + "/version")
                if status == 200 and version.get("revision") == revision and version.get("version"):
                    break
        except (OSError, HTTPException):
            pass
        if attempt == ATTEMPTS - 1 or time.monotonic() + 30 >= deadline:
            raise Failure("HTTPS readiness or release revision mismatch after propagation window")
        time.sleep(30)

    smoke = Smoke(None, None)
    headers, init = smoke.mcp_setup()
    status, reply = retry(lambda: request(endpoint + "/mcp", init, headers))
    if status != 200 or reply.get("result", {}).get("capabilities", {}).get("tools") is None:
        raise Failure("MCP initialization failed")
    status, reply = retry(lambda: request(endpoint + "/mcp", smoke.rpc("tools/list", id=2), headers))
    tools = reply.get("result", {}).get("tools", [])
    if status != 200 or len(tools) != len(TOOLS) or {tool["name"] for tool in tools} != TOOLS:
        raise Failure("MCP discovery did not return the four expected tools")

    status, _ = retry(lambda: check_weather(endpoint, request))
    if status != 200:
        raise Failure("Weather request failed")


def check_weather(endpoint, request):
    status, body = request(endpoint + "/v1/weather?city=Seattle%2C%20WA")
    if status != 200:
        upstream = {502: "UPSTREAM_UNAVAILABLE", 504: "UPSTREAM_TIMEOUT"}
        errors = body.get("errors")
        if status in upstream and isinstance(errors, list) and errors and all(
                e.get("code") == upstream[status] for e in errors):
            raise WeatherUnavailable("Weather upstream unavailable or timed out")
        return status, body
    data = body.get("data", {})
    if (data.get("location", {}).get("name") != "Seattle, WA"
            or not isinstance(data.get("forecast"), list) or not data["forecast"]):
        raise Failure("Seattle location or forecast missing")
    if not isinstance(data.get("hourly"), list):
        raise Failure("Malformed hourly forecast")
    if data.get("alertsStatus") not in ("checked", "unavailable"):
        raise Failure("Malformed alert status")
    current = data["current"]
    if current is None:
        raise WeatherUnavailable("Seattle observation unavailable")
    if (not current.get("observedAt") or not current.get("station")
            or not isinstance(current.get("stale"), bool)):
        raise Failure("Seattle observation malformed")
    if current["temperature"] is None or current["temperature"]["value"] is None:
        raise WeatherUnavailable("Seattle temperature unavailable")
    if type(current["temperature"]["value"]) not in (float, int):
        raise Failure("Malformed temperature")
    if current["stale"] or data["alertsStatus"] == "unavailable":
        raise WeatherUnavailable("Seattle observation stale or alert check unavailable")
    if not data["hourly"]:
        raise WeatherUnavailable("Seattle hourly forecast unavailable")
    return status, body


def run():
    if sys.argv[1:] == ["--publish"]:
        publish()
        return
    state = os.environ["GUARD_STATE"]
    if state == "preserved":
        summary("Guard stop preserved. Public checks skipped. Service is not verified live.")
    elif state == "running":
        revision = os.environ["RELEASE_REVISION"]
        try:
            verify(origin(os.environ["ENDPOINT"]), revision)
        except WeatherUnavailable as error:
            summary(f"::warning::Weather verification FAILED after three attempts: {error}. "
                    f"Revision `{revision}` and MCP passed. Check NWS before rollback.")
            return
        summary(f"Guard running. HTTPS, health, revision `{revision}`, four MCP tools and Seattle weather passed.")
    else:
        raise Failure("Missing guard outcome")


def summary(message):
    print(message)


if __name__ == "__main__":
    try:
        run()
    except Failure as error:
        summary(str(error))
        sys.exit(1)
    except (OSError, HTTPException, ValueError, TypeError, AttributeError, KeyError, RecursionError):
        summary("Production check failed due to transport, configuration or malformed response.")
        sys.exit(1)
