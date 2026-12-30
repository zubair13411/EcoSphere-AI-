import type { Request, Response, NextFunction } from 'express';

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly keyPrefix: string;

  constructor(options: RateLimiterOptions) {
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
    this.keyPrefix = options.keyPrefix;
  }

  consume(key: string, nowMs = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSec: number;
  } {
    const fullKey = `${this.keyPrefix}:${key}`;
    const existing = this.buckets.get(fullKey);
    if (!existing || existing.resetAtMs <= nowMs) {
      this.buckets.set(fullKey, {
        count: 1,
        resetAtMs: nowMs + this.windowMs,
      });
      return {
        allowed: true,
        remaining: Math.max(0, this.maxRequests - 1),
        retryAfterSec: Math.ceil(this.windowMs / 1000),
      };
    }

    if (existing.count >= this.maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
      };
    }

    existing.count += 1;
    this.buckets.set(fullKey, existing);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - existing.count),
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
    };
  }

  resetAll(): void {
    this.buckets.clear();
  }
}

export function createRateLimitMiddleware(
  limiter: SlidingWindowRateLimiter,
  keyExtractor?: (req: Request) => string,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const rawKey = keyExtractor
      ? keyExtractor(req)
      : req.ip || req.socket.remoteAddress || 'unknown';
    const result = limiter.consume(rawKey);
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Too many requests. Retry after ${result.retryAfterSec} seconds.`,
          retryAfterSec: result.retryAfterSec,
        },
      });
      return;
    }
    next();
  };
}
