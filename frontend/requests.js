// @ts-check
// Bundled on the weather page and imported as a native module by the explorer.
// Only these reviewed paths can be used for REST, never a URL from a schema or a link.
/** @typedef {{tool:string, path:string, label:string, command:string, description:string}} Operation */
/** @type {readonly Operation[]} */
export const operations = [
    {
        tool: 'get_weather',
        path: '/v1/weather',
        label: 'Weather report',
        command: 'weather',
        description: 'Station conditions, the forecast and official alerts.',
    },
    {
        tool: 'get_hourly_forecast',
        path: '/v1/forecast/hourly',
        label: 'Hourly forecast',
        command: 'hourly',
        description: 'Up to 24 forecast periods. Check each start time for gaps.',
    },
    {
        tool: 'get_active_alerts',
        path: '/v1/alerts',
        label: 'Active alerts',
        command: 'alerts',
        description: 'Official alerts and instructions, even if the forecast is unavailable.',
    },
    {
        tool: 'search_cities',
        path: '/v1/cities',
        label: 'City search',
        command: 'cities',
        description: 'Find a city by name or prefix and use its ID for a precise match.',
    },
];

/** @param {number} id @param {string} name @param {object} args */
export function toolCall(id, name, args) {
    return { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } };
}

/** Prefill a draft in the fragment. The explorer waits for an explicit run.
 * @param {'mcp'|'rest'} mode @param {string} tool @param {Record<string,string|number|undefined>} args */
export function explorerPath(mode, tool, args) {
    const params = new URLSearchParams({ tool });
    for (const [key, value] of Object.entries(args)) {
        if (value !== undefined) params.append(key, String(value));
    }
    return '/developer#' + mode + '?' + params;
}

/** @param {Operation} op @param {Record<string,string|number|undefined>} args */
function parameters(op, args) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(args)) {
        if (value === undefined) continue;
        params.set(op.tool === 'search_cities' && name === 'query' ? 'q' : name, String(value));
    }
    return params;
}

/** @param {Operation} op @param {Record<string,string|number|undefined>} args */
export function restPath(op, args) {
    return op.path + '?' + parameters(op, args);
}

/** One POSIX shell word, including names such as O'Fallon. @param {string} value */
function quote(value) {
    return "'" + value.replaceAll("'", "'\\''") + "'";
}

/** @param {string} origin @param {Operation} op @param {Record<string,string|number|undefined>} args */
export function curl(origin, op, args) {
    const lines = ['curl --get ' + quote(origin + op.path)];
    for (const [key, value] of parameters(op, args)) {
        lines.push('  --data-urlencode ' + quote(key + '=' + value));
    }
    return lines.join(' \\\n');
}

/** @param {Operation} op @param {{city?:string,cityId?:number,query?:string,units?:'metric'|'us'}} args */
export function cli(op, args) {
    const command = 'weather-bridge ' + op.command;
    if (op.tool === 'search_cities') return command + ' --json -- ' + quote(args.query ?? '');
    const flags = ' --units ' + (args.units === 'metric' ? 'metric' : 'us') + ' --json';
    return (
        command +
        flags +
        (args.cityId !== undefined ? ' --city-id ' + args.cityId : ' -- ' + quote(args.city ?? ''))
    );
}

/** Highlight short examples without interpreting any server text as markup.
 * @param {HTMLElement} node @param {string} code */
export function showCode(node, code) {
    if (code.length > 32000) {
        node.textContent = code;
        return;
    }
    const fragment = node.ownerDocument.createDocumentFragment();
    const tokens =
        /"(?:\\.|[^"\\])*"|'[^']*'|--[a-z-]+|\b(?:curl|weather-bridge|true|false|null|\d+)\b/g;
    let at = 0;
    for (const match of code.matchAll(tokens)) {
        fragment.append(code.slice(at, match.index));
        const span = node.ownerDocument.createElement('span');
        const word = match[0];
        at = match.index + word.length;
        span.className =
            code[at] === ':'
                ? 'key'
                : word.startsWith('"') || word.startsWith("'")
                  ? 'string'
                  : 'literal';
        span.textContent = word;
        fragment.append(span);
    }
    fragment.append(code.slice(at));
    node.replaceChildren(fragment);
}

/** @param {Document} doc */
export function enableCopy(doc) {
    const feedback = doc.getElementById('copy-status');
    if (!feedback) return;
    const view = doc.defaultView;
    if (!view) return;
    let timer = 0;
    // Ask creates paired snippets as each tool starts, including city retries.
    doc.addEventListener('click', async (event) => {
        const button =
            event.target instanceof view.Element ? event.target.closest('button[data-copy]') : null;
        if (!button) return;
        const target = doc.getElementById(button.getAttribute('data-copy') ?? '');
        if (!target?.textContent) return;
        view.clearTimeout(timer);
        try {
            await view.navigator.clipboard.writeText(target.textContent);
            feedback.textContent = 'Copied to clipboard';
        } catch {
            const details = target.closest('details');
            if (details) details.open = true;
            view.getSelection()?.selectAllChildren(target);
            feedback.textContent = 'Clipboard unavailable. Copy the selected text manually.';
        }
        timer = view.setTimeout(() => {
            feedback.textContent = '';
        }, 3000);
    });
}

/** @param {HTMLElement[]} tabs @param {(index:number)=>void} onSelect */
export function bindTabs(tabs, onSelect) {
    for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('click', () => onSelect(index));
        tab.addEventListener('keydown', (event) => {
            const next =
                event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? tabs.length - 1
                      : event.key === 'ArrowRight'
                        ? (index + 1) % tabs.length
                        : event.key === 'ArrowLeft'
                          ? (index + tabs.length - 1) % tabs.length
                          : null;
            if (next === null) return;
            event.preventDefault();
            onSelect(next);
            tabs[next]?.focus();
        });
    }
}
