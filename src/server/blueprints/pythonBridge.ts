import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { PythonEngineHealth } from './blueprintTypes';

const DEFAULT_TIMEOUT_MS = 45_000;
const MAX_BUFFER_BYTES = 25 * 1024 * 1024; // 25 MB stdout cap (handles PDF base64)
const MAX_STDIN_BYTES = 18 * 1024 * 1024;

export function resolveF20PythonBin(): string {
  const candidates = [
    process.env.PYTHON_EXECUTABLE?.trim(),
    process.env.ECOSPHERE_PYTHON_BIN?.trim(),
    process.env.F20_PYTHON_BIN?.trim(),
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

export function isF20VenvPresent(): boolean {
  const candidates = [
    process.env.PYTHON_EXECUTABLE?.trim(),
    process.env.ECOSPHERE_PYTHON_BIN?.trim(),
    process.env.F20_PYTHON_BIN?.trim(),
    path.resolve(process.cwd(), '.ecosphere-data/f20-venv/bin/python'),
    path.resolve(process.cwd(), '.venv/bin/python'),
    '/opt/ecosphere-py/bin/python',
  ];
  return candidates.some((candidate) => Boolean(candidate && fs.existsSync(candidate)));
}

export interface PythonCallResult<T = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  errorType?: string;
  data?: T;
}

/**
 * Safely invoke the local Python GIS & PDF engine via execFile (never shell) with JSON over stdin/stdout.
 */
export async function callF20Python<T extends Record<string, unknown>>(
  request: Record<string, unknown>,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const pythonBin = resolveF20PythonBin();
  const payload = JSON.stringify(request);
  if (Buffer.byteLength(payload, 'utf8') > MAX_STDIN_BYTES) {
    throw new Error('Python GIS & PDF engine request payload exceeds maximum allowed size.');
  }

  return await new Promise<T>((resolve, reject) => {
    const child = execFile(
      pythonBin,
      ['-m', 'scripts.f20_engine.cli'],
      {
        cwd: process.cwd(),
        timeout: timeoutMs,
        maxBuffer: MAX_BUFFER_BYTES,
        env: {
          ...process.env,
          PROJ_DATA: process.env.PROJ_DATA || '/usr/share/proj',
          PYTHONDONTWRITEBYTECODE: '1',
        },
      },
      (err, stdout, stderr) => {
        const rawOut = stdout?.trim() || '';
        if (rawOut) {
          try {
            const parsed = JSON.parse(rawOut) as T & { ok?: boolean; error?: string; errorType?: string };
            if (parsed.ok === false) {
              reject(new Error(parsed.error || `Python GIS & PDF engine returned error (${parsed.errorType || 'EngineError'})`));
              return;
            }
            resolve(parsed);
            return;
          } catch {
            // Fall through to error handling below
          }
        }
        if (err) {
          const detail = stderr?.trim() || err.message || 'Unknown Python execution error';
          if (!isF20VenvPresent() && /ModuleNotFoundError/i.test(detail)) {
            reject(new Error('Python GIS & PDF engine is currently on standby.'));
            return;
          }
          reject(new Error(`Python GIS & PDF engine error: ${detail.slice(0, 600)}`));
          return;
        }
        reject(new Error('Python GIS & PDF engine produced empty or invalid JSON output.'));
      },
    );

    if (child.stdin) {
      child.stdin.on('error', () => {
        // Handled by execFile callback
      });
      child.stdin.end(payload, 'utf8');
    } else {
      reject(new Error('Failed to open stdin pipe to Python GIS & PDF engine.'));
    }
  });
}

let cachedHealth: { value: PythonEngineHealth; expiresAt: number } | null = null;

export async function getF20EngineHealth(): Promise<PythonEngineHealth> {
  if (cachedHealth && Date.now() < cachedHealth.expiresAt) {
    return cachedHealth.value;
  }
  try {
    const result = await callF20Python<PythonEngineHealth & Record<string, unknown>>({ op: 'health' }, 15_000);
    if (result.ok) {
      cachedHealth = {
        value: result,
        expiresAt: Date.now() + 60_000,
      };
    }
    return result;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Python GIS & PDF engine is currently on standby.',
    };
  }
}
