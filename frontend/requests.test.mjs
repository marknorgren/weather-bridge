import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { operations, restPath, curl, cli, toolCall, explorerPath } from './requests.js';

const origin = 'https://weather.example';
const spec = JSON.parse(await readFile(new URL('../openapi.json', import.meta.url), 'utf8'));

test('each example targets a generated read operation with its exact parameters', () => {
    const paths = Object.keys(spec.paths).filter((path) => path.startsWith('/v1/'));
    assert.deepEqual(operations.map((op) => op.path).sort(), paths.sort());
    for (const op of operations) {
        const contract = spec.paths[op.path].get;
        const args =
            op.tool === 'search_cities'
                ? { query: 'Portland, ME' }
                : { cityId: 5809844, units: 'metric' };
        const url = new URL(restPath(op, args), origin);
        assert.equal(url.pathname, op.path);
        assert.deepEqual(
            [...url.searchParams.keys()],
            op.tool === 'search_cities' ? ['q'] : ['cityId', 'units'],
        );
        for (const key of url.searchParams.keys())
            assert.ok(contract.parameters.some((p) => p.name === key));
        const rpc = toolCall(3, op.tool, args);
        assert.deepEqual(rpc, {
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: { name: op.tool, arguments: args },
        });
    }
});

test('quotes, option prefixes, Unicode and metacharacters stay in one argument', () => {
    const weather = operations.find((op) => op.tool === 'get_weather');
    const city = "--O'Fallon & ${HOME} $(printf test) – 東京";
    const args = { city, units: 'us' };
    const url = new URL(restPath(weather, args), origin);
    assert.deepEqual(Object.fromEntries(url.searchParams), args);
    const link = new URL(explorerPath('mcp', weather.tool, args), origin);
    assert.equal(link.pathname, '/developer');
    assert.equal(link.search, '');
    const [mode, query] = link.hash.split('?');
    assert.equal(mode, '#mcp');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(query)), {
        tool: 'get_weather',
        ...args,
    });
    const protectedValue = city.replaceAll("'", "'\\''");
    assert.ok(curl(origin, weather, args).includes(`'city=${protectedValue}'`));
    assert.ok(cli(weather, args).endsWith(`-- '${protectedValue}'`));
    assert.equal(
        cli(weather, { cityId: 5809844, units: 'metric' }),
        'weather-bridge weather --units metric --json --city-id 5809844',
    );
});
