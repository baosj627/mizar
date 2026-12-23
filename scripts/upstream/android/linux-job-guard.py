#!/usr/bin/env python3
"""Bounded guest build runner. Stop only its own process group on low space/HUP."""
import argparse
import json
import os
import signal
import subprocess
import sys
import time

TERMINATION_GRACE_SECONDS = 10
POLL_SECONDS = 5
GROUP_POLL_SECONDS = 0.05


def signal_group(pgid, number):
    """Only signal the new session that this guard created with Popen."""
    try:
        os.killpg(pgid, number)
        return True
    except ProcessLookupError:
        return False


def finish_group(child):
    if not signal_group(child.pid, signal.SIGTERM):
        return
    deadline = time.monotonic() + TERMINATION_GRACE_SECONDS
    # Reap the leader, but keep checking its group: a leader can exit first
    # while a compiler/downloader descendant ignores SIGTERM and keeps writing.
    while signal_group(child.pid, 0) and time.monotonic() < deadline:
        child.poll()
        time.sleep(min(GROUP_POLL_SECONDS, max(0.001, deadline - time.monotonic())))
    if signal_group(child.pid, 0):
        signal_group(child.pid, signal.SIGKILL)
    # Reap our direct child after the forced stop; grandchildren belong to init.
    child.wait()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--cwd', required=True)
    parser.add_argument('--reserve-gib', type=int, default=30)
    parser.add_argument('command', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ['--'] else args.command
    if not command or args.reserve_gib < 30:
        parser.error('A real command and at least 30 GiB guest reserve are required')
    folder = os.path.realpath(args.cwd)
    if not os.path.isdir(folder):
        parser.error('Working directory is missing')
    reserve = args.reserve_gib * 1024 ** 3

    def remaining():
        stat = os.statvfs(folder)
        return stat.f_bavail * stat.f_frsize

    if remaining() < reserve:
        raise RuntimeError('Guest free space below reserve; nothing started')
    child = None
    shutting_down = False
    def interrupted(number, _frame):
        if shutting_down:
            return
        raise SystemExit(128 + number)

    previous_handlers = {}
    failed = False
    next_report = 0
    try:
        for number in (signal.SIGHUP, signal.SIGINT, signal.SIGTERM):
            previous_handlers[number] = signal.getsignal(number)
            signal.signal(number, interrupted)
        child = subprocess.Popen(command, cwd=folder, start_new_session=True)
        while child.poll() is None:
            free = remaining()
            if free < reserve:
                failed = True
                print('[Mizar] Guest reserve reached; stopping only this job group', flush=True)
                break
            # Also makes a lost SSH/stdout channel observable: no detached build
            # is left consuming disk after the controlling client has exited.
            if time.monotonic() >= next_report:
                print(json.dumps({'mizarGuestFreeGiB': round(free / 1024 ** 3, 2), 'reserveGiB': args.reserve_gib}), flush=True)
                next_report = time.monotonic() + 30
            time.sleep(POLL_SECONDS)
        code = child.wait() if not failed else 75
        return 128 - code if code < 0 else code
    finally:
        shutting_down = True
        try:
            if child is not None:
                finish_group(child)
        finally:
            for number, handler in previous_handlers.items():
                signal.signal(number, handler)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (RuntimeError, OSError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(75)
