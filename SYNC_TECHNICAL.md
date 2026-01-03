# 🔧 Documentazione Tecnica - Sistema di Sync Decentralizzato

## 📐 Architettura

```
┌─────────────────────────────────────────────────────────────┐
│                      EAZY TRADER APP                        │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌──────────┐      ┌──────────┐      ┌──────────┐         │
│  │   UI     │─────▶│DataStore │─────▶│ GunSync  │         │
│  │ Layer    │◀─────│ (Wrapper)│◀─────│  Module  │         │
│  └──────────┘      └──────────┘      └────┬─────┘         │
│                                            │               │
│                                            ▼               │
│                                      ┌──────────┐          │
│                                      │   SEA    │          │
│                                      │(Crypto)  │          │
│                                      └────┬─────┘          │
│                                           │                │
└───────────────────────────────────────────┼────────────────┘
                                            │
                    ┌───────────────────────┼───────────────────────┐
                    │                       │                       │
                    ▼                       ▼                       ▼
            ┌───────────────┐      ┌───────────────┐      ┌───────────────┐
            │  Relay Peer 1 │      │  Relay Peer 2 │      │  Relay Peer 3 │
            │  (Manhattan)  │      │   (Wallie)    │      │   (GunJS)     │
            └───────┬───────┘      └───────┬───────┘      └───────┬───────┘
                    │                      │                      │
                    └──────────────────────┼──────────────────────┘
                                           │
                    ┌──────────────────────┼──────────────────────┐
                    │                      │                      │
                    ▼                      ▼                      ▼
            ┌─────────────┐        ┌─────────────┐        ┌─────────────┐
            │  Device A   │        │  Device B   │        │  Device C   │
            │   (PC)      │        │   (iPad)    │        │  (Mobile)   │
            └─────────────┘        └─────────────┘        └─────────────┘
```

## 🧩 Componenti Principali

### 1. GunSync Module

**File**: `script.js` (righe ~45-330)

**Responsabilità**:
- Inizializzazione Gun.js e connessione ai relay peers
- Gestione autenticazione SEA (coppia di chiavi)
- Crittografia/decrittografia dati (E2EE)
- Listener per aggiornamenti real-time
- Gestione stato connessione

**Metodi Pubblici**:

```javascript
GunSync.init()                          // Inizializza Gun
GunSync.createIdentity()                // Genera nuova coppia chiavi
GunSync.authenticate(pair)              // Autentica con chiavi esistenti
GunSync.generatePairingQR()             // Genera payload QR Code
GunSync.importFromQR(qrData)            // Importa credenziali da QR
GunSync.syncData(data)                  // Sincronizza dati criptati
GunSync.logout()                        // Disconnetti e rimuovi credenziali
GunSync.getStatus()                     // Ottieni info stato
GunSync.onConnectionChange(callback)    // Listener cambio connessione
GunSync.onDataUpdate(callback)          // Listener aggiornamenti dati
```

**Proprietà Interne**:

```javascript
{
  gun: Gun,              // Istanza Gun.js
  user: Gun.User,        // Utente autenticato
  pair: SEA.Pair,        // Coppia chiavi (pub, priv, epub, epriv)
  isConnected: boolean,  // Stato connessione ai peers
  isAuthenticated: boolean, // Stato autenticazione
  peers: string[],       // Lista relay peers
  connectionListeners: Function[],
  dataListeners: Function[]
}
```

### 2. QRManager Module

**File**: `script.js` (righe ~332-422)

**Responsabilità**:
- Generazione QR Code con QRCode.js
- Scanner QR Code con Html5Qrcode
- Gestione ciclo vita scanner (start/stop)

**Metodi Pubblici**:

```javascript
QRManager.showPairingQR(containerId)    // Mostra QR nel container
QRManager.startScanner(videoId, onSuccess, onError) // Avvia scanner
QRManager.stopScanner()                 // Ferma scanner
QRManager.destroy()                     // Cleanup completo
```

### 3. DataStore Wrapper

**File**: `script.js` (righe ~550-680)

**Modifiche**:
- `setupGunSync()`: Inizializza sync e listener
- `mergeRemoteData(remoteData)`: Merge intelligente dati remoti
- `save()`: Salva locale + sincronizza Gun
- `saveLocal()`: Solo salvataggio localStorage

**Flusso di Sincronizzazione**:

```
User Action
    ↓
DataStore.save()
    ↓
localStorage.setItem('eazytrader_v11', JSON.stringify(data))
    ↓
GunSync.syncData(data)
    ↓
SEA.encrypt(dataString, pair)
    ↓
user.get('eazytrader_data').put({ data: encrypted, timestamp, version })
    ↓
Gun propagates to relay peers
    ↓
Other devices receive update
    ↓
SEA.decrypt(encryptedData, pair)
    ↓
DataStore.mergeRemoteData(data)
    ↓
UI update via callback
```

### 4. UI Functions

**File**: `script.js` (righe ~2066-2210)

**Funzioni Aggiunte**:

```javascript
ui.showGenerateQR()     // Mostra modal con QR Code
ui.showScanQR()         // Mostra modal con scanner
ui.closeScanQR()        // Chiude scanner e modal
ui.manualSync()         // Forza sincronizzazione manuale
ui.disconnectSync()     // Disconnette dispositivo
```

**UI System Panel**:

Modificata la funzione `ui.system()` per includere:
- Indicatore stato connessione (pallino verde/rosso)
- Info autenticazione e chiave pubblica
- Pulsanti condizionali basati su stato
- Warning E2EE

## 🔐 Sicurezza e Crittografia

### SEA Encryption Flow

**Cifratura (Device A → Gun)**:

```javascript
// 1. Serializza dati
const dataString = JSON.stringify(data);

// 2. Cripta con SEA (AES-GCM)
const encrypted = await SEA.encrypt(dataString, pair);
// encrypted = "SEA{...}"  // Formato SEA

// 3. Salva su Gun
user.get('eazytrader_data').put({
    data: encrypted,
    timestamp: Date.now(),
    version: 11
});
```

**Decifratura (Gun → Device B)**:

```javascript
// 1. Ricevi dati criptati
user.get('eazytrader_data').on(async (encryptedData) => {
    
    // 2. Decripta con SEA
    const decrypted = await SEA.decrypt(encryptedData.data, pair);
    // decrypted = "{trades: [...], accounts: [...]}"
    
    // 3. Deserializza
    const data = JSON.parse(decrypted);
    
    // 4. Merge con dati locali
    mergeRemoteData(data);
});
```

### Formato Coppia di Chiavi

```javascript
{
  pub: "...",    // Chiave pubblica (ECDSA)
  priv: "...",   // Chiave privata (ECDSA)
  epub: "...",   // Chiave pubblica crittografia (ECDH)
  epriv: "..."   // Chiave privata crittografia (ECDH)
}
```

### QR Code Payload

```javascript
{
  pub: string,       // Chiave pubblica
  epub: string,      // Chiave pubblica crittografia
  priv: string,      // Chiave privata
  epriv: string,     // Chiave privata crittografia
  timestamp: number, // Timestamp creazione
  app: "EazyTrader"  // Identificatore app
}
```

**Compressione**: LZString.compressToBase64()

**Validità**: 24 ore dal timestamp

## 🔄 Strategia di Merge

### Merge Intelligente

**Algoritmo**:

```javascript
function mergeArrays(local, remote, key = 'id') {
    const merged = [...local];
    
    remote.forEach(remoteItem => {
        const index = merged.findIndex(item => item[key] === remoteItem[key]);
        
        if (index >= 0) {
            // Elemento esistente: confronta timestamp
            const localTimestamp = merged[index].updatedAt || merged[index].date || 0;
            const remoteTimestamp = remoteItem.updatedAt || remoteItem.date || 0;
            
            if (remoteTimestamp >= localTimestamp) {
                merged[index] = remoteItem;  // Usa versione più recente
            }
        } else {
            // Nuovo elemento: aggiungi
            merged.push(remoteItem);
        }
    });
    
    return merged;
}
```

**Applicato a**:
- `trades` (by id)
- `accounts` (by id)
- `reviews` (by id)
- `todos` (by id)
- `weeklyGoals` (by id)
- `settings` (merge completo)

### Gestione Conflitti

**Strategia**: Last-Write-Wins (LWW)
- L'elemento con timestamp più recente vince
- Se manca timestamp, usa `date` field
- Se entrambi mancano, preferisce remoto

**Limitazioni**:
- Non supporta merge a livello di campo
- Non supporta risoluzione conflitti manuale
- Non traccia cronologia versioni

## 🌐 Gun.js Configuration

### Inizializzazione

```javascript
Gun({
    peers: [
        'https://gun-manhattan.herokuapp.com/gun',
        'https://peer.wallie.io/gun',
        'https://gunjs.herokuapp.com/gun',
        'https://e2eec.herokuapp.com/gun'
    ],
    localStorage: false,  // Disabilita storage interno Gun
    radisk: false,        // Disabilita RAD (random access disk)
    retry: Infinity       // Riprova connessione all'infinito
});
```

### Eventi Gun

```javascript
// Connessione stabilita con peer
gun.on('hi', (peer) => {
    console.log('Connesso:', peer);
});

// Disconnessione da peer
gun.on('bye', (peer) => {
    console.log('Disconnesso:', peer);
});
```

### Autenticazione SEA

```javascript
const user = gun.user();

// Autentica con coppia chiavi
user.auth(pair, (ack) => {
    if (ack.err) {
        console.error('Errore:', ack.err);
    } else {
        console.log('Autenticato');
    }
});
```

## 📊 Performance

### Ottimizzazioni Implementate

1. **Debouncing**: Non implementato - ogni save trigera sync
2. **Batching**: Non implementato - ogni modifica è singola
3. **Compressione QR**: LZString riduce payload ~60%
4. **Merge Ottimizzato**: Usa `findIndex` invece di `filter`

### Possibili Miglioramenti

```javascript
// Debouncing per ridurre sync frequenti
let syncTimeout;
function debouncedSync(data) {
    clearTimeout(syncTimeout);
    syncTimeout = setTimeout(() => {
        GunSync.syncData(data);
    }, 1000);  // Sync dopo 1s di inattività
}
```

```javascript
// Sync differenziale (solo modifiche)
function syncDiff(oldData, newData) {
    const diff = calculateDiff(oldData, newData);
    GunSync.syncData(diff);
}
```

## 🧪 Testing

### Test Manuali

**Setup**:
1. Apri app su Device A
2. Apri DevTools Console
3. Genera QR Code
4. Apri app su Device B
5. Scansiona QR Code

**Test Cases**:

```javascript
// 1. Test Connessione
console.log(GunSync.getStatus());
// Verifica: connected: true, authenticated: true

// 2. Test Sync Manuale
await GunSync.syncData(DataStore.data);
// Verifica: nessun errore, Device B riceve update

// 3. Test Merge
// Device A: Crea trade
DataStore.addTrade({...});
// Device B: Verifica che trade appaia

// 4. Test Conflitto
// Device A: Modifica trade X
// Device B (offline): Modifica stesso trade X
// Device B riconnette
// Verifica: versione più recente vince

// 5. Test Crittografia
GunSync.user.get('eazytrader_data').once(data => {
    console.log(data.data);  // Deve essere stringa SEA, non JSON leggibile
});
```

### Unit Tests (Non implementati)

```javascript
// Esempio test framework
describe('GunSync', () => {
    it('should initialize Gun instance', () => {
        GunSync.init();
        expect(GunSync.gun).toBeDefined();
    });
    
    it('should generate valid key pair', async () => {
        const pair = await GunSync.createIdentity();
        expect(pair.pub).toBeDefined();
        expect(pair.priv).toBeDefined();
    });
    
    it('should encrypt and decrypt data', async () => {
        const pair = await GunSync.createIdentity();
        const data = { test: 'value' };
        const encrypted = await SEA.encrypt(JSON.stringify(data), pair);
        const decrypted = await SEA.decrypt(encrypted, pair);
        expect(JSON.parse(decrypted)).toEqual(data);
    });
});
```

## 🐛 Debug

### Logging

Tutti i log sono prefissati con emoji per facile identificazione:

- `🔫` Gun.js init
- `✅` Successo
- `❌` Errore
- `⚠️` Warning
- `📥` Ricezione dati
- `📤` Invio dati
- `🔓` Logout
- `📷` Scanner QR

### Console Commands

```javascript
// Verifica stato
GunSync.getStatus()

// Verifica dati Gun (criptati)
GunSync.user.get('eazytrader_data').once(console.log)

// Forza sync
await GunSync.syncData(DataStore.data)

// Test connessione peers
GunSync.checkConnectionStatus()

// Listeners attivi
console.log('Connection listeners:', GunSync.connectionListeners.length)
console.log('Data listeners:', GunSync.dataListeners.length)
```

### Storage Inspector

**localStorage**:
- `eazytrader_v11`: Dati app (non criptati)
- `eazytrader_gun_pair`: Coppia chiavi (non criptato - attenzione!)
- `eazytrader_last_sync`: Timestamp ultima sync

**Gun Internal Storage**:
Gun non usa localStorage (configurato `localStorage: false`)

## 🔮 Roadmap Future

### Funzionalità Pianificate

1. **Sync Selettiva**: Scegli cosa sincronizzare (solo trades, solo reviews, etc.)
2. **Cronologia Versioni**: Traccia modifiche e permetti rollback
3. **Risoluzione Conflitti Manuale**: UI per risolvere conflitti
4. **Sync Differenziale**: Invia solo modifiche, non tutto il dataset
5. **Compression**: Comprimi dati prima di criptare
6. **Multi-User**: Condivisione account tra utenti diversi
7. **Access Control**: Permessi granulari per dispositivi
8. **Audit Log**: Log di tutte le modifiche

### Ottimizzazioni Tecniche

1. **IndexedDB**: Usa IndexedDB invece di localStorage
2. **Web Workers**: Cripta/decripta in background thread
3. **Service Worker**: Sync in background anche con app chiusa
4. **WebRTC**: P2P diretto tra dispositivi sulla stessa rete
5. **Delta Sync**: Solo modifiche incrementali
6. **Batching**: Raggruppa modifiche multiple

## 📚 Riferimenti

- **Gun.js Docs**: https://gun.eco/docs/
- **SEA Docs**: https://gun.eco/docs/SEA
- **QRCode.js**: https://davidshimjs.github.io/qrcodejs/
- **Html5-QRCode**: https://github.com/mebjas/html5-qrcode
- **LZ-String**: https://pieroxy.net/blog/pages/lz-string/index.html

## 📄 Licenza

Questo sistema è parte di EazyTrader e segue la stessa licenza del progetto principale.

---

**Versione**: 1.0.0  
**Data**: 3 Gennaio 2026  
**Autore**: EazyTrader Development Team
