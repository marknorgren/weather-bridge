"""Check the actual template boundary, including references and ownership."""
import json
from pathlib import Path
import re
import unittest


TEMPLATE = json.loads(Path(__file__).with_name('template.json').read_text())
RESOURCES = TEMPLATE['Resources']


def references(value):
    if isinstance(value, dict):
        if 'Ref' in value:
            yield value['Ref']
        if 'Fn::GetAtt' in value:
            yield value['Fn::GetAtt'][0]
        if 'Fn::Sub' in value:
            sub = value['Fn::Sub']
            if isinstance(sub, str):
                yield from (v.split('.')[0] for v in re.findall(r'\$\{([^}]+)\}', sub))
        for child in value.values():
            yield from references(child)
    elif isinstance(value, list):
        for child in value:
            yield from references(child)


class GuardInfrastructureTests(unittest.TestCase):
    def test_schedule_delivers_native_identity_and_time_to_a_single_writer(self):
        schedule = RESOURCES['GuardSchedule']['Properties']
        self.assertEqual(schedule['Name'], 'weather-bridge-usage-check')
        self.assertEqual(schedule['ScheduleExpression'], 'rate(5 minutes)')
        self.assertNotIn('Input', schedule['Targets'][0])
        self.assertEqual(RESOURCES['GuardFunction']['Properties']['ReservedConcurrentExecutions'], 1)
        variables = RESOURCES['GuardFunction']['Properties']['Environment']['Variables']
        self.assertIn('weather-bridge-usage-check', variables['SCHEDULE_ARN']['Fn::Sub'])

    def test_state_permissions_allow_only_one_object_and_prefix(self):
        statements = RESOURCES['GuardRole']['Properties']['Policies'][0]['PolicyDocument']['Statement']
        storage = [s for s in statements if any(a.startswith('s3:') for a in s.get('Action', []))]
        self.assertEqual(len(storage), 2)
        write = next(s for s in storage if 's3:PutObject' in s['Action'])
        self.assertEqual(set(write['Action']), {'s3:GetObject', 's3:PutObject'})
        self.assertTrue(write['Resource']['Fn::Sub'].endswith('/guard-state/state.json'))
        listing = next(s for s in storage if 's3:ListBucket' in s['Action'])
        self.assertEqual(listing['Condition']['StringEquals']['s3:prefix'], 'guard-state/state.json')

    def test_owner_topic_cannot_invoke_the_shutdown_handler(self):
        self.assertEqual(RESOURCES['OwnerEmail']['Condition'], 'HasOwnerEmail')
        self.assertEqual(RESOURCES['OwnerEmail']['Properties']['TopicArn'], {'Ref': 'OwnerTopic'})
        for resource in RESOURCES.values():
            if resource['Type'] == 'AWS::SNS::Subscription' and resource['Properties']['Protocol'] == 'lambda':
                self.assertNotEqual(resource['Properties']['TopicArn'], {'Ref': 'OwnerTopic'})
        self.assertEqual(TEMPLATE['Parameters']['OwnerNotificationEmail']['Default'], '')

    def test_owner_address_is_masked_in_stack_and_plan_output(self):
        self.assertTrue(TEMPLATE['Parameters']['OwnerNotificationEmail']['NoEcho'])
        root = Path(__file__).resolve().parents[2]
        variables = (root / 'infra/aws/terraform/variables.tf').read_text()
        email = variables.split('variable "owner_notification_email" {')[1].split('variable "region"')[0]
        self.assertRegex(email, r'sensitive\s*=\s*true')
        workflow = (root / '.github/workflows/release.yml').read_text()
        self.assertIn('secrets.OWNER_NOTIFICATION_EMAIL', workflow)

    def test_setup_guide_lists_the_owner_address_as_an_optional_secret(self):
        guide = Path(__file__).with_name('README.md').read_text()
        step = re.search(r'^4\. Configure .*?(?=^5\. )', guide, re.MULTILINE | re.DOTALL).group()
        marker = re.search(r'optional\s+environment\s+secret', step)
        self.assertIsNotNone(marker, 'step 4 must describe an optional environment secret')
        variables, secret = step[:marker.start()], step[marker.end():]
        self.assertNotIn('OWNER_NOTIFICATION_EMAIL', variables)
        self.assertIn('OWNER_NOTIFICATION_EMAIL', secret)
        for name in ('RESERVED_CONCURRENCY', 'CLOUDFRONT_PLAN', 'CUSTOM_DOMAIN'):
            self.assertIn(name, variables)

    def test_alarm_names_match_runtime_checks_and_preserve_shutdown_backstop(self):
        for logical, name in [('GuardErrorAlarm', 'weather-bridge-guard-error'),
                              ('ScheduleFailureAlarm', 'weather-bridge-schedule-failure')]:
            props = RESOURCES[logical]['Properties']
            self.assertEqual(props['AlarmName'], name)
            self.assertIn({'Ref': 'GuardTopic'}, props['AlarmActions'])
            self.assertIn({'Ref': 'OwnerTopic'}, props['AlarmActions'])

    def test_dynamic_limits_start_in_count_mode_and_can_return_429(self):
        mode = TEMPLATE['Parameters']['DynamicRateMode']
        self.assertEqual(mode['Default'], 'COUNT')
        self.assertEqual(mode['AllowedValues'], ['COUNT', 'BLOCK'])
        self.assertEqual(TEMPLATE['Conditions']['BlockDynamicTraffic'], {
            'Fn::Equals': [{'Ref': 'DynamicRateMode'}, 'BLOCK']})
        rules = RESOURCES['WebAcl']['Properties']['Rules']
        ip, rest, mcp = rules
        self.assertEqual(ip['Action'], {'Block': {}})
        self.assertEqual(ip['Statement']['RateBasedStatement']['AggregateKeyType'], 'IP')
        for rule, prefix in ((rest, '/v1/'), (mcp, '/mcp')):
            condition, block, count = rule['Action']['Fn::If']
            self.assertEqual(condition, 'BlockDynamicTraffic')
            self.assertEqual(count, {'Count': {}})
            response = block['Block']['CustomResponse']
            self.assertEqual(response['ResponseCode'], 429)
            headers = {item['Name']: item['Value'] for item in response['ResponseHeaders']}
            self.assertEqual(headers['Cache-Control'], 'no-store')
            self.assertEqual(headers['Retry-After'], '300')
            if rule is rest:
                self.assertEqual(headers['Access-Control-Allow-Origin'], '*')
            else:
                self.assertNotIn('Access-Control-Allow-Origin', headers)
            rate = rule['Statement']['RateBasedStatement']
            self.assertEqual(rate['AggregateKeyType'], 'CONSTANT')
            self.assertEqual(rate['EvaluationWindowSec'], 300)
            path = rate['ScopeDownStatement']['ByteMatchStatement']
            self.assertEqual(path['FieldToMatch'], {'UriPath': {}})
            self.assertEqual(path['PositionalConstraint'], 'STARTS_WITH')
            self.assertEqual(path['SearchString'], prefix)
        self.assertLess(mcp['Statement']['RateBasedStatement']['Limit'],
                        rest['Statement']['RateBasedStatement']['Limit'])

    def test_invocation_spike_alarm_monitors_only_the_app_and_can_request_shutdown(self):
        props = RESOURCES['AppInvocationSpikeAlarm']['Properties']
        name = 'weather-bridge-invocation-spike'
        self.assertEqual(props['AlarmName'], name)
        self.assertEqual((props['Namespace'], props['MetricName']), ('AWS/Lambda', 'Invocations'))
        self.assertEqual(props['Dimensions'], [{'Name': 'FunctionName', 'Value': {'Ref': 'AppFunction'}}])
        self.assertEqual((props['Period'], props['EvaluationPeriods'], props['DatapointsToAlarm']), (60, 3, 3))
        self.assertEqual(props['Threshold'], 180)
        self.assertEqual(props['TreatMissingData'], 'notBreaching')
        self.assertEqual(props['AlarmActions'], [{'Ref': 'GuardTopic'}, {'Ref': 'OwnerTopic'}])
        alarm_arn = {'Fn::Sub': ('arn:${AWS::Partition}:cloudwatch:${AWS::Region}:'
                               '${AWS::AccountId}:alarm:' + name)}
        for topic in ('GuardTopicPolicy', 'OwnerTopicPolicy'):
            policies = RESOURCES[topic]['Properties']['PolicyDocument']['Statement']
            cloudwatch = next(s for s in policies if s['Principal']['Service'] == 'cloudwatch.amazonaws.com')
            self.assertIn(alarm_arn, cloudwatch['Condition']['ArnEquals']['aws:SourceArn'])
        guard_policies = RESOURCES['GuardRole']['Properties']['Policies'][0]['PolicyDocument']['Statement']
        describe = next(s for s in guard_policies if 'cloudwatch:DescribeAlarms' in s.get('Action', []))
        self.assertIn(alarm_arn, describe['Resource'])

    def test_missed_guard_runs_email_the_owner_without_stopping_the_app(self):
        props = RESOURCES['GuardMissedAlarm']['Properties']
        self.assertEqual(props['AlarmName'], 'weather-bridge-guard-missed')
        self.assertEqual((props['Namespace'], props['MetricName']), ('AWS/Lambda', 'Invocations'))
        self.assertEqual(props['Dimensions'], [{'Name': 'FunctionName', 'Value': 'weather-bridge-usage-guard'}])
        self.assertEqual(props['ComparisonOperator'], 'LessThanThreshold')
        self.assertEqual(props['TreatMissingData'], 'breaching')
        # Longer than the five-minute schedule so one late run does not alert.
        self.assertGreater(props['Period'] * props['EvaluationPeriods'], 300)
        self.assertEqual(props['AlarmActions'], [{'Ref': 'OwnerTopic'}])
        # Notify only: the guard's stop/resume checks never read this alarm.
        self.assertNotIn('guard-missed', Path(__file__).with_name('guard.py').read_text())
        sources = RESOURCES['OwnerTopicPolicy']['Properties']['PolicyDocument']['Statement'][0]['Condition']['ArnEquals']['aws:SourceArn']
        self.assertTrue(any(s['Fn::Sub'].endswith(':alarm:weather-bridge-guard-missed') for s in sources))

    def test_cloudformation_resource_dependencies_have_no_cycles(self):
        graph = {name: set(references(resource)) & RESOURCES.keys() for name, resource in RESOURCES.items()}
        for name, resource in RESOURCES.items():
            depends = resource.get('DependsOn', [])
            graph[name].update([depends] if isinstance(depends, str) else depends)
        done = set()
        def visit(name, path):
            self.assertNotIn(name, path, 'dependency cycle: ' + ' -> '.join([*path, name]))
            if name not in done:
                for child in graph[name]:
                    visit(child, [*path, name])
                done.add(name)
        for name in graph:
            visit(name, [])


if __name__ == '__main__':
    unittest.main()
