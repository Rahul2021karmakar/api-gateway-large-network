# API Gateway - NGINX + Apollo GraphQL

A comprehensive API Gateway solution that handles mixed REST and GraphQL APIs with authentication, file uploads, and rate limiting.

## 🏗️ Architecture

```
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────┐
│   Client Apps   │───▶│  NGINX Gateway   │───▶│ Apollo Gateway  │
└─────────────────┘    └──────────────────┘    └─────────────────┘
                               │                        │
                               ▼                        ▼
                       ┌──────────────┐        ┌────────────────┐
                       │ Upload Service│        │ GraphQL Services│
                       │   (REST)     │        │ • Auth Service │
                       └──────────────┘        │ • User Service │
                               │               │ • Order Service│
                               ▼               └────────────────┘
                       ┌──────────────┐
                       │ REST APIs    │
                       │ (v1, v2)     │
                       └──────────────┘
```

## ✨ Features

### 🔐 Authentication & Authorization
- **JWT-based authentication** for all protected endpoints
- **Public GraphQL operations** (login, register, forgot password)
- **Role-based access control** for REST APIs
- **API key authentication** for service-to-service communication

### 🌐 API Support
- **GraphQL Federation** with Apollo Gateway
- **REST API routing** with versioning support (v1, v2)
- **File upload handling** with size and type validation
- **Mixed authentication** - some APIs require auth, others don't

### 🛡️ Security
- **Rate limiting** per IP and per user
- **CORS configuration** for cross-origin requests
- **Security headers** (HSTS, XSS protection, etc.)
- **SSL/TLS termination** at NGINX level
- **Request/response logging** with performance metrics

### 📁 File Upload
- **Large file support** (up to 500MB)
- **Progress tracking** for uploads
- **MIME type validation**
- **Upload authentication**

## 🚀 Quick Start

### Prerequisites
- Docker and Docker Compose
- OpenSSL (for SSL certificates)

### 1. Clone and Setup
```bash
# Make startup script executable
chmod +x start.sh

# Start the gateway
./start.sh
```

### 2. Configuration
Update the `.env` file created by the startup script:

```env
# JWT Secret (IMPORTANT: Change this in production!)
JWT_SECRET=your-super-secret-jwt-key-change-this-in-production

# Database URLs
AUTH_DB_URL=postgresql://user:password@localhost:5432/auth_db
USER_DB_URL=postgresql://user:password@localhost:5432/user_db
ORDER_DB_URL=postgresql://user:password@localhost:5432/order_db
API_DB_URL=postgresql://user:password@localhost:5432/api_db
```

### 3. Access Your APIs

| Service | URL | Description |
|---------|-----|-------------|
| GraphQL Gateway | `https://localhost/graphql` | Main GraphQL endpoint |
| GraphQL Playground | `https://localhost/graphql-playground` | Interactive GraphQL IDE |
| File Upload | `https://localhost/upload` | File upload endpoint |
| REST API v1 | `https://localhost/api/v1/` | REST API version 1 |
| REST API v2 | `https://localhost/api/v2/` | REST API version 2 |
| Health Check | `https://localhost/health` | Gateway health status |

## 📝 API Usage Examples

### GraphQL - Public Operations (No Auth Required)
```graphql
# Login
mutation Login($email: String!, $password: String!) {
  login(email: $email, password: $password) {
    token
    user {
      id
      email
      name
    }
  }
}

# Register
mutation Register($input: RegisterInput!) {
  register(input: $input) {
    token
    user {
      id
      email
      name
    }
  }
}
```

### GraphQL - Protected Operations (Auth Required)
```graphql
# Get user profile (requires Authorization header)
query GetProfile {
  me {
    id
    email
    name
    orders {
      id
      status
      total
    }
  }
}
```

### REST API Examples
```bash
# Public endpoint
curl -X GET https://localhost/api/v1/public/status

# Protected endpoint
curl -X GET https://localhost/api/v1/users/profile \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"

# File upload
curl -X POST https://localhost/upload \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -F "file=@image.jpg"
```

## 🔧 Configuration

### NGINX Configuration
Key features in `nginx.conf`:
- SSL/TLS configuration
- Rate limiting zones
- CORS headers
- File upload settings
- Error handling

### Apollo Gateway Configuration
Key features in `gateway.js`:
- Service federation
- Authentication middleware
- Public/private operation detection
- Custom data sources

### Authentication Middleware
Located in `middleware/auth.js`:
- JWT verification
- Role-based access control
- API key authentication
- Upload validation

## 🐳 Docker Services

| Service | Container | Port | Purpose |
|---------|-----------|------|---------|
| NGINX | `api-gateway-nginx` | 80, 443 | Reverse proxy & load balancer |
| Apollo Gateway | `apollo-gateway` | 4000 | GraphQL federation gateway |
| Auth Service | `auth-service` | 4001 | Authentication & authorization |
| User Service | `user-service` | 4002 | User management |
| Order Service | `order-service` | 4003 | Order processing |
| Upload Service | `upload-service` | 8080 | File upload handling |
| REST API Service | `rest-api-service` | 3000 | REST API endpoints |
| Redis | `api-cache` | 6379 | Caching & rate limiting |

## 📊 Monitoring & Logging

### View Logs
```bash
# All services
docker-compose logs -f

# Specific service
docker-compose logs -f nginx
docker-compose logs -f apollo-gateway

# NGINX access logs
docker-compose exec nginx tail -f /var/log/nginx/access.log
```

### Health Checks
```bash
# Gateway health
curl https://localhost/health

# Individual service health
curl http://localhost:4000/health
```

## 🛠️ Development

### Local Development
```bash
# Install dependencies
npm install

# Start in development mode
npm run dev
```

### Adding New Services
1. Add service to `docker-compose.yml`
2. Update Apollo Gateway service list in `gateway.js`
3. Add routing rules to `nginx.conf`

### Environment Variables
```env
NODE_ENV=production
PORT=4000
JWT_SECRET=your-secret-key
AUTH_SERVICE_URL=http://auth-service:4001/graphql
USER_SERVICE_URL=http://user-service:4002/graphql
ORDER_SERVICE_URL=http://order-service:4003/graphql
```

## 🔒 Security Best Practices

### Production Deployment
1. **Change default JWT secret**
2. **Use real SSL certificates** (not self-signed)
3. **Configure proper CORS origins**
4. **Set up monitoring and alerting**
5. **Use environment-specific configs**
6. **Enable rate limiting per user**
7. **Set up log aggregation**

### SSL Configuration
Replace self-signed certificates with real ones:
```bash
# Place your certificates
cp your-domain.crt ssl/api.example.com.crt
cp your-domain.key ssl/api.example.com.key
```

## 🚨 Troubleshooting

### Common Issues

#### Services Not Starting
```bash
# Check service status
docker-compose ps

# View service logs
docker-compose logs [service-name]

# Restart services
docker-compose restart
```

#### SSL Certificate Issues
```bash
# Regenerate self-signed certificates
rm ssl/*
./start.sh
```

#### Authentication Issues
- Verify JWT_SECRET is consistent across services
- Check token format: `Bearer <token>`
- Ensure clocks are synchronized

#### File Upload Issues
- Check file size limits in both NGINX and application
- Verify upload directory permissions
- Check available disk space

### Performance Tuning
- Adjust NGINX worker processes
- Configure connection pooling
- Set appropriate cache headers
- Monitor resource usage

## 🤝 Contributing
1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## 📄 License
ISC License