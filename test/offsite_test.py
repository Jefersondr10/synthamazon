"""Run with python3 -m unittest discover -s test -p offsite_test.py."""
from contextlib import redirect_stderr, redirect_stdout
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from types import SimpleNamespace
import datetime
import io
import os
import tempfile
import unittest

spec = spec_from_file_location('synthamazon_offsite', Path(__file__).resolve().parents[1] / 'deploy' / 'offsite.py')
offsite = module_from_spec(spec)
spec.loader.exec_module(offsite)

NOW = datetime.datetime(2026, 10, 8, 7, 15, tzinfo=datetime.timezone.utc)


class OffsiteTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='synthamazon-offsite-test-')
        self.root = Path(self.temporary.name)
        self.backups = self.root / 'backups'
        self.backups.mkdir()
        password = self.root / 'password'
        password.write_text('not-a-real-password\n')
        self.environ = {'RESTIC_REPOSITORY': 'local:/nowhere', 'RESTIC_PASSWORD_FILE': str(password)}
        self.calls = []
        self.codes = {}
        self.output = io.StringIO()
        self.redirects = [redirect_stdout(self.output), redirect_stderr(self.output)]
        for redirect in self.redirects:
            redirect.__enter__()

    def tearDown(self):
        for redirect in reversed(self.redirects):
            redirect.__exit__(None, None, None)
        self.temporary.cleanup()

    def fake_run(self, command, **_kwargs):
        self.calls.append(command)
        return SimpleNamespace(returncode=self.codes.get(command[2], 0))

    def copy(self, **kwargs):
        return offsite.copy_offsite(self.root, environ=self.environ, now=NOW, run=self.fake_run,
                                    wait_seconds=0, **kwargs)

    def write(self, name):
        path = self.backups / name
        path.write_bytes(b'backup')
        return path

    def test_sends_only_the_newest_completed_backup_then_prunes_and_checks(self):
        self.write('synthamazon-20261006T063000Z.sqlite')
        newest = self.write('synthamazon-20261008T063000Z.sqlite')
        self.write('.synthamazon-20261009T063000Z-abc.partial')
        self.write('synthamazon-20261009T063000Z.sqlite.bak')
        if os.name != 'nt':
            (self.backups / 'synthamazon-20261010T063000Z.sqlite').symlink_to(newest)
        self.assertEqual(self.copy(), newest)
        self.assertEqual([call[2] for call in self.calls], ['backup', 'forget', 'check'])
        self.assertEqual(self.calls[0][-1], str(newest.resolve()))
        self.assertIn('--prune', self.calls[1])
        self.assertIn('--keep-daily', self.calls[1])

    def test_missing_settings_fail_before_running_restic(self):
        self.write('synthamazon-20261008T063000Z.sqlite')
        del self.environ['RESTIC_PASSWORD_FILE']
        with self.assertRaisesRegex(offsite.OffsiteFailure, 'RESTIC_PASSWORD_FILE'):
            self.copy()
        self.environ['RESTIC_PASSWORD_FILE'] = str(self.root / 'absent')
        with self.assertRaises(offsite.OffsiteFailure):
            self.copy()
        self.assertEqual(self.calls, [])

    def test_no_local_backup_is_a_failure(self):
        with self.assertRaisesRegex(offsite.OffsiteFailure, 'No completed'):
            self.copy()
        self.assertEqual(self.calls, [])

    def test_failed_upload_does_not_prune_the_remote(self):
        self.write('synthamazon-20261008T063000Z.sqlite')
        self.codes['backup'] = 1
        with self.assertRaisesRegex(offsite.OffsiteFailure, 'backup failed'):
            self.copy()
        self.assertEqual([call[2] for call in self.calls], ['backup'])

    def test_stale_backup_is_still_sent_but_reported(self):
        self.write('synthamazon-20261005T063000Z.sqlite')
        with self.assertRaisesRegex(offsite.OffsiteFailure, 'older than 36 hours'):
            self.copy()
        self.assertEqual([call[2] for call in self.calls], ['backup', 'forget', 'check'])

    @unittest.skipIf(os.name == 'nt', 'flock is POSIX only')
    def test_waits_for_a_running_local_backup(self):
        self.write('synthamazon-20261008T063000Z.sqlite')
        spec_backup = spec_from_file_location('synthamazon_backup', Path(__file__).resolve().parents[1] / 'deploy' / 'backup.py')
        backup = module_from_spec(spec_backup)
        spec_backup.loader.exec_module(backup)
        with backup.backup_lock(self.backups):
            with self.assertRaisesRegex(offsite.OffsiteFailure, 'still running'):
                self.copy()
        self.assertEqual(self.calls, [])
        self.copy()
        self.assertEqual(len(self.calls), 3)

    def test_main_never_prints_secrets(self):
        os.environ.pop('RESTIC_REPOSITORY', None)
        self.assertEqual(offsite.main(), 1)
        self.assertNotIn('not-a-real-password', self.output.getvalue())


if __name__ == '__main__':
    unittest.main()
