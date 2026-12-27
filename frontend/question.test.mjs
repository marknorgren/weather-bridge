import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cityVocabulary, questionPlanner } from './question.ts';

const rows = JSON.parse(await readFile(new URL('../data/cities.json', import.meta.url), 'utf8'));
const plan = questionPlanner(cityVocabulary(rows));

test('state aliases stay in entry pairs across vocabulary serialization', () => {
    const vocabulary = JSON.parse(
        JSON.stringify(
            cityVocabulary([
                { name: 'Seattle', asciiName: 'Seattle', state: 'WA', stateName: 'Washington' },
            ]),
        ),
    );
    assert.deepEqual(vocabulary.states, [
        ['washington', 'WA'],
        ['wa', 'WA'],
    ]);
    const read = questionPlanner(vocabulary);
    assert.equal(read('Weather in Seattle, Washington', 'us').city, 'Seattle, WA');
    assert.equal(read('Weather in Seattle, WA', 'us').city, 'Seattle, WA');
});

test('an hourly question with alerts makes two focused requests, retaining the stated units', () => {
    const q = plan(
        'Will it rain in Seattle, WA over the next six hours? Any alerts? In Celsius.',
        'us',
    );
    assert.equal(q.city, 'Seattle, WA');
    assert.equal(q.units, 'metric');
    assert.deepEqual(q.tools, ['get_hourly_forecast', 'get_active_alerts']);
    assert.deepEqual(q.when, { kind: 'hours', hours: 6 });
    assert.equal(q.focus, 'rain');
});

test('weather language and a city in any position resolve to the smallest useful tool', () => {
    for (const [input, city, name] of [
        ['What’s it like in Salt Lake City, Utah right now?', 'Salt Lake City, UT', 'get_weather'],
        ['Show me the hourly forecast for Portland OR', 'Portland, OR', 'get_hourly_forecast'],
        ['Any flood warnings near St. Louis, MO?', 'St. Louis, MO', 'get_active_alerts'],
        [
            'Will I need an umbrella in Seattle in the next 3 hours?',
            'Seattle',
            'get_hourly_forecast',
        ],
        ['Tell me about tomorrow’s weather in O’Fallon, Missouri', "O'Fallon, MO", 'get_weather'],
        ['SAN FRANCISCO ca weather today', 'San Francisco, CA', 'get_weather'],
        ['How hot will Austin, TX get tomorrow?', 'Austin, TX', 'get_weather'],
        ['Seattle, WA — what’s the temperature right now?', 'Seattle, WA', 'get_weather'],
        ['Are there active alerts in Springfield?', 'Springfield', 'get_active_alerts'],
        ['Is it raining in Washington, D.C. right now?', 'Washington, DC', 'get_weather'],
        ['What’s the humidity in Seattle?', 'Seattle', 'get_weather'],
        ['What is the wind speed in New York City, NY?', 'New York City, NY', 'get_weather'],
        ['How cold will it be in Denver, CO tonight?', 'Denver, CO', 'get_weather'],
        ['Do I need a jacket in Boise ID tomorrow morning?', 'Boise, ID', 'get_hourly_forecast'],
        ['What time does the rain start in Seattle?', 'Seattle', 'get_hourly_forecast'],
        ['How windy will Seattle be at 4 pm today?', 'Seattle', 'get_hourly_forecast'],
        [
            'If I go for a walk this afternoon in Seattle, will it rain?',
            'Seattle',
            'get_hourly_forecast',
        ],
    ]) {
        const result = plan(input, 'metric');
        assert.equal(result.city, city, input);
        assert.deepEqual(result.tools, [name], input);
        assert.equal(result.units, 'metric', input);
    }
});

test('refuses to silently substitute a city, a date or a different measurement', () => {
    for (const input of [
        'How cold is it near me?',
        'Tell me a joke about Seattle',
        'What is the weather in Seattle and Miami?',
        'Will it rain in Seattle in the next 25 hours?',
        'Weather for Seattle last week',
        'How much did it snow yesterday in Denver?',
        'What is the UV index in Seattle?',
        'Weather for London, UK?',
        'Weather in Portland, ZZ?',
        'Weather in Paris, France?',
        'Can I drive safely to Seattle?',
        'Seattle <script>alert("hello")</script> weather',
        'Weather in Seattle' + 'x'.repeat(240),
    ]) {
        const result = plan(input, 'us');
        assert.ok(result.problem, input);
        assert.equal(result.tools, undefined, input);
    }
});

test('the units in the question override the selected default and the city remains unresolved', () => {
    const result = plan('How warm is it in Springfield in Fahrenheit?', 'metric');
    assert.equal(result.city, 'Springfield');
    assert.equal(result.units, 'us');
    assert.deepEqual(result.tools, ['get_weather']);
    assert.deepEqual(result.when, { kind: 'now' });
    assert.equal(plan('Will it rain tomorrow in Seattle?', 'us').when.day, 1);
});

test('ordinary date phrases pick the correct local forecast window', () => {
    for (const [input, kind] of [
        ['Is it going to snow in Salt Lake City this weekend?', 'weekend'],
        ['Seattle’s 5-day forecast, please.', 'days'],
        ['What are the highs and lows for the next three days in Flagstaff?', 'days'],
        ['How warm will it be in Boise, ID on Friday?', 'weekday'],
        ['What will the weather look like tomorrow in Seattle?', 'day'],
        ['What’s the forecast for 15:00 in Seattle?', 'clock'],
        ['Will there be rain in downtown Seattle in the next 60 minutes?', 'hours'],
        ['Any rain in the next couple of hours in Seattle?', 'hours'],
    ])
        assert.equal(plan(input, 'us').when?.kind, kind, input);
    for (const input of [
        'Seattle 10-day forecast',
        'Will it rain in Portland, OR in the next 48 hours?',
        'Seattle weather in 3 weeks',
        'Will it rain in Paris, France on Friday?',
        'Seattle weather in 0 hours',
        'Weather in Seattle on January 24',
        'What’s the weather in Boston, UK?',
        'How many inches of snow will it get in Denver?',
    ]) {
        assert.ok(plan(input, 'us').problem, input);
    }
});

test('a missing location prompts for a city, preserving ordinary units and time language', () => {
    for (const q of [
        'How cold is it near me?',
        'Will it rain tomorrow?',
        'What is the weather this evening?',
    ]) {
        assert.equal(plan(q, 'us').needsCity, true, q);
    }
    for (const text of [
        'Seattle, in the next hour',
        'Seattle in Celsius',
        'Seattle, in Fahrenheit',
    ]) {
        assert.equal(plan('Is it going to rain in ' + text + '?', 'us').city, 'Seattle', text);
    }
    assert.equal(plan('Any weather alerts in Indianapolis, in?', 'us').city, 'Indianapolis, IN');
    assert.deepEqual(plan('Are there any rain alerts in Seattle?', 'us').tools, [
        'get_active_alerts',
    ]);
    assert.ok(plan('How was the weather in Seattle last Tuesday?', 'us').problem);
    assert.ok(plan('How many inches of rain are expected in Seattle?', 'us').problem);
    assert.ok(plan('How much rain in Seattle?', 'us').problem);
    assert.deepEqual(plan('When will it rain in Seattle today?', 'us').when, { kind: 'today' });
    assert.deepEqual(plan('Hourly forecast for Seattle today?', 'us').tools, [
        'get_hourly_forecast',
    ]);
});

test('a city name cannot introduce weather words or change the requested time', () => {
    for (const row of rows) {
        const city = row.name + ', ' + row.state;
        const request = plan('What is the weather in ' + city + ' right now?', 'us');
        assert.equal(request.city, city, city);
        assert.equal(request.focus, 'weather', city);
        assert.equal(request.when.kind, 'now', city);
    }
    assert.equal(plan('Will it rain in Hot Springs, AR tomorrow?', 'us').focus, 'rain');
    assert.equal(plan('What time is sunrise in Phoenix, AZ?', 'us').tools, undefined);
    assert.equal(plan('When does the sun set in Sunrise, FL?', 'us').tools, undefined);
});

test('common shorthand and relative time phrases keep the time the user asked for', () => {
    for (const [text, when] of [
        ['Will it rain in Seattle for the next 6hrs?', { kind: 'hours', hours: 6 }],
        ['Forecast for Portland, ME over 24h?', { kind: 'hours', hours: 24 }],
        ['When will it start snowing in Denver?', { kind: 'hours', hours: 24 }],
        ['When will it stop raining in Seattle today?', { kind: 'today' }],
        ['How warm will it be in Seattle in 2 days?', { kind: 'day', day: 2, night: false }],
        [
            'What is the forecast in Seattle the day after tomorrow?',
            { kind: 'day', day: 2, night: false },
        ],
        ['Will it rain the next couple of days in Seattle?', { kind: 'days', days: 2 }],
    ])
        assert.deepEqual(plan(text, 'us').when, when, text);
    for (const text of [
        'Weather in Seattle in 48h',
        'Weather tomorrow and Wednesday in Seattle',
        'Weather in Seattle in 9 days',
        'Seattle weather on Friday and Saturday',
        'Seattle weather on Friday morning',
        'Seattle weather on Tuesday at 4 pm',
        'Forecast for Seattle before 5pm',
        'Seattle weather in 55min',
    ])
        assert.ok(plan(text, 'us').problem, text);
    assert.equal(plan('Forecast for Seattle in C', 'us').units, 'metric');
    assert.equal(plan('When will it stop raining in Seattle?', 'us').ending, true);
});
