// Read-only evidence for an existing Weather Bridge deployment. Never invoke the guard.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const stack = 'weather-bridge-demo';
const alarms = ['guard-error', 'schedule-failure', 'invocation-spike', 'guard-missed']
    .map(name => 'weather-bridge-' + name);
const windowMs = 15 * 60 * 1000;

function latest(log, now) {
    if (log.NextToken || log.nextToken || !Array.isArray(log.events)) return null;
    const events = [...log.events].sort((a, b) => b.timestamp - a.timestamp);
    const event = events[0];
    if (!event || !Number.isSafeInteger(event.timestamp) || event.timestamp > now ||
        now - event.timestamp >= windowMs || events[1]?.timestamp === event.timestamp) return null;
    try {
        const report = JSON.parse(event.message);
        if (!['running', 'locked', 'paused'].includes(report.mode) ||
            typeof report.reason !== 'string' || !/^[a-z_]{1,64}$/.test(report.reason) ||
            report.stopped !== (report.mode !== 'running') ||
            report.distributionEnabled !== !report.stopped) return null;
        return { mode: report.mode, reason: report.reason, concurrency: report.resumeConcurrency,
            observedAt: new Date(event.timestamp).toISOString() };
    } catch {
        return null;
    }
}

export function inspect(aws, now = Date.now()) {
    const info = aws('cloudformation', 'describe-stacks', '--stack-name', stack, '--query',
        "Stacks[0].{StackStatus:StackStatus,distribution:Outputs[?OutputKey=='DistributionId'].OutputValue | [0],concurrency:Parameters[?ParameterKey=='ReservedConcurrency'].ParameterValue | [0]}");
    if (!/^[A-Z0-9]{1,32}$/.test(info?.distribution ?? '') || !/^(?:[1-9]|10)$/.test(info?.concurrency ?? '')) {
        throw new Error('Invalid stack outputs');
    }
    const schedule = aws('cloudformation', 'describe-stack-resource', '--stack-name', stack,
        '--logical-resource-id', 'GuardSchedule', '--query', 'StackResourceDetail.PhysicalResourceId');
    if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(schedule ?? '')) throw new Error('Invalid stack schedule');
    const rule = aws('events', 'describe-rule', '--name', schedule, '--query',
        '{State:State,ScheduleExpression:ScheduleExpression}');
    const log = aws('logs', 'filter-log-events', '--log-group-name', '/aws/lambda/weather-bridge-usage-guard',
        '--start-time', String(now - windowMs), '--end-time', String(now), '--filter-pattern', '{ $.stopped = * }',
        '--max-items', '50');
    const report = latest(log, now);
    const concurrency = aws('lambda', 'get-function-concurrency', '--function-name', stack).ReservedConcurrentExecutions;
    const edge = aws('cloudfront', 'get-distribution', '--id', info.distribution,
        '--query', 'Distribution.{enabled:DistributionConfig.Enabled,status:Status}');
    const metrics = aws('cloudwatch', 'describe-alarms', '--alarm-names', ...alarms,
        '--query', 'MetricAlarms[].{AlarmName:AlarmName,StateValue:StateValue}');
    const problems = [];
    if (!['CREATE_COMPLETE', 'UPDATE_COMPLETE', 'UPDATE_ROLLBACK_COMPLETE'].includes(info.StackStatus)) {
        problems.push('Stack update incomplete');
    }
    if (rule.State !== 'ENABLED' || rule.ScheduleExpression !== 'rate(5 minutes)') problems.push('Check scheduler');
    for (const name of alarms) {
        const found = metrics.filter(item => item.AlarmName === name);
        if (found.length !== 1 || found[0].StateValue !== 'OK') problems.push(name + ' missing or not OK');
    }
    if (edge.status !== 'Deployed') problems.push('CloudFront is still changing');
    if (!report) {
        problems.push('No reliable guard report within 15 minutes');
    } else {
        const running = report.mode === 'running';
        if (report.concurrency !== Number(info.concurrency) ||
            concurrency !== (running ? report.concurrency : 0) || edge.enabled !== running) {
            problems.push('Guard, stack, concurrency or CloudFront disagree');
        }
    }
    const status = problems.length ? 'hold' : report.mode;
    let next = 'Inspect the evidence and keep existing stops in place.';
    if (status === 'running') next = 'Check the live revision, weather and MCP discovery.';
    if (status === 'paused') next = 'Wait for two successful scheduled checks and inspect again.';
    if (status === 'locked' && report.reason === 'deployment_stop') {
        next = 'Review the failed deployment and rollback candidate before authorizing guarded recovery.';
    }
    return { status, reason: report?.reason ?? 'unknown', observedAt: report?.observedAt ?? null,
        stackStatus: info.StackStatus, concurrency, distributionEnabled: edge.enabled, problems, next };
}

// CLI entry
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    let operation = 'configuration';
    try {
        const region = process.env.AWS_REGION || 'us-east-1';
        if (!/^[a-z]{2,4}(?:-[a-z]{1,16}){1,3}-[0-9]{1,2}$/.test(region)) throw new Error('Invalid region');
        const result = inspect((service, action, ...args) => {
            operation = service + ' ' + action;
            return JSON.parse(execFileSync('aws', [service, action, ...args,
                '--region=' + region, '--output', 'json', '--no-cli-pager'],
                { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] }));
        });
        console.log(JSON.stringify(result, null, 2));
        if (result.status !== 'running') process.exitCode = 2;
    } catch {
        console.error(JSON.stringify({ status: 'unknown', operation,
            next: 'Check AWS identity, region, read permissions and stack configuration. No recovery attempted.' }));
        process.exitCode = 1;
    }
}
