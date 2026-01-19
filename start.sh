#!/bin/bash

# API Gateway Startup Script
echo "🚀 Starting API Gateway with NGINX + Apollo GraphQL..."

# Check if Docker is running
if ! docker info > /dev/null 2>&1; then
    echo "❌ Docker is not running. Please start Docker first."
    exit 1
fi

# Create necessary directories
echo "📁 Creating necessary directories..."
mkdir -p ssl uploads logs

# Generate self-signed certificates for development if they don't exist
if [ ! -f ssl/api.example.com.crt ]; then
    echo "🔐 Generating self-signed SSL certificates for development..."
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
        -keyout ssl/api.example.com.key \
        -out ssl/api.example.com.crt \
        -subj "/C=US/ST=State/L=City/O=Organization/CN=api.example.com"
fi

# Set proper permissions
chmod 600 ssl/api.example.com.key
chmod 644 ssl/api.example.com.crt

# Check if .env file exists
if [ ! -f .env ]; then
    echo "⚙️  Creating .env file..."
    cat > .env << EOF
# JWT Secret (change this in production!)
JWT_SECRET=your-super-secret-jwt-key-change-this-in-production

# Database URLs (update these with your actual database connections)
AUTH_DB_URL=postgresql://user:password@localhost:5432/auth_db
USER_DB_URL=postgresql://user:password@localhost:5432/user_db
ORDER_DB_URL=postgresql://user:password@localhost:5432/order_db
API_DB_URL=postgresql://user:password@localhost:5432/api_db

# Service URLs (update if running services separately)
AUTH_SERVICE_URL=http://auth-service:4001/graphql
USER_SERVICE_URL=http://user-service:4002/graphql
ORDER_SERVICE_URL=http://order-service:4003/graphql
EOF
    echo "📝 Created .env file. Please update the values with your actual configuration."
fi

# Build and start services
echo "🏗️  Building and starting services..."
docker-compose up --build -d

# Wait for services to be ready
echo "⏳ Waiting for services to start..."
sleep 10

# Check service health
echo "🔍 Checking service health..."
services=("nginx" "apollo-gateway")

for service in "${services[@]}"; do
    if docker-compose ps $service | grep -q "Up"; then
        echo "✅ $service is running"
    else
        echo "❌ $service failed to start"
        docker-compose logs $service
    fi
done

echo ""
echo "🎉 API Gateway is starting up!"
echo ""
echo "📋 Service URLs:"
echo "   • GraphQL Gateway: https://localhost/graphql"
echo "   • GraphQL Playground: https://localhost/graphql-playground"
echo "   • File Upload: https://localhost/upload"
echo "   • REST API: https://localhost/api/v1/"
echo "   • Health Check: https://localhost/health"
echo ""
echo "📊 Monitoring:"
echo "   • View logs: docker-compose logs -f"
echo "   • Stop services: docker-compose down"
echo "   • Restart: docker-compose restart"
echo ""
echo "⚠️  Note: Using self-signed certificates. Add security exception in your browser."