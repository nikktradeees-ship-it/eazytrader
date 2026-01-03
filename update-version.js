#!/usr/bin/env node

/**
 * Script per aggiornare automaticamente la versione del Service Worker
 * Esegui questo script prima di fare deploy: node update-version.js
 */

const fs = require('fs');
const path = require('path');

// Genera timestamp nel formato YYYY-MM-DD-vN
const now = new Date();
const year = now.getFullYear();
const month = String(now.getMonth() + 1).padStart(2, '0');
const day = String(now.getDate()).padStart(2, '0');
const hours = String(now.getHours()).padStart(2, '0');
const minutes = String(now.getMinutes()).padStart(2, '0');

const newVersion = `${year}-${month}-${day}-${hours}${minutes}`;

// Leggi il file del Service Worker
const swPath = path.join(__dirname, 'sw.js');
let swContent = fs.readFileSync(swPath, 'utf8');

// Sostituisci la versione
const versionRegex = /const CACHE_VERSION = ['"`]([^'"`]+)['"`];/;
const oldVersion = swContent.match(versionRegex)?.[1] || 'unknown';

swContent = swContent.replace(
  versionRegex,
  `const CACHE_VERSION = '${newVersion}';`
);

// Scrivi il file aggiornato
fs.writeFileSync(swPath, swContent, 'utf8');

console.log('✅ Service Worker aggiornato!');
console.log(`   Versione precedente: ${oldVersion}`);
console.log(`   Nuova versione: ${newVersion}`);
console.log('\n🚀 Ora puoi caricare i file su Netlify');
