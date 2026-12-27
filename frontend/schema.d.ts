// Generated from openapi.json by pnpm run generate. Do not edit.
export interface paths {
    "/metrics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Bounded Prometheus operational metrics with fixed labels */
        get: operations["getMetrics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/alerts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Check active NWS alerts
         * @description Choose city, cityId, or both lat and lon. Try `?cityId=5809844`. This check works independently of the forecast. Only an empty list with alertsStatus checked means no active alerts. With unavailable, the check failed. In MCP use `get_active_alerts` with the same arguments.
         */
        get: operations["getActiveAlerts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/cities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Find a city by name or prefix
         * @description Try `?q=Spring` or include a state, as in `?q=Springfield%2C+IL`. The local GeoNames index returns choices without contacting NWS. Use the selected id as cityId. In MCP call `search_cities` with query in place of q.
         */
        get: operations["searchCities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/forecast/hourly": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get up to 24 hourly forecasts
         * @description Choose city, cityId, or both lat and lon. Try `?lat=47.6062&lon=-122.3321`. Only the NWS grid and hourly forecast are fetched. Read each startsAt and check warnings for missing hours. alertsStatus is not-checked. In MCP use `get_hourly_forecast` with the same arguments.
         */
        get: operations["getHourlyForecast"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/weather": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Weather by city or coordinates
         * @description Choose city, cityId, or both lat and lon. Try `?city=Seattle%2C+WA`. For an ambiguous name, show the choices and retry with the selected ID, for example `?cityId=5809844&units=metric`. City centers approximate a point. Check current.stale, alertsStatus and warnings before presenting a report. In MCP use `get_weather` with the same arguments.
         */
        get: operations["getWeather"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/version": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Running version and embedded source revision */
        get: operations["getVersion"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** @description Active alerts and whether they could be checked. */
        ActiveAlerts: {
            alerts: components["schemas"]["Alert"][];
            /** @description unavailable means alerts could not be checked, not that there are none. */
            alertsStatus: components["schemas"]["CheckedAlertsStatus"];
            /**
             * Format: date-time
             * @description When this response was assembled, not when upstream data were observed.
             */
            assembledAt: string;
            /**
             * Format: uint64
             * @description Upstream responses are cached up to this many seconds.
             */
            cacheMaxAgeSeconds: number;
            location: components["schemas"]["Location"];
            sources: components["schemas"]["AlertSources"];
            units: components["schemas"]["Units"];
            /** @description Human-readable notes. Source failures make the response partial (Cache-Control: no-store). */
            warnings: string[];
        };
        /** @description `{ "data": ..., "meta": ... }` wrapper for every successful response. */
        ActiveAlertsEnvelope: {
            data: components["schemas"]["ActiveAlerts"];
            meta: components["schemas"]["Meta"];
        };
        /** @description One active NWS alert. Text fields are the original NWS wording. */
        Alert: {
            area: string | null;
            description: string | null;
            /** Format: date-time */
            effectiveAt: string | null;
            event: string | null;
            /** Format: date-time */
            expiresAt: string | null;
            headline: string | null;
            id: string | null;
            /** @description Original NWS instruction text. */
            instruction: string | null;
            severity: string | null;
        };
        AlertSources: {
            alerts: components["schemas"]["QuerySource"];
        };
        Attribution: {
            /** @description Present when the source requires a license notice. */
            license?: string | null;
            name: string;
            url: string;
        };
        /** @description Alert check outcomes for endpoints that check alerts. */
        CheckedAlertsStatus: "checked" | "unavailable";
        /** @description Up to ten city search matches: exact matches first, then by population (largest first), then by ID. */
        Cities: components["schemas"]["City"][];
        /** @description `{ "data": ..., "meta": ... }` wrapper for every successful response. */
        CitiesEnvelope: {
            data: components["schemas"]["Cities"];
            meta: components["schemas"]["Meta"];
        };
        /** @description A city from the GeoNames-derived index (CC BY 4.0). */
        City: {
            asciiName: string;
            country: string;
            /**
             * Format: uint64
             * @description GeoNames ID; use as cityId.
             */
            id: number;
            /** Format: double */
            latitude: number;
            /** Format: double */
            longitude: number;
            name: string;
            /** Format: uint64 */
            population: number;
            /** @description Two-letter state or territory code. */
            state: string;
            stateName: string;
            timeZone: string;
        };
        /** @description Wire shape of an error response: `{"errors": [ErrorObject]}`. */
        ErrorBody: {
            errors: components["schemas"]["ErrorObject"][];
        };
        /** @description Each code has one HTTP status: INVALID_LOCATION 400, FORBIDDEN 403, CITY_NOT_FOUND 404, AMBIGUOUS_CITY 409, REQUEST_TOO_LARGE 413, OUTSIDE_COVERAGE 422, UPSTREAM_UNAVAILABLE 502, BUSY 503, UPSTREAM_TIMEOUT 504. */
        ErrorCode: "INVALID_LOCATION" | "CITY_NOT_FOUND" | "AMBIGUOUS_CITY" | "OUTSIDE_COVERAGE" | "UPSTREAM_UNAVAILABLE" | "UPSTREAM_TIMEOUT" | "BUSY" | "FORBIDDEN" | "REQUEST_TOO_LARGE";
        ErrorObject: {
            /** @description Exact matches for AMBIGUOUS_CITY, suggestions for CITY_NOT_FOUND, otherwise null. Ask which place the user means. Replace city with the selected choice's numeric id as cityId and retry. */
            choices: components["schemas"]["City"][] | null;
            code: components["schemas"]["ErrorCode"];
            detail: string;
            /** @description HTTP status as a string, e.g. "409". */
            status: string;
        };
        /** @description Point sent to the NWS /points grid lookup: the location rounded to two decimals (about 1 km) so nearby requests share the grid lookup and its forecasts. Alerts use four-decimal coordinate precision rather than this grid point. */
        GridPoint: {
            /** Format: double */
            latitude: number;
            /** Format: double */
            longitude: number;
        };
        /**
         * @description The hourly endpoint deliberately does not check alerts.
         * @enum {string}
         */
        HourlyAlertsStatus: "not-checked";
        /** @description Next 24 hourly forecast periods. Alerts are not checked. */
        HourlyForecast: {
            /** @description This endpoint does not check alerts; use /v1/alerts. */
            alertsStatus: components["schemas"]["HourlyAlertsStatus"];
            /**
             * Format: date-time
             * @description When this response was assembled, not when upstream data were observed.
             */
            assembledAt: string;
            /**
             * Format: uint64
             * @description Upstream responses are cached up to this many seconds.
             */
            cacheMaxAgeSeconds: number;
            /** @description The first usable hours, each with a start time. Unusable ones are left out with a warning, so hours may be missing. */
            hourly: components["schemas"]["Period"][];
            location: components["schemas"]["Location"];
            sources: components["schemas"]["HourlySources"];
            units: components["schemas"]["Units"];
            /** @description Always includes a fixed note that alerts were not checked; that note alone does not make the response partial. */
            warnings: string[];
        };
        /** @description `{ "data": ..., "meta": ... }` wrapper for every successful response. */
        HourlyForecastEnvelope: {
            data: components["schemas"]["HourlyForecast"];
            meta: components["schemas"]["Meta"];
        };
        HourlySources: {
            hourly: components["schemas"]["IssuedSource"];
        };
        /** @description An NWS document and when it was issued. */
        IssuedSource: {
            /**
             * Format: date-time
             * @description NWS update time; null when unavailable.
             */
            issuedAt: string | null;
            url: string;
        };
        Location: {
            /**
             * Format: uint64
             * @description GeoNames ID when the location came from the city index.
             */
            cityId: number | null;
            /** @description The rounded point sent to the NWS /points grid lookup; forecasts follow that grid. */
            gridLookupPoint: components["schemas"]["GridPoint"];
            /**
             * Format: double
             * @description City center, or the latitude supplied.
             */
            latitude: number;
            /**
             * Format: double
             * @description City center, or the longitude supplied.
             */
            longitude: number;
            name: string;
            precision: components["schemas"]["Precision"];
            timeZone: string | null;
        };
        Meta: {
            /** @description Data sources that must be credited. */
            attribution: components["schemas"]["Attribution"][];
        };
        /** @description Station observation, never a forecast. Missing quantities are null. */
        Observation: {
            /**
             * Format: int64
             * @description Seconds since observedAt; null when the timestamp is invalid.
             */
            ageSeconds: number | null;
            condition: string | null;
            humidityPercent: number | null;
            /** Format: date-time */
            observedAt: string;
            /** @description NWS URL of this observation. */
            sourceUrl: string;
            /** @description True when over 2 hours old or the timestamp is invalid. */
            stale: boolean;
            /** @description NWS station identifier. */
            station: string;
            /** Format: double */
            stationDistanceKm: number;
            temperature: components["schemas"]["Quantity"] | null;
            windDirectionDegrees: number | null;
            windSpeed: components["schemas"]["Quantity"] | null;
        };
        /** @description One NWS forecast period (daily or hourly). */
        Period: {
            condition: string | null;
            /** @description Official NWS forecast text, verbatim; measurements keep the original NWS units. */
            detail: string | null;
            /** Format: date-time */
            endsAt: string | null;
            isDaytime: boolean | null;
            name: string | null;
            precipitationProbabilityPercent: number | null;
            /** Format: date-time */
            startsAt: string | null;
            temperature: components["schemas"]["Quantity"] | null;
            /** @description Speed and direction in the selected units, e.g. 8–16 km/h NW. */
            wind: string;
        };
        /** @description city-center when resolved from the city index; coordinates when supplied by the caller. */
        Precision: "city-center" | "coordinates";
        /** @description A measurement in the selected units. */
        Quantity: {
            unit: components["schemas"]["Unit"];
            /**
             * Format: double
             * @description Rounded to one decimal.
             */
            value: number;
        };
        /** @description An NWS query URL. */
        QuerySource: {
            url: string;
        };
        ReportSources: {
            alerts: components["schemas"]["QuerySource"];
            forecast: components["schemas"]["IssuedSource"];
            /** @description Absent when the grid lookup did not provide a safe hourly source URL. */
            hourly: components["schemas"]["IssuedSource"] | null;
        };
        /**
         * @description °F and mph for us units; °C and km/h for metric units.
         * @enum {string}
         */
        Unit: "°F" | "°C" | "mph" | "km/h";
        /**
         * @description Unit system for numeric temperatures and winds.
         * @enum {string}
         */
        Units: "us" | "metric";
        /** @description Full weather report: observation, forecast, hourly periods and alerts. */
        WeatherReport: {
            alerts: components["schemas"]["Alert"][];
            /** @description See AlertsStatus. unavailable means alerts could not be checked. */
            alertsStatus: components["schemas"]["CheckedAlertsStatus"];
            /**
             * Format: date-time
             * @description When this response was assembled, not when upstream data were observed.
             */
            assembledAt: string;
            /**
             * Format: uint64
             * @description Upstream responses are cached up to this many seconds.
             */
            cacheMaxAgeSeconds: number;
            /** @description Station observation or null; never a forecast. */
            current: components["schemas"]["Observation"] | null;
            /** @description The first usable daily periods, each with a name or a start time. Unusable ones are left out with a warning. */
            forecast: components["schemas"]["Period"][];
            /** @description The first usable hours, each with a start time. Unusable ones are left out with a warning, so hours may be missing. Empty when the hourly forecast failed (see warnings). */
            hourly: components["schemas"]["Period"][];
            location: components["schemas"]["Location"];
            sources: components["schemas"]["ReportSources"];
            /** @description Official forecast text for forecast[0], which names the time it covers. When unusable periods were left out (see warnings), that may not be the current period. */
            summary: string;
            units: components["schemas"]["Units"];
            /** @description Human-readable notes. Source failures make the response partial (Cache-Control: no-store). */
            warnings: string[];
        };
        /** @description `{ "data": ..., "meta": ... }` wrapper for every successful response. */
        WeatherReportEnvelope: {
            data: components["schemas"]["WeatherReport"];
            meta: components["schemas"]["Meta"];
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getMetrics: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description plain text */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/plain; charset=utf-8": unknown;
                };
            };
            /** @description Request did not come through the public address (FORBIDDEN). Only when the server is configured with an origin-verify value. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
        };
    };
    getActiveAlerts: {
        parameters: {
            query?: {
                /** @description Exact city name, optionally qualified with state, e.g. Seattle, WA. Ambiguous names return choices. */
                city?: string;
                /** @description Use the numeric id of a city from a search result or error choice. Omit city, lat and lon. */
                cityId?: number;
                /** @description Latitude. The NWS grid lookup uses the value rounded to two decimals (see location.gridLookupPoint); alerts use four decimals. */
                lat?: number;
                /** @description Longitude. The NWS grid lookup uses the value rounded to two decimals (see location.gridLookupPoint); alerts use four decimals. */
                lon?: number;
                /** @description Numeric temperature and wind units. Defaults to us (°F and mph). Use metric for °C and km/h. NWS text retains its original units. */
                units?: "us" | "metric";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Active alerts and alert-check status; an alert-check failure is alertsStatus unavailable with a warning. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ActiveAlertsEnvelope"];
                };
            };
            /** @description Invalid query, location or request body (INVALID_LOCATION) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Request did not come through the public address (FORBIDDEN). Only when the server is configured with an origin-verify value. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description City not found (CITY_NOT_FOUND); suggestions in choices when available */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Ambiguous city (AMBIGUOUS_CITY). Show errors[0].choices to the user. Retry with the selected id as cityId and omit city. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Request body exceeds 16 KiB (REQUEST_TOO_LARGE) */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Outside NWS coverage (OUTSIDE_COVERAGE) */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description NWS unavailable (UPSTREAM_UNAVAILABLE) */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Too many in-flight requests (BUSY) */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Weather lookup or HTTP request deadline exceeded (UPSTREAM_TIMEOUT) */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
        };
    };
    searchCities: {
        parameters: {
            query: {
                q: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Up to 10 exact or prefix matches: exact matches first, then by population (largest first), then by ID */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CitiesEnvelope"];
                };
            };
            /** @description Invalid query, location or request body (INVALID_LOCATION) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Request did not come through the public address (FORBIDDEN). Only when the server is configured with an origin-verify value. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Request body exceeds 16 KiB (REQUEST_TOO_LARGE) */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Weather lookup or HTTP request deadline exceeded (UPSTREAM_TIMEOUT) */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
        };
    };
    getHourlyForecast: {
        parameters: {
            query?: {
                /** @description Exact city name, optionally qualified with state, e.g. Seattle, WA. Ambiguous names return choices. */
                city?: string;
                /** @description Use the numeric id of a city from a search result or error choice. Omit city, lat and lon. */
                cityId?: number;
                /** @description Latitude. The NWS grid lookup uses the value rounded to two decimals (see location.gridLookupPoint); alerts use four decimals. */
                lat?: number;
                /** @description Longitude. The NWS grid lookup uses the value rounded to two decimals (see location.gridLookupPoint); alerts use four decimals. */
                lon?: number;
                /** @description Numeric temperature and wind units. Defaults to us (°F and mph). Use metric for °C and km/h. NWS text retains its original units. */
                units?: "us" | "metric";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Hourly forecast periods. Unusable periods are left out with a warning; a failed fetch or no usable period returns 502. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HourlyForecastEnvelope"];
                };
            };
            /** @description Invalid query, location or request body (INVALID_LOCATION) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Request did not come through the public address (FORBIDDEN). Only when the server is configured with an origin-verify value. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description City not found (CITY_NOT_FOUND); suggestions in choices when available */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Ambiguous city (AMBIGUOUS_CITY). Show errors[0].choices to the user. Retry with the selected id as cityId and omit city. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Request body exceeds 16 KiB (REQUEST_TOO_LARGE) */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Outside NWS coverage (OUTSIDE_COVERAGE) */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description NWS unavailable (UPSTREAM_UNAVAILABLE) */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Too many in-flight requests (BUSY) */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Weather lookup or HTTP request deadline exceeded (UPSTREAM_TIMEOUT) */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
        };
    };
    getWeather: {
        parameters: {
            query?: {
                /** @description Exact city name, optionally qualified with state, e.g. Seattle, WA. Ambiguous names return choices. */
                city?: string;
                /** @description Use the numeric id of a city from a search result or error choice. Omit city, lat and lon. */
                cityId?: number;
                /** @description Latitude. The NWS grid lookup uses the value rounded to two decimals (see location.gridLookupPoint); alerts use four decimals. */
                lat?: number;
                /** @description Longitude. The NWS grid lookup uses the value rounded to two decimals (see location.gridLookupPoint); alerts use four decimals. */
                lon?: number;
                /** @description Numeric temperature and wind units. Defaults to us (°F and mph). Use metric for °C and km/h. NWS text retains its original units. */
                units?: "us" | "metric";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Weather report; may contain partial-source warnings. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WeatherReportEnvelope"];
                };
            };
            /** @description Invalid query, location or request body (INVALID_LOCATION) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Request did not come through the public address (FORBIDDEN). Only when the server is configured with an origin-verify value. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description City not found (CITY_NOT_FOUND); suggestions in choices when available */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Ambiguous city (AMBIGUOUS_CITY). Show errors[0].choices to the user. Retry with the selected id as cityId and omit city. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Request body exceeds 16 KiB (REQUEST_TOO_LARGE) */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Outside NWS coverage (OUTSIDE_COVERAGE) */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description NWS unavailable (UPSTREAM_UNAVAILABLE) */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Too many in-flight requests (BUSY) */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
            /** @description Weather lookup or HTTP request deadline exceeded (UPSTREAM_TIMEOUT) */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
        };
    };
    getVersion: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        revision: string;
                        version: string;
                    };
                };
            };
            /** @description Request did not come through the public address (FORBIDDEN). Only when the server is configured with an origin-verify value. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorBody"];
                };
            };
        };
    };
}
