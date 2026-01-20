import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { 
  blacklistToken, 
  isTokenBlacklisted, 
  storeRefreshToken, 
  getRefreshToken,
  revokeRefreshToken,
  revokeAllUserRefreshTokens 
} from './redis-client.js';

// Fail-fast secret validation
const JWT_SECRET = process.env.JWT_SECRET;
const REFRESH_SECRET = process.env.REFRESH_SECRET || process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error('CRITICAL: JWT_SECRET environment variable is required. Application cannot start without it.');
}

if (!REFRESH_SECRET) {
  throw new Error('CRITICAL: REFRESH_SECRET environment variable is required. Application cannot start without it.');
}

// Token expiration times
const ACCESS_TOKEN_EXPIRY = process.env.ACCESS_TOKEN_EXPIRY || '15m';  // 15 minutes
const REFRESH_TOKEN_EXPIRY = process.env.REFRESH_TOKEN_EXPIRY || '7d';  // 7 days

// Convert expiry string to seconds for Redis TTL
function expiryToSeconds(expiry) {
  const match = expiry.match(/^(\d+)([smhd])$/);
  if (!match) throw new Error('Invalid expiry format');
  
  const value = parseInt(match[1]);
  const unit = match[2];
  
  const multipliers = {
    s: 1,
    m: 60,
    h: 3600,
    d: 86400
  };
  
  return value * multipliers[unit];
}

/**
 * Generate access and refresh tokens
 */
export async function generateTokenPair(userId, email, roles = [], additionalClaims = {}) {
  const tokenId = crypto.randomUUID();
  
  // Access token payload
  const accessPayload = {
    userId,
    email,
    roles,
    type: 'access',
    tokenId,
    ...additionalClaims
  };
  
  // Refresh token payload (minimal data)
  const refreshPayload = {
    userId,
    type: 'refresh',
    tokenId
  };
  
  // Generate tokens
  const accessToken = jwt.sign(accessPayload, JWT_SECRET, {
    expiresIn: ACCESS_TOKEN_EXPIRY,
    issuer: 'api-gateway',
    audience: 'api-services'
  });
  
  const refreshToken = jwt.sign(refreshPayload, REFRESH_SECRET, {
    expiresIn: REFRESH_TOKEN_EXPIRY,
    issuer: 'api-gateway',
    audience: 'api-services'
  });
  
  // Store refresh token in Redis
  const refreshExpirySeconds = expiryToSeconds(REFRESH_TOKEN_EXPIRY);
  await storeRefreshToken(userId, tokenId, refreshToken, refreshExpirySeconds);
  
  return {
    accessToken,
    refreshToken,
    tokenId,
    expiresIn: ACCESS_TOKEN_EXPIRY
  };
}

/**
 * Verify access token with blacklist check
 */
export async function verifyAccessToken(token) {
  try {
    // Check if token is blacklisted
    const isBlacklisted = await isTokenBlacklisted(token);
    if (isBlacklisted) {
      throw new Error('Token has been revoked');
    }
    
    // Verify JWT signature and expiration
    const decoded = jwt.verify(token, JWT_SECRET, {
      issuer: 'api-gateway',
      audience: 'api-services'
    });
    
    // Validate token type
    if (decoded.type !== 'access') {
      throw new Error('Invalid token type');
    }
    
    return decoded;
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new Error('Token has expired');
    } else if (error.name === 'JsonWebTokenError') {
      throw new Error('Invalid token');
    }
    throw error;
  }
}

/**
 * Verify refresh token and check Redis storage
 */
export async function verifyRefreshToken(token) {
  try {
    // Verify JWT signature and expiration
    const decoded = jwt.verify(token, REFRESH_SECRET, {
      issuer: 'api-gateway',
      audience: 'api-services'
    });
    
    // Validate token type
    if (decoded.type !== 'refresh') {
      throw new Error('Invalid token type');
    }
    
    // Check if refresh token exists in Redis
    const storedToken = await getRefreshToken(decoded.userId, decoded.tokenId);
    if (!storedToken || storedToken !== token) {
      throw new Error('Refresh token not found or invalid');
    }
    
    return decoded;
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new Error('Refresh token has expired');
    } else if (error.name === 'JsonWebTokenError') {
      throw new Error('Invalid refresh token');
    }
    throw error;
  }
}

/**
 * Revoke access token (add to blacklist)
 */
export async function revokeAccessToken(token) {
  try {
    const decoded = jwt.decode(token);
    if (!decoded || !decoded.exp) {
      throw new Error('Invalid token');
    }
    
    // Calculate remaining time until natural expiration
    const currentTime = Math.floor(Date.now() / 1000);
    const remainingTime = decoded.exp - currentTime;
    
    if (remainingTime > 0) {
      // Blacklist token for its remaining lifetime
      await blacklistToken(token, remainingTime);
    }
    
    return true;
  } catch (error) {
    console.error('Error revoking access token:', error);
    throw error;
  }
}

/**
 * Revoke refresh token (remove from Redis)
 */
export async function revokeRefreshTokenById(userId, tokenId) {
  await revokeRefreshToken(userId, tokenId);
}

/**
 * Revoke all tokens for a user (logout from all devices)
 */
export async function revokeAllUserTokens(userId) {
  const count = await revokeAllUserRefreshTokens(userId);
  return count;
}

/**
 * Refresh access token using refresh token
 */
export async function refreshAccessToken(refreshToken) {
  // Verify refresh token
  const decoded = await verifyRefreshToken(refreshToken);
  
  // Here you would typically fetch fresh user data from your database
  // For now, we'll use the userId from the refresh token
  // In a real implementation, fetch user details from auth-service
  
  const tokenId = crypto.randomUUID();
  
  const accessPayload = {
    userId: decoded.userId,
    type: 'access',
    tokenId
    // Add other claims from user data
  };
  
  const accessToken = jwt.sign(accessPayload, JWT_SECRET, {
    expiresIn: ACCESS_TOKEN_EXPIRY,
    issuer: 'api-gateway',
    audience: 'api-services'
  });
  
  return {
    accessToken,
    expiresIn: ACCESS_TOKEN_EXPIRY
  };
}

export default {
  generateTokenPair,
  verifyAccessToken,
  verifyRefreshToken,
  revokeAccessToken,
  revokeRefreshTokenById,
  revokeAllUserTokens,
  refreshAccessToken
};
