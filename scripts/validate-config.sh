#!/bin/bash

# API Gateway Configuration Validation Script

set -e  # Exit on any error

echo "🔍 Validating API Gateway Configuration..."
echo "================================================"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Counters
ERRORS=0
WARNINGS=0

# Helper functions
log_error() {
    echo -e "${RED}❌ ERROR: $1${NC}"
    ((ERRORS++))
}

log_warning() {
    echo -e "${YELLOW}⚠️  WARNING: $1${NC}"
    ((WARNINGS++))
}

log_success() {
    echo -e "${GREEN}✅ $1${NC}"
}

log_info() {
    echo -e "${BLUE}ℹ️  $1${NC}"
}

# Check if required files exist
echo -e "\n${BLUE}1. Checking required files...${NC}"

required_files=(
    "nginx.conf"
    "gateway.js" 
    "config/apis.json"
    "nginx/conf.d/rest-apis.conf"
    "nginx/conf.d/upload-apis.conf"
    "nginx/conf.d/graphql-apis.conf"
    "docker-compose.yml"
)

for file in "${required_files[@]}"; do
    if [ -f "$file" ]; then
        log_success "Found $file"
    else
        log_error "Missing required file: $file"
    fi
done

# Validate JSON configuration
echo -e "\n${BLUE}2. Validating JSON configuration...${NC}"

if [ -f "config/apis.json" ]; then
    if jq empty config/apis.json 2>/dev/null; then
        log_success "config/apis.json is valid JSON"
        
        # Check required sections
        sections=("rest_apis" "upload_apis" "graphql_services" "public_graphql_operations")
        for section in "${sections[@]}"; do
            if jq -e ".$section" config/apis.json >/dev/null 2>&1; then
                log_success "Found $section section"
            else
                log_error "Missing $section section in config/apis.json"
            fi
        done
    else
        log_error "config/apis.json contains invalid JSON"
    fi
else
    log_error "config/apis.json not found"
fi

# Validate NGINX configuration syntax
echo -e "\n${BLUE}3. Validating NGINX configuration syntax...${NC}"

if command -v nginx >/dev/null 2>&1; then
    if nginx -t -c "$(pwd)/nginx.conf" 2>/dev/null; then
        log_success "NGINX configuration syntax is valid"
    else
        log_error "NGINX configuration syntax is invalid"
        echo "Run 'nginx -t -c $(pwd)/nginx.conf' for details"
    fi
else
    log_warning "nginx command not found - skipping syntax validation"
    log_info "Install nginx or run: docker-compose exec nginx nginx -t"
fi

# Validate Node.js configuration
echo -e "\n${BLUE}4. Validating Node.js configuration...${NC}"

if [ -f "gateway.js" ]; then
    if command -v node >/dev/null 2>&1; then
        # Check for syntax errors
        if node -c gateway.js 2>/dev/null; then
            log_success "gateway.js syntax is valid"
        else
            log_error "gateway.js contains syntax errors"
        fi
    else
        log_warning "node command not found - skipping JavaScript validation"
    fi
fi

# Check package.json dependencies
if [ -f "package.json" ]; then
    if jq empty package.json 2>/dev/null; then
        log_success "package.json is valid JSON"
        
        # Check for required dependencies
        required_deps=("@apollo/server" "@apollo/gateway" "express" "jsonwebtoken")
        for dep in "${required_deps[@]}"; do
            if jq -e ".dependencies.\"$dep\"" package.json >/dev/null 2>&1; then
                log_success "Found dependency: $dep"
            else
                log_error "Missing dependency: $dep"
            fi
        done
    else
        log_error "package.json contains invalid JSON"
    fi
fi

# Validate Docker configuration
echo -e "\n${BLUE}5. Validating Docker configuration...${NC}"

if [ -f "docker-compose.yml" ]; then
    if command -v docker-compose >/dev/null 2>&1; then
        if docker-compose config >/dev/null 2>&1; then
            log_success "docker-compose.yml is valid"
        else
            log_error "docker-compose.yml contains errors"
        fi
    else
        log_warning "docker-compose command not found - skipping validation"
    fi
fi

# Check port conflicts
echo -e "\n${BLUE}6. Checking port configurations...${NC}"

if [ -f "config/apis.json" ]; then
    # Extract ports from configuration
    ports=($(jq -r '.rest_apis[].service_port, .graphql_services[].url' config/apis.json 2>/dev/null | grep -oE '[0-9]{4,5}' | sort -u))
    
    if [ ${#ports[@]} -gt 0 ]; then
        log_info "Configured ports: ${ports[*]}"
        
        # Check for duplicates
        duplicate_ports=($(printf '%s\n' "${ports[@]}" | sort | uniq -d))
        if [ ${#duplicate_ports[@]} -gt 0 ]; then
            log_error "Duplicate ports detected: ${duplicate_ports[*]}"
        else
            log_success "No duplicate ports detected"
        fi
    fi
fi

# Validate environment variables
echo -e "\n${BLUE}7. Checking environment variables...${NC}"

required_env_vars=("JWT_SECRET")
optional_env_vars=("NODE_ENV" "AUTH_DB_URL" "USER_DB_URL" "ORDER_DB_URL")

for var in "${required_env_vars[@]}"; do
    if [ -n "${!var}" ]; then
        log_success "Environment variable $var is set"
    else
        log_warning "Required environment variable $var is not set"
        log_info "Set it in .env file or export $var=value"
    fi
done

for var in "${optional_env_vars[@]}"; do
    if [ -n "${!var}" ]; then
        log_success "Optional environment variable $var is set"
    else
        log_info "Optional environment variable $var is not set"
    fi
done

# Check .env file
if [ -f ".env" ]; then
    log_success "Found .env file"
    
    # Check for common issues in .env
    if grep -q "your-secret-key" .env 2>/dev/null; then
        log_warning ".env file contains default JWT secret - change it for production"
    fi
    
    if grep -q "localhost" .env 2>/dev/null; then
        log_warning ".env file contains localhost URLs - may not work in containers"
    fi
else
    log_warning ".env file not found"
    log_info "Create .env file with required environment variables"
fi

# Network connectivity check (if Docker is running)
echo -e "\n${BLUE}8. Checking Docker network connectivity...${NC}"

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    if docker network ls | grep -q "api-network"; then
        log_success "Docker network 'api-network' exists"
    else
        log_warning "Docker network 'api-network' not found"
        log_info "Run 'docker-compose up' to create network"
    fi
    
    # Check running containers
    running_containers=$(docker-compose ps --services --filter status=running 2>/dev/null || echo "")
    if [ -n "$running_containers" ]; then
        log_info "Running services: $(echo $running_containers | tr '\n' ' ')"
    else
        log_info "No services are currently running"
    fi
else
    log_warning "Docker is not running or not accessible"
fi

# Security checks
echo -e "\n${BLUE}9. Security validation...${NC}"

# Check for default passwords/secrets
security_files=("config/apis.json" "docker-compose.yml" ".env")
for file in "${security_files[@]}"; do
    if [ -f "$file" ]; then
        if grep -qi "password\|secret" "$file" 2>/dev/null; then
            if grep -qi "change.*this\|default\|example\|test" "$file" 2>/dev/null; then
                log_warning "Possible default passwords/secrets in $file"
            fi
        fi
    fi
done

# Check SSL certificate
if [ -d "ssl" ]; then
    if [ -f "ssl/api.example.com.crt" ] && [ -f "ssl/api.example.com.key" ]; then
        log_success "SSL certificates found"
        
        # Check certificate expiration (if openssl is available)
        if command -v openssl >/dev/null 2>&1; then
            if openssl x509 -checkend 604800 -noout -in ssl/api.example.com.crt 2>/dev/null; then
                log_success "SSL certificate is valid for at least 7 days"
            else
                log_warning "SSL certificate expires within 7 days"
            fi
        fi
    else
        log_warning "SSL certificates not found in ssl/ directory"
    fi
else
    log_warning "SSL directory not found"
fi

# Final summary
echo -e "\n${BLUE}================================================${NC}"
echo -e "${BLUE}Validation Summary:${NC}"

if [ $ERRORS -eq 0 ] && [ $WARNINGS -eq 0 ]; then
    log_success "Configuration validation passed with no errors or warnings!"
elif [ $ERRORS -eq 0 ]; then
    echo -e "${YELLOW}⚠️  Validation completed with $WARNINGS warning(s)${NC}"
    log_info "Warnings should be addressed but won't prevent startup"
else
    echo -e "${RED}❌ Validation failed with $ERRORS error(s) and $WARNINGS warning(s)${NC}"
    log_error "Fix errors before starting the gateway"
fi

# Provide next steps
echo -e "\n${BLUE}Next Steps:${NC}"
if [ $ERRORS -gt 0 ]; then
    log_info "1. Fix the errors listed above"
    log_info "2. Re-run this validation script"
    log_info "3. Start the gateway with ./start.sh"
else
    log_info "1. Address any warnings (optional)"
    log_info "2. Start the gateway with ./start.sh"
    log_info "3. Test endpoints after startup"
fi

echo -e "\n${BLUE}Helpful Commands:${NC}"
echo "  • Generate configs: node scripts/manage-api-config.js generate"
echo "  • Test NGINX: docker-compose exec nginx nginx -t"
echo "  • View logs: docker-compose logs -f"
echo "  • Check health: curl http://localhost/health"

exit $ERRORS