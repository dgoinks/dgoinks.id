export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number
  ) {}

  consume(key: string, nowMs = Date.now()): RateLimitDecision {
    const cutoff = nowMs - this.windowMs;
    const entry = this.buckets.get(key) ?? { timestamps: [] };
    const recent = entry.timestamps.filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      const oldest = recent[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      entry.timestamps = recent;
      this.buckets.set(key, entry);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    recent.push(nowMs);
    entry.timestamps = recent;
    this.buckets.set(key, entry);

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - recent.length),
      retryAfterSeconds: 0,
    };
  }

  reset(key?: string) {
    if (key) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }
}

// Endpoint-specific rate limiters (tunable via env for testing/production)
export function createAuthRateLimiters() {
  const loginMax = Number(process.env.RATE_LIMIT_LOGIN_MAX || 12);
  const registerMax = Number(process.env.RATE_LIMIT_REGISTER_MAX || 20);
  const resetMax = Number(process.env.RATE_LIMIT_RESET_MAX || 6);
  const windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);

  return {
    login: new SlidingWindowRateLimiter(loginMax, windowMs),
    register: new SlidingWindowRateLimiter(registerMax, windowMs),
    passwordReset: new SlidingWindowRateLimiter(resetMax, windowMs),
  };
}
