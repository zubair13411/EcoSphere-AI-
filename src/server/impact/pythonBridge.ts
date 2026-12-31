import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface BaciPythonError extends Error {
  code: string;
}

function makeErr(code: string, message: string): BaciPythonError {
  const err = new Error(message) as BaciPythonError;
  err.code = code;
  return err;
}

export function resolveBaciPythonBinary(): string {
  const candidates = [
    process.env.PYTHON_EXECUTABLE?.trim(),
    process.env.ECOSPHERE_PYTHON_BIN?.trim(),
    path.resolve(process.cwd(), '.ecosphere-data/f20-venv/bin/python'),
    path.resolve(process.cwd(), '.venv/bin/python'),
    '/opt/ecosphere-py/bin/python',
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return 'python3';
}

export function resolveBaciCliPath(): string {
  return path.resolve(process.cwd(), 'src/server/impact/python/cli.py');
}

export async function runPythonBaciOp<TResult = Record<string, unknown>>(
  op: 'status' | 'evaluate',
  payload: Record<string, unknown>,
  options?: { timeoutMs?: number; maxPayloadBytes?: number },
): Promise<TResult> {
  const timeoutMs = options?.timeoutMs ?? 45_000;
  const maxPayloadBytes = options?.maxPayloadBytes ?? 16 * 1024 * 1024;
  const scriptPath = resolveBaciCliPath();

  if (!fs.existsSync(scriptPath)) {
    throw makeErr('BACI_CLI_MISSING', `Python BACI script missing at ${scriptPath}.`);
  }

  const serialized = JSON.stringify({ op, payload });
  if (Buffer.byteLength(serialized, 'utf8') > maxPayloadBytes) {
    throw makeErr('PAYLOAD_TOO_LARGE', 'BACI input payload exceeds safe memory limit.');
  }

  const pyBin = resolveBaciPythonBinary();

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

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      reject(makeErr('BACI_TIMEOUT', `BACI engine exceeded ${Math.round(timeoutMs / 1000)}s timeout.`));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxOutputBytes) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          try {
            child.kill('SIGTERM');
          } catch {
            // ignore
          }
          reject(makeErr('OUTPUT_TOO_LARGE', 'BACI output exceeded safe size limit.'));
        }
        return;
      }
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 16_384) stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(makeErr('PYTHON_SPAWN_ERROR', `Failed to start Python BACI engine: ${err.message}`));
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      const trimmed = stdout.trim();
      if (!trimmed) {
        reject(
          makeErr(
            'PYTHON_EMPTY_OUTPUT',
            `Python BACI engine exited with code ${code}${stderr ? `: ${stderr.slice(0, 400)}` : ''}.`,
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
          reject(makeErr(parsed.error?.code || 'BACI_ENGINE_ERROR', parsed.error?.message || `BACI op '${op}' failed.`));
          return;
        }
        resolve(parsed.result as TResult);
      } catch (err) {
        reject(
          makeErr('PYTHON_JSON_PARSE_ERROR', `Invalid JSON from Python BACI engine: ${err instanceof Error ? err.message : String(err)}`),
        );
      }
    });

    child.stdin.write(serialized);
    child.stdin.end();
  });
}
