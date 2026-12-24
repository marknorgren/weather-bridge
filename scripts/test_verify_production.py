"""Offline checks for the production release gate."""
from contextlib import redirect_stdout
from io import StringIO
import json
import os
import unittest
from unittest.mock import Mock, patch

from scripts import verify_production as gate


REVISION = "1" * 40
ENDPOINT = "https://bridge.wx.mrkd.co"


class ProductionTests(unittest.TestCase):
    def setUp(self):
        self.responses = [
            (200, {"status": "ok"}),
            (200, {"revision": REVISION, "version": "0.1.0"}),
            (200, {"result": {"capabilities": {"tools": {}}}}),
            (200, {"result": {"tools": [{"name": name} for name in gate.TOOLS]}}),
            (200, {"data": {"location": {"name": "Seattle, WA"},
                            "current": {"station": "KBFI", "observedAt": "2026-12-11T21:30:00Z",
                                        "stale": False, "temperature": {"value": 44.6}},
                            "forecast": [{"name": "Today"}], "hourly": [{"name": "Noon"}],
                            "alertsStatus": "checked"}}),
        ]

    def verify(self):
        request = Mock(side_effect=self.responses)
        gate.verify(ENDPOINT, REVISION, request)
        return request

    @patch("time.sleep")
    def test_dns_and_old_revision_then_success(self, sleep):
        self.responses[:0] = [OSError(), (200, {"status": "ok"}), (200, {"revision": "2" * 40})]
        request = self.verify()
        self.assertEqual(sleep.call_count, 2)
        self.assertEqual(request.call_args_list[-2].args[1]["method"], "tools/list")
        self.assertIn("Seattle", request.call_args.args[0])

    @patch("time.sleep")
    def test_wrong_rollback_revision_is_bounded(self, sleep):
        self.responses = [(200, {"status": "ok"}), (200, {"revision": "2" * 40})] * gate.ATTEMPTS
        with self.assertRaisesRegex(gate.Failure, "revision"):
            self.verify()
        self.assertEqual(sleep.call_count, gate.ATTEMPTS - 1)

    def test_partial_discovery_fails(self):
        self.responses[3][1]["result"]["tools"].pop()
        with self.assertRaisesRegex(gate.Failure, "discovery"):
            self.verify()

    @patch("time.sleep")
    def test_mcp_transient_failures_retry(self, sleep):
        self.responses[2:2] = [(503, {}), OSError()]
        self.responses[5:5] = [(429, {})]
        self.responses[-1:-1] = [(503, {})]
        self.verify()
        self.assertEqual(sleep.call_count, 4)

    @patch("time.sleep")
    def test_persistent_mcp_failure_blocks(self, sleep):
        self.responses[2:] = [(503, {})] * 3
        with self.assertRaisesRegex(gate.Failure, "initialization"):
            self.verify()
        self.assertEqual(sleep.call_count, 2)

    @patch("time.sleep")
    @patch.dict(os.environ, {"GUARD_STATE": "running", "ENDPOINT": ENDPOINT,
                             "RELEASE_REVISION": REVISION})
    def test_weather_failure_is_visible_without_blocking_rollback(self, sleep):
        for changes in ({"stale": True}, {"temperature": {"value": None}}, {"alertsStatus": "unavailable"},
                        {"hourly": []}, {"outage": True}):
            with self.subTest(changes=changes):
                self.setUp()
                data = self.responses[-1][1]["data"]
                if "outage" in changes:
                    self.responses[-1] = (502, {"errors": [{"code": "UPSTREAM_UNAVAILABLE"}]})
                elif "alertsStatus" in changes or "hourly" in changes:
                    data.update(changes)
                else:
                    data["current"].update(changes)
                self.responses.extend([self.responses[-1]] * 2)
                with patch.object(gate, "fetch", side_effect=self.responses) as fetch, redirect_stdout(StringIO()) as log:
                    gate.run()
                self.assertEqual(fetch.call_count, 7)
                self.assertIn("Weather verification FAILED", log.getvalue())
                self.assertNotIn("weather passed", log.getvalue())

    @patch("time.sleep")
    def test_service_failure_still_blocks_release(self, sleep):
        self.responses[-1:] = [(503, {"errors": [{"code": "BUSY"}]})] * 3
        with self.assertRaisesRegex(gate.Failure, "Weather request failed"):
            self.verify()
        self.assertEqual(sleep.call_count, 2)

    def test_bad_freshness_blocks_even_with_unavailable_alerts(self):
        data = self.responses[-1][1]["data"]
        data["current"]["stale"] = "false"
        data["alertsStatus"] = "unavailable"
        with self.assertRaisesRegex(gate.Failure, "malformed"):
            self.verify()

    def test_release_jobs_share_one_checkout_pin(self):
        workflow = (gate.Path(__file__).resolve().parents[1] / ".github/workflows/release.yml").read_text()
        pins = {line.split("@")[1].split()[0] for line in workflow.splitlines()
                if "uses: actions/checkout@" in line}
        self.assertEqual(len(pins), 1)

    def test_malformed_hourly_forecast_blocks_release(self):
        self.responses[-1][1]["data"]["hourly"] = {}
        with self.assertRaisesRegex(gate.Failure, "Malformed hourly"):
            self.verify()

    def test_wrong_location_blocks_release(self):
        self.responses[-1][1]["data"]["location"]["name"] = "Other"
        with self.assertRaisesRegex(gate.Failure, "location"):
            self.verify()

    @patch("time.sleep")
    def test_null_observation_is_not_a_passing_lookup(self, sleep):
        self.responses[-1][1]["data"]["current"] = None
        self.responses.extend([self.responses[-1]] * 2)
        with self.assertRaisesRegex(gate.Failure, "observation"):
            self.verify()

    @patch("time.sleep")
    def test_nws_outage_fails_without_echoing_response(self, sleep):
        self.responses[-1] = (502, {"errors": [{"code": "UPSTREAM_UNAVAILABLE", "detail": "private"}]})
        self.responses.extend([self.responses[-1]] * 2)
        with self.assertRaisesRegex(gate.Failure, "upstream") as failure:
            self.verify()
        self.assertNotIn("private", str(failure.exception))

    @patch("builtins.open", side_effect=AssertionError("runner file opened by Python"))
    @patch.object(gate.Path, "read_text")
    def test_publish_only_emits_validated_runner_outputs(self, read, _open):
        outcome = {"endpoint": ENDPOINT + "/", "resume": None, "explicit": False}
        read.return_value = json.dumps(outcome)
        with redirect_stdout(StringIO()) as output:
            gate.publish()
        self.assertEqual(output.getvalue(), f"endpoint={ENDPOINT}\nguard=preserved\n")
        outcome["endpoint"] = ENDPOINT + "\nguard=running"
        read.return_value = json.dumps(outcome)
        with redirect_stdout(StringIO()) as output, self.assertRaises(gate.Failure):
            gate.publish()
        self.assertEqual(output.getvalue(), "")

    @patch("builtins.open", side_effect=AssertionError("runner file opened by Python"))
    def test_summary_only_writes_stdout(self, _open):
        with redirect_stdout(StringIO()) as output:
            gate.summary("Verification failed")
        self.assertEqual(output.getvalue(), "Verification failed\n")

    def test_guard_evidence(self):
        running = dict(stopped=False, mode="running", distributionEnabled=True)
        self.assertEqual(gate.guard_state(running, True), "running")
        self.assertEqual(gate.guard_state(None, False), "preserved")
        for report in (None, {}, dict(running, distributionEnabled=False), dict(running, mode="locked")):
            with self.assertRaises(gate.Failure):
                gate.guard_state(report, True)

    @patch.dict(os.environ, {"GUARD_STATE": "preserved"})
    @patch.object(gate, "summary")
    @patch.object(gate, "verify")
    def test_preserved_stop_makes_no_requests(self, verify, summary):
        gate.run()
        verify.assert_not_called()
        self.assertIn("skipped", summary.call_args.args[0])

    @patch("time.sleep")
    def test_degraded_weather_is_visible(self, sleep):
        self.responses[-1][1]["data"]["alertsStatus"] = "unavailable"
        self.responses.extend([self.responses[-1]] * 2)
        with self.assertRaisesRegex(gate.Failure, "alert"):
            self.verify()

    def test_invalid_origin_rejected_before_network(self):
        for url in ("http://example.org", ENDPOINT + "/other", ENDPOINT + "\nkey=value",
                    "https://user@host.invalid", "https://127.0.0.1"):
            with self.assertRaises(gate.Failure):
                gate.origin(url)
