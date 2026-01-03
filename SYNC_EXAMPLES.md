# 💡 Esempi Pratici - Sistema di Sync Decentralizzato

## 🎯 Caso d'Uso Reale: Trader Multi-Device

### Scenario

**Marco** è un trader che usa:
- 💻 **PC Desktop** a casa per analisi approfondite
- 📱 **iPad** in mobilità per monitorare mercati
- 📱 **iPhone** per quick trades

Vuole che i suoi dati siano **sempre sincronizzati** tra tutti i dispositivi, **senza cloud proprietario**.

---

## 📝 Guida Step-by-Step

### Giorno 1: Setup Iniziale (10 minuti)

#### 1️⃣ Configurazione PC (Device Master)

**Marco sul suo PC Desktop:**

```
1. Apre Chrome/Safari
2. Naviga su https://eazytrader.app
3. Va su System → Sync Decentralizzato
4. Clicca "Collega Nuovo Dispositivo"
```

**Cosa succede dietro le quinte:**
```javascript
// Gun genera una coppia di chiavi crittografiche
SEA.pair() → {
  pub: "abc123...",     // Chiave pubblica
  priv: "xyz789...",    // Chiave privata
  epub: "def456...",    // Encryption pub
  epriv: "uvw012..."    // Encryption priv
}

// Salva in localStorage
localStorage.setItem('eazytrader_gun_pair', JSON.stringify(pair));

// Inizializza Gun
Gun({
  peers: ['https://gun-manhattan.herokuapp.com/gun', ...]
});

// Autentica
user.auth(pair);
```

**Risultato**: Appare un QR Code sul PC 📱

#### 2️⃣ Configurazione iPad (Device Slave)

**Marco prende il suo iPad:**

```
1. Apre Safari
2. Naviga su https://eazytrader.app
3. Va su System → Sync Decentralizzato
4. Clicca "Scansiona per Collegare"
5. Inquadra il QR Code del PC
```

**Cosa succede:**
```javascript
// Scanner legge QR Code
const qrData = "compressed_keys_payload";

// Decomprimi
const payload = LZString.decompressFromBase64(qrData);

// Estrai chiavi
const pair = JSON.parse(payload);
// {pub: "abc123...", priv: "xyz789...", ...}

// Salva le STESSE chiavi del PC
localStorage.setItem('eazytrader_gun_pair', JSON.stringify(pair));

// Autentica con le stesse credenziali
user.auth(pair);
```

**Risultato**: ✅ iPad connesso allo stesso "account" Gun del PC

#### 3️⃣ Configurazione iPhone (Terzo Device)

**Marco ripete lo stesso processo:**
- Genera nuovo QR su PC o iPad
- Scansiona con iPhone
- ✅ Tutti e 3 i dispositivi ora condividono lo stesso grafo Gun

---

## 🔄 Giorno 2: Uso Quotidiano

### Scenario 1: Nuovo Trade su iPad

**Marco è al bar, vede un setup su EURUSD:**

```
1. Apre EazyTrader su iPad
2. Clicca "Nuovo Trade"
3. Compila:
   - Asset: EURUSD
   - Entry: 1.0850
   - SL: 1.0820
   - TP: 1.0910
   - Size: 1.0 lot
4. Salva
```

**Cosa succede:**
```javascript
// iPad
DataStore.addTrade({
  id: 1704456789000,
  asset: 'EURUSD',
  entry: 1.0850,
  sl: 1.0820,
  tp: 1.0910,
  size: 1.0,
  date: '2026-01-05T14:32:00.000Z',
  ...
});

// Trigger sync
DataStore.save();

// ↓ Cripta
const encrypted = await SEA.encrypt(
  JSON.stringify(DataStore.data), 
  pair
);

// ↓ Invia a Gun
user.get('eazytrader_data').put({
  data: encrypted,
  timestamp: Date.now()
});

// ↓ Gun propaga ai relay peers
// ↓ Relay peers inviano a PC e iPhone
```

**Risultato**:
- ⚡ PC: Notifica "Dati sincronizzati da altro dispositivo"
- ⚡ iPhone: Trade appare automaticamente nel journal
- ⏱️ Latenza: < 500ms

### Scenario 2: Chiusura Trade su PC

**Marco torna a casa, il trade ha hit TP:**

```
1. Apre EazyTrader su PC
2. Vede il trade (già sincronizzato da iPad!)
3. Lo chiude manualmente
4. PnL: +60€
```

**Cosa succede:**
```javascript
// PC
DataStore.addTrade({
  id: 1704456789000,  // Stesso ID del trade iPad
  status: 'executed', // Aggiornato a executed
  pnl: 60,
  closePrice: 1.0910,
  closeDate: '2026-01-05T18:45:00.000Z'
});

DataStore.save(); // Sync automatica

// ↓ iPad e iPhone ricevono aggiornamento
// ↓ Merge intelligente: stesso ID → aggiorna trade esistente
```

**Merge Logic:**
```javascript
// iPad riceve aggiornamento
mergeArrays(
  local: [{ id: 1704456789000, status: 'pending', ... }],
  remote: [{ id: 1704456789000, status: 'executed', pnl: 60, ... }]
);

// Trova stesso ID
const index = local.findIndex(t => t.id === 1704456789000);

// Confronta timestamp
if (remote.closeDate > local.date) {
  local[index] = remote; // Usa versione PC (più recente)
}
```

**Risultato**: 
- ✅ Su tutti i dispositivi il trade è chiuso con +60€

### Scenario 3: Offline → Online

**Marco va in metro (no internet), usa iPhone:**

```
1. iPhone perde connessione (🔴 pallino rosso)
2. Marco crea 3 nuovi trades offline
3. Trades salvati solo su localStorage iPhone
4. Marco esce dalla metro (🟢 pallino verde)
```

**Cosa succede:**
```javascript
// iPhone riconnette
gun.on('hi', (peer) => {
  console.log('✅ Riconnesso a:', peer);
  
  // Sync automatica dei dati locali
  GunSync.syncData(DataStore.data);
});

// ↓ I 3 trades vengono inviati
// ↓ PC e iPad li ricevono
// ↓ Merge: aggiungi nuovi trades
```

**Risultato**: I 3 trades offline appaiono su PC e iPad

---

## 🏆 Casi d'Uso Avanzati

### A. Condivisione con Team (Future Feature)

**Scenario**: Marco vuole condividere i suoi trades con il suo mentor.

**NON IMPLEMENTATO** (Roadmap):
```javascript
// Idea: Multi-user con permessi
GunSync.shareWith(mentorPublicKey, permissions: {
  read: true,
  write: false,
  delete: false
});
```

### B. Backup Automatico Cloud (Future)

**Scenario**: Marco vuole un backup criptato su cloud personale.

**NON IMPLEMENTATO**:
```javascript
// Idea: Export periodico criptato
setInterval(() => {
  const encrypted = await SEA.encrypt(
    JSON.stringify(DataStore.data),
    backupKey
  );
  uploadToDropbox(encrypted);
}, 24 * 60 * 60 * 1000); // 1x al giorno
```

### C. Analytics Cross-Device

**Scenario**: Marco vuole statistiche aggregate da tutti i dispositivi.

**IMPLEMENTATO**:
```javascript
// Già funziona! Tutti i dati sono unificati
const allTrades = DataStore.data.trades;
const totalPnL = allTrades.reduce((sum, t) => sum + t.pnl, 0);

// Mostra in Dashboard
ui.dashboard(); // Analytics unificati
```

---

## 🔬 Test di Scenario Reali

### Test 1: Modifica Concorrente

**Setup**:
1. Disconnetti PC da internet (offline)
2. Disconnetti iPad da internet (offline)
3. Su PC: Modifica trade ID=123 → TP=1.1000
4. Su iPad: Modifica trade ID=123 → TP=1.1050
5. Riconnetti entrambi

**Risultato Atteso**:
```javascript
// Entrambi inviano modifiche
// Gun riceve entrambe le versioni

// Last-Write-Wins: vince il timestamp più recente
if (pcTimestamp > iPadTimestamp) {
  finalTrade.tp = 1.1000; // PC vince
} else {
  finalTrade.tp = 1.1050; // iPad vince
}
```

**Limitazione Attuale**: 
- ⚠️ Non c'è risoluzione manuale conflitti
- ⚠️ Ultima modifica vince (potrebbe perdere dati)

### Test 2: Stress Test (1000 Trades)

**Setup**:
1. Crea 1000 trades su PC
2. DataStore.save() per ogni trade

**Risultato**:
```javascript
// Ogni save trigghera sync
// 1000 sync operations in rapida successione

// Performance:
// - Gun può gestire il carico
// - Ma rete potrebbe saturare
// - Relay peers potrebbero rate-limit

// Soluzione: Debouncing (future)
```

### Test 3: Multi-Tab Stesso Device

**Setup**:
1. Apri 2 tab EazyTrader su stesso browser
2. Tab 1: Crea trade
3. Tab 2: ???

**Risultato Attuale**:
```javascript
// Tab 1 salva → Gun
// Gun invia update → Tab 2
// Tab 2 riceve e aggiorna

// ✅ Funziona! Sync anche tra tab stesso device
```

---

## 💻 Debug in Produzione

### Console Commands per Marco

```javascript
// 1. Verifica stato sync
GunSync.getStatus()
// Output: {connected: true, authenticated: true, ...}

// 2. Forza sync manuale
await GunSync.syncData(DataStore.data)

// 3. Vedi dati Gun (criptati!)
GunSync.user.get('eazytrader_data').once(data => console.log(data))
// Output: {data: "SEA{...}", timestamp: 1704456789000}

// 4. Test decrypt
const encrypted = "SEA{...}";
const decrypted = await SEA.decrypt(encrypted, GunSync.pair);
console.log(JSON.parse(decrypted));
// Output: {trades: [...], accounts: [...]}

// 5. Numero listener attivi
console.log('Listeners:', GunSync.dataListeners.length);
```

---

## 🎓 Tips & Tricks

### Tip 1: QR Code Screenshot

**Problema**: QR Code scade dopo 24 ore.

**Soluzione**:
```
1. Genera QR su Device A
2. Fai screenshot
3. Usa screenshot per collegare Device B entro 24h
4. Elimina screenshot dopo l'uso
```

### Tip 2: Verifica Sync

**Problema**: Non sei sicuro se i dispositivi sono sincronizzati.

**Soluzione**:
```javascript
// Device A
DataStore.addTrade({
  asset: 'TEST_SYNC',
  pnl: 12345
});

// Device B (dopo 1-2 secondi)
const found = DataStore.data.trades.find(t => t.asset === 'TEST_SYNC');
console.log('Sync OK:', !!found);

// Cleanup
DataStore.deleteTrade(found.id);
```

### Tip 3: Backup Prima di Esperimenti

```javascript
// Export dati prima di testare
const backup = JSON.stringify(DataStore.data);
localStorage.setItem('backup_manual', backup);

// ... esperimenti ...

// Restore se qualcosa va storto
const restore = JSON.parse(localStorage.getItem('backup_manual'));
DataStore.data = restore;
DataStore.save();
```

---

## 🚨 Troubleshooting Reale

### Problema: "iPad non sincronizza, PC sì"

**Diagnosi**:
```javascript
// Su iPad, console:
GunSync.getStatus()
// Output: {connected: false, authenticated: true, ...}

// Problema: iPad offline o blocco rete
```

**Soluzione**:
1. Verifica WiFi iPad
2. Ricarica app (Cmd+R)
3. Se persiste: reconnect relay peers
```javascript
GunSync.checkConnectionStatus();
```

### Problema: "QR Scanner non funziona"

**Diagnosi**:
```javascript
// Console errore:
// "NotAllowedError: Permission denied"
```

**Soluzione**:
1. Settings Safari → Privacy → Camera → Consenti
2. Se iOS: Ricarica pagina dopo aver dato permessi
3. Alternativa: Usa browser diverso (Chrome)

### Problema: "Dati duplicati dopo merge"

**Diagnosi**:
```javascript
// Trade con stesso ID appare 2 volte
DataStore.data.trades.filter(t => t.id === 123).length
// Output: 2 (ERRORE!)
```

**Soluzione**:
```javascript
// Cleanup duplicati
const seen = new Set();
DataStore.data.trades = DataStore.data.trades.filter(t => {
  if (seen.has(t.id)) return false;
  seen.add(t.id);
  return true;
});
DataStore.save();
```

---

## 🎉 Successo!

Marco ora ha un sistema di trading journal che:

✅ Sincronizza istantaneamente tra PC, iPad, iPhone  
✅ Funziona offline con merge automatico  
✅ Cripta tutti i dati end-to-end  
✅ Non dipende da server proprietari  
✅ Costa zero (relay peers gratuiti)  
✅ Nessuna configurazione complessa  

**Happy Trading! 📈🚀**

---

**Documento aggiornato**: 3 Gennaio 2026  
**Versione**: 1.0.0  
**Autore**: EazyTrader Team
