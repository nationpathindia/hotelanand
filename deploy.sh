#!/usr/bin/env bash
# deploy.sh - Deploy Hotel Ananda Pashupati to Cloudflare Pages and backend

set -e

echo "🏨 Hotel Ananda Pashupati - Production Deployment"
echo "=================================================="

# Check for required tools
command -v wrangler >/dev/null 2>&1 || { echo "❌ wrangler not installed. Run: npm install -g wrangler"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "❌ node not installed"; exit 1; }

# Load environment
if [ -f .env.production ]; then
  export $(cat .env.production | grep -v '^#' | xargs)
  echo "✅ Loaded .env.production"
else
  echo "⚠️  .env.production not found. Copy from .env.production.template and configure."
  exit 1
fi

# Verify required env vars
REQUIRED_VARS=(
  "SUPABASE_URL"
  "SUPABASE_SERVICE_ROLE_KEY"
  "CLOUDINARY_CLOUD_NAME"
  "CLOUDINARY_API_KEY"
  "CLOUDINARY_API_SECRET"
  "RESEND_API_KEY"
)

for var in "${REQUIRED_VARS[@]}"; do
  if [ -z "${!var}" ]; then
    echo "❌ Required environment variable $var is not set"
    exit 1
  fi
done

echo "✅ All required environment variables present"

# Build frontend for Cloudflare Pages
echo ""
echo "📦 Building frontend for Cloudflare Pages..."
npm run clean
npm run build

if [ ! -d "dist" ]; then
  echo "❌ Build failed - dist directory not found"
  exit 1
fi

echo "✅ Frontend build complete"

# Build backend
echo ""
echo "🔨 Building backend..."
npm run build:server

if [ ! -f "dist/server.js" ]; then
  echo "❌ Backend build failed - dist/server.js not found"
  exit 1
fi

echo "✅ Backend build complete"

# Deploy to Cloudflare Pages
echo ""
echo "☁️  Deploying to Cloudflare Pages..."
echo "   Project: hotel-ananda-pashupati"
echo "   Branch: main (or current branch)"

# Check if wrangler is authenticated
if ! wrangler whoami >/dev/null 2>&1; then
  echo "❌ Not logged into Cloudflare. Run: wrangler login"
  exit 1
fi

# Deploy
wrangler pages deploy dist --project-name=hotel-ananda-pashupati --branch=main

if [ $? -eq 0 ]; then
  echo ""
  echo "✅ Cloudflare Pages deployment successful!"
  echo "   Frontend: https://hotel-ananda-pashupati.pages.dev"
  echo "   Custom domain: https://hotelanand.com (configure in Cloudflare dashboard)"
else
  echo "❌ Cloudflare Pages deployment failed"
  exit 1
fi

# Backend deployment instructions
echo ""
echo "🐳 Backend Deployment Options:"
echo "   1. Docker: docker-compose up -d"
echo "   2. Manual: npm run start (with .env.production)"
echo "   3. PM2: pm2 start dist/server.js --name hotel-ananda-backend"
echo ""
echo "🔗 Don't forget to:"
echo "   1. Configure custom domain in Cloudflare Pages dashboard"
echo "   2. Set up SSL/TLS certificates"
echo "   3. Configure DNS: CNAME hotelanand.com -> hotel-ananda-pashupati.pages.dev"
echo "   4. Update CORS origins in backend for hotelanand.com"
echo "   5. Test all API endpoints"
echo ""
echo "🎉 Deployment complete!"