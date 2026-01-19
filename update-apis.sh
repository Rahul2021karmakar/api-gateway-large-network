# 1. Add API to config/apis.json
# 2. Generate configurations
node scripts/manage-api-config.js generate

# 3. Validate and deploy
./scripts/validate-config.sh
docker-compose exec nginx nginx -s reload