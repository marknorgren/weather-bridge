# ADR-0010: Return only usable forecast periods

## Status

Accepted, 2026-12-24. The user approved this policy on 2026-12-24.

## Context

NWS documents are decoded leniently, so a malformed forecast period became an
empty one. A forecast of empty periods looked like a successful, cacheable
report, and an empty first period hid the forecast that followed it.

## Decision

A period is usable when a reader can tell which time it covers and it says
something about the weather:

| Forecast | Identified by                             | Content                                                       |
| -------- | ----------------------------------------- | ------------------------------------------------------------- |
| Daily    | A nonblank name or an RFC 3339 start time | A convertible temperature, or nonblank short or detailed text |
| Hourly   | An RFC 3339 start time                    | The same                                                      |

- Skip unusable periods until 14 daily or 24 hourly usable ones are found.
  Ignore anything after that, including damage.
- Keep usable periods in NWS order, with their original text and with null for
  missing optional fields. Do not remove periods that have already ended.
- When some periods were skipped, return the rest with a warning. The response
  is partial: `no-store` and CLI exit code 3. Concurrent requests share the
  damaged document, but it is not kept in the cache.
- When no period is usable, a daily forecast or the hourly operation fails with
  `UPSTREAM_UNAVAILABLE` (502, CLI exit code 1). A full report returns an empty
  `hourly` list with the existing hourly warning.
- Validate and cache daily and hourly documents as separate types, even if NWS
  links both to one URL.
- `summary` describes `forecast[0]` only. The CLI names that period when others
  were skipped, and the page labels an unnamed period with its start time.
- The page places hours by start time and does not draw a line across a missing
  hour.

## Consequences

A damaged NWS forecast causes one more upstream request per lookup until NWS
repairs it. The existing request pacing still limits that load. Clients can no
longer assume that `forecast[0]` is the current period or that hours are
consecutive when a warning is present; they must read each name and start time.
