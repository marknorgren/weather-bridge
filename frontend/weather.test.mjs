import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { mountWeatherPage } from './weather-page.ts';

const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');

// A small DOM surface keeps these behavior tests independent of a browser download.
class Element {
    hidden = false;
    textContent = '';
    className = '';
    value = '';
    children = [];
    listeners = new Map();
    // Set by the page fixture, whose document tracks the focused element.
    onfocus = () => {};
    focus() {
        this.onfocus(this);
    }
    append(...children) {
        this.children.push(...children);
    }
    replaceChildren(...children) {
        this.children = children;
    }
    attributes = new Map();
    setAttribute(name, value) {
        this.attributes.set(name, value);
    }
    addEventListener(type, fn) {
        this.listeners.set(type, fn);
    }
    trigger(type) {
        return this.listeners.get(type)?.({ preventDefault() {} });
    }
    querySelectorAll() {
        return this.children;
    }
    querySelector() {
        return this.children[0];
    }
}
class Input extends Element {}
class Select extends Element {}
class Button extends Element {
    disabled = false;
}
class Anchor extends Element {}

function page() {
    const nodes = new Map(
        [...html.matchAll(/id="([^"]+)"/g)].map(([, id]) => {
            const Type =
                id === 'city'
                    ? Input
                    : id === 'units'
                      ? Select
                      : id === 'go'
                        ? Button
                        : id === 'jsonLink'
                          ? Anchor
                          : Element;
            return [id, new Type()];
        }),
    );
    nodes.get('city').value = 'Seattle, WA';
    nodes.get('units').value = 'us';
    const pending = [];
    let timer;
    let now = Date.parse('2026-10-02T03:00:00Z'),
        nextTimer = 0;
    const timers = new Map(),
        listeners = new Map();
    class Clock extends Date {
        constructor(...args) {
            super(...(args.length ? args : [now]));
        }
        static now() {
            return now;
        }
    }
    const attach = (node) => {
        node.onfocus = (target) => {
            document.activeElement = target;
        };
        return node;
    };
    const document = {
        activeElement: null,
        hidden: false,
        addEventListener: (name, fn) => listeners.set(name, fn),
        getElementById: (id) => nodes.get(id),
        createElement: () => attach(new Element()),
        createElementNS: (_, tag) => Object.assign(new Element(), { tag }),
    };
    for (const node of nodes.values()) attach(node);
    mountWeatherPage({
        document,
        location: { origin: 'http://localhost' },
        HTMLInputElement: Input,
        HTMLSelectElement: Select,
        HTMLButtonElement: Button,
        HTMLAnchorElement: Anchor,
        AbortController,
        Request,
        Response,
        Headers,
        URLSearchParams,
        Intl,
        Date: Clock,
        setTimeout: (fn, delay) => {
            timer = fn;
            const id = ++nextTimer;
            timers.set(id, { fn, at: now + delay });
            return id;
        },
        clearTimeout: (id) => {
            timers.delete(id);
        },
        fetch: (request) =>
            new Promise((resolve, reject) => pending.push({ request, resolve, reject })),
    });
    return {
        document,
        nodes,
        pending,
        timer: () => timer?.(),
        advance: async (ms) => {
            now += ms;
            for (const [id, t] of timers)
                if (t.at <= now) {
                    timers.delete(id);
                    t.fn();
                }
            await tick();
        },
        visibility: async (hidden) => {
            document.hidden = hidden;
            listeners.get('visibilitychange')?.();
            await tick();
        },
    };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function report(alertsStatus = 'unavailable') {
    return {
        assembledAt: '2026-10-02T03:00:00Z',
        cacheMaxAgeSeconds: 120,
        location: {
            name: 'Seattle, WA',
            timeZone: 'America/Los_Angeles',
            precision: 'city-center',
            latitude: 47.6,
            longitude: -122.3,
        },
        current: {
            temperature: { value: 18, unit: '°C' },
            condition: 'Cloudy',
            windSpeed: null,
            humidityPercent: null,
            stale: true,
            observedAt: '2026-10-01T00:00:00Z',
            station: 'KSEA',
            stationDistanceKm: 5,
        },
        forecast: [],
        hourly: [],
        summary: 'Forecast text',
        units: 'metric',
        sources: { forecast: { issuedAt: null } },
        alertsStatus,
        alerts: [],
        warnings: ['Alert check failed.'],
    };
}

test('weather rendering keeps stale observations and failed alerts distinct from no alerts', async () => {
    const { nodes, pending } = page();
    nodes.get('search').trigger('submit');
    pending[0].resolve(json({ data: report() }));
    await tick();
    assert.equal(nodes.get('weather').hidden, false);
    assert.match(nodes.get('observed').textContent, /^Older observation/);
    assert.equal(nodes.get('alertBadge').textContent, 'Alerts unavailable');
    assert.equal(nodes.get('proseUnits').hidden, false);
    nodes.get('search').trigger('submit');
    pending[1].resolve(json({ data: report('checked') }));
    await tick();
    assert.equal(nodes.get('alertBadge').textContent, 'No active alerts');
});

test('older weather completions cannot release the button or replace newer choices', async () => {
    const { nodes, pending } = page();
    nodes.get('search').trigger('submit');
    nodes.get('city').value = 'Springfield';
    nodes.get('search').trigger('submit');
    assert.equal(pending[0].request.signal.aborted, true);
    pending[0].resolve(json({ data: report() }));
    await tick();
    assert.equal(nodes.get('go').disabled, true);
    assert.equal(nodes.get('weather').hidden, true);
    pending[1].resolve(
        json(
            {
                errors: [
                    {
                        detail: 'Choose a city.',
                        choices: [
                            {
                                id: 1,
                                name: 'Springfield',
                                state: 'IL',
                                stateName: 'Illinois',
                                country: 'US',
                            },
                        ],
                    },
                ],
            },
            409,
        ),
    );
    await tick();
    assert.equal(nodes.get('go').disabled, false);
    assert.equal(nodes.get('status').textContent, 'Choose a city.');
    assert.equal(nodes.get('suggestions').hidden, false);
    nodes.get('suggestions').children[0].trigger('click');
    assert.equal(new URL(pending[2].request.url).searchParams.get('cityId'), '1');
});

test('submitting cancels suggestion search and ignores its later response', async () => {
    const { nodes, pending, timer } = page();
    nodes.get('city').trigger('input');
    void timer();
    nodes.get('search').trigger('submit');
    assert.equal(pending[0].request.signal.aborted, true);
    pending[0].resolve(json({ data: [{ name: 'Seattle', state: 'WA' }] }));
    await tick();
    assert.equal(nodes.get('suggestions').hidden, true);
});

test('gateway HTML shows the fallback, hides weather and releases the button', async () => {
    const { nodes, pending } = page();
    nodes.get('search').trigger('submit');
    pending[0].resolve(new Response('<html>Gateway unavailable</html>', { status: 503 }));
    await tick();
    assert.equal(nodes.get('status').textContent, 'Weather is temporarily unavailable. Try again.');
    assert.equal(nodes.get('status').className, 'status error');
    assert.equal(nodes.get('weather').hidden, true);
    assert.equal(nodes.get('go').disabled, false);
});

test('invalid successful JSON is a visible failure, never a weather report', async () => {
    const { nodes, pending } = page();
    nodes.get('search').trigger('submit');
    pending[0].resolve(new Response('<html>Invalid success</html>', { status: 200 }));
    await tick();
    assert.equal(nodes.get('status').textContent, 'Weather is temporarily unavailable. Try again.');
    assert.equal(nodes.get('weather').hidden, true);
    assert.equal(nodes.get('go').disabled, false);
});

async function startFresh() {
    const b = page();
    b.nodes.get('search').trigger('submit');
    b.pending[0].resolve(json({ data: report('checked') }));
    await tick();
    return b;
}
test('expires and repeatedly refreshes visible reports without hiding weather', async () => {
    const b = await startFresh();
    await b.advance(120000);
    assert.equal(b.pending.length, 2);
    assert.equal(b.nodes.get('alertBadge').textContent, 'Alerts need refresh');
    assert.equal(b.nodes.get('weather').hidden, false);
    b.pending[1].resolve(
        json({ data: { ...report('checked'), assembledAt: '2026-10-02T03:02:00Z' } }),
    );
    await tick();
    assert.equal(b.nodes.get('alertBadge').textContent, 'No active alerts');
    await b.advance(120000);
    assert.equal(b.pending.length, 3);
});
test('hidden tabs pause polling and refresh on return', async () => {
    const b = await startFresh();
    await b.visibility(true);
    await b.advance(120000);
    assert.equal(b.pending.length, 1);
    await b.visibility(false);
    assert.equal(b.pending.length, 2);
    assert.equal(b.nodes.get('alertBadge').textContent, 'Alerts need refresh');
});
test('failed refresh retains visibly stale weather and retries', async () => {
    const b = await startFresh();
    await b.advance(120000);
    b.pending[1].reject(Error('Network unavailable'));
    await tick();
    assert.equal(b.nodes.get('weather').hidden, false);
    assert.equal(b.nodes.get('alertBadge').textContent, 'Alerts need refresh');
    assert.match(b.nodes.get('status').textContent, /out of date/);
    await b.advance(120000);
    assert.equal(b.pending.length, 3);
});
test('CDN Age and short remaining TTL expire badges before the polling floor', async () => {
    const b = page();
    b.nodes.get('search').trigger('submit');
    b.pending[0].resolve(
        new Response(JSON.stringify({ data: report('checked') }), {
            headers: {
                'content-type': 'application/json',
                'cache-control': 'public, max-age=120',
                age: '119',
            },
        }),
    );
    await tick();
    await b.advance(1000);
    assert.equal(b.pending.length, 1);
    assert.equal(b.nodes.get('alertBadge').textContent, 'Alerts need refresh');
    await b.advance(9000);
    assert.equal(b.pending.length, 2);
});
test('a client clock ahead of the server does not expire a new report', async () => {
    const b = page();
    b.nodes.get('search').trigger('submit');
    // The client clock reads 03:00; the server assembled and sent the report at 02:57.
    b.pending[0].resolve(
        new Response(
            JSON.stringify({ data: { ...report('checked'), assembledAt: '2026-10-02T02:57:00Z' } }),
            {
                headers: {
                    'content-type': 'application/json',
                    'cache-control': 'public, max-age=120',
                    date: 'Fri, 02 Oct 2026 02:57:00 GMT',
                },
            },
        ),
    );
    await tick();
    assert.equal(b.nodes.get('alertBadge').textContent, 'No active alerts');
    await b.advance(10000);
    assert.equal(b.pending.length, 1);
    await b.advance(110000);
    assert.equal(b.pending.length, 2);
});
test('timeout releases refresh request and schedules a retry', async () => {
    const b = await startFresh();
    await b.advance(120000);
    await b.advance(55000);
    assert.equal(b.pending[1].request.signal.aborted, true);
    const e = Error('Abort');
    e.name = 'AbortError';
    b.pending[1].reject(e);
    await tick();
    assert.match(b.nodes.get('status').textContent, /timed out/);
    assert.equal(b.nodes.get('go').disabled, false);
    await b.advance(120000);
    assert.equal(b.pending.length, 3);
});

test('observation staleness advances as the displayed report ages', async () => {
    const b = page();
    b.nodes.get('search').trigger('submit');
    const data = report('checked');
    data.current.stale = false;
    data.current.observedAt = '2026-10-02T01:01:00Z';
    b.pending[0].resolve(json({ data }));
    await tick();
    assert.doesNotMatch(b.nodes.get('observed').textContent, /Older observation/);
    await b.advance(120000);
    assert.match(b.nodes.get('observed').textContent, /Older observation/);
});

test('an invalid report time zone falls back to UTC and polling continues', async () => {
    const b = await startFresh();
    await b.advance(120000);
    const data = { ...report('checked'), assembledAt: '2026-10-02T03:02:00Z' };
    data.location = { ...data.location, timeZone: 'Not/A_Zone' };
    b.pending[1].resolve(json({ data }));
    await tick();
    assert.match(b.nodes.get('locationNote').textContent, /UTC$/);
    assert.match(b.nodes.get('freshness').textContent, /^Report assembled 3:02:00/);
    await b.advance(120000);
    assert.equal(b.pending.length, 3);
});

test('the header artwork follows the resolved city ID', async () => {
    const b = page();
    b.nodes.get('city').value = 'Minneapolis';
    b.nodes.get('search').trigger('submit');
    const data = report('checked');
    data.location = { ...data.location, name: 'Minneapolis, MN', cityId: 5037649 };
    b.pending[0].resolve(json({ data }));
    await tick();
    const art = b.nodes.get('city-art');
    assert.equal(art.hidden, false);
    assert.equal(art.attributes.get('src'), '/assets/stone-arch-bridge.webp');

    b.nodes.get('search').trigger('submit');
    data.location = { ...data.location, name: 'Minneapolis, KS', cityId: 4275586 };
    b.pending[1].resolve(json({ data }));
    await tick();
    assert.equal(art.hidden, true);
});

test('a degraded refresh displays unavailable alerts rather than an all-clear', async () => {
    const b = await startFresh();
    await b.advance(120000);
    b.pending[1].resolve(
        json({ data: { ...report('unavailable'), assembledAt: '2026-10-02T03:02:00Z' } }),
    );
    await tick();
    assert.equal(b.nodes.get('alertBadge').textContent, 'Alerts unavailable');
    assert.equal(b.nodes.get('weather').hidden, false);
    await b.advance(120000);
    assert.equal(b.nodes.get('alertBadge').textContent, 'Alerts need refresh');
});

const flood = (over = {}) => ({
    id: 'urn:alert:1',
    event: 'Flood Warning',
    headline: 'Flood Warning until 6 PM',
    description: 'Old description',
    instruction: 'Old instruction',
    effectiveAt: '2026-10-02T01:00:00Z',
    ...over,
});
const withAlerts = (alerts, over = {}) => ({ ...report('checked'), alerts, ...over });

// Load `before`, open and focus its first alert, then let an automatic refresh show `after`.
async function refreshOpenAlert(before, after) {
    const b = page();
    b.nodes.get('search').trigger('submit');
    b.pending[0].resolve(json({ data: before }));
    await tick();
    const [old] = b.nodes.get('alerts').children;
    old.open = true;
    old.children[0].focus();
    await b.advance(120000);
    b.pending[1].resolve(json({ data: { ...after, assembledAt: '2026-10-02T03:02:00Z' } }));
    await tick();
    const shown = b.nodes.get('alerts').children;
    return {
        old,
        shown,
        open: shown.map((details) => Boolean(details.open)),
        focused: shown.map((details) => details.children[0] === b.document.activeElement),
    };
}

test('a refresh keeps the matching alert open and focused with its new text', async () => {
    const other = flood({ id: 'urn:alert:2', headline: 'Second' });
    const updated = flood({
        headline: 'Flood Warning until 9 PM',
        instruction: 'New instruction',
    });
    const { old, shown, open, focused } = await refreshOpenAlert(
        withAlerts([flood(), other]),
        withAlerts([other, updated]),
    );
    assert.deepEqual(open, [false, true]);
    assert.deepEqual(focused, [false, true]);
    assert.notEqual(shown[1], old);
    assert.deepEqual(
        shown[1].children.map((node) => node.textContent),
        ['Flood Warning until 9 PM', 'Old description', 'New instruction'],
    );
});

test('an alert summary falls back from headline to event to a generic label', async () => {
    const alerts = [flood(), flood({ headline: null }), flood({ headline: null, event: null })];
    const { shown } = await refreshOpenAlert(withAlerts(alerts), withAlerts(alerts));
    assert.deepEqual(
        shown.map((details) => details.children[0].textContent),
        ['Flood Warning until 6 PM', 'Flood Warning', 'Weather alert'],
    );
});

test('alerts without IDs match only on a unique event and effective time', async () => {
    const anonymous = flood({ id: null });
    const later = flood({ id: null, effectiveAt: '2026-10-02T02:00:00Z' });
    const undated = flood({ id: null, effectiveAt: null });
    const matched = await refreshOpenAlert(
        withAlerts([anonymous, later]),
        withAlerts([later, anonymous]),
    );
    assert.deepEqual(matched.open, [false, true]);
    assert.deepEqual(matched.focused, [false, true]);
    for (const [name, before, after] of [
        ['duplicates before', [anonymous, anonymous], [anonymous]],
        ['duplicates after', [anonymous], [anonymous, anonymous]],
        ['shared with an alert that has an ID', [anonymous], [anonymous, flood()]],
        ['new effective time', [anonymous], [later]],
        ['no effective time', [undated], [undated]],
        ['different ID', [flood()], [flood({ id: 'urn:alert:9' })]],
    ]) {
        const { open, focused } = await refreshOpenAlert(withAlerts(before), withAlerts(after));
        assert.ok(!open.includes(true), name);
        assert.ok(!focused.includes(true), name);
    }
});

test('a refreshed report for another location does not inherit open alerts', async () => {
    const before = withAlerts([flood()]);
    const location = { ...before.location, name: 'Tacoma, WA', latitude: 47.2 };
    const { open, focused } = await refreshOpenAlert(before, { ...before, location });
    assert.deepEqual(open, [false]);
    assert.deepEqual(focused, [false]);
});

test('a refresh neither takes focus from another control nor opens closed alerts', async () => {
    const b = page();
    b.nodes.get('search').trigger('submit');
    b.pending[0].resolve(json({ data: withAlerts([flood()]) }));
    await tick();
    b.nodes.get('alerts').children[0].open = true;
    b.nodes.get('city').focus();
    for (const open of [true, false]) {
        await b.advance(120000);
        b.pending
            .at(-1)
            .resolve(
                json({ data: withAlerts([flood()], { assembledAt: '2026-10-02T03:09:00Z' }) }),
            );
        await tick();
        const [details] = b.nodes.get('alerts').children;
        assert.equal(Boolean(details.open), open);
        assert.equal(b.document.activeElement, b.nodes.get('city'));
        details.open = false;
    }
});

test('searching again starts with closed alerts', async () => {
    const b = page();
    for (const index of [0, 1]) {
        b.nodes.get('search').trigger('submit');
        b.pending[index].resolve(json({ data: withAlerts([flood()]) }));
        await tick();
        const [details] = b.nodes.get('alerts').children;
        assert.ok(!details.open);
        details.open = true;
    }
});

test('missing forecast names, conditions and wind never render as null', async () => {
    const missing = { name: null, condition: null, wind: '', temperature: null, isDaytime: true };
    const unavailable = [
        'Forecast: Conditions unavailable',
        'Forecast',
        'Unavailable',
        'Conditions unavailable',
        'Wind unavailable',
    ];
    const complete = { ...missing, name: 'Today', condition: 'Sunny', wind: '5 mph NW' };
    for (const [period, expected] of [
        [missing, unavailable],
        [{ ...missing, wind: null }, unavailable],
        [complete, ['Today: Sunny', 'Today', 'Unavailable', 'Sunny', 'Wind 5 mph NW']],
    ]) {
        const b = page();
        b.nodes.get('search').trigger('submit');
        b.pending[0].resolve(json({ data: { ...report('checked'), forecast: [period] } }));
        await tick();
        const [card] = b.nodes.get('days').children;
        assert.deepEqual(
            [
                b.nodes.get('outlookTitle').textContent,
                ...card.children.map((node) => node.textContent),
            ],
            expected,
        );
    }
});

test('a forecast period without a usable name is labeled by its start time', async () => {
    const { nodes, pending } = page();
    nodes.get('search').trigger('submit');
    const period = {
        name: ' ',
        startsAt: '2026-10-03T01:00:00Z',
        condition: ' ',
        wind: '',
        temperature: null,
        isDaytime: true,
    };
    pending[0].resolve(json({ data: { ...report('checked'), forecast: [period] } }));
    await tick();
    const label = /^Fri,? 6\sPM/;
    assert.match(nodes.get('outlookTitle').textContent, label);
    assert.match(nodes.get('outlookTitle').textContent, /: Conditions unavailable$/);
    assert.match(nodes.get('days').children[0].children[0].textContent, label);
});

// Hour `offset` of a forecast that starts at 8 PM Pacific.
const hour = (offset, temperature = 60 + offset) => ({
    startsAt: new Date(Date.parse('2026-10-02T03:00:00Z') + offset * 3600000).toISOString(),
    temperature: temperature === null ? null : { value: temperature, unit: '°F' },
    precipitationProbabilityPercent: 20,
    condition: 'Cloudy',
});
const day = Array.from({ length: 24 }, (_, offset) => offset);
async function chart(hourly) {
    const { nodes, pending } = page();
    nodes.get('search').trigger('submit');
    pending[0].resolve(json({ data: { ...report('checked'), hourly } }));
    await tick();
    const shapes = nodes.get('chart').children[0]?.children ?? [];
    const tagged = (tag, name) =>
        shapes.filter((shape) => shape.tag === tag).map((shape) => shape.attributes.get(name));
    return {
        cells: nodes
            .get('hours')
            .children.map((cell) =>
                `${cell.textContent} ${cell.children[0].textContent}`.replace(/\s/g, ' '),
            ),
        lines: tagged('polyline', 'points').map((points) =>
            points.split(' ').map((point) => Number(point.split(',')[0])),
        ),
        areas: tagged('path', 'd').length,
        dots: tagged('circle', 'cx').map(Number),
    };
}

test('a single hourly period displays its values without implying a temperature trend', async () => {
    const { cells, dots } = await chart([hour(0)]);
    assert.deepEqual(cells, ['8 PM 60°']);
    assert.deepEqual(dots, []);
});

test('a complete day of hours draws one line through every third hour', async () => {
    const { cells, lines, areas, dots } = await chart(day.map((offset) => hour(offset)));
    assert.deepEqual(cells, [
        '8 PM 60°',
        '11 PM 63°',
        '2 AM 66°',
        '5 AM 69°',
        '8 AM 72°',
        '11 AM 75°',
        '2 PM 78°',
        '5 PM 81°',
    ]);
    assert.deepEqual(lines, [[50, 150, 250, 350, 450, 550, 650, 750]]);
    assert.equal(areas, 1);
    assert.equal(dots.length, 8);
});

test('missing hours are sampled by start time, shown as gaps and never connected', async () => {
    // Hour 4 lies between two samples; hour 12 is itself a sample.
    const kept = day.filter((offset) => offset !== 4 && offset !== 12);
    const { cells, lines, areas, dots } = await chart(kept.map((offset) => hour(offset)));
    assert.deepEqual(cells, [
        '8 PM 60°',
        '11 PM 63°',
        '2 AM 66°',
        '5 AM 69°',
        '8 AM —',
        '11 AM 75°',
        '2 PM 78°',
        '5 PM 81°',
    ]);
    assert.deepEqual(lines, [
        [50, 150],
        [250, 350],
        [550, 650, 750],
    ]);
    assert.equal(areas, 3);
    assert.deepEqual(dots, [50, 150, 250, 350, 550, 650, 750]);
});

test('an hour without a temperature breaks the line instead of hiding the chart', async () => {
    const { cells, lines } = await chart(
        day.map((offset) => hour(offset, offset === 9 ? null : 60)),
    );
    assert.equal(cells[3], '5 AM —');
    assert.deepEqual(lines, [
        [50, 150, 250],
        [450, 550, 650, 750],
    ]);
});
