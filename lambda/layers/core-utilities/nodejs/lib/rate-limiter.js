/**
 * Rate Limiter with Token Bucket Algorithm
 * Manages API request rate limiting across Lambda invocations
 */

/**
 * Token Bucket Rate Limiter
 * In-memory implementation (per Lambda instance)
 * For cross-invocation rate limiting, would need DynamoDB or ElastiCache
 */
export class RateLimiter {
  constructor(config = {}) {
    this.requestsPerSecond = config.requestsPerSecond || 10;
    this.requestsPerMinute = config.requestsPerMinute || 100;
    this.burstSize = config.burstSize || this.requestsPerSecond * 2;
    
    // Token buckets
    this.secondBucket = {
      tokens: this.requestsPerSecond,
      lastRefill: Date.now(),
      capacity: this.requestsPerSecond,
      refillRate: this.requestsPerSecond, // tokens per second
      refillInterval: 1000 // ms
    };
    
    this.minuteBucket = {
      tokens: this.requestsPerMinute,
      lastRefill: Date.now(),
      capacity: this.requestsPerMinute,
      refillRate: this.requestsPerMinute / 60, // tokens per second
      refillInterval: 60000 // ms
    };
    
    this.burstBucket = {
      tokens: this.burstSize,
      lastRefill: Date.now(),
      capacity: this.burstSize,
      refillRate: this.requestsPerSecond,
      refillInterval: 1000
    };
  }
  
  /**
   * Refill tokens based on elapsed time
   * @param {Object} bucket
   */
  refillBucket(bucket) {
    const now = Date.now();
    const elapsed = now - bucket.lastRefill;
    
    if (elapsed > 0) {
      const tokensToAdd = (elapsed / 1000) * bucket.refillRate;
      bucket.tokens = Math.min(bucket.capacity, bucket.tokens + tokensToAdd);
      bucket.lastRefill = now;
    }
  }
  
  /**
   * Check if request can proceed
   * @param {number} cost - Number of tokens required (default 1)
   * @returns {Object} Status and wait time if throttled
   */
  checkLimit(cost = 1) {
    // Refill all buckets
    this.refillBucket(this.secondBucket);
    this.refillBucket(this.minuteBucket);
    this.refillBucket(this.burstBucket);
    
    // Check all buckets
    const checks = [
      { bucket: this.secondBucket, name: 'per-second' },
      { bucket: this.minuteBucket, name: 'per-minute' },
      { bucket: this.burstBucket, name: 'burst' }
    ];
    
    for (const { bucket, name } of checks) {
      if (bucket.tokens < cost) {
        const tokensNeeded = cost - bucket.tokens;
        const waitMs = Math.ceil((tokensNeeded / bucket.refillRate) * 1000);
        
        return {
          allowed: false,
          limitType: name,
          availableTokens: Math.floor(bucket.tokens),
          tokensNeeded,
          waitMs,
          retryAfter: new Date(Date.now() + waitMs).toISOString()
        };
      }
    }
    
    return {
      allowed: true,
      availableTokens: {
        perSecond: Math.floor(this.secondBucket.tokens),
        perMinute: Math.floor(this.minuteBucket.tokens),
        burst: Math.floor(this.burstBucket.tokens)
      }
    };
  }
  
  /**
   * Consume tokens for a request
   * @param {number} cost - Number of tokens to consume
   * @returns {boolean} Success
   */
  consume(cost = 1) {
    const check = this.checkLimit(cost);
    
    if (!check.allowed) {
      return false;
    }
    
    // Deduct from all buckets
    this.secondBucket.tokens -= cost;
    this.minuteBucket.tokens -= cost;
    this.burstBucket.tokens -= cost;
    
    return true;
  }
  
  /**
   * Async wait with rate limiting
   * Will wait if rate limit exceeded
   * @param {number} cost - Token cost
   * @returns {Promise<Object>} Status after wait
   */
  async acquire(cost = 1) {
    let check = this.checkLimit(cost);
    
    if (!check.allowed) {
      console.log(`⏳ Rate limit reached (${check.limitType}), waiting ${check.waitMs}ms...`);
      await this.sleep(check.waitMs);
      
      // Re-check after wait
      check = this.checkLimit(cost);
    }
    
    if (check.allowed) {
      this.consume(cost);
      return {
        acquired: true,
        waited: !check.allowed,
        ...check
      };
    }
    
    // Still can't proceed (shouldn't happen after wait)
    throw new Error(`Rate limit still exceeded after wait: ${check.limitType}`);
  }
  
  /**
   * Sleep utility
   * @param {number} ms
   * @returns {Promise}
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  
  /**
   * Get current rate limit status
   * @returns {Object} Status of all buckets
   */
  getStatus() {
    this.refillBucket(this.secondBucket);
    this.refillBucket(this.minuteBucket);
    this.refillBucket(this.burstBucket);
    
    return {
      perSecond: {
        available: Math.floor(this.secondBucket.tokens),
        capacity: this.secondBucket.capacity,
        percentAvailable: Math.round((this.secondBucket.tokens / this.secondBucket.capacity) * 100)
      },
      perMinute: {
        available: Math.floor(this.minuteBucket.tokens),
        capacity: this.minuteBucket.capacity,
        percentAvailable: Math.round((this.minuteBucket.tokens / this.minuteBucket.capacity) * 100)
      },
      burst: {
        available: Math.floor(this.burstBucket.tokens),
        capacity: this.burstBucket.capacity,
        percentAvailable: Math.round((this.burstBucket.tokens / this.burstBucket.capacity) * 100)
      }
    };
  }
  
  /**
   * Reset all buckets (for testing)
   */
  reset() {
    this.secondBucket.tokens = this.secondBucket.capacity;
    this.minuteBucket.tokens = this.minuteBucket.capacity;
    this.burstBucket.tokens = this.burstBucket.capacity;
    
    const now = Date.now();
    this.secondBucket.lastRefill = now;
    this.minuteBucket.lastRefill = now;
    this.burstBucket.lastRefill = now;
  }
}

/**
 * Create rate limiter from options
 * @param {Object} options - From state.context.options.rateLimits
 * @returns {RateLimiter|null}
 */
export function createRateLimiter(options = {}) {
  if (!options || options.enabled === false) {
    return null;
  }
  
  return new RateLimiter({
    requestsPerSecond: options.requestsPerSecond || 5,
    requestsPerMinute: options.requestsPerMinute || 100,
    burstSize: options.burstSize
  });
}

/**
 * Wrap an async function with rate limiting
 * @param {Function} fn - Async function to wrap
 * @param {RateLimiter} rateLimiter
 * @param {number} cost - Token cost per call
 * @returns {Function} Wrapped function
 */
export function withRateLimit(fn, rateLimiter, cost = 1) {
  return async (...args) => {
    if (rateLimiter) {
      await rateLimiter.acquire(cost);
    }
    return await fn(...args);
  };
}
