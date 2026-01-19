#!/usr/bin/env node

/**
 * API Configuration Management Script
 * Generates NGINX configurations from templates and JSON definitions
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class APIConfigManager {
  constructor() {
    this.configPath = path.join(__dirname, '../config/apis.json');
    this.templatesPath = path.join(__dirname, '../config/api-templates');
    this.outputPath = path.join(__dirname, '../nginx/conf.d');
    
    // Ensure output directory exists
    if (!fs.existsSync(this.outputPath)) {
      fs.mkdirSync(this.outputPath, { recursive: true });
    }
  }

  /**
   * Load API configuration from JSON file
   */
  loadConfig() {
    try {
      const configData = fs.readFileSync(this.configPath, 'utf8');
      return JSON.parse(configData);
    } catch (error) {
      console.error('Error loading config:', error.message);
      process.exit(1);
    }
  }

  /**
   * Load template file
   */
  loadTemplate(templateName) {
    const templatePath = path.join(this.templatesPath, `${templateName}.template`);
    try {
      return fs.readFileSync(templatePath, 'utf8');
    } catch (error) {
      console.error(`Error loading template ${templateName}:`, error.message);
      process.exit(1);
    }
  }

  /**
   * Simple template renderer
   */
  renderTemplate(template, variables) {
    let rendered = template;
    
    // Replace simple variables {{VARIABLE}}
    for (const [key, value] of Object.entries(variables)) {
      const regex = new RegExp(`{{${key.toUpperCase()}}}`, 'g');
      rendered = rendered.replace(regex, value);
    }
    
    // Handle conditional blocks {{#CONDITION}}...{{/CONDITION}}
    const conditionalRegex = /{{#([A-Z_]+)}}(.*?){{\/\1}}/gs;
    rendered = rendered.replace(conditionalRegex, (match, condition, content) => {
      const conditionKey = condition.toLowerCase();
      if (variables[conditionKey] === true || variables[conditionKey] === 'true') {
        return content;
      }
      return '';
    });
    
    return rendered;
  }

  /**
   * Generate REST API configurations
   */
  generateRestAPIs(apis) {
    const template = this.loadTemplate('rest-api');
    let upstreams = '';
    let locations = '';
    
    apis.forEach(api => {
      const variables = {
        service_name: api.service_name,
        service_host: api.service_host,
        service_port: api.service_port,
        api_path: api.api_path,
        rate_limit: api.rate_limit,
        auth_type_jwt: api.auth_type === 'jwt',
        auth_type_api_key: api.auth_type === 'api_key',
        auth_type_none: api.auth_type === 'none'
      };
      
      const rendered = this.renderTemplate(template, variables);
      upstreams += `\n# ${api.description}\n${rendered}\n`;
    });
    
    const output = `# Generated REST API Configuration
# This file is auto-generated. Do not edit manually.
# Generated at: ${new Date().toISOString()}

${upstreams}`;
    
    fs.writeFileSync(path.join(this.outputPath, 'rest-apis.conf'), output);
    console.log('✅ Generated rest-apis.conf');
  }

  /**
   * Generate Upload API configurations  
   */
  generateUploadAPIs(apis) {
    const template = this.loadTemplate('upload-api');
    let locations = '';
    
    apis.forEach(api => {
      const variables = {
        service_name: api.service_name,
        upload_path: api.upload_path,
        max_size: api.max_size,
        timeout: api.timeout,
        auth_required: api.auth_required,
        large_files: api.large_files || false,
        max_size_header: api.large_files || false
      };
      
      const rendered = this.renderTemplate(template, variables);
      locations += `\n# ${api.description}\n${rendered}\n`;
    });
    
    // Add upload service upstream
    const upstream = `# Upload Service Upstream
upstream upload_service {
    server upload-service:8080 max_fails=3 fail_timeout=30s;
    keepalive 16;
}`;
    
    const output = `# Generated Upload API Configuration
# This file is auto-generated. Do not edit manually.
# Generated at: ${new Date().toISOString()}

${upstream}

# ---- FILE UPLOAD LOCATIONS ----
${locations}

# Upload progress endpoint
location ^~ /progress {
    upload_progress_json_output;
    report_uploads uploads;
}`;
    
    fs.writeFileSync(path.join(this.outputPath, 'upload-apis.conf'), output);
    console.log('✅ Generated upload-apis.conf');
  }

  /**
   * Generate GraphQL configuration
   */
  generateGraphQLConfig(services, publicOps) {
    const upstream = `# GraphQL Gateway Upstream
upstream graphql_gateway {
    server apollo-gateway:4000;
    keepalive 1024;
}`;

    const locations = `# Main GraphQL endpoint
location /graphql {
    # Different rate limits based on query type
    set $rate_limit_zone "graphql_limit";
    if ($request_body ~ "login|register|forgotPassword") {
        set $rate_limit_zone "login_limit";
    }
    
    limit_req zone=$rate_limit_zone burst=200 nodelay;

    # CORS for GraphQL
    add_header Access-Control-Allow-Origin *;
    add_header Access-Control-Allow-Methods "GET, POST, OPTIONS";
    add_header Access-Control-Allow-Headers "Authorization, Content-Type, Accept, Origin, X-Requested-With";

    if ($request_method = 'OPTIONS') {
        add_header Access-Control-Allow-Origin *;
        add_header Access-Control-Allow-Methods "GET, POST, OPTIONS";
        add_header Access-Control-Allow-Headers "Authorization, Content-Type, Accept, Origin, X-Requested-With";
        add_header Access-Control-Max-Age 1728000;
        add_header Content-Type 'text/plain charset=UTF-8';
        add_header Content-Length 0;
        return 204;
    }

    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Authorization $http_authorization;

    # GraphQL specific headers
    proxy_set_header Content-Type application/json;
    proxy_set_header Accept application/json;

    proxy_pass http://graphql_gateway;
}

# GraphQL Playground/Studio (Development only)
location /graphql-playground {
    # Only allow in development
    if ($http_x_environment != "development") {
        return 404;
    }

    proxy_pass http://graphql_gateway;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}`;

    const output = `# Generated GraphQL API Configuration
# This file is auto-generated. Do not edit manually.
# Generated at: ${new Date().toISOString()}

${upstream}

# ---- GRAPHQL LOCATIONS ----
${locations}`;
    
    fs.writeFileSync(path.join(this.outputPath, 'graphql-apis.conf'), output);
    console.log('✅ Generated graphql-apis.conf');
  }

  /**
   * Update Apollo Gateway configuration
   */
  updateGatewayConfig(services, publicOps) {
    const gatewayPath = path.join(__dirname, '../gateway.js');
    
    try {
      let gatewayContent = fs.readFileSync(gatewayPath, 'utf8');
      
      // Update service list
      const serviceListStr = services.map(s => 
        `    { name: "${s.name}", url: "${s.url}" }`
      ).join(',\n');
      
      const serviceListRegex = /serviceList:\s*\[(.*?)\]/s;
      gatewayContent = gatewayContent.replace(serviceListRegex, 
        `serviceList: [\n${serviceListStr}\n  ]`);
      
      // Update public operations
      const publicOpsStr = publicOps.map(op => `      '${op}'`).join(',\n');
      const publicOpsRegex = /const publicOperations = \[(.*?)\]/s;
      gatewayContent = gatewayContent.replace(publicOpsRegex,
        `const publicOperations = [\n${publicOpsStr}\n    ]`);
      
      fs.writeFileSync(gatewayPath, gatewayContent);
      console.log('✅ Updated gateway.js configuration');
    } catch (error) {
      console.error('Error updating gateway config:', error.message);
    }
  }

  /**
   * Generate all configurations
   */
  generateAll() {
    console.log('🔧 Generating API configurations...\n');
    
    const config = this.loadConfig();
    
    // Generate NGINX configs
    this.generateRestAPIs(config.rest_apis);
    this.generateUploadAPIs(config.upload_apis);
    this.generateGraphQLConfig(config.graphql_services, config.public_graphql_operations);
    
    // Update Gateway config
    this.updateGatewayConfig(config.graphql_services, config.public_graphql_operations);
    
    console.log('\n🎉 All configurations generated successfully!');
    console.log('\n📋 Next steps:');
    console.log('   1. Review generated files in nginx/conf.d/');
    console.log('   2. Test NGINX config: docker-compose exec nginx nginx -t');
    console.log('   3. Reload NGINX: docker-compose exec nginx nginx -s reload');
    console.log('   4. Restart Apollo Gateway: docker-compose restart apollo-gateway');
  }

  /**
   * Validate configurations
   */
  validateConfig() {
    console.log('🔍 Validating API configurations...\n');
    
    const config = this.loadConfig();
    let isValid = true;
    
    // Validate REST APIs
    config.rest_apis.forEach(api => {
      if (!api.service_name || !api.service_host || !api.service_port) {
        console.error(`❌ Invalid REST API config: ${api.service_name || 'unnamed'}`);
        isValid = false;
      }
    });
    
    // Validate Upload APIs  
    config.upload_apis.forEach(api => {
      if (!api.upload_path || !api.max_size) {
        console.error(`❌ Invalid Upload API config: ${api.upload_path || 'unnamed'}`);
        isValid = false;
      }
    });
    
    // Validate GraphQL services
    config.graphql_services.forEach(service => {
      if (!service.name || !service.url) {
        console.error(`❌ Invalid GraphQL service config: ${service.name || 'unnamed'}`);
        isValid = false;
      }
    });
    
    if (isValid) {
      console.log('✅ All configurations are valid!');
    } else {
      console.log('❌ Configuration validation failed!');
      process.exit(1);
    }
    
    return isValid;
  }

  /**
   * Add new API
   */
  addAPI(type, apiConfig) {
    const config = this.loadConfig();
    
    switch (type) {
      case 'rest':
        config.rest_apis.push(apiConfig);
        break;
      case 'upload':
        config.upload_apis.push(apiConfig);
        break;
      case 'graphql':
        config.graphql_services.push(apiConfig);
        break;
      default:
        console.error('❌ Invalid API type. Use: rest, upload, or graphql');
        return;
    }
    
    fs.writeFileSync(this.configPath, JSON.stringify(config, null, 2));
    console.log(`✅ Added new ${type} API: ${apiConfig.service_name || apiConfig.name}`);
  }
}

// CLI Interface
const manager = new APIConfigManager();

const command = process.argv[2];
const subCommand = process.argv[3];

switch (command) {
  case 'generate':
    manager.generateAll();
    break;
    
  case 'validate':
    manager.validateConfig();
    break;
    
  case 'add':
    if (!subCommand) {
      console.error('Usage: node manage-api-config.js add <type> [config-json]');
      process.exit(1);
    }
    
    // For now, just show usage
    console.log(`To add a new ${subCommand} API, edit config/apis.json manually, then run 'generate'`);
    break;
    
  default:
    console.log(`
🚀 API Configuration Manager

Usage:
  node manage-api-config.js generate   - Generate all NGINX configs from templates
  node manage-api-config.js validate   - Validate configuration files  
  node manage-api-config.js add <type> - Add new API (rest|upload|graphql)

Examples:
  node manage-api-config.js generate
  node manage-api-config.js validate
    `);
}