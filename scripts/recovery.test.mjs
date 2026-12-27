import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from './recovery.mjs';

const now = 1797025880110;

function snapshot() {
    const report = {
        mode: 'running', reason: 'operator_resume', stopped: false,
        distributionEnabled: true, resumeConcurrency: 3,
    };
    return {
        'cloudformation describe-stacks': {
            StackStatus: 'UPDATE_COMPLETE', distribution: 'E123', concurrency: '3',
        },
        'cloudformation describe-stack-resource': 'schedule-123',
        'events describe-rule': { State: 'ENABLED', ScheduleExpression: 'rate(5 minutes)' },
        'logs filter-log-events': { events: [{ timestamp: now - 1000, message: JSON.stringify(report) }] },
        'lambda get-function-concurrency': { ReservedConcurrentExecutions: 3 },
        'cloudfront get-distribution': { enabled: true, status: 'Deployed' },
        'cloudwatch describe-alarms': ['guard-error', 'schedule-failure', 'invocation-spike', 'guard-missed'].map(name => ({
            AlarmName: 'weather-bridge-' + name, StateValue: 'OK',
        })),
    };
}

function read(data) {
    return inspect((service, operation, ...args) => {
        const key = service + ' ' + operation;
        assert.ok(Object.hasOwn(data, key), 'Unexpected AWS operation: ' + key);
        if (service === 'cloudfront') assert.ok(args.includes('E123'));
        if (service === 'events') assert.ok(args.includes('schedule-123'));
        return data[key];
    }, now);
}

test('consistent running evidence uses only read APIs', () => {
    assert.equal(read(snapshot()).status, 'running');
});

test('an interrupted deployment remains stopped, even after stack rollback', () => {
    const data = snapshot();
    data['cloudformation describe-stacks'].StackStatus = 'UPDATE_ROLLBACK_COMPLETE';
    data['logs filter-log-events'].events.push({ timestamp: now, message: JSON.stringify({
        mode: 'locked', reason: 'deployment_stop', stopped: true, distributionEnabled: false, resumeConcurrency: 3,
    }) });
    data['lambda get-function-concurrency'].ReservedConcurrentExecutions = 0;
    data['cloudfront get-distribution'].enabled = false;
    const result = read(data);
    assert.equal(result.status, 'locked');
    assert.equal(result.reason, 'deployment_stop');
    assert.match(result.next, /rollback/i);
});

test('budget locks and monitoring pauses never recommend deployment recovery', () => {
    for (const [mode, reason] of [['locked', 'budget_signal'], ['paused', 'monitoring_failure']]) {
        const data = snapshot();
        data['logs filter-log-events'].events[0].message = JSON.stringify({
            mode, reason, stopped: true, distributionEnabled: false, resumeConcurrency: 3,
        });
        data['lambda get-function-concurrency'].ReservedConcurrentExecutions = 0;
        data['cloudfront get-distribution'].enabled = false;
        assert.equal(read(data).status, mode);
        assert.doesNotMatch(read(data).next, /rollback|--resume/);
    }
});

test('missing, stale, contradictory and failed controls cannot report running', () => {
    for (const change of [
        d => { d['logs filter-log-events'].events = []; },
        d => { d['logs filter-log-events'].events[0].timestamp -= 900000; },
        d => { d['logs filter-log-events'].events[0].timestamp = now + 10000; },
        d => { d['logs filter-log-events'].events.push({ timestamp: now, message: '{"stopped":true}' }); },
        d => { d['logs filter-log-events'].events[0].message = 'malformed'; },
        d => { d['logs filter-log-events'].events[0].message = '{"mode":"running","reason":"ok\\nforged","stopped":false,"distributionEnabled":true,"resumeConcurrency":3}'; },
        d => { d['logs filter-log-events'].NextToken = 'more'; },
        d => { d['cloudwatch describe-alarms'].pop(); },
        d => { d['cloudwatch describe-alarms'][2].StateValue = 'ALARM'; },
        d => { d['cloudwatch describe-alarms'][3].StateValue = 'ALARM'; },
        d => { d['lambda get-function-concurrency'] = {}; },
        d => { d['cloudfront get-distribution'].status = 'InProgress'; },
        d => { d['events describe-rule'].State = 'DISABLED'; },
        d => { d['cloudformation describe-stacks'].StackStatus = 'UPDATE_IN_PROGRESS'; },
    ]) {
        const data = snapshot();
        change(data);
        assert.equal(read(data).status, 'hold');
    }
});

test('invalid stack output stops before downstream calls', () => {
    const data = snapshot();
    data['cloudformation describe-stacks'].distribution = '--debug';
    assert.throws(() => read(data), /stack/);
});
