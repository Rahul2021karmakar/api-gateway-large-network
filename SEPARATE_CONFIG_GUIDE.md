# 🗂️ Separate API Configuration Management

Yes! You can absolutely manage REST API configurations separately. This guide shows you multiple approaches to organize and manage your API configurations cleanly.

## 🏗️ **Configuration Architecture**

```
📁 Your API Gateway/
├── 📄 nginx.conf                 # Main NGINX config (minimal)
├── 📁 nginx/conf.d/              # Separate config files
│   ├── 📄 rest-apis.conf         # All REST API configs
│   ├── 📄 upload-apis.conf       # File upload configs  
│   └── 📄 graphql-apis.conf      # GraphQL configs
├── 📁 config/                    # Configuration management
│   ├── 📄 apis.json              # API definitions
│   └── 📁 api-templates/         # Configuration templates
│       ├── 📄 rest-api.template  # REST API template
│       └── 📄 upload-api.template # Upload API template
└── 📁 scripts/                   # Management scripts
    ├── 📄 manage-api-config.js   # Config generator
    └── 📄 validate-config.sh     # Validation script
```

---

## 🚀 **Method 1: NGINX Include Files (Recommended)**

### ✅ **Benefits:**
- Clean separation of concerns
- Easy to maintain and debug
- Standard NGINX approach
- No external dependencies

### 📝 **How it works:**

Your **main `nginx.conf`** becomes minimal:
```nginx
http {
    # Basic settings and rate limiting zones
    
    # Load all API configurations
    include /etc/nginx/conf.d/*.conf;
    
    server {
        # Include API configurations from separate files
        include /etc/nginx/conf.d/rest-apis.conf;
        include /etc/nginx/conf.d/upload-apis.conf;
        include /etc/nginx/conf.d/graphql-apis.conf;
    }
}
```

### 📁 **Separate Files:**

**`nginx/conf.d/rest-apis.conf`** - All REST API configurations:
```nginx
# Payment Service
upstream payments_service {
    server payments-service:3001;
}

location ^~ /api/payments/ {
    proxy_pass http://payments_service/;
    # ... configuration
}

# Analytics Service  
upstream analytics_service {
    server analytics-service:3002;
}

location ^~ /api/analytics/ {
    proxy_pass http://analytics_service/;
    # ... configuration
}
```

**`nginx/conf.d/upload-apis.conf`** - File upload configurations:
```nginx
upstream upload_service {
    server upload-service:8080;
}

location /upload/profile {
    client_max_body_size 10M;
    proxy_pass http://upload_service/profile;
    # ... configuration
}
```

---

## ⚙️ **Method 2: Dynamic Configuration System**

### ✅ **Benefits:**
- Template-based generation
- JSON configuration management
- Automatic validation
- Easy to add new APIs

### 📝 **How it works:**

1. **Define APIs in JSON** (`config/apis.json`):
```json
{
  "rest_apis": [
    {
      "service_name": "payments",
      "service_host": "payments-service", 
      "service_port": 3001,
      "api_path": "payments",
      "rate_limit": 50,
      "auth_type": "jwt"
    },
    {
      "service_name": "analytics",
      "service_host": "analytics-service",
      "service_port": 3002, 
      "api_path": "analytics",
      "rate_limit": 200,
      "auth_type": "jwt",
      "methods": ["GET"]
    }
  ]
}
```

2. **Generate configurations** using templates:
```bash
node scripts/manage-api-config.js generate
```

3. **Templates automatically create** the NGINX config files.

---

## 🛠️ **Adding New APIs - Step by Step**

### 📋 **Option A: Manual File Editing**

1. **Add to `nginx/conf.d/rest-apis.conf`**:
```nginx
# New Inventory Service
upstream inventory_service {
    server inventory-service:3003 max_fails=3 fail_timeout=30s;
    keepalive 16;
}

location ^~ /api/inventory/ {
    limit_req zone=api_limit burst=100 nodelay;
    
    proxy_pass http://inventory_service/;
    proxy_set_header Authorization $http_authorization;
    # ... other headers
}
```

2. **Reload NGINX**:
```bash
docker-compose exec nginx nginx -s reload
```

### 📋 **Option B: Using Configuration Manager**

1. **Add to `config/apis.json`**:
```json
{
  "rest_apis": [
    // ... existing APIs
    {
      "service_name": "inventory",
      "service_host": "inventory-service",
      "service_port": 3003,
      "api_path": "inventory", 
      "rate_limit": 75,
      "auth_type": "jwt",
      "description": "Inventory management API"
    }
  ]
}
```

2. **Generate new configuration**:
```bash
node scripts/manage-api-config.js generate
```

3. **Deploy changes**:
```bash
# Test configuration
./scripts/validate-config.sh

# Apply changes
docker-compose exec nginx nginx -s reload
```

---

## 🎛️ **Configuration Management Commands**

### 🚀 **Quick Commands:**
```bash
# Generate all configurations from templates
node scripts/manage-api-config.js generate

# Validate all configurations
node scripts/manage-api-config.js validate
./scripts/validate-config.sh

# Test NGINX syntax
docker-compose exec nginx nginx -t

# Reload NGINX (apply changes)
docker-compose exec nginx nginx -s reload

# Restart specific services
docker-compose restart nginx apollo-gateway
```

### 📊 **Full Validation:**
```bash
# Complete configuration validation
./scripts/validate-config.sh

# Output example:
🔍 Validating API Gateway Configuration...
✅ Found nginx.conf
✅ Found config/apis.json  
✅ config/apis.json is valid JSON
✅ NGINX configuration syntax is valid
✅ No duplicate ports detected
✅ SSL certificates found
✅ Configuration validation passed!
```

---

## 📁 **File Organization Examples**

### 🗂️ **By Service Type:**
```
nginx/conf.d/
├── payment-apis.conf      # Payment-related APIs
├── user-apis.conf         # User management APIs
├── admin-apis.conf        # Admin panel APIs
└── public-apis.conf       # Public/unauthenticated APIs
```

### 🗂️ **By Environment:**
```
nginx/conf.d/
├── production-apis.conf   # Production-only APIs
├── staging-apis.conf      # Staging APIs
└── development-apis.conf  # Development APIs
```

### 🗂️ **By Team:**
```
nginx/conf.d/
├── backend-team-apis.conf     # Backend team APIs
├── mobile-team-apis.conf      # Mobile team APIs
└── frontend-team-apis.conf    # Frontend team APIs
```

---

## 🔧 **Advanced Configuration Patterns**

### 🎯 **Conditional Loading:**
```nginx
# Load different configs based on environment
set $config_env "production";
if ($http_x_environment = "staging") {
    set $config_env "staging";
}

include /etc/nginx/conf.d/${config_env}-apis.conf;
```

### 🎯 **Service-Specific Settings:**
```nginx
# payments-apis.conf
location ^~ /api/payments/ {
    # Payment-specific settings
    limit_req zone=payment_limit burst=20 nodelay;
    client_body_timeout 60s;
    
    # PCI compliance headers
    add_header X-Frame-Options "DENY";
    add_header X-Content-Type-Options "nosniff";
    
    proxy_pass http://payments_service/;
}
```

### 🎯 **Template Variables:**
```nginx
# Use variables for easy environment switching
set $payments_host "payments-service";
set $payments_port "3001";

upstream payments_service {
    server $payments_host:$payments_port;
}
```

---

## 🚦 **Best Practices**

### ✅ **DO:**
- ✅ Use descriptive file names (`payments-apis.conf`)
- ✅ Include comments explaining each service
- ✅ Validate configurations before applying
- ✅ Use version control for config files
- ✅ Document API ownership and purpose
- ✅ Use consistent naming conventions

### ❌ **DON'T:**
- ❌ Put all configurations in one giant file
- ❌ Skip validation before deployment
- ❌ Use production secrets in config files
- ❌ Forget to reload NGINX after changes
- ❌ Mix different service types in same file

---

## 🔍 **Troubleshooting**

### 🐛 **Common Issues:**

**1. Configuration not loading:**
```bash
# Check include paths
docker-compose exec nginx nginx -T | grep include

# Verify file permissions
ls -la nginx/conf.d/
```

**2. Syntax errors:**
```bash
# Test specific config file
docker-compose exec nginx nginx -t -c /etc/nginx/conf.d/rest-apis.conf
```

**3. Service not accessible:**
```bash
# Check upstream connectivity
docker-compose exec nginx nslookup payments-service
```

**4. Changes not applied:**
```bash
# Force reload
docker-compose restart nginx

# Check if file is mounted correctly
docker-compose exec nginx cat /etc/nginx/conf.d/rest-apis.conf
```

---

## 🎉 **Summary**

You now have **multiple ways** to manage REST API configurations separately:

| Method | Best For | Complexity | Flexibility |
|--------|----------|------------|-------------|
| **NGINX Includes** | Most teams | Low | Medium |
| **Template System** | Large deployments | Medium | High |
| **Manual Files** | Simple setups | Low | Low |
| **JSON Config** | Dynamic environments | High | Very High |

**Recommended approach**: Start with **NGINX includes** for simplicity, then upgrade to **template system** as you scale.

The configuration is now **modular**, **maintainable**, and **scalable**! 🚀