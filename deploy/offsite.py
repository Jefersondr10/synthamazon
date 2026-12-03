"""Encrypted off-VPS copy of the newest verified SQLite backup, using restic.

restic encrypts on the VPS before anything leaves it, deduplicates daily
snapshots and applies its own retention. The repository location, its password
file and the storage credentials come from an environment file outside Git
(see deploy/offsite.env.example). Never print secrets or database contents.
"""
from pathlib import Path
import datetime
import os
import re
import signal
import subprocess
import sys
import time

ROOT = Path('/docker/synthamazon')
COMPLETE = re.compile(r'synthamazon-(\d{8}T\d{6}Z)\.sqlite')
REQUIRED = ('RESTIC_REPOSITORY', 'RESTIC_PASSWORD_FILE')
MAX_AGE = datetime.timedelta(hours=36)
RETENTION = ('--keep-daily', '14', '--keep-weekly', '8', '--keep-monthly', '12')
TAG = 'synthamazon-sqlite'


class OffsiteFailure(RuntimeError):
    pass


def newest_backup(directory):
    # Same rules as local retention: only completed regular files, no symlinks.
    complete = sorted((item for item in directory.iterdir()
                       if COMPLETE.fullmatch(item.name) and item.is_file()
                       and not item.is_symlink()), reverse=True)
    if not complete:
        raise OffsiteFailure('No completed local backup to copy')
    return complete[0]


def backup_age(path, now):
    stamp = COMPLETE.fullmatch(path.name).group(1)
    taken = datetime.datetime.strptime(stamp, '%Y%m%dT%H%M%SZ').replace(tzinfo=datetime.timezone.utc)
    return now - taken


def wait_for_local_backup(directory, wait_seconds, poll_seconds=10):
    """Hold backup.py's lock so a snapshot is never read while it is published.

    The descriptor is opened read-only: this unit needs no write access to the
    local backups. Returns the open descriptor; closing it releases the lock.
    """
    if os.name == 'nt':
        return None
    import fcntl
    lock_path = directory / '.backup.lock'
    if not lock_path.exists():
        return None
    descriptor = os.open(lock_path, os.O_RDONLY)
    ends_at = time.monotonic() + wait_seconds
    while True:
        try:
            fcntl.flock(descriptor, fcntl.LOCK_SH | fcntl.LOCK_NB)
            return descriptor
        except BlockingIOError:
            if time.monotonic() >= ends_at:
                os.close(descriptor)
                raise OffsiteFailure('Local backup still running')
            time.sleep(poll_seconds)


def check_environment(environ):
    missing = [name for name in REQUIRED if not environ.get(name)]
    if missing:
        raise OffsiteFailure(f'Missing settings: {", ".join(missing)}')
    if not Path(environ['RESTIC_PASSWORD_FILE']).is_file():
        raise OffsiteFailure('RESTIC_PASSWORD_FILE does not exist')


def restic(*arguments, run=subprocess.run):
    result = run(['restic', '--quiet', *arguments], stdin=subprocess.DEVNULL)
    if result.returncode != 0:
        raise OffsiteFailure(f'restic {arguments[0]} failed with code {result.returncode}')


def copy_offsite(root=ROOT, *, environ=None, now=None, run=subprocess.run, wait_seconds=40 * 60):
    environ = os.environ if environ is None else environ
    check_environment(environ)
    directory = Path(root).resolve() / 'backups'
    lock = wait_for_local_backup(directory, wait_seconds)
    try:
        target = newest_backup(directory)
        age = backup_age(target, now or datetime.datetime.now(datetime.timezone.utc))
        # Upload what exists even when it is old: an old copy offsite is better
        # than none. Still fail afterwards so the stale local job gets noticed.
        print(f'SynthAmazon offsite: sending {target.name}', flush=True)
        restic('backup', '--host', 'synthamazon', '--tag', TAG, str(target), run=run)
    finally:
        if lock is not None:
            os.close(lock)
    print('SynthAmazon offsite: applying retention', flush=True)
    restic('forget', '--host', 'synthamazon', '--tag', TAG, *RETENTION, '--prune', run=run)
    print('SynthAmazon offsite: checking repository structure', flush=True)
    restic('check', run=run)
    if age > MAX_AGE:
        raise OffsiteFailure('Newest local backup is older than 36 hours')
    print('SynthAmazon offsite copy verified', flush=True)
    return target


def main():
    def cancelled(_signal, _frame):
        raise OffsiteFailure('Offsite copy stopped')

    signal.signal(signal.SIGTERM, cancelled)
    signal.signal(signal.SIGINT, cancelled)
    try:
        copy_offsite()
    except OffsiteFailure as error:
        print(f'SynthAmazon offsite copy failed: {error}', file=sys.stderr)
        return 1
    except Exception as error:
        print(f'SynthAmazon offsite copy failed ({type(error).__name__})', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
