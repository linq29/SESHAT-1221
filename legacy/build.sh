#!/bin/sh
set -e
npx --no-install esbuild app.js --bundle --minify --outfile=static/app.js
