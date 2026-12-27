import { test, expect } from '@playwright/test';

const now = '2026-12-28T01:00:00Z';
const iso = (offset) => new Date(Date.parse(now) + 3600000 * offset).toISOString();
const location = { name: 'Seattle, WA', cityId: 5809844, timeZone: 'America/Los_Angeles' };
const example = 'Will it rain in Seattle, WA in the next 6 hours? Any alerts?';
const tools = ['get_weather', 'get_hourly_forecast', 'get_active_alerts'].map((name) => ({
    name,
    annotations: { readOnlyHint: true },
}));

function success(request, overrides = {}) {
    const { name, arguments: args } = request.params;
    const unit = args.units === 'metric' ? '°C' : '°F';
    const value = unit === '°C' ? 9 : 48;
    const base = {
        location,
        assembledAt: now,
        units: args.units,
        alertsStatus: 'checked',
        alerts: [],
        warnings: [],
        ...overrides,
    };
    const hourly = [10, 35, 70, 60, 30, 15].map((p, i) => ({
        startsAt: iso(i),
        endsAt: iso(i + 1),
        name: null,
        detail: null,
        isDaytime: i === 0,
        temperature: { value: value - i, unit },
        condition: i === 2 || i === 3 ? 'Light Rain' : 'Cloudy',
        wind: '7 mph W',
        precipitationProbabilityPercent: p,
    }));
    const data =
        name === 'get_active_alerts'
            ? base
            : name === 'get_hourly_forecast'
              ? { ...base, alertsStatus: 'not-checked', hourly }
              : {
                    current: {
                        temperature: { value, unit },
                        condition: 'Cloudy',
                        observedAt: now,
                        windSpeed: null,
                        humidityPercent: 85.913626837241,
                        station: 'KSEA',
                        stale: false,
                    },
                    hourly,
                    forecast: [],
                    ...base,
                };
    return { structuredContent: { data }, isError: false };
}

test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date(now) });
    await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === 'http://127.0.0.1:4179'
            ? route.continue()
            : route.abort(),
    );
});

async function intercept(
    page,
    respond = (message) => Promise.resolve(success(message)),
    advertised = tools,
) {
    const calls = [],
        methods = [];
    await page.route('**/mcp', async (route) => {
        const message = route.request().postDataJSON();
        methods.push(message.method);
        if (message.method === 'notifications/initialized')
            return route.fulfill({ status: 202, body: '' });
        let result;
        if (message.method === 'initialize')
            result = {
                protocolVersion: '2025-11-25',
                serverInfo: { name: 'weather-bridge', version: '1' },
                capabilities: {},
            };
        else if (message.method === 'tools/list') result = { tools: advertised };
        else {
            expect(message.method).toBe('tools/call');
            calls.push(message);
            result = await respond(message);
        }
        await route.fulfill({ json: { jsonrpc: '2.0', id: message.id, result } });
    });
    return { calls, methods };
}

async function submit(page, text) {
    await page.getByRole('textbox', { name: 'Weather question' }).fill(text);
    await page.locator('#question').press('Enter');
}

async function capture(page, info, name) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
        true,
    );
    const path = info.outputPath(name + '.png');
    await page.screenshot({ path, fullPage: true, animations: 'disabled' });
    await info.attach(name, { path, contentType: 'image/png' });
}

test('the coast keeps its sky, cloud and bird colors', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/ask');
    const colors = await page.locator('.coast').evaluate((coast) => {
        const style = (selector) => getComputedStyle(coast.querySelector(selector));
        return [
            style('#horizon stop:first-child').stopColor,
            style('#horizon stop:last-child').stopColor,
            style('path[fill="var(--cloud)"]').fill,
            style('g[stroke="var(--bird)"]').stroke,
        ];
    });
    expect(colors).toEqual([
        'rgb(195, 225, 222)',
        'rgb(255, 241, 210)',
        'rgb(255, 250, 232)',
        'rgb(52, 91, 83)',
    ]);
});

test('ask once, see the human answer, the exact MCP calls and the matching REST requests', async ({
    page,
}, info) => {
    const { calls, methods } = await intercept(page);
    const gets = [];
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/v1/**', async (route) => {
        const url = new URL(route.request().url());
        gets.push(url.pathname + url.search);
        await route.fulfill({ json: success(calls[gets.length - 1]).structuredContent });
    });
    await page.goto('/');
    await page.getByRole('link', { name: 'Ask a weather question' }).click();
    await expect(page.locator('#question')).toHaveValue(example);
    await expect(page.locator('#ask-status')).toContainText('Preview');
    expect(methods).toEqual([]);
    await page.locator('#ask-button').click();
    await expect(page.locator('#answer')).toContainText('No active alerts.');
    await expect(page.locator('#answer')).toContainText('Light rain is forecast around 7 PM.');
    await expect(page.locator('#answer')).toContainText('70%');
    await expect(page.locator('#ask-status')).toHaveAttribute('data-state', 'done');
    expect(methods).toEqual([
        'initialize',
        'notifications/initialized',
        'tools/list',
        'tools/call',
        'tools/call',
    ]);
    expect(gets).toEqual([]);
    const pairs = page.locator('.call-pair');
    await expect(pairs).toHaveCount(2);
    for (const [index, name] of ['get_hourly_forecast', 'get_active_alerts'].entries()) {
        expect(calls[index].params).toEqual({
            name,
            arguments: { city: 'Seattle, WA', units: 'us' },
        });
        const pair = pairs.nth(index);
        expect(JSON.parse(await pair.locator('.rpc').textContent())).toEqual(calls[index]);
        expect(JSON.parse(await pair.locator('.rpc-result pre').textContent()).result).toEqual(
            success(calls[index]),
        );
        expect(await pair.locator('.get').textContent()).toBe(
            'GET ' + ['/v1/forecast/hourly', '/v1/alerts'][index] + '?city=Seattle%2C+WA&units=us',
        );
        await expect(pair.locator('.curl')).toContainText("--data-urlencode 'city=Seattle, WA'");
        await expect(pair.locator('.mcp-card .edit')).toHaveAttribute(
            'href',
            '/developer#mcp?tool=' + name + '&city=Seattle%2C+WA&units=us',
        );
        await expect(pair.locator('.rest-card .edit')).toHaveAttribute(
            'href',
            '/developer#rest?tool=' + name + '&city=Seattle%2C+WA&units=us',
        );
    }
    const answer = await page.locator('#answer').boundingBox();
    const mcp = await pairs.first().locator('.mcp-card').boundingBox();
    const rest = await pairs.first().locator('.rest-card').boundingBox();
    if (page.viewportSize().width > 1100) {
        expect(Math.abs(answer.y - mcp.y)).toBeLessThan(2);
        expect(Math.abs(mcp.y - rest.y)).toBeLessThan(2);
        expect(answer.x + answer.width).toBeLessThan(mcp.x);
        expect(mcp.x + mcp.width).toBeLessThan(rest.x);
    } else {
        expect(answer.y + answer.height).toBeLessThan(mcp.y);
        expect(mcp.y + mcp.height).toBeLessThan(rest.y);
    }
    await capture(page, info, 'ask');
    for (const [index, path] of ['/v1/forecast/hourly', '/v1/alerts'].entries()) {
        const pair = pairs.nth(index);
        await pair.locator('.run-rest').click();
        await expect(pair.locator('.http-state')).toContainText('HTTP 200');
        expect(gets[index]).toBe(path + '?city=Seattle%2C+WA&units=us');
        expect(JSON.parse(await pair.locator('.http-result pre').textContent())).toEqual(
            success(calls[index]).structuredContent,
        );
    }
    expect(errors).toEqual([]);
});

test('ambiguity keeps the original call and retries the chosen ID with the spoken units', async ({
    page,
}, info) => {
    const candidates = [
        { id: 4250542, name: 'Springfield', state: 'IL' },
        { id: 4951788, name: 'Springfield', state: 'MA' },
    ];
    const { calls } = await intercept(page, async (request) => {
        if (request.params.arguments.city)
            return {
                isError: true,
                structuredContent: {
                    errors: [
                        {
                            code: 'AMBIGUOUS_CITY',
                            detail: 'Choose a city',
                            choices: candidates,
                        },
                    ],
                },
            };
        return success(request, {
            location: { ...location, name: 'Springfield, MA', cityId: 4951788 },
        });
    });
    await page.goto('/ask');
    await submit(page, 'What is the temperature in Springfield in Celsius?');
    await expect(page.locator('.user-choice button')).toHaveCount(2);
    await expect(page.locator('.user-choice button').first()).toBeFocused();
    await expect(page.locator('#ask-units')).toHaveValue('metric');
    await expect(page.locator('.tool-state')).toHaveText('AMBIGUOUS_CITY');
    expect(calls).toHaveLength(1);
    await page.getByRole('button', { name: /Springfield, MA/ }).press('Enter');
    await expect(page.locator('#answer')).toContainText('9°C');
    await expect(page.locator('.call-pair')).toHaveCount(2);
    expect(calls.map((c) => c.params.arguments)).toEqual([
        { city: 'Springfield', units: 'metric' },
        { cityId: 4951788, units: 'metric' },
    ]);
    expect(await page.locator('.get').last().textContent()).toBe(
        'GET /v1/weather?cityId=4951788&units=metric',
    );
    await capture(page, info, 'retry-by-id');
    await page.locator('.rest-card .edit').last().click();
    await expect(page.locator('#argument-cityId')).toHaveValue('4951788');
    await expect(page.locator('#argument-units')).toHaveValue('metric');
});

test('failed alerts appear once, stale readings and untrusted wording stay explicit', async ({
    page,
}) => {
    const { calls } = await intercept(page, async (request) => {
        if (request.params.name === 'get_active_alerts')
            return success(request, {
                alerts: [
                    {
                        event: 'Wind Advisory',
                        headline: 'Wind Advisory',
                        description: null,
                        instruction: 'Stay indoors.\n<img src=x onerror=alert(1)>',
                    },
                ],
            });
        return success(request, {
            current: {
                temperature: { value: 40, unit: '°F' },
                stale: true,
                station: 'TEST',
                condition: null,
                windSpeed: null,
                humidityPercent: null,
                observedAt: iso(-6),
            },
            alertsStatus: 'unavailable',
            warnings: ['Alerts could not be checked. This does not mean there are no alerts.'],
        });
    });
    await page.goto('/ask');
    await submit(page, 'What is it like in Seattle right now?');
    await expect(page.locator('#answer')).toContainText('Older observation');
    const answer = await page.locator('#answer').innerText();
    expect(answer.match(/Alerts could not be checked/g)).toHaveLength(1);
    expect(answer).not.toContain('No active alerts');
    await expect(page.locator('#ask-status')).toContainText('Partial');
    await submit(page, 'Any wind advisories in Seattle?');
    await expect(page.locator('#answer')).toContainText(
        'Stay indoors.\n<img src=x onerror=alert(1)>',
    );
    await expect(page.locator('#answer img')).toHaveCount(0);
    expect(calls.map((c) => c.params.name)).toEqual(['get_weather', 'get_active_alerts']);
});

test('a failed hourly call still allows an independent alert check', async ({ page }) => {
    const { calls } = await intercept(page, async (request) =>
        request.params.name === 'get_hourly_forecast'
            ? {
                  isError: true,
                  structuredContent: {
                      errors: [
                          {
                              code: 'UPSTREAM_UNAVAILABLE',
                              detail: 'Hourly forecast is temporarily unavailable.',
                          },
                      ],
                  },
              }
            : success(request),
    );
    await page.goto('/ask');
    await page.locator('#ask-button').click();
    await expect(page.locator('#answer')).toContainText('No active alerts.');
    await expect(page.locator('#answer')).toContainText(
        'Hourly forecast is temporarily unavailable.',
    );
    await expect(page.locator('#ask-status')).toContainText('Partial');
    await expect(page.locator('.tool-state').first()).toHaveText('UPSTREAM_UNAVAILABLE');
    expect(calls.length).toBe(2);
});

test('a draft, unrecognized requests and off-topic text send no user question to the server', async ({
    page,
}) => {
    const { methods } = await intercept(page);
    await page.goto('/ask#springfield');
    await expect(page.locator('#question')).toHaveValue('What’s the temperature in Springfield?');
    for (const q of [
        'What is the UV index in Seattle?',
        'What does a grizzly bear weigh?',
        'Will it rain in Denver <script>doSomething()</script>?',
    ]) {
        await submit(page, q);
        await expect(page.locator('#ask-status')).toHaveAttribute('data-state', 'error');
        await expect(page.locator('.call-pair')).toHaveCount(0);
    }
    expect(methods).toEqual([]);
    await page.locator('#clear').click();
    await expect(page.locator('#question')).toBeFocused();
    await expect(page.locator('#question')).toHaveValue('');
});

test('editing cancels the active turn and a delayed tool cannot replace a newer answer', async ({
    page,
}) => {
    let release;
    const pending = new Promise((resolve) => {
        release = resolve;
    });
    let started;
    const first = new Promise((resolve) => {
        started = resolve;
    });
    const { calls } = await intercept(page, async (request) => {
        if (request.params.name === 'get_hourly_forecast') {
            started();
            await pending;
        }
        return success(request);
    });
    await page.goto('/ask');
    await page.locator('#ask-button').click();
    await first;
    await submit(page, 'Any warnings in Seattle, WA?');
    await expect(page.locator('#answer')).toContainText('No active alerts.');
    release();
    await expect(page.locator('.call-pair')).toHaveCount(1);
    await expect(page.locator('.mcp-card h3')).toHaveText('get_active_alerts');
    expect(calls).toHaveLength(2);
    await expect(page.locator('#answer')).not.toContainText('Rain');
});

test('copy preserves a real request even if the browser denies clipboard access', async ({
    page,
}) => {
    await intercept(page);
    await page.goto('/ask');
    await submit(page, 'Any alerts in Seattle?');
    await expect(page.locator('#answer')).toContainText('No active alerts');
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
            value: {
                writeText() {
                    throw Error('denied');
                },
            },
        });
    });
    await page.locator('.mcp-card .copy').click();
    await expect(page.locator('#copy-status')).toContainText('selected text');
    await expect(page.locator('.rpc')).toBeVisible();
    expect(await page.evaluate(() => window.getSelection().toString())).toBe(
        await page.locator('.rpc').textContent(),
    );
});

test('a short follow-up supplies only the missing city and keeps the original question', async ({
    page,
}) => {
    const { methods, calls } = await intercept(page);
    await page.goto('/ask');
    await submit(page, 'Will it rain in the next six hours in Celsius?');
    const where = page.getByRole('textbox', { name: 'U.S. city and state' });
    await expect(where).toBeFocused();
    expect(methods).toEqual([]);
    await where.fill('Seattle, WA');
    await where.press('Enter');
    await expect(page.locator('#answer')).toContainText('Light Rain');
    await expect(page.locator('#answer')).toContainText('9°C');
    await expect(page.locator('#question')).toHaveValue(/next six hours.*Seattle, WA/);
    expect(calls.map((req) => req.params)).toEqual([
        { name: 'get_hourly_forecast', arguments: { city: 'Seattle, WA', units: 'metric' } },
    ]);
    if (page.viewportSize().width < 900) {
        for (const selector of ['.mcp-card', '.rest-card', '#answer']) {
            await page.locator(`button[data-panel="${selector}"]`).click();
            await expect(page.locator(selector)).toBeFocused();
            await expect(page.locator(selector)).toBeInViewport();
        }
    }
});

test('an unusable second result cannot turn an incomplete alert check into a clean bill of health', async ({
    page,
}) => {
    let malformed = false;
    await intercept(page, async (req) =>
        req.params.name !== 'get_active_alerts'
            ? success(req)
            : malformed
              ? success(req, { alerts: 'unreadable' })
              : {
                    isError: true,
                    structuredContent: {
                        errors: [{ code: 'UPSTREAM_UNAVAILABLE', detail: 'Service unavailable.' }],
                    },
                },
    );
    await page.goto('/ask');
    for (const badData of [false, true]) {
        malformed = badData;
        await page.locator('#ask-button').click();
        await expect(page.locator('#ask-status')).toContainText('Partial');
        await expect(page.locator('#answer')).toContainText('Alerts could not be checked.');
        await expect(page.locator('#answer')).not.toContainText('No active alerts');
        await expect(page.locator('#answer')).toContainText('Light Rain');
        await expect(page.locator('.rpc-result').last().locator('pre')).toContainText(
            malformed ? 'unreadable' : 'UPSTREAM_UNAVAILABLE',
        );
    }
});

test('cancel stops an outstanding question and leaves an editable prompt', async ({ page }) => {
    let release, started;
    const pending = new Promise((resolve) => {
        release = resolve;
    });
    const first = new Promise((resolve) => {
        started = resolve;
    });
    const { calls } = await intercept(page, async (request) => {
        started();
        await pending;
        return success(request);
    });
    await page.goto('/ask');
    await page.locator('#ask-button').click();
    await first;
    await page.locator('#cancel').click();
    release();
    await expect(page.locator('#question')).toBeFocused();
    await expect(page.locator('#question')).toHaveValue(example);
    await expect(page.locator('.tool-state')).toHaveText('Canceled');
    await expect(page.locator('.run-rest')).toBeDisabled();
    await expect(page.locator('#answer')).toHaveText('Question canceled.');
    expect(calls).toHaveLength(1);
});

test('a missing alert name preserves official instructions and malformed measurements are rejected', async ({
    page,
}) => {
    await intercept(page, async (request) => {
        if (request.params.name === 'get_active_alerts') {
            return success(request, {
                alerts: [
                    {
                        event: null,
                        headline: null,
                        description: null,
                        instruction: 'Follow the posted instructions.',
                    },
                ],
            });
        }
        return success(request, {
            current: {
                temperature: { value: 33, unit: '°F' },
                condition: 1234,
                windSpeed: null,
                humidityPercent: null,
                observedAt: now,
                stale: false,
                station: 'TEST',
            },
        });
    });
    await page.goto('/ask');
    await submit(page, 'Any active warnings for Seattle, WA?');
    await expect(page.locator('#answer')).toContainText('Follow the posted instructions.');
    await submit(page, 'Is it cold in Seattle right now?');
    await expect(page.locator('.tool-state')).toHaveText('Unreadable result');
    await expect(page.locator('#answer')).not.toContainText('33°F');
    await expect(page.locator('.rpc-result pre')).toContainText('1234');
});

test('a tool without a read-only hint stays uncalled and the other result remains useful', async ({
    page,
}) => {
    const { calls } = await intercept(
        page,
        undefined,
        tools.map((t) => (t.name === 'get_active_alerts' ? { name: t.name } : t)),
    );
    await page.goto('/ask');
    await page.locator('#ask-button').click();
    await expect(page.locator('#ask-status')).toContainText('Partial answer · 1 MCP call');
    await expect(page.locator('#answer')).toContainText('Alerts could not be checked.');
    await expect(page.locator('#answer')).toContainText('get_active_alerts');
    await expect(page.locator('#answer')).toContainText('Light rain is forecast');
    await expect(page.locator('.call-pair')).toHaveCount(1);
    expect(calls.map((c) => c.params.name)).toEqual(['get_hourly_forecast']);
});

test('tomorrow uses a local forecast, with a separate, unchanged official narrative', async ({
    page,
}) => {
    const wording = 'High near 50. Mainly cloudy with some breaks.';
    const { calls } = await intercept(page, async (request) =>
        success(request, {
            forecast: [
                {
                    name: 'Monday',
                    startsAt: iso(13),
                    endsAt: iso(25),
                    isDaytime: true,
                    temperature: { value: 10, unit: '°C' },
                    wind: '11 km/h W',
                    condition: 'Mostly Cloudy',
                    detail: wording,
                    precipitationProbabilityPercent: 3,
                },
            ],
        }),
    );
    await page.goto('/ask');
    await submit(page, 'How warm will it be tomorrow in Seattle, WA in Celsius?');
    await expect(page.locator('.answer-kind')).toHaveText('Tomorrow · daytime');
    await expect(page.locator('.answer-lead')).toHaveText('Expect 10°C.');
    await expect(page.locator('.forecast-source p')).not.toBeVisible();
    await page.locator('.forecast-source summary').click();
    await expect(page.locator('.forecast-source p')).toHaveText(wording);
    await expect(page.locator('#answer')).not.toContainText('KSEA');
    expect(calls.map((c) => c.params)).toEqual([
        { name: 'get_weather', arguments: { city: 'Seattle, WA', units: 'metric' } },
    ]);
    expect(await page.locator('.get').textContent()).toBe(
        'GET /v1/weather?city=Seattle%2C+WA&units=metric',
    );
});
