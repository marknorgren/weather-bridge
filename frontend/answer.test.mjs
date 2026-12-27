import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, alertSummary } from './answer.ts';

const time = Date.parse('2026-12-28T01:00:00Z'); // Sunday, 5 PM in Seattle
const stamp = (offset) => new Date(time + offset * 3600000).toISOString();
const period = (offset, extra = {}) => ({
    startsAt: stamp(offset),
    endsAt: stamp(offset + 1),
    temperature: { value: 44 + offset, unit: '°F' },
    condition: 'Cloudy',
    precipitationProbabilityPercent: 10,
    wind: '7 mph NW',
    ...extra,
});
const base = {
    location: { name: 'Seattle, WA', timeZone: 'America/Los_Angeles' },
    assembledAt: stamp(0),
    units: 'us',
    warnings: [],
    alertsStatus: 'not-checked',
};
const rain = { focus: 'rain', when: { kind: 'hours', hours: 3 } };

test('the answer uses overlapping periods only, in city time, with an honest precipitation peak', () => {
    const result = describe(rain, {
        ...base,
        hourly: [
            period(-1, { condition: 'Rain', precipitationProbabilityPercent: 95 }),
            period(0),
            period(1, { condition: 'Light Rain', precipitationProbabilityPercent: 70 }),
            period(2),
            period(3, { condition: 'Rain', precipitationProbabilityPercent: 90 }),
        ],
    });
    assert.match(result.lead, /rain/i);
    assert.match(result.lead, /6 PM/);
    assert.match(result.detail, /70%/);
    assert.doesNotMatch(result.detail, /95%|90%|incomplete/);
    assert.equal(result.rows.length, 3);
    assert.equal(result.warning, undefined);
});

test('snow and missing quantities never become a chance of rain or an all clear', () => {
    const result = describe(rain, {
        ...base,
        hourly: [
            period(0, { condition: 'Snow', precipitationProbabilityPercent: 85 }),
            period(2, { precipitationProbabilityPercent: null }),
        ],
    });
    assert.doesNotMatch(
        result.lead,
        /will not rain|rain is likely|rain is forecast|will rain|no rain/i,
    );
    assert.match(result.detail, /precipitation/i);
    assert.match(result.warning, /incomplete/i);
    assert.equal(result.rows[1].chance, null);
    const missing = describe(rain, { ...base, hourly: [period(-1)] });
    assert.match(missing.lead, /unavailable/i);
    assert.equal(missing.rows.length, 0);
});

test('tomorrow follows the city calendar, never the client date or the first period', () => {
    const later = { focus: 'weather', when: { kind: 'day', day: 1, night: false } };
    const forecast = [
        period(-10, { isDaytime: true, name: 'Today', condition: 'Expired' }),
        period(2, { isDaytime: false, name: 'Tonight', condition: 'Cloudy' }),
        period(15, {
            isDaytime: true,
            name: 'Monday',
            condition: 'Sunshine',
            detail: 'Sunny skies all day.',
        }),
        period(39, { isDaytime: true, name: 'Tuesday', condition: 'Snow' }),
    ];
    const answer = describe(later, { ...base, forecast });
    assert.match(answer.lead + ' ' + answer.detail, /Sun/);
    assert.doesNotMatch(answer.lead + ' ' + answer.detail, /Expired|Tuesday|Cloudy|Snow/);
    assert.match(
        describe(later, { ...base, location: { timeZone: 'Bad/Zone' }, forecast }).lead,
        /unavailable/i,
    );
});

test('observation, forecast, individual measurements and alert status remain distinct', () => {
    const now = { focus: 'temperature', when: { kind: 'now' } };
    const data = { ...base, forecast: [period(0)], current: null };
    assert.match(describe(now, data).lead, /unavailable/i);
    data.current = {
        observedAt: stamp(-5),
        stale: true,
        temperature: { value: 0, unit: '°C' },
        condition: 'Cloudy',
        humidityPercent: 0,
    };
    const result = describe(now, data);
    assert.match(result.warning, /older|stale/i);
    assert.match(result.lead, /0°C/);
    assert.match(describe({ ...now, focus: 'humidity' }, data).lead, /0%/);
    assert.match(describe({ ...now, focus: 'wind' }, data).lead, /unavailable/i);
    assert.match(
        alertSummary({ alertsStatus: 'unavailable', alerts: [] }),
        /could not|unavailable/i,
    );
    assert.match(alertSummary({ alertsStatus: 'not-checked' }), /not checked/i);
    assert.match(alertSummary({ alertsStatus: 'checked', alerts: [] }), /no active/i);
    assert.match(
        alertSummary({ alertsStatus: 'checked', alerts: [{ event: 'Wind Advisory' }] }),
        /1 active/i,
    );
});

test('a weekend question selects only the requested future local dates including a night period', () => {
    const friday = { ...base, assembledAt: '2026-12-25T17:00:00Z' };
    const forecast = [
        period(-50, { isDaytime: true, condition: 'Friday only' }),
        period(-31, { isDaytime: true, condition: 'Saturday clouds' }),
        period(-21, { isDaytime: false, condition: 'Snow showers' }),
        period(-5, { isDaytime: true, condition: 'Sunday sun' }),
        period(5, { isDaytime: false, condition: 'Fog' }),
        period(18, { isDaytime: true, condition: 'Monday only' }),
    ];
    const result = describe({ focus: 'snow', when: { kind: 'weekend' } }, { ...friday, forecast });
    assert.equal(result.rows.length, 4);
    assert.match(result.lead, /snow/i);
    assert.match(result.lead, /Sat/);
    assert.doesNotMatch(JSON.stringify(result), /Friday only|Monday only/);
});

test('station humidity is rounded only for the reader, even when it is the subject', () => {
    const data = {
        ...base,
        current: {
            observedAt: stamp(0),
            stale: false,
            temperature: { value: 48, unit: '°F' },
            humidityPercent: 85.913626837241,
        },
    };
    const question = { focus: 'humidity', when: { kind: 'now' } };
    assert.equal(describe(question, data).lead, 'Humidity was 86%.');
    assert.match(describe({ ...question, focus: 'weather' }, data).detail, /Humidity 86%/);
    assert.equal(data.current.humidityPercent, 85.913626837241);
});

test('hourly answers use the current hour and stop at local midnight when asked about today', () => {
    const hourly = [
        period(0, { condition: 'Rain', precipitationProbabilityPercent: 80 }),
        period(1),
        period(7, { condition: 'Snow', precipitationProbabilityPercent: 100 }),
    ];
    const data = { ...base, assembledAt: stamp(0.7), hourly };
    const result = describe({ ...rain, when: { kind: 'today' } }, data);
    assert.equal(result.rows.length, 2);
    assert.match(result.lead, /this hour/);
    assert.doesNotMatch(result.detail, /100%/);
    assert.match(result.warning, /incomplete/);
    const noMention = describe(rain, { ...base, hourly: [period(0), period(1), period(2)] });
    assert.match(noMention.lead, /rain/i);
    assert.doesNotMatch(noMention.lead, /dry|will not/i);
});

test('the short answer uses the requested units while the NWS narrative stays verbatim', () => {
    const forecast = [
        period(15, {
            isDaytime: true,
            temperature: { value: 9.4, unit: '°C' },
            wind: '10 km/h W',
            condition: 'Light Rain',
            detail: 'High near 49. Light rain in the morning.',
        }),
    ];
    const when = { kind: 'day', day: 1, night: false };
    const report = { ...base, units: 'metric', forecast };
    const result = describe({ focus: 'temperature', when }, report);
    assert.match(result.lead, /9.4°C/);
    assert.equal(result.official, forecast[0].detail);
    assert.doesNotMatch(result.lead + result.detail, /near 49/);
    assert.match(describe({ focus: 'wind', when }, report).lead, /10 km\/h W/);
    assert.match(describe({ focus: 'rain', when }, report).lead, /light rain/i);
});

test('a question about rain ending finds a transition, never an invented stopping time', () => {
    const ending = { ...rain, ending: true };
    const wet = period(0, { condition: 'Light Rain' });
    const change = describe(ending, { ...base, hourly: [wet, period(1), period(2)] });
    assert.match(change.lead, /6 PM/);
    assert.doesNotMatch(change.lead, /will stop/);
    const gap = describe(ending, { ...base, hourly: [wet, period(2)] });
    assert.doesNotMatch(gap.lead, /7 PM/);
    assert.match(gap.lead, /end|break/i);
    const continual = describe(ending, {
        ...base,
        hourly: [wet, period(1, { condition: 'Rain' }), period(2, { condition: 'Light Rain' })],
    });
    assert.match(continual.lead, /end|break/i);
});
