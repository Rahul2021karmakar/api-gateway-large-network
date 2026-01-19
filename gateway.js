import { ApolloServer } from "@apollo/server";
import { ApolloGateway, RemoteGraphQLDataSource } from "@apollo/gateway";
import { expressMiddleware } from "@apollo/server/express4";
import express from "express";
import cors from "cors";
import jwt from "jsonwebtoken";
import multer from "multer";
import { authMiddleware, requireAuth, optionalAuth, uploadAuth } from "./middleware/auth.js";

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
    // Add new services here:
    { name: "payment", url: "http://payment-service:4004/graphql" },
    { name: "notification", url: "http://notification-service:4005/graphql" },
    { name: "product", url: "http://product-service:4006/graphql" }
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
      // Add new public operations here:
      'getPublicProducts',
      'searchProducts',
      'getProductCategories',
      'checkPaymentStatus'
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
    
    // For protected operations, verify JWT
    if (!auth) {
      return { 
        user: null, 
        isPublicOperation: false,
        error: 'No authorization header provided'
      };
    }

    try {
      const token = auth.replace("Bearer ", "");
      const user = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
      return { 
        user: { ...user, token }, 
        isPublicOperation: false 
      };
    } catch (error) {
      return { 
        user: null, 
        isPublicOperation: false,
        error: 'Invalid token'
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
  
  app.listen(PORT, () => {
    console.log(`🚀 Apollo Gateway ready at http://localhost:${PORT}/graphql`);
  });
}

startServer().catch(error => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
