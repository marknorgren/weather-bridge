import { curl, explorerPath, operations, restPath, showCode, toolCall } from './requests.js';
import { isRecord, readJson } from './mcp.js';
import type { Units, WeatherTool } from './question.ts';

export type Arguments = ({ city: string } | { cityId: number }) & { units: Units };

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, style = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    if (style) node.className = style;
    return node;
}

export function find<T extends HTMLElement = HTMLElement>(
    selector: string,
    root: ParentNode = document,
): T {
    const node = root.querySelector<T>(selector);
    if (!node) throw Error('Missing page element ' + selector);
    return node;
}

export function formatted(value: unknown) {
    return JSON.stringify(value, null, 2);
}

function state(target: HTMLElement, text: string, status = '') {
    target.textContent = text;
    target.dataset.state = status;
}

function showGet(node: HTMLElement, path: string) {
    const [endpoint, query] = path.split('?');
    const method = element('span', 'GET ', 'verb');
    const address = element('span', '', 'path');
    address.append(method, endpoint ?? '');
    node.append(address);
    for (const [i, param] of (query ?? '').split('&').entries()) {
        const [key, value] = param.split('=');
        const line = element('span', '', 'query');
        line.append(element('span', (i ? '&' : '?') + key + '=', 'param'), value ?? '');
        node.append(line);
    }
}

// A GET is an independent, opt-in replay. It never changes the answer, which
// records the MCP snapshot. Superseding the question also cancels its replays.
function enableReplay(pair: HTMLElement, path: string, signal: AbortSignal) {
    const button = find<HTMLButtonElement>('.run-rest', pair);
    const status = find('.http-state', pair);
    const result = find<HTMLDetailsElement>('.http-result', pair);
    button.addEventListener('click', () => void replay());
    async function replay() {
        if (button.disabled || signal.aborted) return;
        button.disabled = true;
        result.hidden = true;
        state(status, 'Running…');
        const start = performance.now();
        try {
            const response = await fetch(path, {
                signal: AbortSignal.any([signal, AbortSignal.timeout(55000)]),
                headers: { Accept: 'application/json' },
            });
            const body = await readJson(response);
            if (signal.aborted) return;
            if (!isRecord(body) || (response.ok ? !('data' in body) : !Array.isArray(body.errors)))
                throw Error('Unexpected REST response.');
            state(
                status,
                `HTTP ${response.status} · ${Math.round(performance.now() - start)} ms`,
                response.ok ? 'done' : 'error',
            );
            showCode(find('pre', result), formatted(body));
            result.hidden = false;
            result.open = true;
        } catch (error) {
            if (!signal.aborted)
                state(
                    status,
                    error instanceof Error ? error.message : 'Request failed. Retry.',
                    'error',
                );
        } finally {
            button.disabled = false;
        }
    }
}

export function appendExchange(
    name: WeatherTool,
    args: Arguments,
    id: number,
    signal: AbortSignal,
    preview = false,
) {
    const op = operations.find((item) => item.tool === name);
    if (!op) throw Error('No matching REST operation.');
    const trace = find('#trace');
    const num = trace.childElementCount + 1;
    const pair = find<HTMLTemplateElement>('#call-template').content.cloneNode(true);
    if (!(pair instanceof DocumentFragment)) throw Error('Invalid template.');
    const block = find('.call-pair', pair);
    const request = toolCall(id, name, args);
    const path = restPath(op, args);
    const rpc = find('.rpc', block);
    const command = find('.curl', block);
    const status = find('.tool-state', block);
    const run = find<HTMLButtonElement>('.run-rest', block);
    const result = find('.rpc-result', block);
    for (const side of ['mcp', 'rest'] as const) {
        const card = find('.' + side + '-card', block);
        const surface = side === 'mcp' ? 'MCP tool call' : 'REST request';
        card.setAttribute('aria-label', `${surface} ${num} · ${op.label}`);
        find('.step-name', card).textContent = `${String(num).padStart(2, '0')} · ${op.label}`;
        const copy = find('button.copy', card);
        const target = side === 'mcp' ? rpc : command;
        target.id = side + '-code-' + num;
        copy.dataset.copy = target.id;
        copy.setAttribute(
            'aria-label',
            (side === 'mcp' ? 'Copy call · JSON-RPC ' : 'Copy cURL request ') + num,
        );
        const edit = find<HTMLAnchorElement>('a.edit', card);
        edit.href = explorerPath(side, name, args);
        edit.setAttribute('aria-label', `Open in explorer · ${surface} ${num}`);
    }
    find('h3', block).textContent = name;
    showCode(find('.args', block), formatted(args));
    showCode(rpc, formatted(request));
    showCode(command, curl(location.origin, op, args));
    showGet(find('.get', block), path);
    state(status, preview ? 'Preview' : 'Calling…');
    state(find('.http-state', block), 'Not run');
    run.setAttribute('aria-label', 'Run GET · ' + op.label + ' ' + num);
    run.disabled = preview;
    if (!preview) enableReplay(block, path, signal);
    trace.append(block);
    const start = performance.now();
    return {
        request,
        received(body: unknown, problem?: string) {
            const elapsed = Math.round(performance.now() - start);
            state(status, problem || `Done · ${elapsed} ms`, problem ? 'error' : 'done');
            showCode(find('pre', result), formatted(body));
            result.hidden = false;
        },
        stopped(label: string) {
            state(status, label, 'error');
        },
    };
}
