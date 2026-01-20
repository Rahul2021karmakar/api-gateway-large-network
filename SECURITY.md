# Security Implementation Guide

## 🔒 Critical Security Features Implemented

This API Gateway now includes enterprise-grade security features for production use.

### 1. Token Management

#### Access & Refresh Tokens
- **Access Token**: Short-lived (15 minutes by default)
  - Used for API requests
  - Contains user information and permissions
  - Expires quickly to limit exposure window
  
- **Refresh Token**: Long-lived (7 days by default)
  - Used only to obtain new access tokens
  - Stored in Redis for validation
  - Can be revoked independently

#### Token Expiration
All tokens now have mandatory expiration times:
```javascript
// In utils/token-manager.js
ACCESS_TOKEN_EXPIRY=15m   // Default: 15 minutes
REFRESH_TOKEN_EXPIRY=7d   // Default: 7 days
```

### 2. Token Blacklist (Revocation)

Tokens can be revoked before expiration using Redis-based blacklist:

- **Logout**: Revokes current access token
- **Logout All**: Revokes all tokens for a user across all devices
- **Password Change**: Should revoke all user tokens

```bash
# Logout endpoint
POST /auth/logout
Authorization: Bearer <access_token>

# Logout from all devices
POST /auth/logout-all
Authorization: Bearer <access_token>
```

### 3. Fail-Fast Secret Validation

The application will NOT start if JWT_SECRET is missing:

```javascript
// Both gateway.js and middleware/auth.js
if (!process.env.JWT_SECRET) {
  throw new Error('CRITICAL: JWT_SECRET environment variable is required');
}
```

**No fallback to default secrets** - you must set proper environment variables.

### 4. Redis Integration

Redis is used for:
- Token blacklist (revoked access tokens)
- Refresh token storage and validation
- Future: Rate limiting, session management

Connection details:
```env
REDIS_HOST=redis
REDIS_PORT=6379
```

## 🚀 Setup Instructions

### 1. Generate Secure Secrets

**NEVER use default secrets in production!**

```bash
# Generate JWT_SECRET
openssl rand -base64 32

# Generate REFRESH_SECRET
openssl rand -base64 32
```

### 2. Create .env File

```bash
cp .env.example .env
# Edit .env and add your generated secrets
```

### 3. Required Environment Variables

```env
JWT_SECRET=<your-generated-secret-here>
REFRESH_SECRET=<your-generated-refresh-secret-here>
ACCESS_TOKEN_EXPIRY=15m
REFRESH_TOKEN_EXPIRY=7d
REDIS_HOST=redis
REDIS_PORT=6379
```

### 4. Start Services

```bash
# Install dependencies
npm install

# Start with Docker Compose
docker-compose up -d

# Or start locally (ensure Redis is running)
npm start
```

## 🔐 Authentication Flow

### Login Flow
```
1. User → POST /graphql (login mutation) → Auth Service
2. Auth Service validates credentials
3. Auth Service calls token-manager.generateTokenPair()
4. Returns: { accessToken, refreshToken, expiresIn }
5. Client stores both tokens securely
```

### API Request Flow
```
1. Client → API Request with Authorization: Bearer <accessToken>
2. Gateway verifies token:
   a. Check Redis blacklist (is token revoked?)
   b. Verify JWT signature
   c. Check expiration
3. If valid: forward to microservice
4. If invalid: return 401 Unauthorized
```

### Token Refresh Flow
```
1. Access token expires (after 15min)
2. Client → POST /auth/refresh { refreshToken }
3. Gateway:
   a. Verify refresh token signature
   b. Check if exists in Redis
   c. Generate new access token
4. Returns: { accessToken, expiresIn }
5. Client uses new access token
```

### Logout Flow
```
1. Client → POST /auth/logout (with access token)
2. Gateway adds access token to Redis blacklist
3. Token remains blacklisted until natural expiration
4. Client discards both tokens
```

## 🛡️ Security Best Practices

### For Auth Service Implementation

When implementing your auth-service, use the token manager:

```javascript
import { generateTokenPair } from '../utils/token-manager.js';

// In your login resolver/controller
async function login(email, password) {
  // 1. Validate credentials
  const user = await validateUser(email, password);
  
  if (!user) {
    throw new Error('Invalid credentials');
  }
  
  // 2. Generate token pair
  const tokens = await generateTokenPair(
    user.id,
    user.email,
    user.roles || [],
    { /* additional claims */ }
  );
  
  // 3. Return tokens to client
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresIn: tokens.expiresIn,
    user: {
      id: user.id,
      email: user.email,
      name: user.name
    }
  };
}
```

### Token Storage on Client

**Web Applications:**
- Store refresh token in httpOnly cookie (most secure)
- Store access token in memory (not localStorage!)
- Alternative: localStorage with XSS protection

**Mobile Applications:**
- Use secure storage (Keychain on iOS, Keystore on Android)
- Never store in plain text

### When to Revoke Tokens

Revoke all user tokens when:
- User changes password
- User updates email
- Account is compromised
- User explicitly logs out from all devices
- Account is deactivated/deleted

```javascript
import { revokeAllUserTokens } from '../utils/token-manager.js';

// In password change handler
async function changePassword(userId, newPassword) {
  await updatePassword(userId, newPassword);
  await revokeAllUserTokens(userId);
  // User must login again on all devices
}
```

## 🔧 API Endpoints

### Authentication Endpoints

#### 1. Logout (Single Device)
```bash
POST /auth/logout
Authorization: Bearer <access_token>

Response:
{
  "message": "Logged out successfully",
  "success": true
}
```

#### 2. Logout All Devices
```bash
POST /auth/logout-all
Authorization: Bearer <access_token>

Response:
{
  "message": "Logged out from all devices successfully",
  "success": true,
  "devicesLoggedOut": 3
}
```

#### 3. Refresh Access Token
```bash
POST /auth/refresh
Content-Type: application/json

{
  "refreshToken": "<refresh_token>"
}

Response:
{
  "accessToken": "new_access_token_here",
  "expiresIn": "15m",
  "tokenType": "Bearer"
}
```

#### 4. Verify Token (Debug/Testing)
```bash
GET /auth/verify
Authorization: Bearer <access_token>

Response:
{
  "valid": true,
  "user": {
    "userId": "123",
    "email": "user@example.com",
    "roles": ["user"],
    "tokenId": "uuid-here"
  }
}
```

## 📊 Monitoring & Alerts

### Key Metrics to Monitor

1. **Failed Authentication Attempts**
   - High rate may indicate brute force attack
   
2. **Token Refresh Rate**
   - Unusual patterns may indicate token theft
   
3. **Blacklisted Token Count**
   - Monitor Redis memory usage
   
4. **Redis Connection Status**
   - Critical for token validation

### Health Checks

```bash
# Gateway health
GET /health

# Redis health
docker exec -it api-cache redis-cli ping
```

## 🚨 Security Checklist

Before deploying to production:

- [ ] JWT_SECRET set to strong random value (min 32 characters)
- [ ] REFRESH_SECRET set to different strong random value
- [ ] No hardcoded secrets in code
- [ ] Redis is password-protected (add REDIS_PASSWORD)
- [ ] TLS/SSL enabled for all external traffic
- [ ] Rate limiting configured
- [ ] Logging enabled for security events
- [ ] Token expiration times configured appropriately
- [ ] Backup strategy for Redis data
- [ ] Monitoring and alerts configured

## 🔄 Token Rotation Strategy

For maximum security:

1. **Short access token lifetime** (5-15 minutes)
2. **Rotate refresh tokens** on each use (optional, implement if needed)
3. **Limit refresh token reuse** (detection of token theft)
4. **Regular secret rotation** (plan for quarterly rotation)

## 📚 Additional Resources

- [JWT Best Practices](https://tools.ietf.org/html/rfc8725)
- [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [Redis Security](https://redis.io/topics/security)

## ❓ FAQ

**Q: What happens if Redis goes down?**
A: All token validations will fail. Ensure Redis has high availability (Redis Sentinel or Redis Cluster).

**Q: Can I use a different expiry time per user?**
A: Yes, modify `generateTokenPair()` to accept custom expiry times.

**Q: How do I handle token refresh on mobile apps?**
A: Implement automatic refresh logic that triggers before access token expires.

**Q: Should I verify tokens in microservices too?**
A: Optional. Gateway already verifies. Microservices can trust the `x-gateway-request` header or re-verify for defense in depth.
