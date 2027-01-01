#!/usr/bin/env node
// `npm run build:demo`: dist/index.html is a copy of src/index.html.
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.copyFileSync(path.join(root, 'src', 'index.html'), path.join(root, 'dist', 'index.html'));
