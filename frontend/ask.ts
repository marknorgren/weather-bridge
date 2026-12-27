import { questionPlanner } from './question.ts';
import type { Question, WeatherTool } from './question.ts';
import { discover, isRecord, post } from './mcp.js';
import { enableCopy } from './requests.js';
import { appendExchange, element, find } from './exchange.ts';
import type { Arguments } from './exchange.ts';
import { addAnswer } from './answer-view.ts';
import { windowLabel } from './answer.ts';
import { toolOutput } from './tool-output.ts';

declare const __CITY_VOCABULARY__: Parameters<typeof questionPlanner>[0];
const plan = questionPlanner(__CITY_VOCABULARY__);
const input = find<HTMLTextAreaElement>('#question');
const form = find<HTMLFormElement>('#ask-form');
const units = find<HTMLSelectElement>('#ask-units');
const answer = find('#answer');
const trace = find('#trace');
const status = find('#ask-status');
const submit = find('#ask-button');
const cancel = find('#cancel');
const jump = find('.answer-jump');
const title = () => find('h3', answer);

// Every edit, clear or new question invalidates the full previous exchange,
// including slow responses that finished just as the browser sent an abort.
let session = new AbortController();
let nextId = 0;
function showTrace(visible: boolean) {
    jump.hidden = !visible;
    find('#comparison').classList.toggle('only-answer', !visible);
}
function reset() {
    session.abort();
    session = new AbortController();
    answer.replaceChildren();
    trace.replaceChildren();
    showTrace(false);
    busy(false);
    return session.signal;
}
function busy(value: boolean) {
    submit.hidden = value;
    cancel.hidden = !value;
    answer.setAttribute('aria-busy', String(value));
}
function report(message: string, state = '') {
    status.textContent = message;
    status.dataset.state = state;
}
function resize() {
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 'px';
}
function parse() {
    const parsed = plan(
        input.value.replace(/[\n\r]/g, ' '),
        units.value === 'metric' ? 'metric' : 'us',
    );
    units.disabled = 'unitsInText' in parsed && parsed.unitsInText;
    units.title = units.disabled ? 'Units set in the question' : 'Temperature and wind units';
    if ('units' in parsed) units.value = parsed.units;
    return parsed;
}

function preview() {
    const signal = reset();
    resize();
    const question = parse();
    if ('problem' in question) {
        report('Enter a question to preview the requests.');
        answer.append(
            element('h3', 'Ask about the weather'),
            element('p', question.problem, 'explanation'),
        );
        return;
    }
    showTrace(true);
    const count = question.tools.length;
    report(`Preview · ${count} tool${count === 1 ? '' : 's'} · No requests sent`);
    const scope = question.focus === 'alerts' ? 'Active alerts' : windowLabel(question.when);
    const source =
        question.tools.length === 2
            ? 'the hourly forecast and active alerts'
            : question.focus === 'alerts'
              ? 'active alerts'
              : question.when.kind === 'now'
                ? 'the latest station reading'
                : 'the forecast';
    answer.append(
        element('h3', question.city),
        element('p', scope, 'answer-kind'),
        element('p', 'Ready to ask.', 'answer-lead'),
        element('p', `Select Ask to check ${source} and see the answer here.`, 'explanation'),
    );
    question.tools.forEach((name, index) =>
        appendExchange(
            name,
            { city: question.city, units: question.units },
            nextId + 3 + index,
            signal,
            true,
        ),
    );
}

function message(error: unknown) {
    if (error instanceof Error && error.name === 'TimeoutError')
        return 'Request timed out. Try again.';
    if (error instanceof TypeError)
        return 'Could not reach Weather Bridge. Check the connection and try again.';
    return error instanceof Error ? error.message : 'Weather is unavailable. Try again.';
}

function toolWarning(tool: WeatherTool, reason: string) {
    const prefix = 'Alerts could not be checked.';
    const detail =
        tool === 'get_active_alerts' && !reason.startsWith(prefix) ? prefix + ' ' + reason : reason;
    answer.append(element('p', detail, 'answer-warning'));
}

function askCity() {
    const followUp = element('form', '', 'ask-city');
    const label = element('label', 'U.S. city and state');
    const field = element('input', '');
    field.id = label.htmlFor = 'missing-city';
    field.placeholder = 'Seattle, WA';
    field.required = true;
    field.maxLength = 120;
    field.autocomplete = 'off';
    field.enterKeyHint = 'go';
    const check = element('button', 'Check weather', 'primary');
    followUp.append(label, field, check);
    answer.append(element('h3', 'Which city?'), followUp);
    report('Add a location to finish your question.');
    field.addEventListener('input', () => field.setCustomValidity(''));
    followUp.addEventListener('submit', (event) => {
        event.preventDefault();
        const city = field.value.trim();
        const question = input.value
            .trim()
            .replace(/[?.!]+$/, '')
            .replace(/\b(?:near me|here|where i (?:live|am))\b/i, '')
            .trim();
        const full = question + ' in ' + city + '?';
        const result = plan(
            full.replace(/[\n\r]/g, ' '),
            units.value === 'metric' ? 'metric' : 'us',
        );
        if ('problem' in result && (result.needsCity || full.length > input.maxLength)) {
            field.setCustomValidity(result.problem);
            field.reportValidity();
            return;
        }
        input.value = full;
        resize();
        form.requestSubmit();
    });
    field.focus();
}

type Candidate = { name: string; state: string; id: number };
function offerChoices(q: Question, cities: Candidate[], signal: AbortSignal) {
    title().textContent = 'Which city did you mean?';
    answer.append(element('p', 'Choose a match to retry by city ID.', 'explanation'));
    const list = element('div', '', 'city-choices user-choice');
    for (const city of cities) {
        const button = element('button', city.name + ', ' + city.state);
        button.append(element('code', 'ID ' + city.id));
        button.addEventListener('click', () => {
            if (!signal.aborted) void run(q, signal, city);
        });
        list.append(button);
    }
    answer.append(list);
    report('Choose a city to continue.');
    list.querySelector('button')?.focus({ preventScroll: true });
    list.scrollIntoView({ block: 'nearest' });
}

async function run(q: Question, signal: AbortSignal, choice?: Candidate) {
    const args: Arguments = choice
        ? { cityId: choice.id, units: q.units }
        : { city: q.city, units: q.units };
    const name = choice ? choice.name + ', ' + choice.state : q.city;
    const waiting = element('p', 'Checking the available tools…', 'explanation');
    answer.replaceChildren(element('h3', name), waiting);
    busy(true);
    report('Discovering MCP tools…', 'loading');
    let failed = false;
    let cityId = choice?.id;
    let completed = 0;
    let exchange: ReturnType<typeof appendExchange> | undefined;
    try {
        const { tools } = await discover(
            () => ++nextId,
            'weather-bridge-ask',
            AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        );
        if (signal.aborted) return;
        for (const tool of q.tools) {
            if (
                !tools.some(
                    (t) =>
                        t.name === tool &&
                        isRecord(t.annotations) &&
                        t.annotations.readOnlyHint === true,
                )
            ) {
                waiting.remove();
                failed = true;
                toolWarning(
                    tool,
                    `The server didn’t list ${tool} as read-only, so the browser skipped this call.`,
                );
                continue;
            }
            const step = appendExchange(tool, args, ++nextId, signal);
            exchange = step;
            showTrace(true);
            report(`Calling ${tool}…`, 'loading');
            waiting.textContent = 'Waiting for National Weather Service data…';
            try {
                const { body, result } = await post(
                    step.request,
                    AbortSignal.any([signal, AbortSignal.timeout(55000)]),
                );
                if (signal.aborted) return;
                waiting.remove();
                const output = toolOutput(result, tool, args);
                if ('code' in output) {
                    step.received(body, output.code);
                    failed = true;
                    if (output.choices.length) {
                        offerChoices(q, output.choices, signal);
                        return;
                    }
                    toolWarning(tool, output.detail);
                    if (
                        [
                            'CITY_NOT_FOUND',
                            'AMBIGUOUS_CITY',
                            'INVALID_LOCATION',
                            'OUTSIDE_COVERAGE',
                        ].includes(output.code)
                    )
                        break;
                } else {
                    if (cityId !== undefined && output.location.cityId !== cityId) {
                        step.received(body, 'Different city');
                        throw Error(
                            'The two tools returned different cities. Try the question with a state.',
                        );
                    }
                    cityId = output.location.cityId ?? undefined;
                    title().textContent = output.location.name;
                    step.received(body);
                    if (addAnswer(answer, output, q)) failed = true;
                    completed++;
                }
            } catch (error) {
                if (signal.aborted) return;
                failed = true;
                waiting.remove();
                step.stopped('Failed');
                toolWarning(tool, message(error));
            }
        }
        const count = trace.childElementCount;
        const summary = failed
            ? completed
                ? 'Partial answer'
                : 'Unable to complete the question'
            : 'Answer ready';
        report(
            `${summary} · ${count} MCP call${count === 1 ? '' : 's'}`,
            failed ? 'error' : 'done',
        );
    } catch (error) {
        if (signal.aborted) return;
        waiting.remove();
        answer.append(element('p', message(error), 'answer-warning'));
        report('MCP unavailable. Try again.', 'error');
    } finally {
        if (signal.aborted) exchange?.stopped('Canceled');
        else busy(false);
    }
}

form.addEventListener('submit', (event) => {
    event.preventDefault();
    const q = parse();
    const signal = reset();
    if ('problem' in q) {
        if (q.needsCity) {
            askCity();
            return;
        }
        answer.append(
            element('h3', 'Try another question'),
            element('p', q.problem, 'explanation'),
        );
        report(q.problem, 'error');
        input.focus();
        return;
    }
    void run(q, signal);
});
input.addEventListener('input', preview);
input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
    }
});
units.addEventListener('change', preview);
find('#clear').addEventListener('click', () => {
    input.value = '';
    preview();
    input.focus();
});
cancel.addEventListener('click', () => {
    session.abort();
    for (const button of trace.querySelectorAll<HTMLButtonElement>('.run-rest'))
        button.disabled = true;
    busy(false);
    answer.replaceChildren(element('h3', 'Question canceled.'));
    report('Canceled. Ask again when ready.');
    input.focus();
});

for (const button of document.querySelectorAll<HTMLButtonElement>('.ask-examples button')) {
    // A named link can prepare a question. Only a user action runs it.
    if (location.hash === '#' + button.id) input.value = button.value;
    button.addEventListener('click', () => {
        input.value = button.value;
        resize();
        form.requestSubmit();
    });
}
for (const button of jump.querySelectorAll('button')) {
    button.addEventListener('click', () => {
        const target = find(button.dataset.panel ?? '#answer');
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
    });
}
window.addEventListener('resize', resize);
enableCopy(document);
preview();
