# Weather Bridge

[Marked Systems](https://markedsystems.com/) built Weather Bridge to show how people and agents can use the same weather data. Ask a question in plain English and compare the answer, the MCP tool calls and the equivalent REST requests side by side.

[Weather](https://bridge.wx.mrkd.co/) · [API explorer](https://bridge.wx.mrkd.co/developer) · [Developer guide](https://marknorgren.github.io/weather-bridge/) · [OpenAPI 3.1](openapi.json)

> Will it rain in Seattle, WA in the next 6 hours? Any alerts?

![Ask Weather Bridge shows an hourly forecast and alert check alongside get_hourly_forecast, get_active_alerts and their matching GET requests](docs/ask.png)

*The screenshot uses synthetic weather. [Run the app](#run-it) and open `/ask` to try it with National Weather Service data.*

The browser turns that question into two calls. `get_hourly_forecast` supplies the periods that overlap the next six hours. `get_active_alerts` checks warnings independently. Expand **JSON-RPC** to see the messages, or choose **Run GET** to compare the REST result. If the alert check fails, the forecast stays visible and the answer explains what’s missing.

One Rust service combines the National Weather Service (NWS) API with a bundled GeoNames city index. It runs without an API key, database or paid service. Node and pnpm are needed only for frontend development and contributor checks.

| What you need | REST | MCP tool | CLI |
| --- | --- | --- | --- |
| A city ID from a name or prefix | `GET /v1/cities?q=Sea` | `search_cities` | `cities` |
| A station observation, forecast and alerts | `GET /v1/weather` | `get_weather` | `weather` |
| Up to 24 hourly periods | `GET /v1/forecast/hourly` | `get_hourly_forecast` | `hourly` |
| An independent check for alerts | `GET /v1/alerts` | `get_active_alerts` | `alerts` |

### Try a name that needs a decision

1. In the explorer, choose **Weather report**, set units to Metric and select **Try Springfield**. Run the request.
2. REST returns HTTP 409. MCP sets `isError` to true. Both return `AMBIGUOUS_CITY` and `errors[0].choices`. An agent can show the choices and ask which place the user means.
3. Choose a city. Check that the new request uses its numeric `cityId` and keeps `units=metric`. Switch interfaces to compare the cURL command with the JSON-RPC message. Run when ready.

## Run it

Requires Git and Rust 1.90 or later. `rust-toolchain.toml` pins the version CI uses.

```sh
git clone https://github.com/marknorgren/weather-bridge.git
cd weather-bridge
cargo run --locked -- serve
```

Open http://127.0.0.1:8790. Search for a city, pick a match, and switch between °F/mph and °C/km/h. **See request** opens the report's inputs in the explorer. The **Developer quickstart** builds cURL, MCP and CLI examples as you edit the search. The page loads no assets from other sites.

Choose **Ask** or open http://127.0.0.1:8790/ask. Questions about one U.S. city are interpreted in the browser with a small set of rules. The server receives the city or city ID and the units. Try **Which Springfield?** and choose a state to see both the ambiguous request and the retry. See the [question guide](docs/reference.md#ask-a-weather-question) for examples and limits.

<details>
<summary>See the developer quickstart on the weather page</summary>

![Weather Bridge with San Francisco selected and the matching get_weather MCP request in the developer quickstart](docs/weather-bridge.png)

</details>

To inspect synthetic failure states offline without calling NWS:

```sh
just demo stale
just demo alerts-unavailable
```

Without `just`, run `cargo run --locked --example dev-fixture -- alerts-unavailable` (or `healthy` / `stale`). See [Local development](docs/development.md) and the [fixture guide](docs/development-fixtures.md) for the source watcher and REST/MCP examples.

## Use the interfaces

```sh
cargo run --locked -- weather "Seattle, WA"
cargo run --locked -- weather "Seattle, WA" --units metric --json
cargo run --locked -- cities "Springfield"
curl 'http://127.0.0.1:8790/v1/weather?city=Seattle%2C%20WA'
```

The CLI also provides `hourly` and `alerts`. Pass a city name, `--city-id`, or both `--lat` and `--lon`.
REST accepts `city`, `cityId`, or both `lat` and `lon`. Ambiguous names return choices; the service never guesses.

Run `cargo build --locked`, then configure an MCP client for stdio:

```json
{
  "mcpServers": {
    "weather-bridge": {
      "command": "/absolute/path/to/weather-bridge/target/debug/weather-bridge",
      "args": ["mcp"]
    }
  }
}
```

The HTTP server exposes Streamable HTTP at `/mcp`. Open `/developer#mcp` to copy the endpoint or a client configuration, discover the tools and inspect a full JSON-RPC exchange. Use `/developer#rest` to explore the matching OpenAPI operations.
Logs go to stderr. MCP stdio stdout carries protocol messages only.

Read the [interface and runtime reference](docs/reference.md) for commands, exit codes, schemas, configuration, caching, coverage, and limits.
The generated [OpenAPI contract](openapi.json) is also served at `/openapi.json`.

## Read weather correctly

- `current` is a station observation, separate from forecasts. Check `observedAt`, `ageSeconds`, and `stale`.
- Observations older than two hours are stale. Missing measurements stay null.
- An empty alert list with `alertsStatus: "checked"` means none are active. `unavailable` means the check failed, including malformed alert entries.
- The browser refreshes visible reports automatically and labels expired reports and alert checks when a refresh fails.
- Forecast and alert wording comes from NWS. Forecast text retains its original units; alert instructions are preserved.
- Coverage is the US and supported territories. City centers and nearby stations approximate a location, not a street address.

## Develop and operate

- [Local development](docs/development.md): prerequisites, setup, synthetic fixtures, and the source watcher.
- [Contributing](docs/contributing.md): changes through the shared service, generation, and verification, including `just check-browser` for offline weather/MCP browser fixtures.
- [Architecture](docs/architecture/README.md): code layout and the canonical LikeC4 model.
- [Architecture Decision Records](adrs/adr-0009-guard-recovery.md): hosting, cost guard, contract generation, and guard recovery decisions in `adrs/`.
- [Operations](docs/operations.md): liveness, build identity, logs, request IDs, and process metrics.
- [Adapting the project](docs/adapting.md): identity, provider, and deployment changes for a fork.
- [Static docs site](docs/site/README.md): preview and publish the REST reference and MCP guide.
- [AWS deployment and usage guard](infra/aws/README.md): verified release artifacts, deployment, shutdown, and recovery.

Scalar 1.72.1 renders the separate Pages REST reference. The Rust binary does not include it.
See its [license and integrity notice](web/vendor/README.md).

Public hosting requires TLS, a contact User-Agent, trusted MCP hosts and origins, gateway rate limits, and resource-limit review.
There is no uptime guarantee. No database or radar ingestion is implemented.

## Support and contributions

This is a personal project. Bug reports and focused pull requests are welcome; use the [contributor guide](docs/contributing.md) for checks and workflow. Maintenance is best effort, with no guaranteed response time or uptime. Weather Bridge is not an emergency alert delivery service; consult official NWS sources for safety-critical decisions.

Report suspected vulnerabilities privately using the [security reporting policy](.github/SECURITY.md).

## Data and licenses

- Weather data comes from NWS. See its [API access and fair-use policies](https://www.weather.gov/documentation/services-web-api).
- City data comes from [GeoNames](https://www.geonames.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [data/SOURCE.md](data/SOURCE.md) documents the filtering.
- Code is MIT licensed. The MIT license does not replace the city-data license.
- No endorsement by NWS or GeoNames is implied.
