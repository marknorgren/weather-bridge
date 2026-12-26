"""Offline checks that browser regressions gate both CI and new releases."""

from pathlib import Path
import re
import unittest


WORKFLOWS = Path(__file__).resolve().parents[1] / '.github/workflows'
REUSABLE = 'browser.yml'
CALL = f'uses: ./.github/workflows/{REUSABLE}'
NEW_BUILD = "inputs.release_run_id == ''"
ROLLBACK = "inputs.release_run_id != ''"


def read(name):
    return (WORKFLOWS / name).read_text()


def block(text, key, indent=0):
    """Return the indented body below one block-style YAML key."""
    prefix = ' ' * indent
    match = re.search(rf'^{prefix}{re.escape(key)}:[^\n]*\n((?:{prefix} +[^\n]*\n|[ \t]*\n)*)',
                      text, re.MULTILINE)
    if not match:
        raise AssertionError(f'missing workflow key: {key}')
    return match[1]


def job(workflow, name):
    return block(block(read(workflow), 'jobs'), name, 2)


def condition(body):
    """Return a job's inline or folded `if` expression on one line."""
    inline = re.search(r'^    if: (?!>-)(.+)$', body, re.MULTILINE)
    return inline[1] if inline else ' '.join(block(body, 'if', 4).split())


class ReleaseGateTests(unittest.TestCase):
    def test_resolve_needs_both_successes_or_an_explicit_rollback(self):
        body = job('release.yml', 'resolve')
        self.assertRegex(body, r'(?m)^    needs: \[build, browser\]$')
        new_build = (f"({NEW_BUILD} && needs.build.result == 'success'"
                     " && needs.browser.result == 'success')")
        rollback = (f"({ROLLBACK} && needs.build.result == 'skipped'"
                    " && needs.browser.result == 'skipped')")
        self.assertEqual(condition(body), f'always() && ({new_build} || {rollback})')

    def test_browser_runs_in_parallel_with_build_and_only_for_new_builds(self):
        for name in ('build', 'browser'):
            with self.subTest(job=name):
                body = job('release.yml', name)
                self.assertNotRegex(body, r'(?m)^    needs:')
                self.assertEqual(condition(body), NEW_BUILD)

    def test_browser_failure_always_fails_the_release_run(self):
        # Rollback selection trusts the run conclusion, so no failure may be masked.
        self.assertIn(CALL, job('release.yml', 'browser'))
        for name in ('release.yml', 'ci.yml', REUSABLE):
            with self.subTest(workflow=name):
                self.assertNotIn('continue-on-error', read(name))
        body = job(REUSABLE, 'browser')
        self.assertRegex(body, r'(?m)^      - run: pnpm run test:e2e$')
        self.assertNotRegex(body, r'(?m)^    if:')


class ReusableWorkflowTests(unittest.TestCase):
    def test_only_the_shared_workflow_runs_the_browser_suite(self):
        self.assertEqual(block(read(REUSABLE), 'on').split(), ['workflow_call:'])
        for name in ('ci.yml', 'release.yml'):
            with self.subTest(workflow=name):
                self.assertEqual(read(name).count(CALL), 1)
                self.assertNotIn('test:e2e', read(name))

    def test_shared_workflow_is_pinned_read_only_and_keeps_evidence(self):
        text = read(REUSABLE)
        self.assertEqual(block(text, 'permissions').split(), ['contents:', 'read'])
        self.assertEqual(text.count('permissions:'), 1)
        self.assertNotIn('secrets', text)
        self.assertIn('runs-on: ubuntu-24.04\n', text)
        self.assertIn('persist-credentials: false\n', text)
        actions = re.findall(r'uses: (\S+)', text)
        self.assertEqual(len(actions), 4)
        for action in actions:
            self.assertRegex(action, r'\A[\w./-]+@[0-9a-f]{40}\Z')
        upload = text.split('uses: actions/upload-artifact@')[1]
        self.assertIn('if: always()\n', upload)
        self.assertIn('path: target/browser-test/\n', upload)

    def test_callers_grant_no_extra_access(self):
        for name, caller in (('ci.yml', 'browser-fixtures'), ('release.yml', 'browser')):
            with self.subTest(workflow=name):
                self.assertEqual(block(read(name), 'permissions').split(), ['contents:', 'read'])
                body = job(name, caller)
                self.assertIn(CALL, body)
                self.assertNotIn('permissions:', body)
                self.assertNotIn('secrets:', body)

    def test_pull_requests_keep_a_fail_closed_browser_check(self):
        self.assertRegex(read('ci.yml'), r'(?m)^on: \[push, pull_request\]$')
        self.assertNotRegex(job('ci.yml', 'browser-fixtures'), r'(?m)^    if:')
        body = job('ci.yml', 'browser')
        self.assertRegex(body, r'(?m)^    needs: browser-fixtures$')
        self.assertEqual(condition(body), 'always()')
        # Compare the whole step list so no extra step or key can soften the check.
        self.assertEqual(
            ' '.join(block(body, 'steps', 4).split()),
            '- env: BROWSER_RESULT: ${{ needs.browser-fixtures.result }} '
            'run: test "$BROWSER_RESULT" = success')


if __name__ == '__main__':
    unittest.main()
