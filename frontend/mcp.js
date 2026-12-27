// @ts-check
// This stateless server returns JSON on Streamable HTTP. The explorer and Ask
// use the same initialization, discovery and request-ID checks.
const protocol = '2025-11-25';

/** @param {Response} response @returns {Promise<unknown>} */
export async function readJson(response) {
    try {
        return await response.json();
    } catch (error) {
        if (
            error instanceof Error &&
            (error.name === 'TimeoutError' || error.name === 'AbortError')
        )
            throw error;
        throw Error(`HTTP ${response.status} returned unreadable JSON. Retry shortly.`);
    }
}

/** @param {object} message @param {AbortSignal} signal */
async function send(message, signal) {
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
    return response;
}

/** @param {unknown} value @returns {value is Record<string,unknown>} */
export function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {{id:number,method:string,jsonrpc:string,params?:object}} message @param {AbortSignal} signal */
export async function post(message, signal) {
    const response = await send(message, signal);
    const body = await readJson(response);
    if (!isRecord(body) || body.id !== message.id)
        throw Error('MCP returned a mismatched request ID.');
    if (body.error)
        throw Error(
            isRecord(body.error) && typeof body.error.message === 'string'
                ? body.error.message
                : 'MCP request failed.',
        );
    if (!isRecord(body.result)) throw Error('MCP returned no result.');
    return { response, body, result: body.result };
}

/** @param {()=>number} id @param {string} client @param {AbortSignal} signal */
export async function discover(id, client, signal) {
    const init = await post(
        {
            jsonrpc: '2.0',
            id: id(),
            method: 'initialize',
            params: {
                protocolVersion: protocol,
                capabilities: {},
                clientInfo: { name: client, version: '0.1.0' },
            },
        },
        signal,
    );
    await send({ jsonrpc: '2.0', method: 'notifications/initialized' }, signal);
    const listing = await post({ jsonrpc: '2.0', id: id(), method: 'tools/list' }, signal);
    const tools = listing.result.tools;
    if (
        !Array.isArray(tools) ||
        !tools.length ||
        !tools.every((t) => isRecord(t) && typeof t.name === 'string')
    ) {
        throw Error('No MCP tools were returned.');
    }
    return { server: init.result, tools: /** @type {Record<string,unknown>[]} */ (tools) };
}
