import Redis from 'ioredis';

// Fail-fast if Redis connection is required but unavailable
const REDIS_HOST = process.env.REDIS_HOST || 'localhost';
const REDIS_PORT = process.env.REDIS_PORT || 6379;

let redisClient = null;

export function initRedis() {
  try {
    redisClient = new Redis({
      host: REDIS_HOST,
      port: REDIS_PORT,
      retryStrategy: (times) => {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: false
    });

    redisClient.on('connect', () => {
      console.log('✅ Redis connected successfully');
    });

    redisClient.on('error', (err) => {
      console.error('❌ Redis connection error:', err.message);
    });

    redisClient.on('close', () => {
      console.log('⚠️  Redis connection closed');
    });

    return redisClient;
  } catch (error) {
    console.error('❌ Failed to initialize Redis:', error);
    throw error;
  }
}

export function getRedisClient() {
  if (!redisClient) {
    throw new Error('Redis client not initialized. Call initRedis() first.');
  }
  return redisClient;
}

// Token blacklist operations
export async function blacklistToken(token, expiresIn) {
  const client = getRedisClient();
  const key = `blacklist:${token}`;
  await client.set(key, '1', 'EX', expiresIn);
}

export async function isTokenBlacklisted(token) {
  const client = getRedisClient();
  const key = `blacklist:${token}`;
  const result = await client.exists(key);
  return result === 1;
}

// Refresh token operations
export async function storeRefreshToken(userId, tokenId, refreshToken, expiresIn) {
  const client = getRedisClient();
  const key = `refresh:${userId}:${tokenId}`;
  await client.set(key, refreshToken, 'EX', expiresIn);
}

export async function getRefreshToken(userId, tokenId) {
  const client = getRedisClient();
  const key = `refresh:${userId}:${tokenId}`;
  return await client.get(key);
}

export async function revokeRefreshToken(userId, tokenId) {
  const client = getRedisClient();
  const key = `refresh:${userId}:${tokenId}`;
  await client.del(key);
}

export async function revokeAllUserRefreshTokens(userId) {
  const client = getRedisClient();
  const pattern = `refresh:${userId}:*`;
  const keys = await client.keys(pattern);
  
  if (keys.length > 0) {
    await client.del(...keys);
  }
  
  return keys.length;
}

export default {
  initRedis,
  getRedisClient,
  blacklistToken,
  isTokenBlacklisted,
  storeRefreshToken,
  getRefreshToken,
  revokeRefreshToken,
  revokeAllUserRefreshTokens
};
