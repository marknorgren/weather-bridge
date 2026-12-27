import { alertSummary, describe, timestamp } from './answer.ts';
import type { WeatherData } from './answer.ts';
import type { Question } from './question.ts';
import { usesDaily } from './question.ts';
import { element } from './exchange.ts';

type Rows = ReturnType<typeof describe>['rows'];
function forecastTable(rows: Rows, question: Question) {
    const wind = question.focus === 'wind';
    const daily = usesDaily(question.when);
    const table = element('table', '', 'hour-table');
    table.createCaption().textContent =
        (daily ? 'Forecast periods' : 'Hourly forecast') + ' · local time';
    const head = table.createTHead().insertRow();
    for (const name of [
        daily ? 'Period' : 'Time',
        'Conditions',
        'Temp',
        wind ? 'Wind' : 'Precip.',
    ]) {
        const th = element('th', name, name === 'Conditions' ? 'hour-condition' : '');
        th.scope = 'col';
        head.append(th);
    }
    const body = table.createTBody();
    for (const [index, row] of rows.entries()) {
        const tr = body.insertRow();
        tr.hidden = index >= 6;
        tr.insertCell().textContent = row.time;
        tr.append(element('td', row.condition || '—', 'hour-condition'));
        tr.insertCell().textContent = row.temperature || '—';
        tr.insertCell().textContent = wind
            ? row.wind || '—'
            : row.chance === null
              ? '—'
              : row.chance + '%';
    }
    const box = element('div', '');
    box.append(table);
    if (rows.length > 6) {
        const expand = element('button', `Show all ${rows.length} periods`, 'more-hours');
        expand.setAttribute('aria-expanded', 'false');
        expand.addEventListener('click', () => {
            const open = expand.getAttribute('aria-expanded') === 'true';
            for (const [i, row] of Array.from(body.rows).entries()) row.hidden = open && i >= 6;
            expand.setAttribute('aria-expanded', String(!open));
            expand.textContent = open ? `Show all ${rows.length} periods` : 'Show fewer periods';
        });
        box.append(expand);
    }
    return box;
}

function alerts(box: HTMLElement, data: WeatherData, standalone: boolean) {
    const className =
        data.alertsStatus === 'unavailable'
            ? 'answer-warning'
            : standalone
              ? 'answer-lead'
              : 'alert-note';
    const failed = data.warnings.find((w) => w.startsWith('Alerts could not be checked.'));
    box.append(
        element(
            'p',
            data.alertsStatus === 'unavailable' && failed ? failed : alertSummary(data),
            className,
        ),
    );
    if (data.alertsStatus === 'checked') {
        for (const alert of data.alerts) {
            const notice = element('div', '', 'alert-text');
            notice.append(element('strong', alert.headline || alert.event || 'NWS alert'));
            if (alert.instruction) notice.append(element('p', alert.instruction));
            if (alert.description) {
                const more = element('details', '');
                more.append(
                    element('summary', 'Official description'),
                    element('p', alert.description),
                );
                notice.append(more);
            }
            box.append(notice);
        }
    }
}

// The answer is a snapshot of these calls, not a silently refreshing report.
export function addAnswer(box: HTMLElement, data: WeatherData, question: Question) {
    const separate = question.tools.includes('get_active_alerts');
    let partial = data.alertsStatus === 'unavailable';
    if ('hourly' in data) {
        const part = describe(question, data);
        box.append(element('p', part.label, 'answer-kind'));
        if (part.partial) partial = true;
        if (part.warning) box.append(element('p', part.warning, 'answer-warning'));
        box.append(element('p', part.lead, 'answer-lead'));
        if (part.detail) box.append(element('p', part.detail, 'explanation'));
        if (part.official) {
            const more = element('details', '', 'forecast-source');
            more.append(
                element('summary', 'NWS forecast · original units'),
                element('p', part.official, 'explanation'),
            );
            box.append(more);
        }
        if (part.rows.length) box.append(forecastTable(part.rows, question));
    }
    if (data.alertsStatus !== 'not-checked' || !separate)
        alerts(box, data, question.focus === 'alerts');
    for (const warning of data.warnings) {
        // Display the real outcome of the independent alert call, when requested.
        if (
            warning ===
            'This hourly forecast does not check alerts. Use /v1/alerts or get_active_alerts.'
        )
            continue;
        if (
            data.alertsStatus === 'unavailable' &&
            warning.startsWith('Alerts could not be checked.')
        )
            continue;
        partial = true;
        box.append(element('p', warning, 'answer-warning'));
    }
    const label =
        question.tools.length === 1
            ? 'NWS snapshot'
            : data.alertsStatus === 'not-checked'
              ? 'Hourly snapshot'
              : 'Alert check';
    box.append(element('p', label + ' · ' + timestamp(data, data.assembledAt), 'answer-source'));
    return partial;
}
