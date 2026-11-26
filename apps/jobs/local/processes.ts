/**
 * Starting and stopping the helper programs of the local stack. Used by
 * `pnpm dev` and by the smoke suite. Never part of a deployment.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';

export interface ManagedProcess {
  readonly name: string;
  /** Stops the program and everything it started. */
  stop(): void;
}

export interface StartOptions {
  name: string;
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
  /** Polled until it answers with a success status. */
  readyUrl: string;
  timeoutMs?: number;
  /**
   * A line that means the program will never be ready, such as a refusal to start. A
   * program that restarts on changes stays alive after it, so waiting would only end
   * at the time limit.
   */
  failsWhen?: RegExp;
  /** Receives every line the program prints. Default: only kept for the error message if it fails to start. */
  log?: (line: string) => void;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** On Windows a child of a child survives `kill()`, so the whole tree is taken down. */
function stopTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }
}

async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return response.ok;
  } catch {
    return false;
  }
}

export async function startProcess(options: StartOptions): Promise<ManagedProcess> {
  const recent: string[] = [];
  let failure: string | undefined;
  const child = spawn(options.command, options.args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    // Its own process group, so `stopTree` can signal the group.
    detached: process.platform !== 'win32',
  });

  const onOutput = (chunk: Buffer): void => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim() === '') continue;
      recent.push(line);
      if (recent.length > 40) recent.shift();
      if (options.failsWhen?.test(line) === true) failure ??= 'it refused to start';
      options.log?.(`[${options.name}] ${line}`);
    }
  };
  child.stdout.on('data', onOutput);
  child.stderr.on('data', onOutput);

  child.once('error', (error) => {
    failure = error.message;
  });
  child.once('exit', (code) => {
    failure ??= `exited with code ${code ?? 'unknown'}`;
  });

  const timeoutMs = options.timeoutMs ?? 60_000;
  const deadline = Date.now() + timeoutMs;
  while (!(await answers(options.readyUrl))) {
    if (failure !== undefined || Date.now() > deadline) {
      stopTree(child);
      // Enough to tell a program that broke from one that was slow: what ended it, or how
      // long it was given, and its last lines, or that it never printed one.
      const why =
        failure ?? `no answer from ${options.readyUrl} after ${String(timeoutMs / 1000)} seconds`;
      const said = recent.length === 0 ? 'It printed nothing.' : recent.join('\n');
      throw new Error(`${options.name} did not start (${why}).\n${said}`);
    }
    await sleep(150);
  }

  return {
    name: options.name,
    stop() {
      stopTree(child);
    },
  };
}
