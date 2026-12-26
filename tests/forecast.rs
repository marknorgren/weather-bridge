//! Which forecast periods are usable, and what a damaged forecast does to the response,
//! its warnings and its caching (ADR-0010).
mod common;

use common::{Faults, Harness, fixture, forecast_body, seattle, wire};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::time::Duration;
use tower::ServiceExt;
use weather_bridge::api::{HttpConfig, app};

const DAILY_PARTIAL: &str = "Some daily forecast periods";
const HOURLY_PARTIAL: &str = "Some hourly forecast periods";
const HOURLY_UNAVAILABLE: &str = "Hourly forecast is temporarily unavailable.";
const WEATHER: &str = "/v1/weather?city=Seattle%2C%20WA";
const HOURLY: &str = "/v1/forecast/hourly?city=Seattle%2C%20WA";

/// Status, `Cache-Control` and JSON body of a REST response.
async fn get(h: &Harness, path: &str) -> (u16, String, Value) {
    let request = axum::http::Request::builder()
        .uri(path)
        .body(axum::body::Body::empty())
        .unwrap();
    let response = app(h.weather.clone(), HttpConfig::default())
        .oneshot(request)
        .await
        .unwrap();
    let status = response.status().as_u16();
    let cache = response.headers()["cache-control"]
        .to_str()
        .unwrap()
        .to_owned();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    (status, cache, serde_json::from_slice(&body).unwrap())
}
fn requests(h: &Harness, path: &str) -> usize {
    let requests = h.requests.lock().unwrap();
    requests.iter().filter(|r| r.as_str() == path).count()
}
fn warned(data: &Value, text: &str) -> bool {
    data["warnings"].to_string().contains(text)
}
/// A complete period number `i`, one hour after the previous one.
fn period(i: usize) -> Value {
    let start = chrono::DateTime::parse_from_rfc3339("2026-09-30T13:00:00Z").unwrap()
        + chrono::Duration::hours(i as i64);
    json!({"name": format!("Period {i}"), "startTime": start.to_rfc3339(),
           "temperature": 60, "temperatureUnit": "F", "shortForecast": "Sunny"})
}
fn numbered(count: usize) -> Vec<Value> {
    (0..count).map(period).collect()
}
fn names(periods: &Value) -> Vec<&str> {
    let periods = periods.as_array().unwrap();
    periods
        .iter()
        .map(|p| p["name"].as_str().unwrap_or("null"))
        .collect()
}
/// A fresh observation keeps an otherwise healthy report complete and at six requests.
fn healthy() -> Faults {
    Faults {
        fresh_observation: true,
        ..Default::default()
    }
}

#[tokio::test]
async fn damaged_daily_periods_are_skipped_with_a_warning_and_never_retained() {
    let h = fixture(Faults {
        forecast_body: forecast_body(&[
            json!(7),
            json!({"name": "Today"}),
            json!({"name": "Kelvin only", "temperature": 293, "temperatureUnit": "K"}),
            json!({"name": " ", "startTime": "tomorrow", "shortForecast": "Unplaceable"}),
            json!({"name": "Tonight", "startTime": "bogus", "detailedForecast": "Clear tonight."}),
            json!({"name": " ", "startTime": "2020-01-01T06:00:00-08:00",
                   "shortForecast": " ", "detailedForecast": "  Fog.  "}),
            json!({"name": "Sunday", "temperature": 20, "temperatureUnit": "C"}),
        ]),
        ..healthy()
    })
    .await;
    let (status, cache, body) = get(&h, WEATHER).await;
    let data = &body["data"];
    assert_eq!((status, cache.as_str()), (200, "no-store"));
    // Order, original text and optional nulls are kept; old periods are not filtered.
    assert_eq!(names(&data["forecast"]), ["Tonight", " ", "Sunday"]);
    assert!(data["forecast"][0]["startsAt"].is_null());
    assert!(data["forecast"][0]["temperature"].is_null());
    assert_eq!(data["forecast"][1]["detail"], "  Fog.  ");
    assert_eq!(data["forecast"][1]["condition"], " ");
    assert_eq!(data["forecast"][2]["temperature"]["value"], 68.0);
    assert_eq!(data["summary"], "Clear tonight.");
    assert!(warned(data, DAILY_PARTIAL), "{data}");
    assert!(!warned(data, HOURLY_PARTIAL) && !warned(data, HOURLY_UNAVAILABLE));

    get(&h, WEATHER).await;
    assert_eq!(requests(&h, "/forecast"), 2, "damage is refetched");
    assert_eq!(requests(&h, "/hourly"), 1, "healthy documents stay cached");
}
#[tokio::test]
async fn invalid_times_of_a_named_daily_period_become_null_and_its_text_is_kept() {
    let text = "  Clear tonight,\nlow 41F.  ";
    let valid = "2026-09-30T18:00:00-07:00";
    let named = |start: Value, end: Value| json!({"name": "Tonight", "startTime": start, "endTime": end, "detailedForecast": text});
    let h = fixture(Faults {
        forecast_body: forecast_body(&[
            named(json!("bogus"), json!("2026-10-01T06:00:00")),
            named(json!(valid), json!("2026-02-30T06:00:00Z")),
            named(json!("6 PM"), json!(valid)),
        ]),
        ..healthy()
    })
    .await;
    let (status, _, body) = get(&h, WEATHER).await;
    let data = &body["data"];
    assert_eq!(status, 200);
    let times = [
        (json!(null), json!(null)),
        (json!(valid), json!(null)),
        (json!(null), json!(valid)),
    ];
    assert_eq!(names(&data["forecast"]), ["Tonight"; 3]);
    for (period, (start, end)) in data["forecast"].as_array().unwrap().iter().zip(times) {
        assert_eq!(period["startsAt"], start, "{period}");
        assert_eq!(period["endsAt"], end, "{period}");
        assert_eq!(period["detail"], text);
    }
    assert_eq!(data["summary"], text);
    assert_eq!(data["warnings"], json!([]));
}
#[tokio::test]
async fn damaged_hours_are_skipped_in_both_operations() {
    let h = fixture(Faults {
        hourly_body: forecast_body(&[
            json!({"name": "No start", "temperature": 60}),
            json!({"name": "Bad start", "startTime": "3 PM", "shortForecast": "Sunny"}),
            json!({"startTime": "2026-09-30T13:00:00Z", "temperature": null}),
            period(1),
            json!([]),
            period(3),
        ]),
        ..healthy()
    })
    .await;
    for path in [WEATHER, HOURLY] {
        let (status, cache, body) = get(&h, path).await;
        let data = &body["data"];
        assert_eq!((status, cache.as_str()), (200, "no-store"), "{path}");
        assert_eq!(names(&data["hourly"]), ["Period 1", "Period 3"], "{path}");
        assert!(warned(data, HOURLY_PARTIAL), "{path}: {data}");
        assert!(!warned(data, HOURLY_UNAVAILABLE), "{path}: {data}");
        assert!(!warned(data, DAILY_PARTIAL), "{path}: {data}");
    }
    assert_eq!(requests(&h, "/hourly"), 2);
}
#[tokio::test]
async fn no_usable_period_fails_a_required_forecast_and_degrades_an_embedded_one() {
    for periods in [
        vec![],
        vec![json!(null), json!({"name": "Today"})],
        // Good content that neither a name nor a start places in time.
        vec![json!({"temperature": 60, "shortForecast": "Sunny"})],
    ] {
        let body = forecast_body(&periods);
        let h = fixture(Faults {
            forecast_body: body,
            ..healthy()
        })
        .await;
        let (status, cache, error) = get(&h, WEATHER).await;
        assert_eq!((status, cache.as_str()), (502, "no-store"), "{periods:?}");
        assert_eq!(error["errors"][0]["code"], "UPSTREAM_UNAVAILABLE");

        let h = fixture(Faults {
            hourly_body: body,
            ..healthy()
        })
        .await;
        let (status, cache, error) = get(&h, HOURLY).await;
        assert_eq!((status, cache.as_str()), (502, "no-store"), "{periods:?}");
        assert_eq!(error["errors"][0]["code"], "UPSTREAM_UNAVAILABLE");
        let (status, cache, report) = get(&h, WEATHER).await;
        let data = &report["data"];
        assert_eq!((status, cache.as_str()), (200, "no-store"), "{periods:?}");
        assert_eq!(data["hourly"], json!([]));
        assert!(warned(data, HOURLY_UNAVAILABLE), "{data}");
        assert!(!warned(data, HOURLY_PARTIAL), "{data}");
        assert_eq!(requests(&h, "/hourly"), 2, "damage is refetched");
    }
}
#[tokio::test]
async fn damage_after_the_cap_is_ignored() {
    let with_tail = |count| [numbered(count), vec![json!(7), json!({})]].concat();
    let h = fixture(Faults {
        forecast_body: forecast_body(&with_tail(14)),
        hourly_body: forecast_body(&with_tail(24)),
        ..healthy()
    })
    .await;
    let (_, cache, body) = get(&h, WEATHER).await;
    assert!(cache.starts_with("public, max-age="), "{cache}");
    assert_eq!(body["data"]["warnings"], json!([]));
    assert_eq!(names(&body["data"]["forecast"]).len(), 14);
    assert_eq!(names(&body["data"]["hourly"]).len(), 24);
    get(&h, WEATHER).await;
    assert_eq!(requests(&h, "/forecast") + requests(&h, "/hourly"), 2);
}
#[tokio::test]
async fn later_usable_periods_fill_the_list_to_the_cap() {
    let with_head = |count| [vec![json!(7)], numbered(count)].concat();
    let h = fixture(Faults {
        forecast_body: forecast_body(&with_head(20)),
        hourly_body: forecast_body(&with_head(30)),
        ..healthy()
    })
    .await;
    let (_, cache, body) = get(&h, WEATHER).await;
    let data = &body["data"];
    assert_eq!(cache, "no-store");
    assert!(warned(data, DAILY_PARTIAL) && warned(data, HOURLY_PARTIAL));
    for (list, last) in [("forecast", "Period 13"), ("hourly", "Period 23")] {
        let kept = names(&data[list]);
        assert_eq!((kept[0], kept[kept.len() - 1]), ("Period 0", last));
    }
}
#[tokio::test]
async fn daily_and_hourly_rules_apply_separately_to_one_shared_url() {
    // A name without a start is usable daily, never hourly.
    let h = fixture(Faults {
        shared_forecast_hourly_link: true,
        forecast_body: forecast_body(&[json!({"name": "Today", "shortForecast": "Sunny"})]),
        ..healthy()
    })
    .await;
    let report = wire(h.weather.report(seattle()).await);
    assert_eq!(names(&report["forecast"]), ["Today"]);
    assert_eq!(report["hourly"], json!([]));
    assert!(warned(&report, HOURLY_UNAVAILABLE), "{report}");
    assert!(!warned(&report, DAILY_PARTIAL), "{report}");
    assert_eq!(requests(&h, "/forecast"), 2);
}
#[tokio::test]
async fn concurrent_callers_share_one_damaged_fetch() {
    let h = fixture(Faults {
        forecast_body: forecast_body(&[json!(7), period(0)]),
        required_delay: Duration::from_millis(50),
        ..healthy()
    })
    .await;
    let report = || async { wire(h.weather.report(seattle()).await) };
    let reports = tokio::join!(report(), report(), report(), report());
    for report in [reports.0, reports.1, reports.2, reports.3] {
        assert!(warned(&report, DAILY_PARTIAL), "{report}");
    }
    assert_eq!(requests(&h, "/forecast"), 1, "in-flight fetches coalesce");
    report().await;
    assert_eq!(requests(&h, "/forecast"), 2, "but nothing is retained");
}
#[tokio::test]
async fn the_summary_describes_the_first_kept_period_only() {
    let tonight = json!({"name": "Tonight", "detailedForecast": "Clear tonight."});
    for (first, summary) in [
        (
            json!({"name": "Today", "shortForecast": "Sunny", "detailedForecast": " "}),
            "Sunny",
        ),
        (
            json!({"name": "Today", "temperature": 60}),
            "Forecast details unavailable.",
        ),
    ] {
        let h = fixture(Faults {
            forecast_body: forecast_body(&[first, tonight.clone()]),
            ..healthy()
        })
        .await;
        let report = wire(h.weather.report(seattle()).await);
        assert_eq!(report["summary"], summary);
        assert_eq!(report["warnings"], json!([]));
    }
}
