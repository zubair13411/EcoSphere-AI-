import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface PythonBridgeError extends Error {
  code: string;
  isCancelled?: boolean;
  isTimedOut?: boolean;
}

function makeBridgeError(code: string, message: string, flags?: { isCancelled?: boolean; isTimedOut?: boolean }): PythonBridgeError {
  const err = new Error(message) as PythonBridgeError;
  err.code = code;
  if (flags?.isCancelled) err.isCancelled = true;
  if (flags?.isTimedOut) err.isTimedOut = true;
  return err;
}

export function resolvePythonBinary(): string {
  const configured = process.env.ECOSPHERE_PYTHON_BIN?.trim();
  if (configured && fs.existsSync(configured)) {
    return configured;
  }
  const workspaceVenv = path.resolve(process.cwd(), '.ecosphere-data/f20-venv/bin/python');
  if (fs.existsSync(workspaceVenv)) {
    return workspaceVenv;
  }
  const venvPy = '/opt/ecosphere-py/bin/python';
  if (fs.existsSync(venvPy)) {
    return venvPy;
  }
  return 'python3';
}

export function resolveCliScriptPath(): string {
  return path.resolve(process.cwd(), 'src/server/digitalTwin/python/cli.py');
}

export async function runPythonTwinOp<TResult = Record<string, unknown>>(
  op: string,
  payload: Record<string, unknown>,
  options?: {
    timeoutMs?: number;
    signal?: AbortSignal;
    maxPayloadBytes?: number;
  },
): Promise<TResult> {
  const timeoutMs = options?.timeoutMs ?? 45_000;
  const maxPayloadBytes = options?.maxPayloadBytes ?? 12 * 1024 * 1024;
  const scriptPath = resolveCliScriptPath();

  if (!fs.existsSync(scriptPath)) {
    throw makeBridgeError('PYTHON_CLI_MISSING', `Python computational script missing at ${scriptPath}.`);
  }

  const serialized = JSON.stringify({ op, payload });
  if (Buffer.byteLength(serialized, 'utf8') > maxPayloadBytes) {
    throw makeBridgeError('PAYLOAD_TOO_LARGE', 'Simulation input payload exceeds safe memory limit.');
  }

  if (options?.signal?.aborted) {
    throw makeBridgeError('RUN_CANCELLED', 'Simulation run was cancelled before execution started.', { isCancelled: true });
  }

  const pyBin = resolvePythonBinary();

  return new Promise<TResult>((resolve, reject) => {
    const child = spawn(pyBin, [scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PROJ_DATA: process.env.PROJ_DATA || '/usr/share/proj',
        PYTHONUNBUFFERED: '1',
      },
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    let totalBytes = 0;
    const maxOutputBytes = 25 * 1024 * 1024;

    const cleanup = () => {
      clearTimeout(timer);
      if (options?.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
    };

    const killChild = () => {
      try {
        child.kill('SIGTERM');
        setTimeout(() => {
          if (!child.killed) {
            try {
              child.kill('SIGKILL');
            } catch {
              // ignore
            }
          }
        }, 400);
      } catch {
        // ignore
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      killChild();
      reject(makeBridgeError('RUN_CANCELLED', 'Simulation run cancelled by user request.', { isCancelled: true }));
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      killChild();
      reject(
        makeBridgeError(
          'SIMULATION_TIMEOUT',
          `Computational engine exceeded ${Math.round(timeoutMs / 1000)}s timeout and was safely terminated.`,
          { isTimedOut: true },
        ),
      );
    }, timeoutMs);

    if (options?.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    child.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxOutputBytes) {
        if (!settled) {
          settled = true;
          cleanup();
          killChild();
          reject(makeBridgeError('OUTPUT_TOO_LARGE', 'Simulation output exceeded safe response threshold.'));
        }
        return;
      }
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 16_384) {
        stderr += chunk.toString('utf8');
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(makeBridgeError('PYTHON_SPAWN_ERROR', `Unable to start Python computational engine: ${err.message}`));
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();

      const trimmed = stdout.trim();
      if (!trimmed) {
        reject(
          makeBridgeError(
            'PYTHON_EMPTY_OUTPUT',
            `Python engine exited with code ${code}${stderr ? `: ${stderr.slice(0, 400)}` : ''}.`,
          ),
        );
        return;
      }

      try {
        const parsed = JSON.parse(trimmed) as {
          ok: boolean;
          result?: TResult;
          error?: { code?: string; message?: string };
        };
        if (!parsed.ok) {
          reject(
            makeBridgeError(
              parsed.error?.code || 'COMPUTATION_ERROR',
              parsed.error?.message || `Python operation '${op}' failed.`,
            ),
          );
          return;
        }
        resolve(parsed.result as TResult);
      } catch (err) {
        reject(
          makeBridgeError(
            'PYTHON_JSON_PARSE_ERROR',
            `Invalid JSON from Python engine: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      }
    });

    child.stdin.write(serialized);
    child.stdin.end();
  });
}
