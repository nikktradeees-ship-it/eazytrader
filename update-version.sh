#!/bin/bash

# Script per aggiornare automaticamente la versione del Service Worker
# Uso: ./update-version.sh

# Genera timestamp
VERSION=$(date +"%Y-%m-%d-%H%M")

# Aggiorna il Service Worker
sed -i.bak "s/const CACHE_VERSION = '[^']*';/const CACHE_VERSION = '$VERSION';/" sw.js

echo "✅ Service Worker aggiornato!"
echo "   Nuova versione: $VERSION"
echo ""
echo "🚀 Ora puoi caricare i file su Netlify"

# Rimuovi il backup
rm -f sw.js.bak
