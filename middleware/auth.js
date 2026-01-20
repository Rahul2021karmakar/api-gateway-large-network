import jwt from 'jsonwebtoken';
import { verifyAccessToken } from '../utils/token-manager.js';

// Fail-fast secret validation
if (!process.env.JWT_SECRET) {
  throw new Error('CRITICAL: JWT_SECRET environment variable is required. Application cannot start without it.');
}

/**
 * Authentication middleware for different API types
 */
export class AuthMiddleware {
  constructor(options = {}) {
    this.jwtSecret = process.env.JWT_SECRET; // No fallback - must be set
    this.publicPaths = options.publicPaths || [
      '/health',
      '/upload/public',
      '/api/v1/public'
    ];
    this.publicGraphQLOperations = options.publicGraphQLOperations || [
      'login',
      'register',
      'forgotPassword',
      'resetPassword',
      'refreshToken'
    ];
  }

  /**
   * Express middleware for REST APIs with blacklist checking
   */
  restAuth = (options = {}) => {
    const { required = true } = options;
    
    return async (req, res, next) => {
      // Check if this is a public path
      const isPublicPath = this.publicPaths.some(path => 
        req.path.startsWith(path)
      );
      
      if (isPublicPath) {
        return next();
      }

      const auth = req.headers.authorization;
      
      if (!auth && required) {
        return res.status(401).json({ 
          error: 'Unauthorized', 
          message: 'No authorization token provided' 
        });
      }

      if (!auth && !required) {
        req.user = null;
        return next();
      }

      try {
        const token = auth.replace('Bearer ', '');
        
        // Verify token with blacklist check
        const user = await verifyAccessToken(token);
        
        req.user = user;
        req.token = token;
        next();
      } catch (error) {
        if (required) {
          const message = error.message || 'Invalid or expired token';
          return res.status(401).json({ 
            error: 'Unauthorized', 
            message 
          });
        } else {
          req.user = null;
          next();
        }
      }
    };
  };

  /**
   * GraphQL context authentication with blacklist checking
   */
  graphqlAuth = async ({ req }) => {
    const auth = req.headers.authorization;
    const operation = req.body?.query || req.query?.query || '';
    
    // Extract operation name from GraphQL query
    const operationName = this.extractOperationName(operation);
    
    // Check if this is a public operation
    const isPublicOperation = this.publicGraphQLOperations.some(op => 
      operationName.toLowerCase().includes(op.toLowerCase())
    );
    
    // For public operations, don't require authentication
    if (isPublicOperation) {
      return { 
        user: null, 
        isPublicOperation: true,
        operationName,
        originalToken: auth
      };
    }
    
    // For protected operations, verify JWT
    if (!auth) {
      return { 
        user: null, 
        isPublicOperation: false,
        operationName,
        error: 'No authorization header provided'
      };
    }

    try {
      const token = auth.replace('Bearer ', '');
      
      // Verify token with blacklist check
      const user = await verifyAccessToken(token);
      
      return { 
        user: { ...user, token }, 
        isPublicOperation: false,
        operationName
      };
    } catch (error) {
      return { 
        user: null, 
        isPublicOperation: false,
        operationName,
        error: error.message || 'Invalid or expired token'
      };
    }
  };

  /**
   * Role-based access control middleware
   */
  requireRole = (roles = []) => {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({ 
          error: 'Unauthorized', 
          message: 'Authentication required' 
        });
      }

      const userRoles = req.user.roles || [];
      const hasRequiredRole = roles.some(role => 
        userRoles.includes(role)
      );

      if (!hasRequiredRole) {
        return res.status(403).json({ 
          error: 'Forbidden', 
          message: 'Insufficient permissions' 
        });
      }

      next();
    };
  };

  /**
   * API key authentication for service-to-service communication
   */
  apiKeyAuth = (validKeys = []) => {
    return (req, res, next) => {
      const apiKey = req.headers['x-api-key'];
      
      if (!apiKey) {
        return res.status(401).json({ 
          error: 'Unauthorized', 
          message: 'API key required' 
        });
      }

      if (!validKeys.includes(apiKey)) {
        return res.status(401).json({ 
          error: 'Unauthorized', 
          message: 'Invalid API key' 
        });
      }

      req.apiKeyAuth = true;
      next();
    };
  };

  /**
   * Rate limiting based on user
   */
  userRateLimit = (options = {}) => {
    const { maxRequests = 100, windowMs = 60000 } = options;
    const userRequestCounts = new Map();

    return (req, res, next) => {
      const userId = req.user?.id || req.ip;
      const now = Date.now();
      
      // Clean old entries
      for (const [key, data] of userRequestCounts.entries()) {
        if (now - data.resetTime > windowMs) {
          userRequestCounts.delete(key);
        }
      }

      const userRequests = userRequestCounts.get(userId) || {
        count: 0,
        resetTime: now
      };

      if (now - userRequests.resetTime > windowMs) {
        userRequests.count = 0;
        userRequests.resetTime = now;
      }

      if (userRequests.count >= maxRequests) {
        return res.status(429).json({
          error: 'Too Many Requests',
          message: 'Rate limit exceeded',
          retryAfter: Math.ceil((userRequests.resetTime + windowMs - now) / 1000)
        });
      }

      userRequests.count++;
      userRequestCounts.set(userId, userRequests);
      
      next();
    };
  };

  /**
   * Extract operation name from GraphQL query
   */
  extractOperationName(query) {
    if (!query) return '';
    
    // Simple regex to extract operation name
    const match = query.match(/(?:query|mutation|subscription)\s+(\w+)/i);
    if (match) return match[1];
    
    // Try to find operation in the query string
    const operationMatch = query.match(/{\s*(\w+)/);
    if (operationMatch) return operationMatch[1];
    
    return '';
  }

  /**
   * Validate file upload permissions with token verification
   */
  uploadAuth = (options = {}) => {
    const { 
      maxFileSize = 50 * 1024 * 1024, // 50MB
      allowedMimeTypes = ['image/jpeg', 'image/png', 'image/gif', 'application/pdf'],
      requireAuth = true
    } = options;

    return async (req, res, next) => {
      // Verify auth token first if required
      if (requireAuth) {
        const auth = req.headers.authorization;
        
        if (!auth) {
          return res.status(401).json({ 
            error: 'Unauthorized', 
            message: 'Authentication required for file upload' 
          });
        }

        try {
          const token = auth.replace('Bearer ', '');
          const user = await verifyAccessToken(token);
          req.user = user;
          req.token = token;
        } catch (error) {
          return res.status(401).json({ 
            error: 'Unauthorized', 
            message: error.message || 'Invalid or expired token'
          });
        }
      }

      // File size validation (if file is present)
      if (req.file && req.file.size > maxFileSize) {
        return res.status(413).json({
          error: 'File Too Large',
          message: `File size exceeds ${maxFileSize} bytes`
        });
      }

      // MIME type validation (if file is present)
      if (req.file && !allowedMimeTypes.includes(req.file.mimetype)) {
        return res.status(415).json({
          error: 'Unsupported Media Type',
          message: `File type ${req.file.mimetype} not allowed`
        });
      }

      next();
    };
  };
}

// Default instance
export const authMiddleware = new AuthMiddleware();

// Helper functions for common use cases
export const requireAuth = authMiddleware.restAuth({ required: true });
export const optionalAuth = authMiddleware.restAuth({ required: false });
export const requireRole = authMiddleware.requireRole;
export const apiKeyAuth = authMiddleware.apiKeyAuth;
export const userRateLimit = authMiddleware.userRateLimit;
export const uploadAuth = authMiddleware.uploadAuth;