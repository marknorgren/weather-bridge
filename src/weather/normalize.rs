//! NWS documents to response types: forecast periods, alerts and station observations.
use super::{
    Units,
    convert::{WmoUnit, distance, observed_temperature, round, wind_speed, wind_text},
    nws::documents::{
        AlertFeature, Forecast, ForecastPeriod, LatestObservation, Stations, UsablePeriods,
        nonblank, timestamp,
    },
};
use crate::model::{Alert, IssuedSource, Observation, Period};
use chrono::{DateTime, Utc};

/// Observations older than this are marked stale.
const STALE_AFTER_SECONDS: i64 = 2 * 60 * 60;
/// An observation timestamped further ahead than this is not fresh (clock-skew tolerance).
const FUTURE_TOLERANCE_SECONDS: i64 = 5 * 60;
/// How many of the nearest stations are tried for an observation.
const STATIONS_TRIED: usize = 3;

/// The usable periods in the selected units. Their text and missing fields are kept as is;
/// an invalid start or end time becomes null.
pub(super) fn periods(usable: &UsablePeriods, units: Units) -> Vec<Period> {
    usable.periods.iter().map(|p| period(p, units)).collect()
}
/// The first period's own forecast text. A later period's text is never used in its place:
/// it would describe another time.
pub(super) fn summary(daily: &[Period]) -> String {
    daily
        .first()
        .and_then(|p| nonblank(&p.detail).or_else(|| nonblank(&p.condition)))
        .unwrap_or("Forecast details unavailable.")
        .to_owned()
}
fn period(p: &ForecastPeriod, units: Units) -> Period {
    Period {
        name: p.name.clone(),
        starts_at: timestamp(&p.start_time).map(str::to_owned),
        ends_at: timestamp(&p.end_time).map(str::to_owned),
        is_daytime: p.is_daytime,
        temperature: p.quantity(units),
        precipitation_probability_percent: p.probability_of_precipitation.value.clone(),
        wind: wind_text(
            p.wind_speed.as_deref().unwrap_or(""),
            p.wind_direction.as_deref().unwrap_or(""),
            units,
        ),
        condition: p.short_forecast.clone(),
        detail: p.detailed_forecast.clone(),
    }
}
/// The source entry for a forecast document; `None` when the document was unavailable.
pub(super) fn issued_source(url: String, forecast: Option<&Forecast>) -> IssuedSource {
    IssuedSource {
        url,
        issued_at: forecast.and_then(|f| f.properties.update_time.clone()),
    }
}
pub(super) fn alert_list(features: &[AlertFeature]) -> Vec<Alert> {
    features
        .iter()
        .map(|f| {
            let a = &f.properties;
            Alert {
                id: f.id.clone(),
                event: a.event.clone(),
                severity: a.severity.clone(),
                headline: a.headline.clone(),
                description: a.description.clone(),
                instruction: a.instruction.clone(),
                effective_at: a.effective.clone(),
                expires_at: a.expires.clone(),
                area: a.area_desc.clone(),
            }
        })
        .collect()
}
/// Station IDs to try for an observation: of the stations nearest to the point, closest
/// first, those with a plain alphanumeric ID, with their distance in km. Stations without
/// coordinates are skipped.
pub(super) fn nearest_stations(stations: &Stations, lat: f64, lon: f64) -> Vec<(f64, &str)> {
    let mut ranked: Vec<_> = stations
        .features
        .iter()
        .flatten()
        .filter_map(|station| {
            let (station_lat, station_lon) = station.geometry.lat_lon()?;
            Some((distance(lat, lon, station_lat, station_lon), station))
        })
        .collect();
    ranked.sort_by(|a, b| a.0.total_cmp(&b.0));
    ranked
        .into_iter()
        .take(STATIONS_TRIED)
        .filter_map(|(km, station)| {
            let id = station.properties.station_identifier.as_deref()?;
            id.chars()
                .all(|c| c.is_ascii_alphanumeric())
                .then_some((km, id))
        })
        .collect()
}
/// A station observation, or `None` when it has no timestamp.
pub(super) fn observation(
    latest: &LatestObservation,
    station: &str,
    km: f64,
    units: Units,
    source_url: String,
) -> Option<Observation> {
    let o = &latest.properties;
    let observed_at = o.timestamp.clone()?;
    let raw_age = DateTime::parse_from_rfc3339(&observed_at)
        .ok()
        .map(|t| (Utc::now() - t.with_timezone(&Utc)).num_seconds());
    let age = raw_age.map(|age| age.max(0));
    // A timestamp beyond the clock-skew tolerance cannot be trusted as current.
    let stale =
        raw_age.is_none_or(|age| !(-FUTURE_TOLERANCE_SECONDS..=STALE_AFTER_SECONDS).contains(&age));
    Some(Observation {
        observed_at,
        age_seconds: age,
        stale,
        station: station.into(),
        station_distance_km: round(km),
        condition: o.text_description.clone(),
        temperature: observed_temperature(
            o.temperature.as_f64(),
            WmoUnit::parse(o.temperature.unit_code.as_deref()),
            units,
        ),
        humidity_percent: o.relative_humidity.value.clone(),
        wind_speed: wind_speed(
            o.wind_speed.as_f64(),
            WmoUnit::parse(o.wind_speed.unit_code.as_deref()),
            units,
        ),
        wind_direction_degrees: o.wind_direction.value.clone(),
        source_url,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::weather::nws::documents::{Alerts, DailyForecast, decode};
    use serde_json::json;
    #[test]
    fn malformed_upstream_fields_become_null_not_other_json_types() {
        let forecast: DailyForecast = decode(&json!({"properties": {"periods": [{
            "name": "Today", "startTime": {"x": 1}, "isDaytime": "yes",
            "shortForecast": ["Sunny"], "detailedForecast": "Sunny.",
            "probabilityOfPrecipitation": {"value": "20"},
            "temperature": 68, "temperatureUnit": "F"
        }]}}));
        let daily = periods(&forecast.usable(), Units::Us);
        let wire = serde_json::to_value(&daily[0]).unwrap();
        for key in [
            "startsAt",
            "isDaytime",
            "condition",
            "precipitationProbabilityPercent",
        ] {
            assert!(wire[key].is_null(), "{key}: {}", wire[key]);
        }
        assert_eq!(wire["detail"], "Sunny.");
        assert_eq!(wire["temperature"], json!({"value": 68.0, "unit": "°F"}));
        // An unrecognized forecast unit yields no temperature rather than a misread one;
        // the rest of the period is kept.
        let forecast: DailyForecast = decode(&json!({"properties": {"periods": [{
            "name": "Today", "detailedForecast": "Sunny.",
            "temperature": 293, "temperatureUnit": "K"
        }]}}));
        let kelvin = periods(&forecast.usable(), Units::Us);
        let wire = serde_json::to_value(&kelvin[0]).unwrap();
        assert!(wire["temperature"].is_null(), "{}", wire["temperature"]);
        assert_eq!(wire["detail"], "Sunny.");
        let alerts: Alerts = decode(
            &json!({"features":[{"id": 1, "properties": {"event": false, "headline": "Wind"}}]}),
        );
        let wire = serde_json::to_value(alert_list(&alerts.features.unwrap())).unwrap();
        assert!(wire[0]["id"].is_null() && wire[0]["event"].is_null());
        assert_eq!(wire[0]["headline"], "Wind");
    }
    #[test]
    fn unconvertible_temperatures_are_null_and_never_content() {
        for (temperature, unit) in [
            (json!(60), json!(7)),
            (json!(60), json!(["C"])),
            (json!(60), json!({"value": "C"})),
            (json!(60), json!(null)),
            (json!(60), json!("")),
            // Finite input that overflows in at least one unit system. Whether a period
            // is usable must not depend on the units requested.
            (json!(1e308), json!("F")),
            (json!(-1e308), json!("C")),
            (json!(2e307), json!("F")),
            (json!(1.5e307), json!("C")),
        ] {
            let bare =
                json!({"name": "Today", "temperature": temperature, "temperatureUnit": unit});
            let mut described = bare.clone();
            described["shortForecast"] = json!("Sunny");
            let forecast: DailyForecast =
                decode(&json!({"properties": {"periods": [bare, described]}}));
            let usable = forecast.usable();
            assert!(usable.skipped, "{temperature} {unit}");
            for units in [Units::Us, Units::Metric] {
                let kept = periods(&usable, units);
                assert_eq!(kept.len(), 1, "{temperature} {unit}");
                assert_eq!(kept[0].condition.as_deref(), Some("Sunny"));
                assert!(kept[0].temperature.is_none(), "{temperature} {unit}");
            }
        }
        // A genuinely absent unit keeps the NWS default, Fahrenheit.
        let forecast: DailyForecast =
            decode(&json!({"properties": {"periods": [{"name": "Today", "temperature": 68}]}}));
        let metric = periods(&forecast.usable(), Units::Metric);
        assert_eq!(metric[0].temperature.as_ref().unwrap().value, 20.0);
    }
    #[test]
    fn malformed_periods_are_skipped_not_returned_empty() {
        let forecast: DailyForecast = decode(&json!({"properties": {"periods": [
            7, {"name": "Today"}, {"name": "Tonight", "shortForecast": "Clear"}]}}));
        let usable = forecast.usable();
        assert!(usable.skipped);
        let wire = serde_json::to_value(periods(&usable, Units::Us)).unwrap();
        assert_eq!(wire.as_array().unwrap().len(), 1);
        assert_eq!(wire[0]["name"], "Tonight");
        assert_eq!(wire[0]["wind"], "");
        let empty: DailyForecast = decode(&json!({}));
        assert!(empty.usable().periods.is_empty());
    }
    #[test]
    fn only_the_three_nearest_stations_with_plain_ids_are_tried() {
        let stations: Stations = decode(&json!({"features": [
            {"geometry": {"coordinates": [-100.4, 40.0]}, "properties": {"stationIdentifier": "FOURTH"}},
            {"geometry": {"coordinates": [-100.1, 40.0]}, "properties": {"stationIdentifier": "bad-id"}},
            {"geometry": {"coordinates": "x"}, "properties": {"stationIdentifier": "NOGEO"}},
            {"geometry": {"coordinates": [-100.0, 40.0]}, "properties": {"stationIdentifier": "NEAR"}},
            {"geometry": {"coordinates": [-100.2, 40.0]}, "properties": {"stationIdentifier": "THIRD"}}
        ]}));
        let ids: Vec<_> = nearest_stations(&stations, 40.0, -100.0)
            .into_iter()
            .map(|(_, id)| id)
            .collect();
        // bad-id uses one of the three slots, so FOURTH is never tried.
        assert_eq!(ids, ["NEAR", "THIRD"]);
    }
    #[test]
    fn observation_needs_a_timestamp_and_keeps_numbers_verbatim() {
        let latest: LatestObservation = decode(&json!({"properties": {
            "temperature": {"value": 20, "unitCode": "wmoUnit:degC"}}}));
        assert!(observation(&latest, "KSEA", 1.0, Units::Us, String::new()).is_none());
        let latest: LatestObservation = decode(&json!({"properties": {
            "timestamp": "bogus", "relativeHumidity": {"value": 55},
            "windDirection": {"value": 200.0}, "temperature": {"value": 20}}}));
        let wire = serde_json::to_value(
            observation(&latest, "KSEA", 1.04, Units::Us, "u".into()).unwrap(),
        )
        .unwrap();
        assert_eq!(wire["stale"], true, "an invalid timestamp is stale");
        assert_eq!(wire["ageSeconds"], json!(null));
        assert_eq!(wire["humidityPercent"].to_string(), "55");
        assert_eq!(wire["windDirectionDegrees"].to_string(), "200.0");
        assert_eq!(
            wire["temperature"],
            json!(null),
            "no unit code, no temperature"
        );
        assert_eq!(wire["stationDistanceKm"], 1.0);
    }
    #[test]
    fn future_dated_observations_are_fresh_only_within_clock_skew() {
        let at = |offset: i64| {
            let t = (Utc::now() + chrono::Duration::seconds(offset))
                .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
            let latest: LatestObservation = decode(&json!({"properties": {
                "timestamp": t, "temperature": {"value": 20, "unitCode": "wmoUnit:degC"}}}));
            observation(&latest, "KSEA", 1.0, Units::Us, String::new()).unwrap()
        };
        assert!(!at(-60).stale);
        assert!(!at(60).stale, "small clock skew is tolerated");
        let future = at(3600);
        assert!(future.stale, "an hour ahead is not fresh");
        assert!(at(3 * 3600).stale);
    }
    #[test]
    fn observed_quantities_keep_their_wire_unit_strings() {
        let latest: LatestObservation = decode(&json!({"properties": {
            "timestamp": "2026-10-01T12:00:00+00:00",
            "temperature": {"value": 20, "unitCode": "wmoUnit:degC"},
            "windSpeed": {"value": 10, "unitCode": "wmoUnit:kn"}}}));
        let wire = |units| {
            serde_json::to_value(observation(&latest, "KSEA", 1.0, units, "u".into()).unwrap())
                .unwrap()
        };
        let us = wire(Units::Us);
        assert_eq!(us["temperature"], json!({"value": 68.0, "unit": "°F"}));
        assert_eq!(us["windSpeed"], json!({"value": 11.5, "unit": "mph"}));
        let metric = wire(Units::Metric);
        assert_eq!(metric["temperature"], json!({"value": 20.0, "unit": "°C"}));
        assert_eq!(metric["windSpeed"], json!({"value": 18.5, "unit": "km/h"}));
    }
}
