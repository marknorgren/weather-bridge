import { isRecord } from './mcp.js';
import type { WeatherData } from './answer.ts';
import type { Arguments } from './exchange.ts';
import type { WeatherTool } from './question.ts';

type Match = { id: number; name: string; state: string };
type Failure = { code: string; detail: string; choices: Match[] };

function city(input: unknown): input is Match {
    return (
        isRecord(input) &&
        typeof input.id === 'number' &&
        Number.isSafeInteger(input.id) &&
        input.id > 0 &&
        typeof input.name === 'string' &&
        typeof input.state === 'string'
    );
}

const textOrNull = (value: unknown) => value === null || typeof value === 'string';
const numericOrNull = (value: unknown) =>
    value === null || (typeof value === 'number' && Number.isFinite(value));

function quantity(input: unknown) {
    return (
        input === null ||
        (isRecord(input) &&
            typeof input.value === 'number' &&
            Number.isFinite(input.value) &&
            typeof input.unit === 'string' &&
            input.unit.length > 0)
    );
}

function period(input: unknown) {
    return (
        isRecord(input) &&
        textOrNull(input.startsAt) &&
        textOrNull(input.endsAt) &&
        (input.isDaytime === null || typeof input.isDaytime === 'boolean') &&
        quantity(input.temperature) &&
        textOrNull(input.condition) &&
        textOrNull(input.detail) &&
        numericOrNull(input.precipitationProbabilityPercent) &&
        typeof input.wind === 'string'
    );
}

// Guard the fields used to make an assertion. For example, a successful HTTP
// transport with an unreadable alert collection must never yield “no alerts”.
function validData(input: unknown, name: WeatherTool, args: Arguments): input is WeatherData {
    if (
        !isRecord(input) ||
        input.units !== args.units ||
        typeof input.assembledAt !== 'string' ||
        !Number.isFinite(Date.parse(input.assembledAt)) ||
        !isRecord(input.location) ||
        typeof input.location.name !== 'string' ||
        typeof input.location.cityId !== 'number' ||
        !Number.isSafeInteger(input.location.cityId) ||
        input.location.cityId <= 0 ||
        !textOrNull(input.location.timeZone) ||
        !Array.isArray(input.warnings) ||
        !input.warnings.every((w) => typeof w === 'string')
    )
        return false;
    if ('cityId' in args && input.location.cityId !== args.cityId) return false;
    if (
        name !== 'get_active_alerts' &&
        (!Array.isArray(input.hourly) || !input.hourly.every(period))
    )
        return false;
    if (name === 'get_hourly_forecast') return input.alertsStatus === 'not-checked';
    if (input.alertsStatus !== 'checked' && input.alertsStatus !== 'unavailable') return false;
    if (
        !Array.isArray(input.alerts) ||
        !input.alerts.every(
            (alert) =>
                isRecord(alert) &&
                textOrNull(alert.event) &&
                textOrNull(alert.description) &&
                textOrNull(alert.headline) &&
                textOrNull(alert.instruction),
        )
    )
        return false;
    if (name === 'get_active_alerts') return true;
    const item = input.current;
    return (
        Array.isArray(input.forecast) &&
        input.forecast.every(period) &&
        (item === null ||
            (isRecord(item) &&
                typeof item.stale === 'boolean' &&
                typeof item.observedAt === 'string' &&
                typeof item.station === 'string' &&
                quantity(item.temperature) &&
                quantity(item.windSpeed) &&
                numericOrNull(item.humidityPercent) &&
                textOrNull(item.condition)))
    );
}

export function toolOutput(
    result: Record<string, unknown>,
    name: WeatherTool,
    args: Arguments,
): WeatherData | Failure {
    const content = result.structuredContent;
    if (isRecord(content)) {
        if (Array.isArray(content.errors)) {
            const first: unknown = content.errors[0];
            if (
                isRecord(first) &&
                typeof first.code === 'string' &&
                typeof first.detail === 'string'
            ) {
                const selectable =
                    first.code === 'AMBIGUOUS_CITY' || first.code === 'CITY_NOT_FOUND';
                return {
                    code: first.code,
                    detail: first.detail,
                    choices:
                        selectable && Array.isArray(first.choices)
                            ? first.choices.filter(city)
                            : [],
                };
            }
        } else if (
            (result.isError === false || result.isError === undefined) &&
            validData(content.data, name, args)
        ) {
            return content.data;
        }
    }
    return {
        code: 'Unreadable result',
        detail: 'The tool did not return a usable structured weather result. Try again.',
        choices: [],
    };
}
