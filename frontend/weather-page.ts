import { createWeatherClient, LatestRequest } from './api.ts';
import { explorerPath } from './requests.js';
import type { components, paths } from './schema.d.ts';
type Alert = components['schemas']['Alert'];
type City = components['schemas']['City'];
type WeatherQuery = NonNullable<paths['/v1/weather']['get']['parameters']['query']>;

// Map GeoNames city IDs to decorative local landmarks.
const cityArtwork = new Map([
    [4250542, '/assets/old-state-capitol.webp'], // Springfield, IL
    [4335045, '/assets/crescent-city-connection.webp'], // New Orleans, LA
    [4508722, '/assets/roebling-bridge.webp'], // Cincinnati, OH
    [4560349, '/assets/ben-franklin-bridge.webp'], // Philadelphia, PA
    [4574324, '/assets/ravenel-bridge.webp'], // Charleston, SC
    [4671654, '/assets/congress-avenue-bridge.webp'], // Austin, TX
    [4887398, '/assets/dusable-bridge.webp'], // Chicago, IL
    [4930956, '/assets/zakim-bridge.webp'], // Boston, MA
    [4990729, '/assets/ambassador-bridge.webp'], // Detroit, MI
    [5037649, '/assets/stone-arch-bridge.webp'], // Minneapolis, MN
    [5128581, '/assets/brooklyn-bridge.webp'], // New York City, NY
    [5206379, '/assets/roberto-clemente-bridge.webp'], // Pittsburgh, PA
    [5391959, '/assets/golden-gate-bridge.svg'], // San Francisco, CA
    [5746545, '/assets/st-johns-bridge.webp'], // Portland, OR
    [5809844, '/assets/fremont-bridge.webp'], // Seattle, WA
]);

type PageEnvironment = Pick<
    typeof globalThis,
    | 'document'
    | 'location'
    | 'HTMLInputElement'
    | 'HTMLSelectElement'
    | 'HTMLButtonElement'
    | 'fetch'
    | 'Date'
    | 'setTimeout'
    | 'clearTimeout'
>;

export type ExampleLocation = {
    city: string;
    cityId?: number;
    units: components['schemas']['Units'];
};

export function mountWeatherPage(
    environment: PageEnvironment,
    onLocation?: (place: ExampleLocation) => void,
): void {
    const {
        document,
        location,
        HTMLInputElement,
        HTMLSelectElement,
        HTMLButtonElement,
        fetch,
        Date,
        setTimeout,
        clearTimeout,
    } = environment;
    const api = createWeatherClient(location.origin, fetch);

    const searchRequests = new LatestRequest();
    function $(id: string): HTMLElement {
        const node = document.getElementById(id);
        if (!node) throw new Error(`Missing page element: ${id}`);
        return node;
    }
    function input(id: string) {
        const node = $(id);
        if (!(node instanceof HTMLInputElement)) throw new Error(`Invalid input: ${id}`);
        return node;
    }
    function select(id: string) {
        const node = $(id);
        if (!(node instanceof HTMLSelectElement)) throw new Error(`Invalid select: ${id}`);
        return node;
    }
    function button(id: string) {
        const node = $(id);
        if (!(node instanceof HTMLButtonElement)) throw new Error(`Invalid button: ${id}`);
        return node;
    }
    const cityInput = input('city');
    const unitsInput = select('units');
    const go = button('go');
    const artwork = $('city-art');
    let selected: City | null = null;
    let lastQuery: WeatherQuery = { city: cityInput.value };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reportZone = 'UTC';
    const text = (id: string, value: string) => {
        $(id).textContent = value;
    };
    function el<K extends keyof HTMLElementTagNameMap>(
        tag: K,
        className: string | null,
        value?: string | null,
    ) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (value !== undefined) node.textContent = value;
        return node;
    }
    function units(): components['schemas']['Units'] {
        return unitsInput.value === 'metric' ? 'metric' : 'us';
    }
    function time(value: string | null, options: Intl.DateTimeFormatOptions = {}) {
        if (!value) return 'Unavailable';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return 'Unavailable';
        return new Intl.DateTimeFormat('en-US', { timeZone: reportZone, ...options }).format(date);
    }
    // A daily period's name, else when it starts, so that no period passes for another one.
    function periodLabel(period: components['schemas']['Period']) {
        if (period.name?.trim()) return period.name;
        const start = time(period.startsAt, { weekday: 'short', hour: 'numeric' });
        return start === 'Unavailable' ? 'Forecast' : start;
    }
    // Upstream data may name a zone this browser does not know; formatting with it would
    // throw and stop the refresh loop.
    function validZone(zone: string | null | undefined) {
        if (!zone) return 'UTC';
        try {
            new Intl.DateTimeFormat('en-US', { timeZone: zone });
            return zone;
        } catch {
            return 'UTC';
        }
    }
    function quantity(q: components['schemas']['Quantity'] | null) {
        return q && typeof q.value === 'number'
            ? `${Math.round(q.value)} ${q.unit}`
            : 'Unavailable';
    }
    function updateExample() {
        onLocation?.({ city: cityInput.value.trim(), cityId: selected?.id, units: units() });
    }
    function choices(matches: City[], explicit = false) {
        const cities = matches.filter((city) => Number.isSafeInteger(city.id) && city.id > 0);
        $('suggestions').className = explicit ? 'suggestions explicit' : 'suggestions';
        $('suggestions').replaceChildren();
        for (const city of cities) {
            const button = el('button', null, `${city.name}, ${city.state}`);
            button.type = 'button';
            button.append(el('span', null, `${city.stateName} · ${city.country} · ID ${city.id}`));
            button.addEventListener('click', (event) => {
                selected = city;
                cityInput.value = `${city.name}, ${city.state}`;
                if (event.detail === 0) cityInput.focus();
                closeChoices();
                updateExample();
                void load({ cityId: city.id });
            });
            $('suggestions').append(button);
        }
        $('suggestions').hidden = !cities.length;
        if (
            explicit &&
            cities.length &&
            document.activeElement instanceof HTMLButtonElement &&
            $('search-area').contains(document.activeElement)
        )
            $('suggestions').querySelector('button')?.focus();
        text(
            'choice-count',
            cities.length
                ? `${cities.length} matching ${cities.length === 1 ? 'city' : 'cities'}. Use the down arrow to choose.`
                : '',
        );
    }
    function closeChoices() {
        clearTimeout(timer);
        searchRequests.cancel();
        $('suggestions').hidden = true;
        text('choice-count', '');
    }
    function dismissOutside(event: Event) {
        if (!event.composedPath().includes($('search-area'))) closeChoices();
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    cityInput.addEventListener('input', () => {
        selected = null;
        closeChoices();
        updateExample();
        timer = setTimeout(async () => {
            if (cityInput.value.trim().length < 2) {
                closeChoices();
                return;
            }
            const controller = searchRequests.start();
            try {
                const { data } = await api.GET('/v1/cities', {
                    params: { query: { q: cityInput.value } },
                    signal: controller.signal,
                });
                if (searchRequests.isCurrent(controller)) choices(data?.data || []);
            } catch {
                if (searchRequests.isCurrent(controller)) closeChoices();
            }
        }, 200);
    });
    cityInput.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeChoices();
        if (event.key === 'ArrowDown' && !$('suggestions').hidden) {
            event.preventDefault();
            $('suggestions').querySelector('button')?.focus();
        }
    });
    $('suggestions').addEventListener('keydown', (event) => {
        const buttons = [...$('suggestions').querySelectorAll('button')];
        const index = buttons.findIndex((button) => button === document.activeElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            buttons[
                (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
            ]?.focus();
        }
        if (event.key === 'Escape') {
            closeChoices();
            cityInput.focus();
        }
    });
    $('search').addEventListener('submit', (event) => {
        event.preventDefault();
        closeChoices();
        updateExample();
        void load(selected ? { cityId: selected.id } : { city: cityInput.value.trim() });
    });
    $('examples').addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof HTMLButtonElement)) return;
        selected = null;
        cityInput.value = target.value;
        closeChoices();
        updateExample();
        void load({ city: target.value });
    });
    unitsInput.addEventListener('change', () => {
        updateExample();
        if (displayedReport || weatherController) void load(lastQuery);
    });
    // Match the service's two-minute source window; hidden tabs resume on visibility.
    const REFRESH_MS = 120000,
        REQUEST_TIMEOUT_MS = 55000;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    let displayedReport: components['schemas']['WeatherReport'] | null = null;
    let alertViews: { key: string | null; details: HTMLDetailsElement; summary: HTMLElement }[] =
        [];
    let weatherController: AbortController | null = null;
    let freshUntil = 0,
        reportExpired = false;
    function freshness() {
        if (!displayedReport) return;
        const expired = reportExpired || Date.now() >= freshUntil;
        text(
            'freshness',
            `Report assembled ${time(displayedReport.assembledAt, { hour: 'numeric', minute: '2-digit', second: '2-digit' })} · ${expired ? 'Weather needs refresh' : 'Refreshes automatically while this tab is visible'}`,
        );
        const badge = $('alertBadge'),
            d = displayedReport;
        badge.className =
            'tag' + (expired || d.alerts.length || d.alertsStatus !== 'checked' ? ' warning' : '');
        badge.textContent = expired
            ? d.alerts.length
                ? `Previous alerts · ${d.alerts.length}`
                : 'Alerts need refresh'
            : d.alertsStatus !== 'checked'
              ? 'Alerts unavailable'
              : d.alerts.length
                ? `${d.alerts.length} active alert${d.alerts.length === 1 ? '' : 's'}`
                : 'No active alerts';
        const c = d.current;
        text('observation-label', 'Station observation');
        $('observation-label').className = 'eyebrow';
        if (c) {
            const observed = Date.parse(c.observedAt);
            const stale = c.stale || !Number.isFinite(observed) || Date.now() - observed > 7200000;
            if (stale) {
                text('observation-label', 'Older observation');
                $('observation-label').className = 'eyebrow warning';
            }
            text(
                'observed',
                `${stale ? 'Older observation · ' : ''}${time(c.observedAt, { weekday: 'short', hour: 'numeric', minute: '2-digit' })} · Station ${c.station}, ${c.stationDistanceKm} km away`,
            );
        }
    }
    function scheduleRefresh(delay = REFRESH_MS) {
        clearTimeout(refreshTimer);
        clearTimeout(expiryTimer);
        if (displayedReport && !reportExpired && freshUntil > Date.now()) {
            expiryTimer = setTimeout(freshness, freshUntil - Date.now());
        }
        refreshTimer = setTimeout(() => {
            freshness();
            if (!document.hidden && !weatherController) void load(lastQuery, { refresh: true });
        }, delay);
    }
    document.addEventListener('visibilitychange', () => {
        freshness();
        if (
            !document.hidden &&
            displayedReport &&
            !weatherController &&
            (reportExpired || Date.now() >= freshUntil)
        )
            void load(lastQuery, { refresh: true });
    });
    async function load(query: WeatherQuery, { refresh = false } = {}) {
        clearTimeout(refreshTimer);
        weatherController?.abort();
        const controller = new AbortController();
        weatherController = controller;
        let timedOut = false;
        let failureMessage = 'Weather is temporarily unavailable. Try again.';
        const requestTimer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, REQUEST_TIMEOUT_MS);
        lastQuery = query;
        go.disabled = true;
        text(
            'status',
            refresh
                ? 'Refreshing weather and official alerts…'
                : 'Checking the forecast, nearby stations, and official alerts…',
        );
        $('status').className = 'status';
        if (!refresh) {
            clearTimeout(expiryTimer);
            displayedReport = null;
            $('weather').hidden = true;
            artwork.hidden = true;
        }
        freshness();
        try {
            const request = { ...query, units: units() };
            const {
                data,
                error,
                response: res,
            } = await api.GET('/v1/weather', {
                params: { query: request },
                signal: controller.signal,
            });
            if (controller !== weatherController) return;
            if (!res.ok || !data) {
                const first = error?.errors?.[0];
                if (!refresh && (!query.city || query.city === cityInput.value.trim()))
                    choices(first?.choices || [], true);
                failureMessage = first?.detail || failureMessage;
                throw new Error(failureMessage);
            }
            const body = data;
            render(body.data);
            displayedReport = body.data;
            reportExpired = false;
            const cacheControl = res.headers.get('Cache-Control') || '';
            const maxAge = cacheControl.match(/(?:^|[,\s])max-age=(\d+)/);
            const age = Math.max(0, Number(res.headers.get('Age')) || 0);
            const remaining = maxAge ? Math.max(0, Number(maxAge[1]) - age) * 1000 : REFRESH_MS;
            // Measure the report's age with server clocks only: the client clock may be
            // set wrong. The Date header comes from the server that assembled the report.
            const assembled = Date.parse(body.data.assembledAt);
            const sent = Date.parse(res.headers.get('Date') || '');
            const serverAge =
                Number.isFinite(assembled) && Number.isFinite(sent)
                    ? Math.max(0, sent - assembled) + age * 1000
                    : Number.isFinite(assembled)
                      ? age * 1000
                      : REFRESH_MS;
            freshUntil = Date.now() + Math.min(remaining, Math.max(0, REFRESH_MS - serverAge));
            freshness();
            text('status', '');
            $('report-request').setAttribute('href', explorerPath('rest', 'get_weather', request));
            $('overview').setAttribute('data-compact', '');
            $('weather').hidden = false;
            // A near-expired CDN response must not create a tight polling loop.
            scheduleRefresh(Math.max(10000, Math.min(REFRESH_MS, freshUntil - Date.now())));
        } catch (e) {
            if (controller !== weatherController) return;
            if (!(e instanceof Error) || e.name !== 'AbortError' || timedOut) {
                if (refresh && displayedReport) {
                    reportExpired = true;
                    freshness();
                    scheduleRefresh();
                }
                text(
                    'status',
                    `${timedOut ? 'Weather refresh timed out. Please retry.' : failureMessage}${refresh ? ' Displayed weather may be out of date; retrying automatically.' : ''}`,
                );
                $('status').className = 'status error';
            }
        } finally {
            clearTimeout(requestTimer);
            if (controller === weatherController) {
                weatherController = null;
                go.disabled = false;
            }
        }
    }
    function render(d: components['schemas']['WeatherReport']) {
        reportZone = validZone(d.location.timeZone);
        const image = d.location.cityId === null ? undefined : cityArtwork.get(d.location.cityId);
        artwork.hidden = image === undefined;
        if (image !== undefined) artwork.setAttribute('src', image);
        text('location', d.location.name);
        text(
            'locationNote',
            `${d.location.precision === 'city-center' ? 'City center' : 'Selected coordinates'} · ${d.location.latitude.toFixed(3)}, ${d.location.longitude.toFixed(3)} · ${reportZone}`,
        );
        const current = d.current;
        if (current) {
            $('temperature').replaceChildren(
                el(
                    'span',
                    null,
                    current.temperature ? String(Math.round(current.temperature.value)) : '—',
                ),
                el('small', null, current.temperature?.unit || ''),
            );
            text('condition', current.condition || 'Conditions unavailable');
            text('wind', quantity(current.windSpeed));
            text(
                'humidity',
                typeof current.humidityPercent === 'number'
                    ? `${Math.round(current.humidityPercent)}%`
                    : 'Unavailable',
            );
        } else {
            text('temperature', '—');
            text('condition', 'Observation unavailable');
            text('wind', '—');
            text('humidity', '—');
            text('observed', 'See the forecast alongside.');
        }
        const firstPeriod = d.forecast[0];
        text(
            'outlookTitle',
            firstPeriod
                ? `${periodLabel(firstPeriod)}: ${firstPeriod.condition?.trim() || 'Conditions unavailable'}`
                : 'Forecast',
        );
        text('summary', d.summary);
        $('proseUnits').hidden = d.units !== 'metric';
        text(
            'issued',
            `Forecast issued ${time(d.sources.forecast.issuedAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
        );
        renderAlerts(d);
        $('warnings').replaceChildren(...d.warnings.map((warning) => el('p', null, warning)));
        renderHours(d.hourly);
        $('days').replaceChildren();
        for (const period of d.forecast.filter((period) => period.isDaytime).slice(0, 4)) {
            const card = el('article', 'day');
            card.append(
                el('h4', null, periodLabel(period)),
                el('div', 'value', quantity(period.temperature)),
                el('p', null, period.condition?.trim() || 'Conditions unavailable'),
                el('p', null, `Wind ${period.wind || 'unavailable'}`),
            );
            $('days').append(card);
        }
    }
    // Identity of each alert within one list: its ID, or its event and effective time when it
    // has no ID. Null when that does not single out one alert. Event keys are counted for
    // alerts with IDs too, so an alert without one never matches on a shared event and time.
    function alertKeys(alerts: Alert[]) {
        const idKey = (alert: Alert) => JSON.stringify(['id', alert.id]);
        const eventKey = (alert: Alert) =>
            JSON.stringify(['event', alert.event, alert.effectiveAt]);
        const counts = new Map<string, number>();
        const count = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
        for (const alert of alerts) {
            if (alert.id) count(idKey(alert));
            count(eventKey(alert));
        }
        return alerts.map((alert) => {
            if (!alert.id && (!alert.event || !alert.effectiveAt)) return null;
            const key = alert.id ? idKey(alert) : eventKey(alert);
            return counts.get(key) === 1 ? key : null;
        });
    }
    // Every alert is rebuilt from the new report. When a refresh shows the same location,
    // only the open state and summary focus carry over to the matching alert.
    function renderAlerts(d: components['schemas']['WeatherReport']) {
        const from = displayedReport?.location;
        const sameLocation =
            from?.name === d.location.name &&
            from.cityId === d.location.cityId &&
            from.latitude === d.location.latitude &&
            from.longitude === d.location.longitude;
        const previous = sameLocation ? alertViews : [];
        const openKeys = new Set(previous.filter((v) => v.details.open).map((v) => v.key));
        const focusedKey = previous.find((v) => v.summary === document.activeElement)?.key;
        const keys = alertKeys(d.alerts);
        alertViews = d.alerts.map((alert, index) => {
            const key = keys[index] ?? null;
            const details = el('details', 'alert');
            const label = alert.headline || alert.event || 'Weather alert';
            const summary = el('summary', null, label);
            details.append(
                summary,
                el('pre', null, alert.description || ''),
                el('pre', null, alert.instruction || ''),
            );
            details.open = key !== null && openKeys.has(key);
            return { key, details, summary };
        });
        $('alerts').replaceChildren(...alertViews.map((v) => v.details));
        if (focusedKey) {
            alertViews.find((v) => v.key === focusedKey)?.summary.focus({ preventScroll: true });
        }
    }
    // The hours to show: from the first one, the period covering every third hour for a day.
    // Periods are placed by their start times, never by their position in the list, because
    // unusable hours are left out of it. `slots` holds each sampled time up to the last
    // period, including those no period covers; `run` changes wherever an hour is missing.
    function sampleHours(periods: components['schemas']['Period'][]) {
        const hourMs = 3600000;
        const stepMs = 3 * hourMs;
        let run = 0;
        const hours = periods
            .map((period) => ({ period, at: Date.parse(period.startsAt ?? '') }))
            .filter(({ at }) => !Number.isNaN(at))
            .sort((a, b) => a.at - b.at)
            .map((hour, index, all) => {
                const previous = all[index - 1];
                if (previous && hour.at - previous.at > hourMs) run += 1;
                return { ...hour, run };
            });
        const start = hours[0]?.at ?? 0;
        const end = hours.at(-1)?.at ?? 0;
        const slots = Array.from({ length: 8 }, (_, slot) => start + slot * stepMs).filter(
            (at) => hours.length > 0 && at < end + hourMs,
        );
        const samples = slots.flatMap((slotAt, slot) => {
            const hour = hours.find(({ at }) => at <= slotAt && slotAt < at + hourMs);
            return hour ? [{ ...hour, slot, offset: (hour.at - start) / stepMs }] : [];
        });
        return { samples, slots };
    }
    function renderHours(periods: components['schemas']['Period'][]) {
        $('chart').replaceChildren();
        $('hours').replaceChildren();
        const { samples, slots } = sampleHours(periods);
        if (!samples.length) {
            text('chart', 'Hourly forecast is unavailable.');
            return;
        }
        for (const [index, slot] of slots.entries()) {
            const period = samples.find((sample) => sample.slot === index)?.period;
            const startsAt = period?.startsAt ?? new Date(slot).toISOString();
            const cell = el('div', 'hour', time(startsAt, { hour: 'numeric' }));
            if (!period) {
                cell.append(el('strong', null, '—'), el('div', 'precip', 'Hour unavailable'));
                $('hours').append(cell);
                continue;
            }
            cell.append(
                el(
                    'strong',
                    null,
                    period.temperature ? `${Math.round(period.temperature.value)}°` : '—',
                ),
                el(
                    'div',
                    'precip',
                    period.precipitationProbabilityPercent === null
                        ? 'Precip. unknown'
                        : `${period.precipitationProbabilityPercent}% precip.`,
                ),
            );
            cell.title = period.condition?.trim() || 'Conditions unavailable';
            if (slots.length === 1) cell.append(el('span', 'note', cell.title));
            $('hours').append(cell);
        }
        const known = samples.flatMap(({ period, ...sample }) =>
            typeof period.temperature?.value === 'number'
                ? [{ ...sample, value: period.temperature.value }]
                : [],
        );
        if (known.length < 2) return;
        const values = known.map((sample) => sample.value);
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 800 130');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', 'Hourly temperature trend');
        const low = Math.min(...values) - 3;
        const high = Math.max(...values) + 3;
        const points = known.map((sample) => ({
            ...sample,
            x: 50 + sample.offset * 100,
            y: 105 - ((sample.value - low) / (high - low)) * 80,
        }));
        // A line joins neighbouring samples only when no hour between them is missing.
        const segments: (typeof points)[] = [];
        for (const point of points) {
            const segment = segments.at(-1);
            const last = segment?.at(-1);
            if (segment && last?.run === point.run && last.slot + 1 === point.slot) {
                segment.push(point);
            } else {
                segments.push([point]);
            }
        }
        for (const segment of segments) {
            const [first, last] = [segment[0], segment.at(-1)];
            if (!first || !last || first === last) continue;
            const area = document.createElementNS(ns, 'path');
            area.setAttribute(
                'd',
                `M${first.x} 130 L${segment.map(({ x, y }) => `${x} ${y}`).join(' L')} L${last.x} 130 Z`,
            );
            area.setAttribute('fill', 'var(--brand-soft)');
            svg.append(area);
            const line = document.createElementNS(ns, 'polyline');
            line.setAttribute('points', segment.map(({ x, y }) => `${x},${y}`).join(' '));
            line.setAttribute('fill', 'none');
            line.setAttribute('stroke', 'var(--accent)');
            line.setAttribute('stroke-width', '2.5');
            svg.append(line);
        }
        for (const { x, y } of points) {
            const dot = document.createElementNS(ns, 'circle');
            dot.setAttribute('cx', String(x));
            dot.setAttribute('cy', String(y));
            dot.setAttribute('r', '4');
            dot.setAttribute('fill', 'var(--accent)');
            svg.append(dot);
        }
        $('chart').append(svg);
    }
    updateExample();
}
