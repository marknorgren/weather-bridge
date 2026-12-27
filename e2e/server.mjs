// An owned loopback origin for browser fixtures; this never calls NWS or production.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
    ['/', ['web/index.html', 'text/html']],
    ['/ask', ['web/ask.html', 'text/html']],
    ['/assets/ask.js', ['web/ask.js', 'text/javascript']],
    ['/assets/ask.css', ['web/ask.css', 'text/css']],
    ['/assets/mcp.js', ['frontend/mcp.js', 'text/javascript']],
    ['/developer', ['web/developer.html', 'text/html']],
    ['/assets/weather.js', ['web/weather.js', 'text/javascript']],
    ['/assets/developer.js', ['web/developer.js', 'text/javascript']],
    ['/assets/requests.js', ['frontend/requests.js', 'text/javascript']],
    ['/assets/bridge.css', ['web/bridge.css', 'text/css']],
    ['/assets/mark.svg', ['web/mark.svg', 'image/svg+xml']],
    ['/assets/golden-gate-bridge.svg', ['web/golden-gate-bridge.svg', 'image/svg+xml']],
    ['/assets/stone-arch-bridge.webp', ['web/stone-arch-bridge.webp', 'image/webp']],
    ['/assets/fremont-bridge.webp', ['web/fremont-bridge.webp', 'image/webp']],
    ['/assets/congress-avenue-bridge.webp', ['web/congress-avenue-bridge.webp', 'image/webp']],
    ['/assets/old-state-capitol.webp', ['web/old-state-capitol.webp', 'image/webp']],
    ['/assets/brooklyn-bridge.webp', ['web/brooklyn-bridge.webp', 'image/webp']],
    ['/assets/dusable-bridge.webp', ['web/dusable-bridge.webp', 'image/webp']],
    ['/assets/roberto-clemente-bridge.webp', ['web/roberto-clemente-bridge.webp', 'image/webp']],
    ['/assets/st-johns-bridge.webp', ['web/st-johns-bridge.webp', 'image/webp']],
    ['/assets/crescent-city-connection.webp', ['web/crescent-city-connection.webp', 'image/webp']],
    ['/assets/zakim-bridge.webp', ['web/zakim-bridge.webp', 'image/webp']],
    ['/assets/ben-franklin-bridge.webp', ['web/ben-franklin-bridge.webp', 'image/webp']],
    ['/assets/ambassador-bridge.webp', ['web/ambassador-bridge.webp', 'image/webp']],
    ['/assets/roebling-bridge.webp', ['web/roebling-bridge.webp', 'image/webp']],
    ['/assets/ravenel-bridge.webp', ['web/ravenel-bridge.webp', 'image/webp']],
    ['/openapi.json', ['openapi.json', 'application/json']],
]);
const server = createServer(async (request, response) => {
    const file = files.get(new URL(request.url, 'http://localhost').pathname);
    if (!file) return response.writeHead(404).end();
    try {
        const body = await readFile(new URL('../' + file[0], import.meta.url));
        response.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-store' }).end(body);
    } catch {
        response.writeHead(500).end();
    }
});
server.listen(4179, '127.0.0.1');
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close());
