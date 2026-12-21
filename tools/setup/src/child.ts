import { spawn, spawnSync, type ChildProcess, type SpawnOptions } from 'node:child_process';

// Starting commands the same way on macOS, Linux and Windows. On Windows, pnpm, vitest and vite are .cmd shims, which
// Node runs only through a shell; arguments are quoted for cmd.exe there.

const WINDOWS = process.platform === 'win32';

function quoteForCmd(arg: string): string {
  return /^[\w@%+=:,./\\-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '""')}"`;
}

export function startCommand(
  command: string,
  args: readonly string[],
  options: SpawnOptions = {},
): ChildProcess {
  if (WINDOWS) {
    return spawn([command, ...args].map(quoteForCmd).join(' '), {
      ...options,
      shell: true,
      windowsHide: true,
    });
  }
  return spawn(command, args, options);
}

/** Runs a command to completion with inherited output; resolves with its exit code. */
export function runCommand(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<number> {
  return new Promise((done, fail) => {
    const child = startCommand(command, args, { stdio: 'inherit', env });
    child.on('error', fail);
    child.on('close', (code, signal) => done(code ?? (signal === null ? 1 : 128)));
  });
}

/** Stops a child and everything it started (the process group on Unix, the process tree on Windows). */
export function stopTree(child: ChildProcess, signal: NodeJS.Signals = 'SIGINT'): void {
  if (child.pid === undefined || child.exitCode !== null) {
    return;
  }
  if (WINDOWS) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}
