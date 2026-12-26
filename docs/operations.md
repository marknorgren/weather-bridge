# Operations

Weather Bridge exposes three unauthenticated operator endpoints. They do not contact NWS:

- `GET /healthz` is process liveness only. It stays healthy when NWS is unavailable.
- `GET /version` returns the package version and embedded source revision as JSON.
- `GET /metrics` returns [service metrics](#service-metrics) as plain text.

All three responses use `Cache-Control: no-store`.

## Request logs and build identity

Every HTTP response carries `X-Request-ID`, including routing and middleware errors. A caller
may supply a correlation ID containing 1–128 ASCII letters, digits, `-`, `_`, or `.`. Other
values are replaced. Request logs contain that ID, the HTTP method, the matched route, status,
and latency. They never contain the raw URI or query string.

The ID correlates a request that reaches the Weather Bridge process. Shared caches may reuse a
cached response and its `X-Request-ID`; a cache hit does not reach the process and therefore does
not create an application log or increment these process metrics. Cache keys do not vary by the
request ID.

Local processes write compact, readable logs to stderr. The AWS Lambda environment is detected
from `AWS_LAMBDA_FUNCTION_NAME` and writes newline-delimited JSON to stderr. MCP stdio therefore
keeps stdout exclusively for protocol messages. `RUST_LOG` controls filtering in both modes;
the default is `weather_bridge=info,tower_http=warn`.

Release builds must set `WEATHER_BRIDGE_BUILD_REVISION` while compiling. Its value must be the
exact 40-character lowercase hexadecimal source commit. An ordinary local build embeds the
explicit value `unknown`. The value is compiled into the binary and appears in `--version`,
`/version`, the startup log, and `weather_bridge_build_info`; the library never reads it from
the runtime environment.

## Service metrics

[Prometheus](https://prometheus.io/docs/introduction/overview/) is an open-source monitoring tool.
It reads `/metrics` at regular intervals and stores the results so you can track changes in
request volume, response times and errors. On public deployments, make sure your monitoring
system can reach this endpoint.

You can also open `/metrics` in a browser without installing Prometheus. Here's how to read
one example from the response.

```text
weather_bridge_http_requests_total{route="weather",status_class="2xx"} 4
```

The `4` counts successful responses to `/v1/weather` since this server process started.
The labels in braces identify the route (`route="weather"`) and the range of HTTP status
codes (`status_class="2xx"` means 200 through 299).

The endpoint reports only aggregate process counters, fixed-bucket latency histograms and
build identity. Label values come from fixed sets. Caller locations, coordinates, paths,
queries, headers and other input never become labels.

| Metric | Meaning |
| --- | --- |
| `weather_bridge_build_info` | Package version and embedded revision. |
| `weather_bridge_http_requests_total` | Responses by matched route and status class. |
| `weather_bridge_http_request_duration_seconds` | Response latency by matched route. |
| `weather_bridge_upstream_requests_total` | NWS request outcome by fixed endpoint kind: `success`, `outside_coverage`, `failure` or `cancelled`. |
| `weather_bridge_upstream_request_duration_seconds` | NWS request latency by endpoint kind, including the time until a cancellation. |
| `weather_bridge_upstream_failures_total` | Transport, status, size, decoding, and required-field failures. |
| `weather_bridge_cache_access_total` | Document and grid-point cache hits and misses. |
| `weather_bridge_partial_reports_total` | Successful weather, hourly, or alerts output with missing or damaged source data. |
| `weather_bridge_busy_total` | Lookups refused as `BUSY`: by the eight-lookup admission limit, or because the upstream request pace could not start a required request in time. |

`cancelled` means that Weather Bridge stopped waiting for a request it had already sent: a
station used up its share of the 12-second observation search, the lookup reached its deadline,
or the client disconnected. It is not an NWS failure, so it does not increment
`weather_bridge_upstream_failures_total`. A request dropped while it still waits for the upstream
pace was never sent and has no outcome. Each cancellation is logged at `INFO` with its latency and
the upstream path without its query. A rising `cancelled` count for `kind="observation"` points to
slow or hung stations.

The observation search tries up to three stations in order of distance. Each may take an equal
share of the time left: 4, 6 or 12 seconds for the first of three, two or one. A share includes any
wait for the upstream pace. Time that a station does not use passes to the next. A nearest station slower than its share is skipped, even when the
farther stations then have no observation.

Counters and histograms are process-local and reset when the process restarts. Replicas do not
share them.
