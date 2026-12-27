import {
    bindTabs,
    cli,
    curl,
    enableCopy,
    explorerPath,
    operations,
    restPath,
    showCode,
    toolCall,
} from './requests.js';
import type { ExampleLocation } from './weather-page.ts';

/** Build examples locally. A link can prefill the explorer, never run it. */
export function mountQuickstart(doc: Document, origin: string) {
    function node(id: string) {
        const element = doc.getElementById(id);
        if (!element) throw new Error('Missing example element: ' + id);
        return element;
    }
    const tabs = Array.from(doc.querySelectorAll<HTMLButtonElement>('#formats [role=tab]'));
    const list = node('operations');
    const panel = node('example-panel');
    const example = node('example');
    const explorer = node('open-explorer');
    const json = node('jsonLink');
    let selected = 0;
    let format = 0;
    let place: ExampleLocation;
    const buttons = operations.map((op, index) => {
        const button = doc.createElement('button');
        const label = doc.createElement('strong');
        label.textContent = op.label;
        const path = doc.createElement('code');
        path.textContent = op.path;
        button.append(label, path);
        button.addEventListener('click', () => {
            selected = index;
            update();
        });
        list.append(button);
        return button;
    });
    function update() {
        const op = operations[selected];
        const tab = tabs[format];
        if (!op || !tab) return;
        tabs.forEach((button, index) => {
            button.tabIndex = index === format ? 0 : -1;
            button.setAttribute('aria-selected', String(index === format));
        });
        panel.setAttribute('aria-labelledby', tab.id);
        buttons.forEach((button, index) =>
            button.setAttribute('aria-pressed', String(index === selected)),
        );
        const { city, cityId, units } = place;
        const args =
            op.tool === 'search_cities'
                ? { query: city }
                : cityId !== undefined
                  ? { cityId, units }
                  : { city, units };
        const path = restPath(op, args);
        const mode = tab.dataset.format;
        const code =
            mode === 'mcp'
                ? JSON.stringify(toolCall(1, op.tool, args), null, 2)
                : mode === 'cli'
                  ? cli(op, args)
                  : curl(origin, op, args);
        const hasCity = Boolean(city);
        showCode(example, hasCity ? code : 'Enter a city above to build a request.');
        node('example-copy').toggleAttribute('disabled', !hasCity);
        json.hidden = !hasCity;
        explorer.hidden = !hasCity;
        json.setAttribute('href', path);
        explorer.setAttribute('href', explorerPath(mode === 'mcp' ? 'mcp' : 'rest', op.tool, args));
        node('example-description').textContent =
            mode === 'cli' ? 'Run with the weather-bridge binary on your PATH.' : op.description;
    }
    bindTabs(tabs, (index) => {
        format = index;
        update();
    });
    enableCopy(doc);
    return (current: ExampleLocation) => {
        place = current;
        update();
    };
}
