import { ApolloServer } from "@apollo/server";
import { ApolloGateway, RemoteGraphQLDataSource } from "@apollo/gateway";
import { expressMiddleware } from "@apollo/server/express4";
import express from "express";
import cors from "cors";
import jwt from "jsonwebtoken";
import multer from "multer";
import { authMiddleware, requireAuth, optionalAuth, uploadAuth } from "./middleware/auth.js";
import { initRedis } from "./utils/redis-client.js";
import { 
  verifyAccessToken, 
  revokeAccessToken, 
  refreshAccessToken,
  revokeAllUserTokens 
} from "./utils/token-manager.js";

// Fail-fast secret validation
if (!process.env.JWT_SECRET) {
  throw new Error('CRITICAL: JWT_SECRET environment variable is required. Application cannot start without it.');
}

// Initialize Redis
let redis;
try {
  redis = initRedis();
  console.log('✅ Redis initialized successfully');
} catch (error) {
  console.error('❌ Failed to initialize Redis:', error);
  process.exit(1);
}

// Custom data source for handling authentication
class AuthDataSource extends RemoteGraphQLDataSource {
  willSendRequest({ request, context }) {
    // Forward authorization header for authorized services
    if (context.user && context.user.token) {
      request.http.headers.set('authorization', `Bearer ${context.user.token}`);
    }
    
    // Add service-specific headers
    request.http.headers.set('x-gateway-request', 'true');
  }
}

const gateway = new ApolloGateway({
  serviceList: [
    { name: "auth", url: "http://auth-service:4001/graphql" },
    { name: "user", url: "http://user-service:4002/graphql" },
    { name: "order", url: "http://order-service:4003/graphql" },
    { name: "payment", url: "http://payment-service:4004/graphql" }
  ],
  buildService({ url }) {
    return new AuthDataSource({ url });
  }
});

const server = new ApolloServer({
  gateway,
  // Enhanced context for handling both authorized and unauthorized operations
  context: async ({ req }) => {
    const auth = req.headers.authorization;
    const operation = req.body?.query || req.query?.query || '';
    
    // Check if this is a public operation (login, register, etc.)
    const publicOperations = [
      'login',
      'register',
      'forgotPassword',
      'resetPassword',
      'refreshToken',
      'getPublicProducts',
      'searchProducts',
      'getProductCategories'
    ];
    
    const isPublicOperation = publicOperations.some(op => 
      operation.toLowerCase().includes(op.toLowerCase())
    );
    
    // For public operations, don't require authentication
    if (isPublicOperation) {
      return { 
        user: null, 
        isPublicOperation: true,
        originalToken: auth
      };
    }
    
    // For protected operations, verify JWT with blacklist check
    if (!auth) {
      return { 
        user: null, 
        isPublicOperation: false,
        error: 'No authorization header provided'
      };
    }

    try {
      const token = auth.replace("Bearer ", "");
      
      // Verify token with blacklist check
      const user = await verifyAccessToken(token);
      
      return { 
        user: { ...user, token }, 
        isPublicOperation: false 
      };
    } catch (error) {
      return { 
        user: null, 
        isPublicOperation: false,
        error: error.message || 'Invalid token'
      };
    }
  },
  
  // Add custom plugins for logging and error handling
  plugins: [
    {
      requestDidStart() {
        return {
          didResolveOperation(requestContext) {
            console.log(`GraphQL Operation: ${requestContext.request.operationName || 'unnamed'}`);
          },
          didEncounterErrors(requestContext) {
            console.error('GraphQL errors:', requestContext.errors);
          }
        };
      }
    }
  ]
});

const app = express();
const PORT = process.env.PORT || 4000;

async function startServer() {
  await server.start();
  
  app.use('/graphql', 
    cors(),
    express.json({ limit: '10mb' }),
    expressMiddleware(server)
  );
  
  // Health check endpoint
  app.get('/health', (req, res) => {
    res.json({ status: 'healthy', timestamp: new Date().toISOString() });
  });

  // Logout endpoint - revoke access token
  app.post('/auth/logout', async (req, res) => {
    try {
      const auth = req.headers.authorization;
      
      if (!auth) {
        return res.status(400).json({ 
          error: 'Bad Request',
          message: 'No token provided' 
        });
      }

      const token = auth.replace('Bearer ', '');
      
      // Revoke the access token
      await revokeAccessToken(token);
      
      res.json({ 
        message: 'Logged out successfully',
        success: true 
      });
    } catch (error) {
      console.error('Logout error:', error);
      res.status(500).json({ 
        error: 'Internal Server Error',
        message: 'Failed to logout' 
      });
    }
  });

  // Logout from all devices - revoke all user tokens
  app.post('/auth/logout-all', async (req, res) => {
    try {
      const auth = req.headers.authorization;
      
      if (!auth) {
        return res.status(401).json({ 
          error: 'Unauthorized',
          message: 'Authentication required' 
        });
      }

      const token = auth.replace('Bearer ', '');
      
      // Verify token to get user ID
      const user = await verifyAccessToken(token);
      
      // Revoke current token
      await revokeAccessToken(token);
      
      // Revoke all refresh tokens for this user
      const count = await revokeAllUserTokens(user.userId);
      
      res.json({ 
        message: 'Logged out from all devices successfully',
        success: true,
        devicesLoggedOut: count
      });
    } catch (error) {
      console.error('Logout all error:', error);
      res.status(500).json({ 
        error: 'Internal Server Error',
        message: 'Failed to logout from all devices' 
      });
    }
  });

  // Refresh token endpoint - get new access token
  app.post('/auth/refresh', express.json(), async (req, res) => {
    try {
      const { refreshToken } = req.body;
      
      if (!refreshToken) {
        return res.status(400).json({ 
          error: 'Bad Request',
          message: 'Refresh token required' 
        });
      }

      // Get new access token
      const result = await refreshAccessToken(refreshToken);
      
      res.json({ 
        accessToken: result.accessToken,
        expiresIn: result.expiresIn,
        tokenType: 'Bearer'
      });
    } catch (error) {
      console.error('Refresh token error:', error);
      res.status(401).json({ 
        error: 'Unauthorized',
        message: error.message || 'Invalid or expired refresh token' 
      });
    }
  });

  // Token verification endpoint (for debugging/testing)
  app.get('/auth/verify', async (req, res) => {
    try {
      const auth = req.headers.authorization;
      
      if (!auth) {
        return res.status(401).json({ 
          error: 'Unauthorized',
          message: 'No token provided' 
        });
      }

      const token = auth.replace('Bearer ', '');
      const user = await verifyAccessToken(token);
      
      res.json({ 
        valid: true,
        user: {
          userId: user.userId,
          email: user.email,
          roles: user.roles,
          tokenId: user.tokenId
        }
      });
    } catch (error) {
      res.status(401).json({ 
        valid: false,
        error: error.message || 'Invalid token' 
      });
    }
  });
  
  app.listen(PORT, () => {
    console.log(`🚀 Apollo Gateway ready at http://localhost:${PORT}/graphql`);
  });
}

startServer().catch(error => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
