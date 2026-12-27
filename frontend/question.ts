import type { components } from './schema.d.ts';

type City = components['schemas']['City'];
export type Units = components['schemas']['Units'];
export type WeatherTool = 'get_weather' | 'get_hourly_forecast' | 'get_active_alerts';
type Part = 'morning' | 'afternoon' | 'evening';
export type Window =
    | { kind: 'now' }
    | { kind: 'today' }
    | { kind: 'hours'; hours: number }
    | { kind: 'offset'; hours: number }
    | { kind: 'day'; day: number; night: boolean; both?: boolean }
    | { kind: 'days'; days: number }
    | { kind: 'weekday'; weekday: number; night: boolean }
    | { kind: 'weekend' }
    | { kind: 'part'; day: number; part: Part }
    | { kind: 'clock'; day: number; hour: number };

export type Question = {
    city: string;
    units: Units;
    unitsInText: boolean;
    focus: 'weather' | 'rain' | 'snow' | 'temperature' | 'wind' | 'humidity' | 'alerts';
    when: Window;
    ending?: boolean;
    tools: WeatherTool[];
};

export type Clarification = { problem: string; needsCity?: true };
type Vocabulary = { names: string[]; states: Record<string, string> };

// Build-time vocabulary only. Neither population nor a preferred city ID belongs in
// the language layer. The server resolves each name, including all ambiguous matches.
export function cityVocabulary(
    rows: Pick<City, 'name' | 'asciiName' | 'state' | 'stateName'>[],
): Vocabulary {
    const names = new Set<string>();
    const states: Record<string, string> = {};
    for (const row of rows) {
        names.add(row.name);
        if (fold(row.name) !== fold(row.asciiName)) names.add(row.asciiName);
        states[fold(row.stateName)] = row.state;
        states[fold(row.state)] = row.state;
    }
    return { names: [...names], states };
}

function fold(text: string) {
    return text
        .normalize('NFKD')
        .toLowerCase()
        .replace(/\p{M}/gu, '')
        .replace(/[.'‘’ʻʼ`]/gu, '')
        .replaceAll('-', ' ')
        .replace(/\b(?:st|ste|ft|mt)\b/g, (word) => {
            if (word === 'st') return 'saint';
            if (word === 'ste') return 'sainte';
            if (word === 'ft') return 'fort';
            return 'mount';
        });
}

const words = /[\p{L}\p{M}\d]+(?:[.'‘’ʻʼ-][\p{L}\p{M}\d]+)*/gu;
const common =
    /^(?:downtown|early|normal|nice|hope|spring|hurricane|cool|home|airport|rainbow|coats|beach|green|highland|west|bay|sunrise|fall|may|pleasant)$/i;

function cityReader(vocabulary: Vocabulary) {
    const originals = new Set(vocabulary.names);
    const names = new Map<string, string>();
    for (const name of vocabulary.names) {
        names.set(fold(name), name);
        names.set(name.toLowerCase(), name);
    }
    names.set('slc', 'Salt Lake City');
    names.set('sf', 'San Francisco');
    names.set('nyc', 'New York City');
    names.set('new york', 'New York City');
    const states = new Map(Object.entries(vocabulary.states));
    function lookup(raw: string) {
        if (originals.has(raw)) return raw;
        const phrase = raw.replace(/[’']s$/i, '');
        if (originals.has(phrase)) return phrase;
        return (
            names.get(raw.toLowerCase()) ??
            names.get(phrase.toLowerCase()) ??
            names.get(fold(phrase))
        );
    }

    return (input: string): { city: string; remainder: string } | Clarification => {
        const tokens = [...input.matchAll(words)];
        const matches = new Set<string>();
        let remainder = '',
            cursor = 0;
        for (let i = 0; i < tokens.length; i++) {
            const start = tokens[i];
            if (!start) continue;
            // Longest contiguous match wins, e.g. Salt Lake City before Lake City.
            let end = Math.min(i + 8, tokens.length);
            let name: string | undefined;
            for (; end > i; end--) {
                const last = tokens[end - 1];
                if (!last) continue;
                const stop = last.index + last[0].length;
                const raw = input.slice(start.index, stop);
                // Some names in the city index end with a parenthetical qualifier.
                name = lookup(raw.includes('(') && input[stop] === ')' ? raw + ')' : raw);
                if (name) break;
            }
            const last = tokens[end - 1];
            if (!name || !last) continue;
            const next = tokens[end];
            const comma =
                next && input.slice(last.index + last[0].length, next.index).includes(',');
            let state: string | undefined;
            if (next) {
                for (let size = Math.min(3, tokens.length - end); size > 0; size--) {
                    const phrase = tokens
                        .slice(end, end + size)
                        .map((t) => t[0])
                        .join(' ');
                    // “in the next hour” is not Indiana. Uppercase IN or a comma is explicit.
                    if (
                        phrase === 'in' &&
                        /^(?:the|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|celsius|fahrenheit|metric|°?[fc]|\d+)$/i.test(
                            tokens[end + 1]?.[0] ?? '',
                        )
                    )
                        continue;
                    if (!comma && /^(in|or|me|hi|ok|id|ar|oh|pa|ma)$/u.test(phrase)) continue;
                    const code = states.get(fold(phrase));
                    if (code) {
                        state = code;
                        end += size;
                        break;
                    }
                }
                if (
                    comma &&
                    !state &&
                    !/^(?:please|do|is|are|will|what|how|any|and|can|should|could|right|now|today|this|tomorrow|tonight|in|at|for|over|show|give|weather|forecast|next|when|tell|metric|celsius|fahrenheit)$/i.test(
                        next[0],
                    )
                ) {
                    return { problem: 'Use a U.S. city and state, such as Portland, OR.' };
                }
            }
            if (!state && name === 'Downtown') continue;
            if (
                !state &&
                common.test(name) &&
                !/^(?:in|for|near|at|around)$/i.test(tokens[i - 1]?.[0] ?? '')
            )
                continue;
            // “Hot Springs” and “Friday Harbor” are locations. Their words
            // must not influence the weather topic or the forecast window.
            const final = tokens[end - 1] ?? last;
            remainder += input.slice(cursor, start.index) + '<place>';
            cursor = final.index + final[0].length;
            matches.add(state ? name + ', ' + state : name);
            i = end - 1;
        }
        if (matches.size > 1)
            return { problem: 'Ask about one city at a time so each answer has one location.' };
        const city = [...matches][0];
        return city
            ? { city, remainder: remainder + input.slice(cursor) }
            : {
                  problem:
                      'Name a U.S. city in your question, such as Seattle, WA. You can also add a state to narrow it down.',
                  needsCity: true,
              };
    };
}

export const weekdays = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
];
const counts = [
    'zero',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
    'twelve',
];
const timeHelp =
    'Try now, tonight, a weekday, the weekend, the next 1–24 hours or up to 7 forecast days.';

function count(word: string) {
    if (/^\d+$/.test(word)) return Number(word);
    if (['an', 'a', 'next'].includes(word)) return 1;
    if (word === 'couple' || word === 'couple of') return 2;
    if (word === 'few') return 3;
    if (word === 'twenty four' || word === 'twenty-four') return 24;
    return counts.indexOf(word);
}

function timeWindow(phrase: string, focus: Question['focus']): Window | Clarification {
    const text = phrase
        .replace(/\b(\d+)\s*(?:hrs?|hours?|h)\b/g, '$1 hours')
        .replace(/\b(\d+)\s*mins?\b/g, '$1 minutes');
    if (
        /\b(yesterday|last (night|week|month|year|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|ago|weeks?|months?|years?|did it|was it|historical|past)\b/.test(
            text,
        ) ||
        /\b\d{1,4}[-/]\d{1,2}\b/.test(text) ||
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d/.test(
            text,
        )
    )
        return { problem: timeHelp };
    const day = /\bday after tomorrow\b/.test(text) ? 2 : /\btomorrow/.test(text) ? 1 : 0;
    const night = /\b(tonight|night|overnight|low)\b/.test(text);
    const words = text.split(/[^a-z]+/);
    const requested = weekdays.filter((name) => words.includes(name.toLowerCase()));
    if (requested.length > 1 || (day && requested.length) || (day && /\btoday\b/.test(text))) {
        return { problem: 'Ask about one day at a time, or try the next three days.' };
    }
    if (
        /\b(?:after|before|by|until|from|between)\s+(?:\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m|:)|noon|midnight)/.test(
            text,
        )
    ) {
        return {
            problem: 'Try a single local hour, such as 4 PM, or a span such as the next six hours.',
        };
    }
    if (/\bweekend\b/.test(text)) return { kind: 'weekend' };
    if (requested[0]) {
        if (/\b(morning|afternoon|evening|noon|midday|\d+(:\d+)?\s*[ap]\.?m|\d+:\d+)\b/.test(text))
            return {
                problem: 'Ask for a weekday or night, or use an hour within the next 24 hours.',
            };
        return { kind: 'weekday', weekday: weekdays.indexOf(requested[0]), night };
    }
    if (day === 2) return { kind: 'day', day, night };
    const dateRange = text.match(/\b(\d+|couple of|[a-z]+)[ -]days?\b/);
    if (dateRange?.[1] && !['the', 'all', 'this', 'to'].includes(dateRange[1])) {
        const days = count(dateRange[1]);
        if (/\bin $/.test(text.slice(0, dateRange.index)) || /\bdays? from now\b/.test(text)) {
            return days > 0 && days < 7 ? { kind: 'day', day: days, night } : { problem: timeHelp };
        }
        return days > 0 && days <= 7 ? { kind: 'days', days } : { problem: timeHelp };
    }
    if (/\bdays\b/.test(text)) return { problem: timeHelp };
    if (/\b60 minutes?\b/.test(text)) return { kind: 'hours', hours: 1 };
    if (/\bminutes?\b/.test(text)) return { problem: timeHelp };
    const explicit = text.match(/\b(\d+|couple of|twenty[ -]four|[a-z]+)[ -](?:hours?|hrs?)\b/);
    if (explicit?.[1] && !['by', 'per'].includes(explicit[1])) {
        const hours = count(explicit[1].replace(' of', ''));
        if (hours < 1 || hours > 24 || day) return { problem: timeHelp };
        const offset =
            explicit[1] !== 'next' &&
            (/\bin $/.test(text.slice(0, explicit.index)) || /\bfrom now\b/.test(text));
        return offset ? { kind: 'offset', hours } : { kind: 'hours', hours };
    }
    const clock = text.match(/\b(\d{1,2})(?::(\d\d))?\s*([ap])\.?m\b/);
    if (clock?.[1]) {
        const number = Number(clock[1]);
        if (number < 1 || number > 12 || Number(clock[2] ?? 0) > 59) return { problem: timeHelp };
        return { kind: 'clock', day, hour: (number % 12) + (clock[3] === 'p' ? 12 : 0) };
    }
    const military = text.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/);
    if (military) return { kind: 'clock', day, hour: Number(military[1]) };
    if (/\b(at|by|after|before)\s+\d/.test(text))
        return { problem: 'Give the local time with AM or PM, for example 4 PM tomorrow.' };
    if (/\b(noon|midday)\b/.test(text)) return { kind: 'clock', day, hour: 12 };
    for (const part of ['morning', 'afternoon', 'evening'] as const) {
        if (text.includes(part)) return { kind: 'part', day, part };
    }
    if (/\bhighs?\b/.test(text) && /\blows?\b/.test(text))
        return { kind: 'day', day, night: false, both: true };
    if (night) return { kind: 'day', day, night: true };
    const timing = /\b(hourly|hour by hour|what time|when|start|stop|end|let up)\b/.test(text);
    if (
        !day &&
        !timing &&
        (/\b(now|currently|current)\b/.test(text) ||
            (/\b(raining|snowing)\b/.test(text) && !/\b(will|later|today|soon)\b/.test(text)))
    )
        return { kind: 'now' };
    if (!day && /\btoday\b/.test(text) && (timing || focus === 'rain' || focus === 'snow'))
        return { kind: 'today' };
    if (day || /\b(today|daily|high)\b/.test(text)) return { kind: 'day', day, night: false };
    if (timing || /\b(later|soon)\b/.test(text)) return { kind: 'hours', hours: 24 };
    if (focus === 'rain' || focus === 'snow' || /\b(forecast|will|going to|umbrella)\b/.test(text))
        return { kind: 'hours', hours: 12 };
    return { kind: 'now' };
}

export function usesDaily(when: Window) {
    return (
        when.kind === 'day' ||
        when.kind === 'days' ||
        when.kind === 'weekend' ||
        when.kind === 'weekday'
    );
}

function questionFocus(text: string): Question['focus'] | null {
    if (/\b(humidity|humid)\b/.test(text)) return 'humidity';
    if (
        /\b(temperatures?|temps?|degrees?|cold|cool|hot|warm|freezing|jacket|coat|highs?|lows?)\b/.test(
            text,
        )
    )
        return 'temperature';
    if (
        /\b(rain(?:y|ing|s)?|wet|dry|drizzle|precipitation|showers?|umbrella|raincoat|raindrops)\b/.test(
            text,
        )
    )
        return 'rain';
    if (/\b(snow(?:y|ing|s)?|blizzard|sleet)\b/.test(text)) return 'snow';
    if (/\b(windy|winds?|breezy|gusts?)\b/.test(text)) return 'wind';
    if (
        /\b(weather|conditions?|forecast|hourly|like|look(?:ing)?|outside|outlook|clear|sunny|clouds?|cloudy|fog(?:gy)?|storm(?:y|s)?|thunderstorms?)\b/.test(
            text,
        )
    )
        return 'weather';
    return null;
}

export function questionPlanner(vocabulary: Vocabulary) {
    const readCity = cityReader(vocabulary);
    return (raw: string, defaultUnits: Units): Question | Clarification => {
        if (raw.length > 240 || /[<>{}\p{Cc}\p{Cf}]/u.test(raw))
            return { problem: 'Use a plain-text weather question of up to 240 characters.' };
        const input = raw.trim().replace(/\s+/g, ' ');
        const location = readCity(input);
        const text = ('problem' in location ? input : location.remainder)
            .toLowerCase()
            .replaceAll('’', "'");
        if (
            /\b(air quality|aqi|uv|pollen|sunrise|sunset|radar|tides?|lightning map|visibility|dew point|barometric|pressure|feels? like|wind chill|safe|safely|evacuate|inches|accumulation)\b/.test(
                text,
            )
        ) {
            return {
                problem:
                    'I can show station readings, forecasts and official alerts. Try asking about temperature, wind, rain or active warnings.',
            };
        }
        if (/\bhow much (?:rain|snow|precipitation)\b/.test(text))
            return {
                problem:
                    'I can show the chance of precipitation. Try asking when rain or snow is forecast.',
            };
        const alerts = /\b(alerts?|watch(?:es)?|warnings?|advisor(?:y|ies)|hazards?)\b/.test(text);
        const focus = questionFocus(text) ?? (alerts ? 'alerts' : null);
        if (!focus)
            return {
                problem: 'Try a weather question like “Will it rain in Seattle, WA tomorrow?”',
            };
        if ('problem' in location) return location;
        const onlyAlerts =
            alerts &&
            (focus === 'alerts' ||
                (/\b(wind|storm|snow|snowfall|rain|winter weather|weather|heat|tornado|thunderstorm|flood)\s+(warnings?|alerts?|watch(?:es)?|advisor(?:y|ies))\b/.test(
                    text,
                ) &&
                    !/\b(and|also|forecast|temperature)\b/.test(text)));
        const when = timeWindow(text, onlyAlerts ? 'alerts' : focus);
        if ('problem' in when) return when;
        if (focus === 'humidity' && when.kind !== 'now')
            return {
                problem:
                    'Humidity is available only for station observations. Ask for the current humidity.',
            };
        const metric = /\b(celsius|centigrade|metric|km\/h)\b|(?:°|\bin |\bdegrees )c\b/.test(text);
        const us = /\b(fahrenheit|mph|imperial)\b|(?:°|\bin |\bdegrees )f\b/.test(text);
        if (metric && us) return { problem: 'Please pick one unit system, Celsius or Fahrenheit.' };
        const units = metric ? 'metric' : us ? 'us' : defaultUnits;
        const tools: WeatherTool[] = [];
        if (onlyAlerts) {
            if (when.kind !== 'now' && !/\btoday\b/.test(text))
                return {
                    problem:
                        'I can check active alerts now. Ask about future conditions using a forecast.',
                };
            tools.push('get_active_alerts');
        } else if (when.kind === 'now' || usesDaily(when)) tools.push('get_weather');
        else {
            tools.push('get_hourly_forecast');
            if (alerts) tools.push('get_active_alerts');
        }
        return {
            city: location.city,
            ending: /\b(stop|end|ends|let up|clear up)\b/.test(text),
            focus: onlyAlerts ? 'alerts' : focus,
            units,
            unitsInText: metric || us,
            when,
            tools,
        };
    };
}
