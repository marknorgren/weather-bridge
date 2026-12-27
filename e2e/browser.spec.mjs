import { test, expect } from '@playwright/test';

const now = '2026-10-02T03:00:00Z';
const city = { id: 5809844, name: 'Seattle', state: 'WA', stateName: 'Washington', country: 'US' };
function report(overrides = {}) {
    return {
        assembledAt: now,
        cacheMaxAgeSeconds: 120,
        units: 'us',
        location: {
            name: 'Seattle, WA',
            timeZone: 'America/Los_Angeles',
            precision: 'city-center',
            latitude: 47.6,
            longitude: -122.3,
        },
        current: {
            temperature: { value: 65, unit: '°F' },
            condition: 'Cloudy',
            windSpeed: null,
            humidityPercent: null,
            stale: false,
            observedAt: now,
            station: 'KSEA',
            stationDistanceKm: 5,
        },
        forecast: [],
        hourly: [],
        summary: 'Fixture forecast',
        sources: { forecast: { issuedAt: now } },
        alertsStatus: 'checked',
        alerts: [],
        warnings: [],
        ...overrides,
    };
}
function period(index) {
    return {
        name: `Day ${index + 1}`,
        isDaytime: true,
        startsAt: new Date(Date.parse(now) + index * 3600000).toISOString(),
        temperature: { value: 65 + index, unit: '°F' },
        condition: 'Cloudy',
        wind: '5 mph',
        precipitationProbabilityPercent: 20,
    };
}

const reply = (route, data, headers = {}) =>
    route.fulfill({ json: { data }, headers: { 'Cache-Control': 'max-age=120', ...headers } });
test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date(now) });
    await page.clock.pauseAt(new Date(now));
    await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === 'http://127.0.0.1:4179'
            ? route.continue()
            : route.abort(),
    );
});
async function load(page) {
    await page.goto('/');
    await page.locator('#city').fill('Seattle, WA');
    await page.locator('#search').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#weather')).toBeVisible();
}
async function capture(page, info, name) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
        true,
    );
    const path = info.outputPath(`${name}.png`);
    await page.screenshot({ path, fullPage: true, animations: 'disabled' });
    await info.attach(name, { path, contentType: 'image/png' });
}

test('weather rendering, stale observations, alert status, and responsive screenshot', async ({
    page,
}, info) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/v1/weather?**', (route) =>
        reply(
            route,
            report({
                current: { ...report().current, stale: true },
                alertsStatus: 'unavailable',
                forecast: Array.from({ length: 4 }, (_, index) => period(index)),
                hourly: Array.from({ length: 24 }, (_, index) => period(index)),
            }),
        ),
    );
    await load(page);
    await expect(page.locator('#observed')).toContainText('Older observation');
    await expect(page.locator('.current .eyebrow')).toContainText('Older observation');
    await expect(page.locator('#alertBadge')).toHaveText('Alerts unavailable');
    await expect(page.locator('.day')).toHaveCount(4);
    await expect(page.locator('.hour')).toHaveCount(8);
    await expect(page.locator('.hour').first()).toContainText('20% precip.');
    const centers = await page.locator('#chart circle, #hours .hour').evaluateAll((elements) =>
        elements.map((element) => {
            const box = element.getBoundingClientRect();
            return box.left + box.width / 2;
        }),
    );
    expect(centers).toHaveLength(16);
    for (let i = 0; i < 8; i++) expect(Math.abs(centers[i] - centers[i + 8])).toBeLessThan(1);
    await capture(page, info, 'weather');
    expect(errors).toEqual([]);
});

test('each featured city shows its own header art and other cities show none', async ({ page }) => {
    let cityId;
    await page.route('**/v1/weather?**', (route) =>
        reply(route, report({ location: { ...report().location, cityId } })),
    );
    const art = page.locator('#city-art');
    for (const [id, file] of [
        [4250542, 'old-state-capitol.webp'],
        [4335045, 'crescent-city-connection.webp'],
        [4508722, 'roebling-bridge.webp'],
        [4560349, 'ben-franklin-bridge.webp'],
        [4574324, 'ravenel-bridge.webp'],
        [4671654, 'congress-avenue-bridge.webp'],
        [4887398, 'dusable-bridge.webp'],
        [4930956, 'zakim-bridge.webp'],
        [4990729, 'ambassador-bridge.webp'],
        [5037649, 'stone-arch-bridge.webp'],
        [5128581, 'brooklyn-bridge.webp'],
        [5206379, 'roberto-clemente-bridge.webp'],
        [5391959, 'golden-gate-bridge.svg'],
        [5746545, 'st-johns-bridge.webp'],
        [5809844, 'fremont-bridge.webp'],
    ]) {
        cityId = id;
        await load(page);
        await expect(art).toHaveAttribute('src', `/assets/${file}`);
        await expect(art).toBeVisible();
        const width = await art.evaluate(async (image) => {
            await image.decode();
            return image.naturalWidth;
        });
        expect(width, file).toBeGreaterThan(0);
    }
    cityId = 4275586;
    await load(page);
    await expect(art).toBeHidden();
});

test('a missing hour between samples breaks the trend line and shows its warning', async ({
    page,
}) => {
    const warning =
        'Some hourly forecast periods were unusable and are left out. Check each start time; hours may be missing.';
    // Every third hour is sampled, so hour 4 lies between the samples at hours 3 and 6.
    const hourly = Array.from({ length: 24 }, (_, index) => period(index)).filter(
        (_, index) => index !== 4,
    );
    await page.route('**/v1/weather?**', (route) =>
        reply(route, report({ hourly, warnings: [warning] })),
    );
    await load(page);
    await expect(page.locator('#warnings')).toHaveText(warning);
    await expect(page.locator('.hour')).toHaveCount(8);
    await expect(page.locator('#chart circle')).toHaveCount(8);
    const lines = await page
        .locator('#chart polyline')
        .evaluateAll((nodes) =>
            nodes.map((node) => Array.from(node.points, (point) => Math.round(point.x))),
        );
    expect(lines).toEqual([
        [50, 150],
        [250, 350, 450, 550, 650, 750],
    ]);
});

test('HTTP Age expires alerts, retains weather on outage, then recovers', async ({ page }) => {
    let calls = 0;
    await page.route('**/v1/weather?**', async (route) => {
        calls++;
        if (calls === 2)
            return route.fulfill({ status: 503, json: { errors: [{ detail: 'Fixture outage' }] } });
        return reply(
            route,
            report({ assembledAt: calls === 1 ? now : '2026-10-02T03:02:10Z' }),
            calls === 1 ? { Age: '119' } : {},
        );
    });
    await load(page);
    await expect(page.locator('#alertBadge')).toHaveText('No active alerts');
    await page.clock.runFor(1000);
    await expect(page.locator('#alertBadge')).toHaveText('Alerts need refresh');
    await page.clock.runFor(9000);
    await expect(page.locator('#status')).toContainText('Displayed weather may be out of date');
    await expect(page.locator('#weather')).toBeVisible();
    await page.clock.runFor(120000);
    await expect(page.locator('#alertBadge')).toHaveText('No active alerts');
    expect(calls).toBe(3);
});

test('refresh keeps the open alert and keyboard focus but shows the new text', async ({ page }) => {
    const alert = (id, instruction) => ({
        id,
        event: 'Flood Warning',
        headline: `Flood Warning ${id}`,
        description: 'Fixture description',
        instruction,
        effectiveAt: now,
    });
    let calls = 0;
    await page.route('**/v1/weather?**', (route) => {
        calls++;
        return reply(
            route,
            report({
                assembledAt: new Date(Date.parse(now) + (calls - 1) * 120000).toISOString(),
                alerts:
                    calls === 1
                        ? [alert('one', 'Old instruction'), alert('two', 'Other instruction')]
                        : [
                              alert('two', 'Other instruction'),
                              alert('one', `New instruction ${calls}`),
                          ],
            }),
        );
    });
    await load(page);
    // `has` matches relative to each details element, so its locator cannot name #alerts.
    const details = page.locator('#alerts details', {
        has: page.locator('summary', { hasText: 'Flood Warning one' }),
    });
    const summary = details.locator('summary');
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(details).toHaveAttribute('open', '');

    await page.clock.runFor(120000);
    await expect(details).toContainText('New instruction 2');
    await expect(page.locator('#alerts')).not.toContainText('Old instruction');
    await expect(details).toHaveAttribute('open', '');
    await expect(page.locator('#alerts details[open]')).toHaveCount(1);
    await expect(summary).toBeFocused();
    // The restored summary is still operable from the keyboard.
    await page.keyboard.press('Enter');
    await expect(page.locator('#alerts details[open]')).toHaveCount(0);

    await page.locator('#city').focus();
    await page.clock.runFor(120000);
    await expect(details).toContainText('New instruction 3');
    await expect(page.locator('#alerts details[open]')).toHaveCount(0);
    await expect(page.locator('#city')).toBeFocused();
});

test('keyboard city choices resolve ambiguity and metric selection', async ({ page }) => {
    await page.route('**/v1/cities?**', (route) => reply(route, [city]));
    await page.route('**/v1/weather?**', (route) => {
        const query = new URL(route.request().url()).searchParams;
        expect(query.get('cityId')).toBe(String(city.id));
        return reply(route, report({ units: query.get('units') }));
    });
    await page.goto('/');
    await page.locator('#city').fill('Seattle');
    await page.clock.runFor(250);
    await expect(page.locator('#suggestions')).toBeVisible();
    await page.locator('#city').press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('#city')).toBeFocused();
    await expect(page.locator('#weather')).toBeVisible();
    await page.locator('#units').selectOption('metric');
    await expect(page.locator('#proseUnits')).toBeVisible();
});

test('Escape dismisses pending suggestions and the next edit exposes distinct same-state IDs', async ({
    page,
}) => {
    let count = 0;
    await page.route('**/v1/cities?**', (route) => {
        count++;
        return reply(route, [city, { ...city, id: 98 }]);
    });
    await page.goto('/');
    const input = page.locator('#city');
    await input.fill('Seat');
    await input.press('Escape');
    await page.clock.runFor(250);
    await input.fill('Seattle');
    await page.clock.runFor(250);
    await expect(page.getByRole('group', { name: 'Matching cities' })).toBeVisible();
    await expect(page.locator('#suggestions button').first()).toContainText('5809844');
    expect(count).toBe(1);
    await input.press('ArrowDown');
    await page.keyboard.press('Escape');
    await expect(input).toBeFocused();
    await expect(page.locator('#suggestions')).toBeHidden();
});

test('the displayed report keeps its own request when the quickstart draft changes', async ({
    page,
}) => {
    const queries = [];
    await page.route('**/v1/weather?**', (route) => {
        const args = Object.fromEntries(new URL(route.request().url()).searchParams);
        queries.push(args);
        return reply(route, report({ units: args.units }));
    });
    await page.route('**/v1/cities?**', (route) => reply(route, [city]));
    await page.goto('/');
    await page.locator('#units').selectOption('metric');
    await page.locator('#examples button').first().click();
    await expect(page.locator('#weather')).toBeVisible();
    const badge = await page.locator('#alertBadge').boundingBox();
    expect(badge.y + badge.height).toBeLessThan(page.viewportSize().height);
    await page.locator('#city').fill('Austin');
    await page.clock.runFor(250);
    await expect(page.locator('#suggestions')).toBeVisible();
    await page.getByRole('button', { name: /Active alerts/ }).click();
    await expect(page.locator('#suggestions')).toBeHidden();
    await expect(page.locator('#example')).toContainText('city=Austin');
    await page.getByRole('link', { name: 'See request' }).click();
    await expect(page.locator('#tool-name')).toHaveText('/v1/weather');
    await expect(page.locator('#argument-city')).toHaveValue('Seattle, WA');
    await expect(page.locator('#argument-units')).toHaveValue('metric');
    expect(queries).toEqual([{ city: 'Seattle, WA', units: 'metric' }]);
});

test('ambiguous example choices stay reachable without covering the focused control', async ({
    page,
}) => {
    await page.route('**/v1/weather?**', (route) =>
        route.fulfill({ status: 409, json: ambiguous }),
    );
    await page.goto('/');
    await page.locator('#examples [value=Springfield]').press('Enter');
    await expect(page.locator('#suggestions')).toBeVisible();
    await expect(page.locator('#status')).toBeVisible();
    const choices = await page.locator('#suggestions').boundingBox();
    const example = await page.locator('#examples').boundingBox();
    expect(choices.y + choices.height).toBeLessThanOrEqual(example.y);
    await page.locator('#operations button').first().focus();
    await expect(page.locator('#suggestions')).toBeHidden();
});

test('overlapping canceled requests preserve the newest result', async ({ page }) => {
    let handled;
    const oldHandled = new Promise((resolve) => {
        handled = resolve;
    });
    let release;
    const held = new Promise((resolve) => {
        release = resolve;
    });
    let firstSeen;
    const first = new Promise((resolve) => {
        firstSeen = resolve;
    });
    let calls = 0;
    await page.route('**/v1/weather?**', async (route) => {
        calls++;
        if (calls === 1) {
            firstSeen();
            await held;
            await reply(route, report({ summary: 'Old result' })).catch(() => {});
            handled();
        } else await reply(route, report({ summary: 'Newest result' }));
    });
    await page.goto('/');
    await page.locator('#search').evaluate((form) => form.requestSubmit());
    await first;
    await page.locator('#city').fill('Seattle, WA');
    await page.locator('#search').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#summary')).toHaveText('Newest result');
    release();
    await oldHandled;
    await expect(page.locator('#go')).toBeEnabled();
    await expect(page.locator('#summary')).toHaveText('Newest result');
});

test('request timeout releases controls and malformed JSON has a safe error', async ({ page }) => {
    let seen;
    const requested = new Promise((resolve) => {
        seen = resolve;
    });
    await page.route('**/v1/weather?**', () => {
        seen();
    });
    await page.goto('/');
    await page.locator('#search').evaluate((form) => form.requestSubmit());
    await requested;
    await page.clock.runFor(55000);
    await expect(page.locator('#status')).toContainText('timed out');
    await expect(page.locator('#go')).toBeEnabled();
    await page.unroute('**/v1/weather?**');
    await page.route('**/v1/weather?**', (route) =>
        route.fulfill({ contentType: 'application/json', body: '{private parser text' }),
    );
    await page.locator('#search').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#status')).toHaveText(
        'Weather is temporarily unavailable. Try again.',
    );
});

const tool = {
    name: 'search_cities',
    description: 'Find a fixture city',
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
};
async function mcp(page, { outage = false, toolError = false } = {}, navigate = true) {
    await page.route('**/mcp', async (route) => {
        const request = route.request().postDataJSON();
        if (outage) return route.fulfill({ status: 503 });
        if (request.method === 'notifications/initialized')
            return route.fulfill({ status: 202, body: '' });
        const result =
            request.method === 'initialize'
                ? {
                      protocolVersion: '2025-11-25',
                      capabilities: {},
                      serverInfo: { name: 'fixture', version: '1' },
                  }
                : request.method === 'tools/list'
                  ? { tools: [tool] }
                  : { structuredContent: { cities: [city] }, isError: toolError };
        await route.fulfill({ json: { jsonrpc: '2.0', id: request.id, result } });
    });
    if (navigate) await page.goto('/developer#mcp');
}

test('MCP discovery, structured call, keyboard tabs, and responsive screenshot', async ({
    page,
}, info) => {
    await mcp(page);
    await expect(page.locator('#connection')).toContainText('1 tool discovered');
    await page.locator('#argument-query').fill('Seattle');
    await page.locator('#run-tool').click();
    await expect(page.locator('#call-status')).toHaveText('Tool completed.');
    await expect(page.locator('#result')).toContainText('Seattle');
    await capture(page, info, 'mcp');
    await page.locator('#mcp-tab').press('Home');
    await expect(page.locator('#rest-panel')).toBeVisible();
    await page.locator('#rest-tab').press('End');
    await expect(page.locator('#mcp-panel')).toBeVisible();
});

test('MCP discovery outage can be retried by switching tabs', async ({ page }) => {
    await mcp(page, { outage: true });
    await expect(page.locator('#connection')).toContainText('HTTP 503');
    await page.unroute('**/mcp');
    await mcp(page, {}, false);
    await page.locator('#rest-tab').click();
    await page.locator('#mcp-tab').click();
    await expect(page.locator('#connection')).toContainText('1 tool discovered');
    await expect(page.locator('#connection')).not.toHaveClass(/error/);
});

test('MCP rejects non-object JSON locally and distinguishes tool errors', async ({ page }) => {
    await mcp(page, { toolError: true });
    await expect(page.locator('#run-tool')).toBeVisible();
    await page.getByText('Use JSON arguments instead', { exact: true }).click();
    await page.locator('#use-json').check();
    await page.locator('#arguments').fill('[]');
    await page.locator('#run-tool').click();
    await expect(page.locator('#call-status')).toHaveText('Arguments must be a JSON object.');
    await page.locator('#arguments').fill('{"query":"Seattle"}');
    await page.locator('#run-tool').click();
    await expect(page.locator('#call-status')).toContainText('Tool returned an error');
    await expect(page.locator('#run-tool')).toBeEnabled();
});

const weatherTool = {
    name: 'get_weather',
    description: 'Weather by one location',
    annotations: { readOnlyHint: true },
    inputSchema: {
        type: 'object',
        properties: {
            city: { type: ['string', 'null'] },
            cityId: { type: ['integer', 'null'], minimum: 1 },
            lat: { type: ['number', 'null'], minimum: -90, maximum: 90 },
            lon: { type: ['number', 'null'], minimum: -180, maximum: 180 },
            units: { $ref: '#/$defs/Units', default: 'us' },
        },
        $defs: { Units: { type: 'string', enum: ['us', 'metric'] } },
    },
};

test('MCP form sends exactly one location and requires both coordinates', async ({ page }) => {
    const calls = [];
    await page.route('**/mcp', async (route) => {
        const request = route.request().postDataJSON();
        if (request.method === 'notifications/initialized')
            return route.fulfill({ status: 202, body: '' });
        if (request.method === 'tools/call') calls.push(request.params.arguments);
        const result =
            request.method === 'tools/list'
                ? { tools: [weatherTool] }
                : request.method === 'initialize'
                  ? {
                        protocolVersion: '2025-11-25',
                        capabilities: {},
                        serverInfo: { name: 'fixture', version: '1' },
                    }
                  : { structuredContent: { data: report() } };
        await route.fulfill({ json: { jsonrpc: '2.0', id: request.id, result } });
    });
    await page.goto('/developer#mcp');
    await expect(page.locator('#argument-city')).toHaveValue('Seattle, WA');
    await page.locator('#run-tool').click();
    await expect(page.locator('#call-status')).toHaveText('Tool completed.');
    expect(calls).toEqual([{ city: 'Seattle, WA', units: 'us' }]);

    await page.getByLabel('Location type', { exact: true }).selectOption('cityId');
    await page.locator('#argument-cityId').fill('5809844');
    await page.locator('#argument-units').selectOption('metric');
    await page.locator('#run-tool').click();
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1]).toEqual({ cityId: 5809844, units: 'metric' });

    await page.getByLabel('Location type', { exact: true }).selectOption('coordinates');
    await page.locator('#argument-lat').fill('47.6062');
    await page.locator('#run-tool').click();
    expect(calls).toHaveLength(2);
    expect(
        await page.locator('#argument-lon').evaluate((input) => input.validity.valueMissing),
    ).toBe(true);
    await page.locator('#argument-lon').fill('-122.3321');
    await page.locator('#run-tool').click();
    await expect.poll(() => calls.length).toBe(3);
    expect(calls[2]).toEqual({ lat: 47.6062, lon: -122.3321, units: 'metric' });

    await page.getByText('Use JSON arguments instead', { exact: true }).click();
    await page.locator('#use-json').check();
    await page.locator('#arguments').fill('{"cityId":5809844}');
    await page.locator('#run-tool').click();
    await expect.poll(() => calls.length).toBe(4);
    expect(calls[3]).toEqual({ cityId: 5809844 });
});

test('developer tabs follow fragment navigation', async ({ page }) => {
    await mcp(page);
    await expect(page.locator('#mcp-panel')).toBeVisible();
    await page.evaluate(() => {
        location.hash = '#rest';
    });
    await expect(page.locator('#rest-panel')).toBeVisible();
    await expect(page.locator('#rest-tab')).toHaveAttribute('aria-selected', 'true');
    await page.evaluate(() => {
        location.hash = '#mcp';
    });
    await expect(page.locator('#mcp-panel')).toBeVisible();
});

test('MCP invalid JSON does not display a previous request as the failed request', async ({
    page,
}) => {
    await mcp(page);
    await page.locator('#run-tool').click();
    await expect(page.locator('#call-status')).toHaveText('Tool completed.');
    await expect(page.locator('#request-details')).toBeVisible();
    await page.getByText('Use JSON arguments instead', { exact: true }).click();
    await page.locator('#use-json').check();
    await page.locator('#arguments').fill('[]');
    await page.locator('#run-tool').click();
    await expect(page.locator('#call-status')).toHaveText('Arguments must be a JSON object.');
    await expect(page.locator('#request-details')).toBeHidden();
});

test('ambiguous names return choices and original alert text is rendered safely', async ({
    page,
}) => {
    let calls = 0;
    await page.route('**/v1/weather?**', async (route) => {
        if (++calls === 1)
            return route.fulfill({
                status: 409,
                json: { errors: [{ detail: 'Choose a matching city', choices: [city] }] },
            });
        expect(new URL(route.request().url()).searchParams.get('cityId')).toBe(String(city.id));
        await reply(
            route,
            report({
                alerts: [
                    {
                        headline: 'Fixture alert',
                        event: 'Fixture warning',
                        description: '<script>window.fixtureInjected = true</script>',
                        instruction: 'Follow official instructions.',
                    },
                ],
            }),
        );
    });
    await page.goto('/');
    await page.locator('#search').evaluate((form) => form.requestSubmit());
    await expect(page.locator('#suggestions')).toBeVisible();
    await page.locator('#suggestions button').click();
    await expect(page.locator('#alertBadge')).toHaveText('1 active alert');
    await page.getByText('Fixture alert', { exact: true }).click();
    await expect(page.locator('#alerts')).toContainText('Follow official instructions.');
    await expect(page.locator('#alerts script')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixtureInjected)).toBeUndefined();
});

test('weather quickstart carries the chosen ID and units into a real MCP form', async ({
    page,
}, info) => {
    const calls = await interceptTools(page);
    await page.route('**/v1/cities?**', (route) => reply(route, [city]));
    await page.route('**/v1/weather?**', (route) => reply(route, report()));
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Marked Systems' })).toBeVisible();
    expect(
        await page.locator('.brand img').evaluate((img) => img.complete && img.naturalWidth > 0),
    ).toBe(true);
    await capture(page, info, 'start');
    await page.getByRole('tab', { name: 'MCP' }).click();
    const initial = JSON.parse(await page.locator('#example').textContent());
    expect(initial.params).toEqual({
        name: 'get_weather',
        arguments: { city: 'San Francisco, CA', units: 'us' },
    });
    await capture(page, info, 'quickstart');
    await page.getByRole('tab', { name: 'cURL' }).click();
    await page.locator('#city').fill('Sea');
    await page.clock.runFor(250);
    await page.locator('#suggestions button').click();
    await page.locator('#units').selectOption('metric');
    await expect(page.locator('#example')).toContainText('cityId=5809844');
    await expect(page.locator('#example')).toContainText('units=metric');
    await page.getByRole('tab', { name: 'MCP' }).click();
    const request = JSON.parse(await page.locator('#example').textContent());
    expect(request.method).toEqual('tools/call');
    expect(request.params).toEqual({
        name: 'get_weather',
        arguments: { cityId: 5809844, units: 'metric' },
    });
    await page.locator('#open-explorer').click();
    await expect(page.locator('#tool-name')).toHaveText('get_weather');
    await expect(page.locator('#location-mode')).toHaveValue('cityId');
    await expect(page.locator('#argument-units')).toHaveValue('metric');
    expect(calls).toEqual([]);
    await page.locator('#run-tool').click();
    await expect(page.locator('#result')).toBeVisible();
    expect(calls).toEqual([request.params]);
});

async function interceptTools(page, respond = () => ({ structuredContent: { data: report() } })) {
    const calls = [];
    await page.route('**/mcp', async (route) => {
        const request = route.request().postDataJSON();
        if (request.method === 'notifications/initialized')
            return route.fulfill({ status: 202, body: '' });
        let result = {
            protocolVersion: '2025-11-25',
            capabilities: {},
            serverInfo: {
                name: 'weather-bridge',
                version: '1',
                title: 'Weather Bridge · Marked Systems',
            },
            instructions: 'Offer choices. Keep <data> as text.',
        };
        if (request.method === 'tools/list')
            result = { tools: [tool, { ...weatherTool, title: 'Weather report' }] };
        if (request.method === 'tools/call') {
            calls.push(request.params);
            result = respond(request.params);
        }
        await route.fulfill({ json: { jsonrpc: '2.0', id: request.id, result } });
    });
    return calls;
}

const ambiguous = {
    errors: [
        {
            status: '409',
            code: 'AMBIGUOUS_CITY',
            detail: 'Choose a city.',
            choices: [
                { ...city, name: 'Springfield', state: 'IL', id: 4250542 },
                { ...city, name: 'Springfield', state: 'MA', id: 4951788 },
            ],
        },
    ],
};

test('REST choices prepare a new request without guessing or losing units across transports', async ({
    page,
}, info) => {
    const calls = await interceptTools(page);
    const queries = [];
    await page.route('**/v1/weather?**', async (route) => {
        const query = new URL(route.request().url()).searchParams;
        queries.push(Object.fromEntries(query));
        if (query.has('city')) return route.fulfill({ status: 409, json: ambiguous });
        return reply(route, report({ current: null, alertsStatus: 'unavailable' }), {
            'Cache-Control': 'no-store',
        });
    });
    await page.goto('/developer#rest');
    await page.locator('#argument-city').fill('Springfield');
    await page.locator('#argument-units').selectOption('metric');
    await page.locator('#run-tool').click();
    await expect(page.locator('#call-status')).toContainText('409');
    await expect(page.locator('#result')).toContainText('AMBIGUOUS_CITY');
    await capture(page, info, 'rest-choices');
    await page.getByRole('button', { name: /Springfield, MA/ }).click();
    await expect(page.locator('#argument-cityId')).toHaveValue('4951788');
    await expect(page.locator('#argument-city')).toBeHidden();
    await expect(page.locator('#result')).toBeHidden();
    await expect(page.locator('#run-tool')).toBeFocused();
    expect(queries).toEqual([{ city: 'Springfield', units: 'metric' }]);
    await page.locator('#run-tool').click();
    await expect(page.locator('#insight')).toContainText('Alerts unavailable');
    await expect(page.locator('#insight')).toContainText('Observation unavailable');
    await expect(page.locator('#insight')).not.toContainText('No active alerts');
    await expect(page.locator('#response-meta')).toContainText('no-store');
    expect(queries[1]).toEqual({ cityId: '4951788', units: 'metric' });
    await page.locator('#mcp-tab').click();
    await expect(page.locator('#tool-name')).toHaveText('get_weather');
    await page.locator('#run-tool').click();
    await expect(page.locator('#call-status')).toHaveText('Tool completed.');
    expect(calls).toEqual([
        { name: 'get_weather', arguments: { cityId: 4951788, units: 'metric' } },
    ]);
});

test('MCP search and tool errors both offer explicit city choices with typed IDs', async ({
    page,
}) => {
    const calls = await interceptTools(page, ({ name }) =>
        name === 'search_cities'
            ? { structuredContent: { data: [city] } }
            : { isError: true, structuredContent: ambiguous },
    );
    await page.goto('/developer#mcp');
    await page.locator('#argument-query').fill('Seat');
    await page.locator('#run-tool').click();
    await page.getByRole('button', { name: /Seattle, WA/ }).click();
    await expect(page.locator('#tool-name')).toHaveText('get_weather');
    await expect(page.locator('#argument-cityId')).toHaveValue('5809844');
    await page.locator('#location-mode').selectOption('city');
    await page.locator('#argument-city').fill('Springfield');
    await page.locator('#run-tool').click();
    await expect(page.locator('#call-status')).toContainText('Tool returned an error');
    await page.getByRole('button', { name: /Springfield, IL/ }).click();
    await expect(page.locator('#argument-cityId')).toHaveValue('4250542');
    expect(calls).toHaveLength(2);
});

test('the REST explorer covers city search, hourly gaps, and checked alerts', async ({ page }) => {
    const queries = [];
    await page.route('**/v1/**', (route) => {
        const url = new URL(route.request().url());
        queries.push([url.pathname, Object.fromEntries(url.searchParams)]);
        if (url.pathname === '/v1/cities') return reply(route, [city]);
        if (url.pathname === '/v1/forecast/hourly')
            return reply(route, {
                hourly: [period(0)],
                alertsStatus: 'not-checked',
                warnings: ['Some hours are missing.'],
            });
        return reply(route, { alerts: [], alertsStatus: 'checked', warnings: [] });
    });
    await page.goto('/developer');
    await page.locator('[data-tool="search_cities"]').click();
    await page.locator('#argument-query').fill('Seat');
    await page.locator('#run-tool').click();
    await page.getByRole('button', { name: /Seattle, WA/ }).click();
    await page.locator('[data-tool="get_hourly_forecast"]').click();
    await page.locator('#run-tool').click();
    await expect(page.locator('#insight')).toContainText('Alerts not checked');
    await expect(page.locator('#insight')).toContainText('Some hours are missing.');
    await page.locator('[data-tool="get_active_alerts"]').click();
    await page.locator('#run-tool').click();
    await expect(page.locator('#insight')).toContainText('No active alerts');
    expect(queries).toEqual([
        ['/v1/cities', { q: 'Seat' }],
        ['/v1/forecast/hourly', { cityId: '5809844', units: 'us' }],
        ['/v1/alerts', { cityId: '5809844', units: 'us' }],
    ]);
});

test('explorer exposes initialization and keeps MCP active through keyboard shortcuts', async ({
    page,
}) => {
    const calls = await interceptTools(page);
    await page.goto('/developer#mcp?tool=get_weather');
    await expect(page.locator('#tool-name')).toHaveText('get_weather');
    await page.locator('.skip').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#mcp-tab')).toHaveAttribute('aria-selected', 'true');
    const details = page.locator('#initialization');
    expect(await details.count()).toBe(1);
    await details.locator('summary').click();
    const info = JSON.parse(await details.locator('pre').textContent());
    expect(info.serverInfo.title).toBe('Weather Bridge · Marked Systems');
    expect(info.instructions).toContain('<data>');
    await expect(details.locator('data')).toHaveCount(0);
    const request = JSON.parse(await page.locator('#request').textContent());
    await expect(page.locator('#request-title')).toContainText(request.method);
    expect(calls).toEqual([]);
    await page.locator('#run-tool').click();
    await page.getByRole('button', { name: 'View response' }).click();
    await expect(page.locator('#result-title')).toBeFocused();
    expect(calls).toHaveLength(1);
});

test('MCP never summarizes a failed tool call as a successful alert check', async ({ page }) => {
    await interceptTools(page, () => ({
        isError: true,
        structuredContent: { data: report() },
    }));
    await page.goto('/developer#mcp?tool=get_weather');
    await page.locator('#run-tool').click();
    await expect(page.locator('#call-status')).toContainText('Tool returned an error');
    await expect(page.locator('#insight')).not.toContainText('No active alerts');
    await page.locator('#rpc').check();
    await expect(page.locator('#result')).toContainText('"isError": true');
});

test('switching interface cancels a slow response and keeps the selected operation in place', async ({
    page,
}) => {
    await interceptTools(page);
    let release;
    const waiting = new Promise((resolve) => {
        release = resolve;
    });
    await page.route('**/v1/weather?**', async (route) => {
        await waiting;
        await reply(route, report({ summary: 'Superseded' })).catch(() => {});
    });
    await page.goto('/developer#rest');
    const order = () =>
        page
            .locator('#tool-list button')
            .evaluateAll((nodes) =>
                nodes
                    .map((node) => node.dataset.tool)
                    .filter((name) => ['get_weather', 'search_cities'].includes(name)),
            );
    await expect(page.locator('#tool-name')).toHaveText('/v1/weather');
    const positions = await order();
    const sent = page.waitForRequest('**/v1/weather?**');
    await page.locator('#run-tool').click();
    await sent;
    await page.locator('#mcp-tab').click();
    release();
    await expect(page.locator('#tool-name')).toHaveText('get_weather');
    await expect(page.locator('#result')).toBeHidden();
    await page.locator('#run-tool').click();
    await expect(page.locator('#result')).toContainText('Fixture forecast');
    expect(await order()).toEqual(positions);
});

test('copy falls back to selecting the exact example when the clipboard is unavailable', async ({
    page,
}) => {
    await page.goto('/');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await page.locator('#city').fill("O'Fallon, MO");
    await page.locator('#example-copy').click();
    await expect(page.locator('#copy-status')).toContainText('manually');
    expect(await page.evaluate(() => window.getSelection().toString())).toEqual(
        await page.locator('#example').textContent(),
    );
});
