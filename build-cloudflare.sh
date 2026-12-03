#!/usr/bin/env bash
set -euo pipefail

npm --prefix docs-site ci
npm --prefix docs-site run build

rm -rf .pages-dist
mkdir -p .pages-dist
cp index.html home.css home-also-v2.css styles.css script.js projects-also-v2.js 404.js favicon.svg 404.html linkedin-preview.png preview.png .pages-dist/
cp -R fonts .pages-dist/fonts
cp -R logos .pages-dist/logos
cp -R assets .pages-dist/assets
cp -R functions .pages-dist/functions
cp -R cd .pages-dist/cd
mkdir -p .pages-dist/gta
cp gta/index.html gta/styles.css gta/app.js gta/data.json .pages-dist/gta/
mkdir -p .pages-dist/t3
cp t3/index.html t3/styles.css t3/parser.js t3/analyzer.js t3/app.js .pages-dist/t3/

for path in _next api docs llms.mdx og; do
  cp -R "docs-site/out/$path" ".pages-dist/$path"
done

for file in llms.txt llms-full.txt; do
  cp "docs-site/out/$file" ".pages-dist/$file"
done
