import {
    bindTabs,
    curl,
    enableCopy,
    operations,
    restPath,
    showCode,
    toolCall,
} from './requests.js';

const $ = (id) => document.getElementById(id);
const text = (id, value) => {
    $(id).textContent = value;
};
const pretty = (value) => JSON.stringify(value, null, 2);
function element(tag, content) {
    const node = document.createElement(tag);
    node.textContent = content;
    return node;
}

const protocol = '2025-11-25';
let nextId = 0;
async function post(message, signal) {
    const response = await fetch('/mcp', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            'MCP-Protocol-Version': protocol,
        },
        body: JSON.stringify(message),
        signal,
    });
    if (!response.ok) throw Error(`MCP returned HTTP ${response.status}. Retry shortly.`);
    if (!('id' in message)) return;
    const body = await readJson(response);
    if (body?.id !== message.id) throw Error('MCP returned a mismatched request ID.');
    if (body.error) throw Error(body.error.message || 'MCP request failed.');
    if (!body.result) throw Error('MCP returned no result.');
    return { response, body };
}
async function readJson(response) {
    try {
        return await response.json();
    } catch (error) {
        if (error.name === 'TimeoutError' || error.name === 'AbortError') throw error;
        throw Error(`HTTP ${response.status} returned unreadable JSON. Retry shortly.`);
    }
}

async function discoverTools() {
    const signal = AbortSignal.timeout(15000);
    const init = await post(
        {
            jsonrpc: '2.0',
            id: ++nextId,
            method: 'initialize',
            params: {
                protocolVersion: protocol,
                capabilities: {},
                clientInfo: { name: 'weather-bridge-explorer', version: '0.1.0' },
            },
        },
        signal,
    );
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, signal);
    const { body } = await post({ jsonrpc: '2.0', id: ++nextId, method: 'tools/list' }, signal);
    const tools = body.result.tools;
    if (!Array.isArray(tools) || !tools.length) throw Error('No MCP tools were returned.');
    text('initialization-result', pretty(init.body.result));
    $('initialization').hidden = false;
    // Keep the same operation in the same position when switching interfaces.
    const order = (item) => (item.op ? operations.indexOf(item.op) : operations.length);
    return tools
        .map((tool) => ({
            name: tool.name,
            description: tool.description,
            schema: tool,
            input: tool.inputSchema,
            op: operations.find((op) => op.tool === tool.name),
        }))
        .sort((a, b) => order(a) - order(b));
}

async function discoverEndpoints() {
    const response = await fetch('/openapi.json', { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error(`OpenAPI returned HTTP ${response.status}.`);
    const spec = await readJson(response);
    return operations.map((op) => {
        const schema = spec.paths?.[op.path]?.get;
        if (!schema?.parameters) throw Error('The weather operations are missing from OpenAPI.');
        const params = schema.parameters.filter((p) => p.in === 'query');
        // The REST "q" parameter and the MCP "query" argument share one form value.
        const field = (p) => (p.name === 'q' ? 'query' : p.name);
        return {
            name: op.tool,
            op,
            schema,
            description: op.description,
            input: {
                properties: Object.fromEntries(params.map((p) => [field(p), p.schema])),
                required: params.filter((p) => p.required).map(field),
            },
        };
    });
}

// Each transport discovers its own schemas. Switching tabs keeps the draft, never a response.
const catalogs = new Map();
let mode;
let revision = 0;
let choices = [];
let active;
let selected;
let pending;
let reply;
let locationMode = 'city';
const draft = new Map([
    ['city', 'Seattle, WA'],
    ['units', 'us'],
    ['query', 'Springfield'],
]);

function readFragment() {
    const [tab, params] = location.hash.slice(1).split('?');
    const input = new URLSearchParams(params);
    const op = operations.find((entry) => entry.tool === input.get('tool'));
    if (op) {
        selected = op.tool;
        for (const name of ['city', 'cityId', 'units', 'query']) {
            if (input.has(name)) draft.set(name, input.get(name));
        }
        locationMode = input.has('cityId') ? 'cityId' : 'city';
    }
    void switchTab(tab === 'mcp' ? 'mcp' : 'rest');
}
async function switchTab(name) {
    const turn = ++revision;
    resetResult();
    mode = name;
    active = null;
    const mcp = mode === 'mcp';
    for (const id of ['rest', 'mcp']) {
        const current = id === name;
        $(id + '-tab').setAttribute('aria-selected', String(current));
        $(id + '-tab').tabIndex = current ? 0 : -1;
        $(id + '-panel').hidden = !current;
    }
    history.replaceState(null, '', '#' + name);
    $('workspace').hidden = true;
    $(name + '-panel').append($('workspace'));
    $('retry').hidden = true;
    $('connection').classList.remove('error');
    text('connection', mcp ? 'Discovering MCP tools…' : 'Reading OpenAPI…');
    if (!catalogs.has(name)) {
        const discovery = mcp ? discoverTools() : discoverEndpoints();
        catalogs.set(
            name,
            discovery.catch((error) => {
                catalogs.delete(name);
                throw error;
            }),
        );
    }
    try {
        const available = await catalogs.get(name);
        if (turn !== revision) return;
        choices = available;
        $('tool-list').replaceChildren();
        for (const item of choices) {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.tool = item.name;
            button.append(
                element('strong', item.schema.title || item.op?.label || item.name),
                element('code', mcp ? item.name : item.op.path),
            );
            button.addEventListener('click', () => choose(item));
            $('tool-list').append(button);
        }
        const first = mcp ? 'search_cities' : 'get_weather';
        choose(
            choices.find((item) => item.name === selected) ||
                choices.find((item) => item.name === first) ||
                choices[0],
        );
        text(
            'connection',
            mcp
                ? `${choices.length} tool${choices.length === 1 ? '' : 's'} discovered · /mcp`
                : `${choices.length} operations · OpenAPI 3.1`,
        );
        $('workspace').hidden = false;
    } catch (error) {
        if (turn !== revision) return;
        catalogs.delete(name);
        text('connection', error.name === 'TimeoutError' ? 'Discovery timed out.' : error.message);
        $('connection').classList.add('error');
        $('retry').hidden = false;
    }
}

function schemaType(schema, root) {
    // Resolve local definitions and optional values only. Never evaluate a schema pattern.
    const seen = new Set();
    while (schema && !seen.has(schema)) {
        seen.add(schema);
        if (schema.$ref?.startsWith('#/')) {
            schema = schema.$ref
                .slice(2)
                .split('/')
                .reduce((s, key) => s?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], root);
        } else if (schema.anyOf) {
            schema = schema.anyOf.find((s) => s.type !== 'null');
        } else return schema;
    }
    return { type: 'string' };
}

const labels = new Map([
    ['city', 'City'],
    ['cityId', 'City ID'],
    ['lat', 'Latitude'],
    ['lon', 'Longitude'],
    ['units', 'Units'],
    ['query', 'City or prefix'],
]);
const locationFields = ['city', 'cityId', 'lat', 'lon'];
function field(name, original, root) {
    const schema = schemaType(original, root);
    const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== 'null') : schema.type;
    const container = document.createElement('div');
    container.className = 'field';
    const label = element('label', labels.get(name) ?? name);
    label.htmlFor = 'argument-' + name;
    const input = document.createElement(schema.enum ? 'select' : 'input');
    input.id = label.htmlFor;
    input.name = name;
    input.required = root.required?.includes(name) ?? false;
    input.dataset.type = type || 'string';
    input.title = original.description || schema.description || '';
    if (schema.enum) {
        for (const value of schema.enum) {
            const option = element(
                'option',
                value === 'metric'
                    ? 'Metric · °C / km/h'
                    : value === 'us'
                      ? 'US · °F / mph'
                      : value,
            );
            option.value = value;
            input.append(option);
        }
    } else if (type === 'number' || type === 'integer') {
        input.type = 'number';
        input.step = type === 'integer' ? '1' : 'any';
        if (schema.minimum !== undefined) input.min = schema.minimum;
        if (schema.maximum !== undefined) input.max = schema.maximum;
    }
    input.value = draft.get(name) ?? original.default ?? schema.default ?? input.value;
    container.append(label, input);
    return container;
}

function choose(item) {
    active = item;
    selected = item.name;
    const mcp = mode === 'mcp';
    for (const button of $('tool-list').children)
        button.setAttribute('aria-pressed', String(button.dataset.tool === item.name));
    text('method', mcp ? (item.schema.annotations?.readOnlyHint ? 'Read-only' : 'Tool') : 'GET');
    text('tool-name', mcp ? item.name : item.op.path);
    text('tool-description', item.description || '');
    text('request-title', mcp ? 'JSON-RPC · tools/call' : 'Request · cURL');
    text('run-label', mcp ? 'Run tool' : 'Run request');
    text('schema-label', mcp ? 'Tool schema from this server' : 'OpenAPI operation');
    $('schema').parentElement.open = false;
    text('schema', pretty(item.schema));
    $('json-editor').hidden = !mcp;
    $('json-editor').open = false;
    $('use-json').checked = false;
    $('location-mode-field').hidden = !item.input.properties?.city;
    $('location-mode').value = locationMode;
    $('ambiguity').hidden = $('location-mode-field').hidden;
    $('fields').replaceChildren(
        ...Object.entries(item.input.properties || {}).map(([name, schema]) =>
            field(name, schema, item.input),
        ),
    );
    updateForm();
}

function fieldArguments() {
    const args = Object.create(null);
    for (const input of $('fields').querySelectorAll('input,select')) {
        if (input.disabled || !input.value.trim()) continue;
        const numeric = ['number', 'integer'].includes(input.dataset.type);
        const value = numeric ? Number(input.value) : input.value;
        if (numeric && !Number.isFinite(value))
            throw Error(`${input.name} must be a finite number.`);
        if (input.dataset.type === 'integer' && !Number.isSafeInteger(value))
            throw Error('Enter an exact city ID from city search.');
        args[input.name] = value;
    }
    return args;
}
function readArguments() {
    if (!$('use-json').checked) return fieldArguments();
    let args;
    try {
        args = JSON.parse($('arguments').value);
    } catch {
        throw Error('Enter valid JSON for the tool arguments.');
    }
    if (!args || Array.isArray(args) || typeof args !== 'object')
        throw Error('Arguments must be a JSON object.');
    if (typeof args.cityId === 'number' && !Number.isSafeInteger(args.cityId))
        throw Error('Enter an exact city ID from city search.');
    return args;
}
function preview(args) {
    const request =
        mode === 'mcp' ? toolCall(nextId + 1, active.name, args) : restPath(active.op, args);
    showCode(
        $('request'),
        mode === 'mcp' ? pretty(request) : curl(location.origin, active.op, args),
    );
    $('request-details').hidden = false;
    return request;
}
function updateForm() {
    resetResult();
    const json = $('use-json').checked;
    $('arguments').disabled = !json;
    $('location-mode').disabled = json;
    $('ambiguity').disabled = json;
    for (const input of $('fields').querySelectorAll('input,select')) {
        const isLocation = !$('location-mode-field').hidden && locationFields.includes(input.name);
        const visible =
            !isLocation ||
            (locationMode === 'coordinates'
                ? ['lat', 'lon'].includes(input.name)
                : locationMode === input.name);
        input.closest('.field').hidden = !visible;
        input.disabled = json || !visible;
        if (isLocation) input.required = visible;
    }
    try {
        const args = readArguments();
        if (!json) $('arguments').value = pretty(args);
        preview(args);
    } catch (error) {
        $('request-details').hidden = true;
        if (!json) status(error.message, true);
    }
}
function status(message, error = false) {
    text('call-status', message);
    $('call-status').classList.toggle('error', error);
}

function resetResult() {
    pending?.abort();
    pending = null;
    reply = null;
    $('run-tool').disabled = false;
    $('result').hidden = true;
    $('result-copy').hidden = true;
    $('view-response').hidden = true;
    $('full-message').hidden = true;
    $('rpc').checked = false;
    $('insight').replaceChildren();
    text('response-meta', '');
    text('waiting', 'Run the request to inspect the response.');
    status('');
}

function cityChoices(cities, args, fromSearch = false) {
    const target =
        active.name === 'search_cities'
            ? choices.find((item) => item.name === 'get_weather')
            : active;
    if (!target?.input.properties?.cityId) return;
    const list = document.createElement('div');
    list.className = 'city-choices';
    for (const city of cities) {
        if (!Number.isSafeInteger(city?.id) || city.id <= 0) continue;
        const name = `${city.name}, ${city.state}`;
        const button = element('button', name);
        button.type = 'button';
        button.append(element('code', 'ID ' + city.id));
        button.addEventListener('click', () => {
            locationMode = 'cityId';
            draft.set('cityId', String(city.id));
            draft.set('city', name);
            if (args.units === 'metric' || args.units === 'us') draft.set('units', args.units);
            choose(target);
            status(`${name} selected. Ready to run.`);
            $('run-tool').focus();
        });
        list.append(button);
    }
    if (!list.childElementCount) return;
    if (fromSearch)
        $('insight').append(element('p', 'Choose a city to prepare a weather request.'));
    $('insight').append(list);
}

// A successful transport is not proof of a complete weather report.
function explain(body, args, failed) {
    const box = $('insight');
    const error = body?.errors?.[0];
    if (error) {
        box.append(element('strong', error.code), element('p', error.detail));
        if (Array.isArray(error.choices)) cityChoices(error.choices, args);
        return;
    }
    if (failed) return;
    const data = body?.data;
    if (Array.isArray(data)) {
        if (data.length) cityChoices(data, args, true);
        else box.append(element('p', 'No city matches. Try a shorter prefix or add the state.'));
        return;
    }
    if (!data || typeof data !== 'object') return;
    if (data.location?.name) box.append(element('strong', data.location.name));
    const facts = [];
    if ('current' in data) {
        const current = data.current;
        if (!current) facts.push('Observation unavailable');
        else {
            const q = current.temperature;
            const temperature =
                typeof q?.value === 'number' ? `${q.value} ${q.unit}` : 'Temperature unavailable';
            facts.push(
                (current.stale ? 'Older observation' : 'Station observation') + ' · ' + temperature,
            );
        }
    }
    if (Array.isArray(data.hourly)) facts.push(data.hourly.length + ' hourly periods');
    if (data.alertsStatus === 'not-checked') facts.push('Alerts not checked');
    else if (data.alertsStatus === 'checked' && Array.isArray(data.alerts)) {
        const count = data.alerts.length;
        facts.push(count ? `${count} active alert${count === 1 ? '' : 's'}` : 'No active alerts');
    } else facts.push('Alerts unavailable');
    box.append(element('p', facts.join(' · ')));
    if (data.assembledAt) {
        const stamp = element('div', 'Report assembled ' + data.assembledAt);
        stamp.className = 'note';
        box.append(stamp);
    }
    if (Array.isArray(data.warnings))
        for (const warning of data.warnings) {
            const note = element('p', warning);
            note.className = 'warning';
            box.append(note);
        }
}
function displayResult() {
    showCode($('result'), pretty($('rpc').checked ? reply.body : reply.content));
}

async function run(event) {
    event.preventDefault();
    if (!active || pending) return;
    resetResult();
    const controller = new AbortController();
    pending = controller;
    $('run-tool').disabled = true;
    const mcp = mode === 'mcp';
    try {
        $('request-details').hidden = true;
        const args = readArguments();
        const request = preview(args);
        if (mcp) nextId = request.id;
        status(mcp ? 'Calling the MCP tool…' : 'Sending request…');
        text('waiting', 'Waiting for a response…');
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(55000)]);
        const start = performance.now();
        const responseData = mcp ? await post(request, signal) : await get(request, signal);
        if (pending !== controller) return;
        const { body, response } = responseData;
        const result = mcp ? body.result : body;
        const content = mcp ? (result.structuredContent ?? result) : result;
        const failed = mcp ? Boolean(result.isError) : !response.ok;
        const summary = mcp
            ? failed
                ? 'Tool returned an error. See the response.'
                : 'Tool completed.'
            : `HTTP ${response.status} ${response.statusText}`.trim();
        status(summary, failed);
        const details = [
            `HTTP ${response.status}`,
            Math.round(performance.now() - start) + ' ms',
            response.headers.get('cache-control'),
        ];
        if (mcp) details.push(`isError: ${failed}`);
        text('response-meta', details.filter(Boolean).join(' · '));
        text('waiting', '');
        reply = { body, content };
        $('full-message').hidden = !mcp;
        $('result-copy').hidden = false;
        $('view-response').hidden = false;
        $('result').hidden = false;
        displayResult();
        explain(content, args, failed);
    } catch (error) {
        if (pending !== controller) return;
        status(
            error.name === 'TimeoutError' ? 'Request timed out. Try again.' : error.message,
            true,
        );
        text('waiting', 'No response to show.');
    } finally {
        if (pending === controller) {
            pending = null;
            $('run-tool').disabled = false;
        }
    }
}

async function get(path, signal) {
    const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });
    const body = await readJson(response);
    if (!body || (response.ok ? !('data' in Object(body)) : !body.errors?.length)) {
        throw Error(`HTTP ${response.status} returned an unexpected response. Try again.`);
    }
    return { body, response };
}

$('fields').addEventListener('input', (event) => {
    draft.set(event.target.name, event.target.value);
    updateForm();
});
$('location-mode').addEventListener('change', () => {
    locationMode = $('location-mode').value;
    updateForm();
});
$('ambiguity').addEventListener('click', () => {
    locationMode = 'city';
    draft.set('city', 'Springfield');
    choose(active);
    status('Run the request to see how ambiguous names are handled.');
    $('run-tool').focus();
});
$('use-json').addEventListener('change', updateForm);
$('arguments').addEventListener('input', updateForm);
$('tool-form').addEventListener('submit', run);
$('view-response').addEventListener('click', () => {
    $('result-title').focus({ preventScroll: true });
    $('result-title').scrollIntoView({ block: 'start' });
});
$('rpc').addEventListener('change', displayResult);
$('retry').addEventListener('click', () => void switchTab(mode));
bindTabs([$('rest-tab'), $('mcp-tab')], (index) => void switchTab(index === 0 ? 'rest' : 'mcp'));
const endpoint = location.origin + '/mcp';
text('endpoint', endpoint);
text('http-config', pretty({ mcpServers: { 'weather-bridge': { url: endpoint } } }));
enableCopy(document);
window.addEventListener('hashchange', () => {
    // In-page navigation (such as the skip link) must leave the current draft intact.
    if (/^#(rest|mcp)(\?|$)/.test(location.hash)) readFragment();
});
readFragment();
