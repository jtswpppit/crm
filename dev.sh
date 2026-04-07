#!/bin/bash
set -e

cd "$(dirname "$0")"

# Install dependencies if node_modules is missing
if [ ! -d "node_modules" ]; then
  echo "📦 Installing dependencies..."
  npm install
fi

# Seed DB if --seed flag passed
if [[ "$1" == "--seed" ]]; then
  echo "🌱 Seeding database..."
  npx tsx src/lib/db/seed.ts
  echo ""
fi

echo "🚀 Starting FieldOps dev server..."
echo "   App:   http://localhost:5173/app"
echo "   Admin: http://localhost:5173/admin"
echo ""
echo "   Default admin login:"
echo "   Email:    admin@fieldops.com"
echo "   Password: admin123"
echo ""

npm run dev
