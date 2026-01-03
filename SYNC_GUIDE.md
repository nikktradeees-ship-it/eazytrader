# 🔄 Guida al Sistema di Sincronizzazione Decentralizzata

## 📖 Panoramica

EazyTrader ora include un sistema di **sincronizzazione decentralizzata** basato su **Gun.js** e **SEA (Security, Encryption, Authorization)** che permette di sincronizzare i tuoi dati di trading tra più dispositivi (PC, iPad, Mobile) senza server centrali proprietari.

## 🎯 Caratteristiche Principali

### ✅ Local-First Architecture
- I dati rimangono sempre sul tuo dispositivo
- Funziona offline
- Sincronizzazione in tempo reale quando disponibile

### 🔐 End-to-End Encryption (E2EE)
- Tutti i dati sono criptati **lato client** prima di lasciare il dispositivo
- I relay peers pubblici non possono leggere i tuoi dati
- Solo i dispositivi con le tue chiavi private possono decifrare i dati

### 🌐 Mesh Network
- Utilizza Public Relay Peers gratuiti per la disponibilità offline
- I dati rimangono disponibili anche se il dispositivo sorgente è spento
- Sincronizzazione peer-to-peer tra i tuoi dispositivi

### 🔑 Pairing Sicuro tramite QR Code
- Nessun login con email/password
- Sistema a coppia di chiavi pubbliche/private
- QR Code validi per 24 ore

## 🚀 Come Iniziare

### 1. Primo Dispositivo (Master)

1. Apri **EazyTrader** sul tuo dispositivo principale
2. Vai su **System** → **Sync Decentralizzato**
3. Clicca su **"Collega Nuovo Dispositivo"**
4. Verrà generato un **QR Code** contenente le tue chiavi crittografiche
5. Lascia aperta questa schermata

### 2. Secondo Dispositivo (Slave)

1. Apri **EazyTrader** sul secondo dispositivo
2. Vai su **System** → **Sync Decentralizzato**
3. Clicca su **"Scansiona per Collegare"**
4. Inquadra il QR Code mostrato sul primo dispositivo
5. ✅ **Fatto!** I dispositivi sono ora collegati

### 3. Sincronizzazione Automatica

Una volta collegati, i tuoi dati verranno sincronizzati automaticamente:
- Quando crei un nuovo trade su iPad → si sincronizza istantaneamente su PC
- Quando modifichi un account su PC → l'iPad riceve l'aggiornamento
- Anche se un dispositivo è offline, riceverà gli aggiornamenti appena si riconnette

## 🔧 Pannello di Controllo

### Indicatori di Stato

- **🟢 Pallino Verde Pulsante**: Connesso ai relay peers
- **🔴 Pallino Rosso**: Offline o non connesso
- **Chiave Pubblica**: Identificativo univoco del tuo account

### Azioni Disponibili

#### Se NON autenticato:
- **Collega Nuovo Dispositivo**: Genera un QR Code per il pairing
- **Scansiona per Collegare**: Scansiona il QR Code da un altro dispositivo

#### Se autenticato:
- **Sincronizza Ora**: Forza una sincronizzazione manuale immediata
- **Disconnetti**: Rimuove questo dispositivo dalla sincronizzazione

## 🛡️ Sicurezza

### Crittografia End-to-End

Tutti i dati sono criptati usando **SEA (Security, Encryption, Authorization)** di Gun.js:

1. **Generazione Chiavi**: Ogni account genera una coppia di chiavi (pubblica/privata)
2. **Crittografia Locale**: I dati vengono criptati sul dispositivo prima della trasmissione
3. **Relay Sicuri**: I relay peers non possono leggere i dati criptati
4. **Decrittografia Locale**: Solo i dispositivi con la chiave privata possono decifrare

### Best Practices

✅ **DA FARE**:
- Conserva il QR Code in modo sicuro (screenshot temporaneo)
- Usa solo su dispositivi di tua proprietà
- Verifica sempre l'indicatore di connessione

❌ **NON FARE**:
- Condividere il QR Code con altre persone
- Lasciare il QR Code visibile in luoghi pubblici
- Usare su dispositivi condivisi o pubblici

## 🌐 Relay Peers Utilizzati

Il sistema si connette automaticamente a questi relay peers pubblici:

1. `gun-manhattan.herokuapp.com`
2. `peer.wallie.io`
3. `gunjs.herokuapp.com`
4. `e2eec.herokuapp.com`

**Nota**: Questi sono server pubblici gratuiti che funzionano come "postini" per i tuoi dati criptati. Non possono leggere il contenuto dei tuoi dati.

## 🔄 Come Funziona la Sincronizzazione

### Processo di Sync

1. **Modifica Locale**: Modifichi un dato su Device A
2. **Salvataggio**: `DataStore.save()` viene chiamato
3. **Crittografia**: I dati vengono criptati con SEA
4. **Invio**: I dati criptati vengono inviati ai relay peers
5. **Propagazione**: I relay peers inviano i dati a Device B
6. **Decrittografia**: Device B decripta i dati con la chiave privata
7. **Merge**: I dati vengono uniti intelligentemente con quelli locali
8. **UI Update**: L'interfaccia si aggiorna automaticamente

### Merge Intelligente

Il sistema usa una strategia di merge che:
- Confronta i timestamp degli elementi
- Mantiene sempre la versione più recente
- Non sovrascrive modifiche locali non sincronizzate
- Aggiunge nuovi elementi senza duplicati

## 🐛 Troubleshooting

### ⚠️ Problema: "Pallino rosso - Offline"

**Possibili cause**:
- Nessuna connessione internet
- I relay peers sono temporaneamente non disponibili
- Firewall o proxy che bloccano WebSocket

**Soluzioni**:
- Verifica la connessione internet
- Attendi qualche secondo, la connessione si riprova automaticamente
- Prova a ricaricare la pagina

### ⚠️ Problema: "I dati non si sincronizzano"

**Possibili cause**:
- I dispositivi non sono autenticati con le stesse chiavi
- Uno dei dispositivi è offline

**Soluzioni**:
- Verifica che entrambi i dispositivi mostrino lo stato "Autenticato"
- Usa "Sincronizza Ora" per forzare una sincronizzazione manuale
- Verifica che la chiave pubblica sia la stessa su entrambi i dispositivi

### ⚠️ Problema: "Errore durante scansione QR Code"

**Possibili cause**:
- Permessi fotocamera negati
- QR Code scaduto (>24 ore)
- QR Code danneggiato o illeggibile

**Soluzioni**:
- Concedi i permessi della fotocamera al browser
- Genera un nuovo QR Code sul dispositivo master
- Migliora l'illuminazione o la messa a fuoco

## 🔮 Funzionalità Avanzate

### API JavaScript

Puoi interagire programmaticamente con il sistema di sincronizzazione:

```javascript
// Verifica stato connessione
const status = GunSync.getStatus();
console.log('Connesso:', status.connected);
console.log('Autenticato:', status.authenticated);

// Forza sincronizzazione
await GunSync.syncData(DataStore.data);

// Listener per aggiornamenti
GunSync.onDataUpdate((data) => {
    console.log('Ricevuti nuovi dati:', data);
});

// Listener per cambio stato connessione
GunSync.onConnectionChange((connected, authenticated) => {
    console.log('Stato:', connected, authenticated);
});
```

### Disconnessione Manuale

Per disconnettere un dispositivo:

```javascript
GunSync.logout();
```

Questo rimuove le chiavi dal localStorage e disconnette dall'account Gun.

## 📊 Monitoraggio e Debug

### Console del Browser

Apri la Console del browser (F12) per vedere i log del sistema:

- `✅ Gun.js inizializzato...` - Sistema avviato
- `✅ Connesso a peer:...` - Connessione stabilita
- `📥 Ricevuto aggiornamento remoto...` - Dati ricevuti
- `✅ Dati sincronizzati...` - Dati inviati

### Verifica Crittografia

Per verificare che i dati siano effettivamente criptati, puoi ispezionare il grafo Gun:

```javascript
// ATTENZIONE: Solo per debug!
GunSync.user.get('eazytrader_data').once((data) => {
    console.log('Dati criptati:', data);
    // Vedrai una stringa SEA criptata, non i dati in chiaro
});
```

## 🎓 Concetti Tecnici

### Gun.js
- Database decentralizzato real-time
- Grafo sincronizzato con CRDT (Conflict-free Replicated Data Types)
- Protocollo P2P con relay opzionali

### SEA
- Suite crittografica per Gun.js
- Crittografia AES-GCM
- Firma digitale ECDSA
- Key derivation con PBKDF2

### QR Code Pairing
- Compressione LZ-String per ridurre dimensione
- Payload include chiavi pub/priv
- Timestamp per validità temporale
- Error correction level H (30%)

## 📝 Note Importanti

1. **Privacy**: I relay peers NON possono leggere i tuoi dati - sono end-to-end criptati
2. **Backup**: Anche con la sync, è consigliato fare backup periodici (Esporta JSON)
3. **Dispositivi illimitati**: Puoi collegare quanti dispositivi vuoi con lo stesso QR Code
4. **Offline-first**: L'app funziona perfettamente anche senza connessione
5. **Velocità**: La sincronizzazione è istantanea quando i dispositivi sono online

## 🆘 Supporto

Se riscontri problemi o hai domande:
1. Controlla questa guida
2. Verifica la Console del browser per errori
3. Prova a disconnettere e ricollegare i dispositivi
4. In caso di problemi persistenti, cancella i dati e ricomincia

## 🔄 Versione

- **Sistema**: Gun.js v0.2020.x + SEA
- **Implementazione**: EazyTrader v11
- **Data**: Gennaio 2026

---

**Buon Trading! 📈**
