# 🚀 Deploy su Netlify - Guida Rapida

## Problema risolto
Il sito ora si aggiorna automaticamente su Netlify grazie al sistema di versioning automatico del Service Worker.

---

## 📦 Come aggiornare il sito

### Metodo 1: Script Automatico (CONSIGLIATO)

Prima di caricare su Netlify, esegui:

```bash
./update-version.sh
```

Questo script:
- ✅ Aggiorna automaticamente la versione del Service Worker
- ✅ Usa un timestamp unico (anno-mese-giorno-ora)
- ✅ Forza il browser a scaricare la nuova versione

### Metodo 2: Manuale

Apri `sw.js` e modifica solo la data:

```javascript
const CACHE_VERSION = '2026-01-02-v1'; // Cambia questa data
```

Esempio:
- Oggi: `2026-01-02-v1`
- Domani: `2026-01-03-v1`
- Secondo aggiornamento oggi: `2026-01-02-v2`

---

## 📋 Procedura completa

1. **Modifica i file** (HTML, CSS, JS)

2. **Aggiorna la versione**:
   ```bash
   ./update-version.sh
   ```

3. **Carica su Netlify** (drag & drop o Git)

4. **Su Netlify Dashboard**:
   - Vai in "Deploys"
   - Clicca "Trigger deploy" → "Clear cache and deploy site"

5. **Sul browser** (per vedere subito le modifiche):
   - Mac: `Cmd + Shift + R`
   - Windows: `Ctrl + Shift + R`

---

## 🔧 File importanti

- `netlify.toml` - Configurazione cache Netlify (non modificare)
- `sw.js` - Service Worker con versioning automatico
- `update-version.sh` - Script per aggiornare versione

---

## ⚠️ Note importanti

- Il file `netlify.toml` è già configurato per gestire la cache correttamente
- Non serve più modificare manualmente la versione, lo script lo fa per te
- Ogni aggiornamento avrà un timestamp unico che forza il browser a scaricare la nuova versione

---

## 🐛 Problema: il sito non si aggiorna ancora?

1. Assicurati di aver eseguito `./update-version.sh`
2. Verifica che il file `netlify.toml` sia caricato su Netlify
3. Fai "Clear cache and deploy" su Netlify
4. Nel browser: apri DevTools (F12) → Application → Service Workers → "Unregister" → Ricarica pagina
