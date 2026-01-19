# 📖 How to Add APIs to Your Gateway

This guide shows you exactly how to add different types of APIs to your NGINX + Apollo GraphQL Gateway.

## 🔄 Quick Reference

| API Type | Files to Update | Steps |
|----------|----------------|-------|
| **GraphQL Service** | `gateway.js` | Add to serviceList + public operations |
| **REST API** | `nginx.conf` + `docker-compose.yml` | Add upstream + location + service |
| **File Upload** | `nginx.conf` | Add location with size limits |
| **Public APIs** | `gateway.js` + `nginx.conf` | Configure auth bypass |

---

## 🎯 Adding GraphQL Services

### Step 1: Add to Apollo Gateway Service List

Edit `gateway.js`:

```javascript
const gateway = new ApolloGateway({
  serviceList: [
    { name: "auth", url: "http://auth-service:4001/graphql" },
    { name: "user", url: "http://user-service:4002/graphql" },
    { name: "order", url: "http://order-service:4003/graphql" },
    
    // ✨ ADD NEW SERVICES HERE:
    { name: "payment", url: "http://payment-service:4004/graphql" },
    { name: "notification", url: "http://notification-service:4005/graphql" },
    { name: "product", url: "http://product-service:4006/graphql" }
  ],
  // ...
});
```

### Step 2: Add Public Operations (if needed)

If your new service has public operations, add them:

```javascript
const publicOperations = [
  'login',
  'register', 
  'forgotPassword',
  'resetPassword',
  'refreshToken',
  
  // ✨ ADD NEW PUBLIC OPERATIONS:
  'getPublicProducts',      // product service
  'searchProducts',         // product service
  'getProductCategories',   // product service
  'checkPaymentStatus'      // payment service
];
```

### Step 3: Add Docker Service

Edit `docker-compose.yml`:

```yaml
# Payment Service (GraphQL)
payment-service:
  image: your-registry/payment-service:latest
  container_name: payment-service
  ports:
    - "4004:4004"
  environment:
    - NODE_ENV=production
    - PORT=4004
    - DATABASE_URL=${PAYMENT_DB_URL}
  networks:
    - api-network
  restart: unless-stopped
```

---

## 🌐 Adding REST APIs

### Step 1: Add Upstream in NGINX

Edit `nginx.conf` in the upstreams section:

```nginx
# Add new REST service upstreams:
upstream payments_service {
    server payments-service:3001 max_fails=3 fail_timeout=30s;
    keepalive 16;
}

upstream analytics_service {
    server analytics-service:3002 max_fails=3 fail_timeout=30s;
    keepalive 16;
}
```

### Step 2: Add Location Block

Add location blocks in the server section:

```nginx
# Payments API - with special rate limiting
location ^~ /api/payments/ {
    limit_req zone=api_limit burst=50 nodelay;
    
    # CORS headers
    add_header Access-Control-Allow-Origin *;
    add_header Access-Control-Allow-Methods "GET, POST, PUT, DELETE, OPTIONS";
    add_header Access-Control-Allow-Headers "Authorization, Content-Type, Accept, Origin, X-Requested-With";

    if ($request_method = 'OPTIONS') {
        return 204;
    }

    proxy_pass http://payments_service/;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Authorization $http_authorization;
    
    # Payment-specific headers
    proxy_set_header X-Payment-Gateway "true";
    proxy_set_header X-Forwarded-Host $host;
}
```

### Step 3: Add Docker Service

```yaml
# Payments REST API Service
payments-service:
  image: your-registry/payments-rest-service:latest
  container_name: payments-service
  ports:
    - "3001:3001"
  environment:
    - NODE_ENV=production
    - PORT=3001
    - DATABASE_URL=${PAYMENT_DB_URL}
  networks:
    - api-network
  restart: unless-stopped
```

---

## 📁 Adding File Upload Endpoints

### Add Specialized Upload Endpoints

Edit `nginx.conf`:

```nginx
# Profile picture uploads - smaller size, auth required
location /upload/profile {
    limit_req zone=upload_limit burst=10 nodelay;
    
    # Profile pictures: max 10MB
    client_max_body_size 10M;
    client_body_timeout 60s;
    proxy_connect_timeout 60s;
    proxy_send_timeout 60s;
    proxy_read_timeout 60s;

    proxy_pass http://upload_service/profile;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Authorization $http_authorization;
    proxy_set_header X-Upload-Type "profile";
}

# Document uploads - auth required, larger files
location /upload/documents {
    limit_req zone=upload_limit burst=5 nodelay;
    
    # Documents: max 100MB
    client_max_body_size 100M;
    client_body_timeout 300s;
    proxy_connect_timeout 300s;
    proxy_send_timeout 300s;
    proxy_read_timeout 300s;
    proxy_request_buffering off;

    proxy_pass http://upload_service/documents;
    proxy_set_header Authorization $http_authorization;
    proxy_set_header X-Upload-Type "document";
}
```

---

## ⚙️ Configuration Patterns

### Different Authentication Types

#### 1. JWT Authentication (Default)
```nginx
proxy_set_header Authorization $http_authorization;
```

#### 2. API Key Authentication
```nginx
# Legacy API uses API keys instead of JWT
if ($http_x_api_key = "") {
    return 401 '{"error": "API key required"}';
}
proxy_set_header X-API-Key $http_x_api_key;
```

#### 3. No Authentication (Public)
```nginx
# No auth headers needed - but be careful with rate limits
location /api/public/ {
    limit_req zone=api_limit burst=10 nodelay;  # Lower limits
    # ... rest of config
}
```

### Different Rate Limiting

```nginx
# Rate limiting zones (add new ones as needed)
limit_req_zone $binary_remote_addr zone=graphql_limit:10m rate=100r/s;
limit_req_zone $binary_remote_addr zone=login_limit:10m rate=5r/m;
limit_req_zone $binary_remote_addr zone=upload_limit:10m rate=10r/m;
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=50r/s;

# NEW: Add specific zones for new APIs
limit_req_zone $binary_remote_addr zone=payment_limit:10m rate=20r/s;
limit_req_zone $binary_remote_addr zone=analytics_limit:10m rate=200r/s;
```

### HTTP Method Restrictions

```nginx
# Analytics API - read-only
location ^~ /api/analytics/ {
    # Only allow GET requests
    if ($request_method !~ ^(GET|HEAD|OPTIONS)$) {
        return 405;
    }
    # ... rest of config
}
```

---

## 🔄 Step-by-Step Deployment

### 1. Adding a New Service (Example: Inventory Service)

**Step 1: Update Gateway**
```bash
# Edit gateway.js
# Add: { name: "inventory", url: "http://inventory-service:4007/graphql" }
```

**Step 2: Update Docker Compose**
```bash
# Edit docker-compose.yml
# Add inventory-service configuration
```

**Step 3: Deploy**
```bash
# Restart services
docker-compose down
docker-compose up -d --build

# Check logs
docker-compose logs -f inventory-service
docker-compose logs -f apollo-gateway
```

**Step 4: Test**
```bash
# Test GraphQL federation
curl -X POST https://localhost/graphql \
  -H "Content-Type: application/json" \
  -d '{"query": "{ inventory { items { id name stock } } }"}'
```

### 2. Adding a REST API (Example: Reports API)

**Step 1: Update NGINX**
```bash
# Edit nginx.conf
# Add upstream and location for reports_service
```

**Step 2: Update Docker Compose**
```bash
# Add reports-service configuration
```

**Step 3: Deploy & Test**
```bash
docker-compose up -d reports-service
docker-compose exec nginx nginx -t  # Test config
docker-compose restart nginx

# Test REST endpoint
curl https://localhost/api/reports/sales \
  -H "Authorization: Bearer YOUR_TOKEN"
```

---

## 🚨 Common Pitfalls & Solutions

### 1. **Service Discovery Issues**
```bash
# Problem: Services can't reach each other
# Solution: Ensure all services are on same network
networks:
  - api-network
```

### 2. **CORS Issues**
```nginx
# Add proper CORS headers for new APIs
add_header Access-Control-Allow-Origin *;
add_header Access-Control-Allow-Methods "GET, POST, PUT, DELETE, OPTIONS";
add_header Access-Control-Allow-Headers "Authorization, Content-Type, Accept, Origin, X-Requested-With";
```

### 3. **Rate Limiting Too Strict**
```nginx
# Adjust burst values for different API types
limit_req zone=api_limit burst=100 nodelay;  # General APIs
limit_req zone=payment_limit burst=20 nodelay;  # Payment APIs (stricter)
limit_req zone=analytics_limit burst=200 nodelay;  # Analytics (more lenient)
```

### 4. **File Upload Size Issues**
```nginx
# Make sure both NGINX and service support the file size
client_max_body_size 100M;  # NGINX level
# AND configure your service to handle large files
```

---

## ✅ Testing Checklist

After adding new APIs, test:

- [ ] **Service Health**: `curl https://localhost/health`
- [ ] **GraphQL Introspection**: Check schema includes new types
- [ ] **REST Endpoints**: Test all HTTP methods
- [ ] **Authentication**: Test with/without tokens
- [ ] **Rate Limiting**: Test burst limits
- [ ] **File Uploads**: Test different file sizes
- [ ] **CORS**: Test from browser
- [ ] **Error Handling**: Test 404, 500 responses

---

## 🎯 Quick Commands

```bash
# Restart specific services
docker-compose restart nginx apollo-gateway

# View real-time logs
docker-compose logs -f [service-name]

# Test NGINX config
docker-compose exec nginx nginx -t

# Reload NGINX (without restart)
docker-compose exec nginx nginx -s reload

# Check service connectivity
docker-compose exec apollo-gateway ping payment-service
```

---

This guide gives you everything you need to add any type of API to your gateway! 🚀