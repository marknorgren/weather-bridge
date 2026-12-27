import type { Question, Window } from './question.ts';
import { usesDaily, weekdays } from './question.ts';
import type { components } from './schema.d.ts';

type Schemas = components['schemas'];
type Period = Schemas['Period'];
export type WeatherData =
    | Schemas['WeatherReport']
    | Schemas['HourlyForecast']
    | Schemas['ActiveAlerts'];
type Row = {
    time: string;
    temperature: string;
    condition: string;
    wind: string;
    chance: number | null;
};
type Answer = {
    label: string;
    lead: string;
    detail: string;
    rows: Row[];
    official?: string;
    warning?: string;
    partial?: boolean;
};

const HOUR = 3600000;
const quantity = (q: Schemas['Quantity'] | null) =>
    q && Number.isFinite(q.value)
        ? String(q.value) + (q.unit.startsWith('°') ? '' : ' ') + q.unit
        : '';
const probability = (item: Period) => {
    const n = item.precipitationProbabilityPercent;
    return typeof n === 'number' && n >= 0 && n <= 100 ? n : null;
};

function zoneFor(data: WeatherData) {
    const zone = data.location.timeZone;
    if (!zone) return null;
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
    } catch {
        return null;
    }
}

export function timestamp(data: WeatherData, iso: string) {
    const time = Date.parse(iso);
    if (!Number.isFinite(time)) return 'Time unavailable';
    return new Intl.DateTimeFormat('en-US', {
        timeZone: zoneFor(data) ?? 'UTC',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
    }).format(time);
}

export function alertSummary(data: WeatherData) {
    if (data.alertsStatus === 'not-checked') return 'Alerts were not checked.';
    if (data.alertsStatus !== 'checked' || !Array.isArray(data.alerts))
        return 'Alerts could not be checked.';
    const count = data.alerts.length;
    return count === 0 ? 'No active alerts.' : `${count} active alert${count === 1 ? '' : 's'}.`;
}

function observation(question: Question, data: Schemas['WeatherReport']): Answer {
    const item = data.current;
    const label = 'Station observation';
    if (!item)
        return {
            label,
            lead: 'The station observation is unavailable.',
            detail: 'There is no current reading to report.',
            rows: [],
            partial: true,
        };
    const observed = Date.parse(item.observedAt);
    const stale =
        item.stale ||
        !Number.isFinite(observed) ||
        Date.parse(data.assembledAt) - observed > 2 * HOUR;
    const temp = quantity(item.temperature);
    const wind = quantity(item.windSpeed);
    const humidity =
        typeof item.humidityPercent === 'number' &&
        item.humidityPercent >= 0 &&
        item.humidityPercent <= 100
            ? Math.round(item.humidityPercent) + '%'
            : '';
    const readings = [
        { kind: 'temperature', value: temp, label: 'Temperature' },
        { kind: 'wind', value: wind, label: 'Wind speed' },
        { kind: 'humidity', value: humidity, label: 'Humidity' },
    ];
    const primary = readings.find((r) => r.kind === question.focus);
    const conditions = [temp, item.condition?.toLowerCase()].filter(Boolean).join(' and ');
    const lead = primary
        ? primary.value
            ? `${primary.label} was ${primary.value}.`
            : `${primary.label} is unavailable.`
        : conditions
          ? `The station reported ${conditions}.`
          : 'Station conditions are unavailable.';
    const other = readings
        .filter((r) => r !== primary && r.value && (primary || r.kind !== 'temperature'))
        .map((r) => r.label + ' ' + r.value);
    if (primary && item.condition) other.unshift(item.condition);
    const detail = [
        other.join(' · '),
        [item.station, timestamp(data, item.observedAt)].filter(Boolean).join(' · '),
    ]
        .filter(Boolean)
        .join('\n');
    return {
        label,
        lead,
        detail,
        rows: [],
        partial: stale || !(primary ? primary.value : conditions),
        warning: stale
            ? 'Older observation. This reading cannot establish current conditions.'
            : undefined,
    };
}

type Span = {
    start: number;
    end: number;
    item: Period;
    hour: number;
    day: number;
    weekday: number;
    time: string;
};
type ForecastWindow = Exclude<Window, { kind: 'now' }>;
const partHours = { morning: [6, 12], afternoon: [12, 18], evening: [18, 24] } as const;

// The host's calendar can differ from the city's by a day. Compare the local date
// fields, never the offset of the client or an assumed 24-hour local day.
function spans(periods: Period[], now: number, zone: string, daily: boolean): Span[] {
    const calendar = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        hourCycle: 'h23',
    });
    const clock = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric' });
    const local = (value: number) => {
        const parts = Object.fromEntries(
            calendar.formatToParts(value).map((p) => [p.type, Number(p.value)]),
        );
        return {
            date: Date.UTC(parts.year ?? 0, (parts.month ?? 0) - 1, parts.day),
            hour: parts.hour ?? 0,
        };
    };
    const today = local(now).date;
    const todayIndex = new Date(today).getUTCDay();
    const output: Span[] = [];
    for (const item of periods) {
        const start = Date.parse(item.startsAt ?? '');
        const end = Date.parse(item.endsAt ?? '');
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= now || end <= start)
            continue;
        const stamp = local(start);
        // A pre-dawn "Overnight" period is the preceding evening's forecast.
        const previous = daily && item.isDaytime === false && stamp.hour < 6;
        const day = (stamp.date - today) / (24 * HOUR) - (previous ? 1 : 0);
        const weekday = (todayIndex + day + 7) % 7;
        const periodLabel =
            weekdays[weekday]?.slice(0, 3) + (item.isDaytime === false ? ' night' : '');
        output.push({
            item,
            start,
            end,
            hour: stamp.hour,
            day,
            weekday,
            time: daily ? periodLabel : clock.format(start),
        });
    }
    return output.sort((a, b) => a.start - b.start);
}

function matches(span: Span, when: ForecastWindow, now: number) {
    if (when.kind === 'today') return span.day === 0;
    if (when.kind === 'hours') return span.start < now + when.hours * HOUR;
    if (when.kind === 'offset') {
        const target = now + when.hours * HOUR;
        return span.start <= target && span.end > target;
    }
    if (when.kind === 'days') return span.day >= 0 && span.day < when.days;
    if (when.kind === 'weekend') {
        // Only the remaining Saturday/Sunday of the current local week.
        const todayIndex = (span.weekday - span.day + 7) % 7;
        return (
            span.day >= 0 &&
            span.day < 7 &&
            (span.weekday === 6 || span.weekday === 0) &&
            (todayIndex !== 0 || span.day === 0)
        );
    }
    if (when.kind === 'weekday')
        return (
            span.day >= 0 &&
            span.day < 7 &&
            span.weekday === when.weekday &&
            span.item.isDaytime === !when.night
        );
    if (span.day !== when.day) return false;
    if (when.kind === 'clock') return span.hour === when.hour;
    if (when.kind === 'day') return when.both || span.item.isDaytime === !when.night;
    const [from, to] = partHours[when.part];
    return span.hour >= from && span.hour < to;
}

export function windowLabel(when: Window) {
    if (when.kind === 'now') return 'Latest observation';
    if (when.kind === 'today') return 'Rest of today';
    if (when.kind === 'hours') return when.hours === 1 ? 'Next hour' : `Next ${when.hours} hours`;
    if (when.kind === 'offset') return `In ${when.hours} hour${when.hours === 1 ? '' : 's'}`;
    if (when.kind === 'days') return when.days === 1 ? 'Today' : `Next ${when.days} days`;
    if (when.kind === 'weekend') return 'This weekend';
    if (when.kind === 'weekday')
        return (weekdays[when.weekday] ?? 'Forecast') + (when.night ? ' night' : '');
    const day = when.day > 1 ? `In ${when.day} days` : when.day ? 'Tomorrow' : 'Today';
    if (when.kind === 'day' && when.both) return day + ' · day and night';
    if (when.kind === 'day')
        return when.night ? (when.day ? day + ' · night' : 'Tonight') : day + ' · daytime';
    if (when.kind === 'part') return (when.day ? 'Tomorrow ' : 'This ') + when.part;
    return `${day} · ${when.hour % 12 || 12} ${when.hour >= 12 ? 'PM' : 'AM'} hour`;
}

// Keep categorical wording such as “chance” or “likely” and leave the exact
// condition visible in the table. Never turn a precipitation percentage into
// a prediction of a particular kind of precipitation.
function precipitationLead(condition: string, timing: string) {
    const simple =
        /^(?:(Slight Chance|Chance) )?((?:Light |Heavy )?(?:Rain|Snow|Drizzle|Flurries|Showers|Snow Showers|Rain Showers))( Likely)?$/i.exec(
            condition,
        );
    if (!simple?.[2]) return condition + ' ' + timing + '.';
    const phrase = simple[2].toLowerCase();
    if (simple[1]) return `There’s a ${simple[1].toLowerCase()} of ${phrase} ${timing}.`;
    const verb = phrase.endsWith('s') ? 'are' : 'is';
    return `${phrase.charAt(0).toUpperCase() + phrase.slice(1)} ${verb} ${simple[3] ? 'likely' : 'forecast'} ${timing}.`;
}

function summarize(
    question: Question,
    when: ForecastWindow,
    rows: Row[],
    selected: Span[],
    now: number,
): Answer {
    const first = rows[0];
    const last = selected.at(-1);
    const label = windowLabel(when);
    if (!first || !last) return unavailable(label);
    const gaps = selected.some((span, i) => i > 0 && selected[i - 1]?.end !== span.start);
    const short =
        (when.kind === 'hours' || when.kind === 'today') &&
        ((selected[0]?.start ?? Infinity) > now ||
            (when.kind === 'today' ? last.hour < 23 : last.end < now + when.hours * HOUR));
    const part =
        when.kind === 'part' &&
        (last.hour < partHours[when.part][1] - 1 ||
            (selected[0]?.hour ?? 0) > partHours[when.part][0]);
    const daily = usesDaily(when);
    const missing =
        when.kind === 'days'
            ? last.day < when.days - 1
            : when.kind === 'weekend'
              ? last.weekday !== 0
              : when.kind === 'day' && when.both && rows.length < 2;
    const warning =
        gaps || short || part || missing
            ? 'Coverage is incomplete. Only the available periods are shown.'
            : undefined;
    const peak = rows.reduce(
        (best, r) => ((r.chance ?? -1) > (best.chance ?? -1) ? r : best),
        first,
    );
    const at = (row: Row) =>
        daily
            ? 'on ' + row.time
            : row === first && (selected[0]?.start ?? now) < now
              ? 'this hour'
              : 'at ' + row.time;
    const chance =
        peak.chance === null
            ? 'No precipitation probabilities were supplied.'
            : `The highest ${daily ? '' : 'hourly '}chance of precipitation is ${peak.chance}%${peak.chance > 0 ? ' ' + at(peak) : ''}.`;
    const temps = selected
        .map((s) => s.item.temperature)
        .filter((q): q is Schemas['Quantity'] => q !== null && Number.isFinite(q.value));
    const values = temps.map((q) => q.value);
    const min = Math.min(...values),
        max = Math.max(...values);
    const unit = temps[0]?.unit;
    const range =
        unit && temps.every((q) => q.unit === unit)
            ? min === max
                ? `${min}${unit}`
                : `${min}–${max}${unit}`
            : '';
    let lead = range ? `Expect ${range}.` : 'Temperature forecast unavailable.';
    let detail = [first.condition, chance].filter(Boolean).join('. ');
    if (question.focus === 'rain' || question.focus === 'snow') {
        const wet =
            question.focus === 'snow'
                ? /\b(snow\w*|flurries|blizzard)\b/i
                : /\b(rain\w*|drizzle|showers?)\b/i;
        const mentions = (row: Row) =>
            wet.test(row.condition) &&
            !/\b(no|without)\b/i.test(row.condition) &&
            (question.focus === 'snow' ||
                !/\b(snow|sleet)\b/i.test(row.condition) ||
                /rain/i.test(row.condition));
        const index = rows.findIndex(mentions);
        const event = rows[index];
        if (event && question.ending) {
            // Only describe a transition between consecutive known periods.
            // A gap or a missing condition does not establish an end time.
            let change: Row | undefined;
            for (let i = index + 1; i < rows.length; i++) {
                const row = rows[i];
                if (!row?.condition || selected[i - 1]?.end !== selected[i]?.start) break;
                if (!mentions(row)) {
                    change = row;
                    break;
                }
            }
            lead = change
                ? `The forecast stops mentioning ${question.focus} ${at(change)}.`
                : `The forecast doesn’t show a clear end to the ${question.focus}.`;
        } else if (event) {
            const timing = at(event).replace(/^at /, 'around ');
            lead = precipitationLead(event.condition, timing);
        } else if (
            !warning &&
            rows.every(
                (r) =>
                    r.chance === 0 &&
                    r.condition &&
                    !/\b(snow|sleet|rain|showers?|storm|drizzle|hail|ice|fog|flurries|precipitation)\w*/i.test(
                        r.condition,
                    ),
            )
        ) {
            lead = 'The forecast looks dry.';
        } else {
            lead = `The forecast doesn’t mention ${question.focus}${warning ? ' in the available periods' : ''}.`;
        }
        detail = chance;
    } else if (question.focus === 'wind') {
        const wind = rows.find((row) => row.wind);
        lead = wind ? `Winds of ${wind.wind} ${at(wind)}.` : 'Wind forecast unavailable.';
        detail = 'See the wind forecast for each period below.';
    }
    return { label, lead, detail, rows, warning, partial: Boolean(warning) };
}

function unavailable(label: string): Answer {
    return {
        label,
        lead: 'Forecast unavailable for this time.',
        detail: 'Try another time. Some periods may be missing or already over.',
        rows: [],
        partial: true,
    };
}

export function describe(question: Question, data: WeatherData): Answer {
    const when = question.when;
    if (when.kind === 'now' && 'current' in data) return observation(question, data);
    const label = windowLabel(when);
    const zone = zoneFor(data);
    const now = Date.parse(data.assembledAt);
    if (!zone || !Number.isFinite(now) || when.kind === 'now') return unavailable(label);
    const daily = usesDaily(when);
    const periods =
        daily && 'forecast' in data ? data.forecast : 'hourly' in data ? data.hourly : [];
    const selected = spans(periods, now, zone, daily).filter((s) => matches(s, when, now));
    const first = selected[0]?.item;
    if (!first) return unavailable(label);
    if ((when.kind === 'day' && !when.both) || when.kind === 'weekday') {
        const temp = quantity(first.temperature);
        const chance = probability(first);
        const wind = first.wind ? 'Wind ' + first.wind : '';
        const outlook = first.condition ?? '';
        const focus = question.focus;
        let lead = [temp, outlook].filter(Boolean).join(' · ');
        let detail = [wind];
        if (focus === 'temperature' || focus === 'wind') {
            const measurement = focus === 'wind' ? wind : temp;
            const missing =
                focus === 'wind'
                    ? 'Wind forecast unavailable.'
                    : 'Temperature forecast unavailable.';
            lead = measurement
                ? focus === 'wind'
                    ? `Expect winds of ${first.wind}.`
                    : `Expect ${temp}.`
                : missing;
            detail = [outlook, focus === 'wind' ? temp : wind];
        } else if (focus === 'rain' || focus === 'snow') {
            lead = outlook || 'See the National Weather Service forecast for details.';
            detail = [temp, wind];
        }
        const missing = (focus === 'wind' && !wind) || (focus === 'temperature' && !temp);
        if (!temp && !outlook && !wind && !first.detail && chance === null)
            return unavailable(label);
        const summary = detail.filter(Boolean).join(' · ');
        return {
            label,
            lead: lead || 'See the available forecast below.',
            detail: [summary, chance !== null ? `${chance}% chance of precipitation.` : '']
                .filter(Boolean)
                .join('\n'),
            official: first.detail || undefined,
            partial: missing,
            rows: [],
        };
    }
    const rows = selected.map(({ time, item }) => ({
        time,
        temperature: quantity(item.temperature),
        condition: item.condition || item.detail || '',
        wind: item.wind,
        chance: probability(item),
    }));
    return summarize(question, when, rows, selected, now);
}
