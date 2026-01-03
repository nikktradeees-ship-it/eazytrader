const router = {
    currentPage: 'dashboard',
    
    navigate(page, skipHistory = false) {
        if (!ui.container) ui.container = document.getElementById('main-content');
        this.currentPage = page;
        
        localStorage.setItem('eazytrader_last_page', page);

        document.querySelectorAll('.dock-icon').forEach(btn => {
            btn.classList.remove('active');
            if (btn.id === `nav-${page}`) btn.classList.add('active');
        });

        if (ui.container) ui.container.scrollTop = 0;

        if (!skipHistory) {
            history.pushState({ page }, '', `#${page}`);
        }

        if (ui[page]) {
            try {
                ui[page]();
            } catch (e) {
                ui.container.innerHTML = `<div class="flex flex-col items-center justify-center h-full text-red-500 gap-4"><i class="ph-bold ph-warning-circle text-6xl mb-2 animate-pulse"></i><p class="text-xl font-bold">Errore di caricamento</p><p class="text-sm opacity-70">Riprova più tardi</p></div>`;
            }
        } else if (page === 'drafts') {
            ui.journal();
        } else {
            ui.container.innerHTML = `<div class="flex flex-col items-center justify-center h-full opacity-50"><i class="ph-bold ph-warning text-4xl mb-2"></i><p>Pagina non trovata: ${page}</p></div>`;
        }
    },
    
    dashboard() { this.navigate('dashboard'); },
    journal() { this.navigate('journal'); },
    review() { this.navigate('review'); },
    todo() { this.navigate('todo'); },
    news() { this.navigate('news'); },
    accounts() { this.navigate('accounts'); },
    settings() { this.navigate('settings'); },
    system() { this.navigate('system'); },
    drafts() { this.navigate('journal'); }
};

// ============================================
// GunSync - Decentralized Mesh Sync System
// ============================================
const GunSync = {
    gun: null,
    user: null,
    pair: null,
    isConnected: false,
    isAuthenticated: false,
    connectionListeners: [],
    dataListeners: [],
    
    // Public Relay Peers per disponibilità offline
    peers: [
        'https://gun-manhattan.herokuapp.com/gun',
        'https://peer.wallie.io/gun',
        'https://gunjs.herokuapp.com/gun',
        'https://e2eec.herokuapp.com/gun'
    ],
    
    init() {
        try {
            // Inizializza Gun con relay peers
            this.gun = Gun({
                peers: this.peers,
                localStorage: false, // Disabilita localStorage interno di Gun
                radisk: false,
                retry: Infinity
            });
            
            // Monitor connessione ai peers
            this.gun.on('hi', (peer) => {
                console.log('✅ Connesso a peer:', peer);
                this.isConnected = true;
                this.notifyConnectionListeners();
            });
            
            this.gun.on('bye', (peer) => {
                console.log('⚠️ Disconnesso da peer:', peer);
                // Verifica se siamo ancora connessi ad altri peers
                setTimeout(() => {
                    this.checkConnectionStatus();
                }, 1000);
            });
            
            // Carica credenziali salvate se esistono
            const savedPair = localStorage.getItem('eazytrader_gun_pair');
            if (savedPair) {
                try {
                    this.pair = JSON.parse(savedPair);
                    this.authenticate(this.pair);
                } catch (e) {
                    console.warn('Credenziali salvate non valide:', e);
                }
            }
            
            console.log('🔫 Gun.js inizializzato con', this.peers.length, 'relay peers');
        } catch (error) {
            console.error('❌ Errore inizializzazione Gun:', error);
        }
    },
    
    // Crea nuova identità (Device Master)
    async createIdentity() {
        return new Promise((resolve, reject) => {
            try {
                // Genera coppia di chiavi crittografiche
                SEA.pair((pair) => {
                    this.pair = pair;
                    
                    // Salva in localStorage
                    localStorage.setItem('eazytrader_gun_pair', JSON.stringify(pair));
                    
                    // Autentica con le nuove chiavi
                    this.authenticate(pair);
                    
                    resolve(pair);
                });
            } catch (error) {
                reject(error);
            }
        });
    },
    
    // Autentica con coppia di chiavi esistente
    authenticate(pair) {
        try {
            this.pair = pair;
            this.user = this.gun.user();
            
            // Autentica usando SEA
            this.user.auth(pair, (ack) => {
                if (ack.err) {
                    console.error('❌ Errore autenticazione Gun:', ack.err);
                    this.isAuthenticated = false;
                } else {
                    console.log('✅ Autenticato su Gun con chiave pubblica:', pair.pub);
                    this.isAuthenticated = true;
                    this.setupDataListener();
                }
            });
        } catch (error) {
            console.error('❌ Errore durante autenticazione:', error);
        }
    },
    
    // Genera QR Code per pairing (Device Master)
    async generatePairingQR() {
        if (!this.pair) {
            await this.createIdentity();
        }
        
        // Crea payload compresso con le chiavi
        const payload = {
            pub: this.pair.pub,
            epub: this.pair.epub,
            priv: this.pair.priv,
            epriv: this.pair.epriv,
            timestamp: Date.now(),
            app: 'EazyTrader'
        };
        
        // Comprimi il payload
        const compressed = LZString.compressToBase64(JSON.stringify(payload));
        
        return compressed;
    },
    
    // Importa credenziali da QR Code (Device Slave)
    async importFromQR(qrData) {
        try {
            // Decomprimi il payload
            const decompressed = LZString.decompressFromBase64(qrData);
            const payload = JSON.parse(decompressed);
            
            // Verifica che sia un QR valido di EazyTrader
            if (payload.app !== 'EazyTrader') {
                throw new Error('QR Code non valido per EazyTrader');
            }
            
            // Verifica che non sia scaduto (24 ore)
            const age = Date.now() - payload.timestamp;
            if (age > 24 * 60 * 60 * 1000) {
                throw new Error('QR Code scaduto. Genera un nuovo codice.');
            }
            
            // Estrai le chiavi
            const pair = {
                pub: payload.pub,
                epub: payload.epub,
                priv: payload.priv,
                epriv: payload.epriv
            };
            
            // Salva e autentica
            localStorage.setItem('eazytrader_gun_pair', JSON.stringify(pair));
            this.authenticate(pair);
            
            return true;
        } catch (error) {
            console.error('❌ Errore importazione QR:', error);
            throw error;
        }
    },
    
    // Cripta e salva dati su Gun
    async syncData(data) {
        if (!this.isAuthenticated || !this.user) {
            console.warn('⚠️ Non autenticato, impossibile sincronizzare');
            return;
        }
        
        try {
            // Serializza i dati
            const dataString = JSON.stringify(data);
            
            // Cripta i dati usando SEA (E2EE)
            const encrypted = await SEA.encrypt(dataString, this.pair);
            
            // Salva nel grafo Gun dell'utente
            this.user.get('eazytrader_data').put({
                data: encrypted,
                timestamp: Date.now(),
                version: 11
            });
            
            console.log('✅ Dati sincronizzati e criptati su Gun');
        } catch (error) {
            console.error('❌ Errore sincronizzazione dati:', error);
        }
    },
    
    // Setup listener per dati in arrivo da altri dispositivi
    setupDataListener() {
        if (!this.user) return;
        
        this.user.get('eazytrader_data').on(async (encryptedData, key) => {
            if (!encryptedData || !encryptedData.data) return;
            
            try {
                // Decripta i dati
                const decrypted = await SEA.decrypt(encryptedData.data, this.pair);
                
                if (!decrypted) {
                    console.warn('⚠️ Impossibile decifrare i dati');
                    return;
                }
                
                const data = JSON.parse(decrypted);
                
                // Verifica se i dati sono più recenti di quelli locali
                const localTimestamp = parseInt(localStorage.getItem('eazytrader_last_sync') || '0');
                if (encryptedData.timestamp > localTimestamp) {
                    console.log('📥 Ricevuto aggiornamento remoto da altro dispositivo');
                    
                    // Notifica i listener
                    this.notifyDataListeners(data);
                    
                    // Aggiorna timestamp
                    localStorage.setItem('eazytrader_last_sync', encryptedData.timestamp.toString());
                }
            } catch (error) {
                console.error('❌ Errore elaborazione dati remoti:', error);
            }
        });
    },
    
    // Verifica stato connessione
    checkConnectionStatus() {
        // Gun non fornisce un modo diretto per verificare la connessione
        // Utilizziamo un timeout per aggiornare lo stato
        const timeout = setTimeout(() => {
            this.isConnected = false;
            this.notifyConnectionListeners();
        }, 3000);
        
        // Test di connessione
        this.gun.get('~').once(() => {
            clearTimeout(timeout);
            this.isConnected = true;
            this.notifyConnectionListeners();
        });
    },
    
    // Listener per cambiamenti di stato connessione
    onConnectionChange(callback) {
        this.connectionListeners.push(callback);
    },
    
    notifyConnectionListeners() {
        this.connectionListeners.forEach(cb => cb(this.isConnected, this.isAuthenticated));
    },
    
    // Listener per aggiornamenti dati
    onDataUpdate(callback) {
        this.dataListeners.push(callback);
    },
    
    notifyDataListeners(data) {
        this.dataListeners.forEach(cb => cb(data));
    },
    
    // Disconnetti e rimuovi credenziali
    logout() {
        if (this.user) {
            this.user.leave();
        }
        this.pair = null;
        this.isAuthenticated = false;
        localStorage.removeItem('eazytrader_gun_pair');
        console.log('🔓 Disconnesso da Gun');
        this.notifyConnectionListeners();
    },
    
    // Ottieni informazioni sullo stato
    getStatus() {
        return {
            connected: this.isConnected,
            authenticated: this.isAuthenticated,
            publicKey: this.pair ? this.pair.pub.substring(0, 12) + '...' : null,
            peers: this.peers.length
        };
    }
};

// ============================================
// QR Code Manager per Device Pairing
// ============================================
const QRManager = {
    currentQR: null,
    scanner: null,
    
    // Genera e mostra QR Code (Device Master)
    async showPairingQR(containerId) {
        try {
            // Genera il payload QR da GunSync
            const qrData = await GunSync.generatePairingQR();
            
            // Ottieni il container
            const container = document.getElementById(containerId);
            if (!container) {
                console.error('Container QR non trovato:', containerId);
                return;
            }
            
            // Pulisci container precedente
            container.innerHTML = '';
            
            // Crea il QR Code
            this.currentQR = new QRCode(container, {
                text: qrData,
                width: 256,
                height: 256,
                colorDark: '#000000',
                colorLight: '#ffffff',
                correctLevel: QRCode.CorrectLevel.H
            });
            
            console.log('✅ QR Code generato con successo');
            
            return qrData;
        } catch (error) {
            console.error('❌ Errore generazione QR Code:', error);
            throw error;
        }
    },
    
    // Avvia scanner QR Code (Device Slave)
    async startScanner(videoContainerId, onSuccess, onError) {
        try {
            const container = document.getElementById(videoContainerId);
            if (!container) {
                throw new Error('Container video non trovato');
            }
            
            // Inizializza lo scanner
            this.scanner = new Html5Qrcode(videoContainerId);
            
            // Configurazione scanner
            const config = {
                fps: 10,
                qrbox: { width: 250, height: 250 },
                aspectRatio: 1.0
            };
            
            // Avvia la fotocamera
            await this.scanner.start(
                { facingMode: "environment" }, // Fotocamera posteriore
                config,
                async (decodedText, decodedResult) => {
                    try {
                        // Ferma lo scanner
                        await this.stopScanner();
                        
                        // Importa le credenziali
                        await GunSync.importFromQR(decodedText);
                        
                        if (onSuccess) onSuccess(decodedText);
                    } catch (error) {
                        console.error('❌ Errore importazione QR:', error);
                        if (onError) onError(error);
                    }
                },
                (errorMessage) => {
                    // Errori di scansione (normali durante la ricerca)
                }
            );
            
            console.log('📷 Scanner QR avviato');
        } catch (error) {
            console.error('❌ Errore avvio scanner:', error);
            if (onError) onError(error);
            throw error;
        }
    },
    
    // Ferma lo scanner
    async stopScanner() {
        if (this.scanner) {
            try {
                await this.scanner.stop();
                this.scanner.clear();
                this.scanner = null;
                console.log('📷 Scanner QR fermato');
            } catch (error) {
                console.error('⚠️ Errore durante stop scanner:', error);
            }
        }
    },
    
    // Cleanup
    destroy() {
        if (this.currentQR) {
            this.currentQR.clear();
            this.currentQR = null;
        }
        this.stopScanner();
    }
};

window.addEventListener('popstate', (event) => {
    if (event.state && event.state.page) {
        router.navigate(event.state.page, true);
    } else {
        router.navigate('dashboard', true);
    }
});

window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
    }
    
    if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
        e.preventDefault();
        if (router.currentPage === 'journal' || router.currentPage === 'dashboard') {
            ui.openNewTradeModal();
        }
    }
    
    if ((e.ctrlKey || e.metaKey) && e.key === 'b') {
        e.preventDefault();
        router.navigate('dashboard');
    }
    
    if ((e.ctrlKey || e.metaKey) && e.key === 'j') {
        e.preventDefault();
        router.navigate('journal');
    }
    
    if (e.key === 'Escape') {
        const overlay = document.getElementById('modal-overlay');
        if (overlay && !overlay.classList.contains('hidden')) {
            ui.closeModals();
        }
    }
});

const DataStore = {
    data: { 
        trades: [], 
        accounts: [], 
        reviews: [], 
        todos: [], 
        weeklyGoals: [], 
        settings: { 
            assets: ['EURUSD', 'GBPUSD', 'XAUUSD', 'BTCUSD', 'NAS100', 'US30'], 
            strategies: ['SMC', 'Breakout', 'Pullback'], 
            sessions: ['London', 'New York', 'Asian'], 
            lastAutoWeeklyGen: null,
            brokerConnections: {
                tradeLocker: { enabled: false, email: '', password: '', accountId: '', environment: 'demo', server: 'demo.tradelocker.com', lastSync: null },
                mt5: { enabled: false, apiKey: '', accountId: '', server: '', lastSync: null }
            },
            autoSync: false,
            syncInterval: 300000
        } 
    },

    init() {
        try {
            const saved = localStorage.getItem('eazytrader_v11');
            if (saved) {
                const parsed = JSON.parse(saved);
                this.data = { ...this.data, ...parsed };
            } else {
                this.data.accounts.push({ 
                    id: 1, 
                    name: 'Demo', 
                    size: 10000, 
                    balance: 10000, 
                    type: 'funded' 
                });
                this.save();
            }
        } catch (e) { 
            this.data.accounts.push({ 
                id: 1, 
                name: 'Demo', 
                size: 10000, 
                balance: 10000, 
                type: 'funded' 
            });
            this.save();
        }
        
        if (!Array.isArray(this.data.trades)) this.data.trades = [];
        if (!Array.isArray(this.data.accounts)) this.data.accounts = [];
        if (!Array.isArray(this.data.reviews)) this.data.reviews = [];
        if (!Array.isArray(this.data.todos)) this.data.todos = [];
        if (!Array.isArray(this.data.weeklyGoals)) this.data.weeklyGoals = [];
        if (!this.data.settings) this.data.settings = { assets: [], strategies: [], sessions: [] };

        if (this.data.settings.assets.length === 0) this.data.settings.assets = ['EURUSD', 'GBPUSD', 'XAUUSD', 'BTCUSD', 'NAS100', 'US30'];
        if (this.data.settings.strategies.length === 0) this.data.settings.strategies = ['SMC', 'Breakout', 'Pullback'];
        if (this.data.settings.sessions.length === 0) this.data.settings.sessions = ['London', 'New York', 'Asian'];
        if (!this.data.settings.brokerConnections) {
            this.data.settings.brokerConnections = {
                tradeLocker: { enabled: false, email: '', password: '', accountId: '', environment: 'demo', server: 'demo.tradelocker.com', lastSync: null },
                mt5: { enabled: false, apiKey: '', accountId: '', server: '', lastSync: null }
            };
        }
        if (this.data.settings.autoSync === undefined) this.data.settings.autoSync = false;
        if (!this.data.settings.syncInterval) this.data.settings.syncInterval = 300000;

        this.checkWeeklyGen();
        this.setupGunSync();
    },
    
    // Setup sincronizzazione Gun
    setupGunSync() {
        // Inizializza Gun
        GunSync.init();
        
        // Listener per aggiornamenti remoti
        GunSync.onDataUpdate((remoteData) => {
            console.log('📥 Aggiornamento remoto ricevuto, merging con dati locali...');
            
            // Merge intelligente dei dati
            this.mergeRemoteData(remoteData);
            
            // Aggiorna UI se necessario
            if (router.currentPage && ui[router.currentPage]) {
                ui[router.currentPage]();
            }
            
            // Mostra notifica
            this.showSyncNotification('Dati sincronizzati da altro dispositivo');
        });
    },
    
    // Merge dei dati remoti con quelli locali
    mergeRemoteData(remoteData) {
        try {
            // Merge arrays usando ID come chiave univoca
            const mergeArrays = (local, remote, key = 'id') => {
                const merged = [...local];
                
                remote.forEach(remoteItem => {
                    const index = merged.findIndex(localItem => localItem[key] === remoteItem[key]);
                    if (index >= 0) {
                        // Aggiorna se l'elemento remoto è più recente
                        // Confronta timestamp se disponibile
                        const localTimestamp = merged[index].updatedAt || merged[index].date || 0;
                        const remoteTimestamp = remoteItem.updatedAt || remoteItem.date || 0;
                        
                        if (remoteTimestamp >= localTimestamp) {
                            merged[index] = remoteItem;
                        }
                    } else {
                        // Aggiungi nuovo elemento
                        merged.push(remoteItem);
                    }
                });
                
                return merged;
            };
            
            // Merge dei vari array
            if (remoteData.trades) {
                this.data.trades = mergeArrays(this.data.trades, remoteData.trades);
            }
            
            if (remoteData.accounts) {
                this.data.accounts = mergeArrays(this.data.accounts, remoteData.accounts);
            }
            
            if (remoteData.reviews) {
                this.data.reviews = mergeArrays(this.data.reviews, remoteData.reviews);
            }
            
            if (remoteData.todos) {
                this.data.todos = mergeArrays(this.data.todos, remoteData.todos);
            }
            
            if (remoteData.weeklyGoals) {
                this.data.weeklyGoals = mergeArrays(this.data.weeklyGoals, remoteData.weeklyGoals);
            }
            
            // Merge settings (il remoto sovrascrive il locale)
            if (remoteData.settings) {
                this.data.settings = { ...this.data.settings, ...remoteData.settings };
            }
            
            // Salva localmente senza ri-sincronizzare
            this.saveLocal();
            
            console.log('✅ Merge dati completato');
        } catch (error) {
            console.error('❌ Errore durante merge dati:', error);
        }
    },
    
    // Salva solo localmente (senza sync Gun)
    saveLocal() {
        localStorage.setItem('eazytrader_v11', JSON.stringify(this.data));
    },

    save() { 
        // Salva localmente
        localStorage.setItem('eazytrader_v11', JSON.stringify(this.data));
        
        // Sincronizza con Gun se autenticato
        if (GunSync.isAuthenticated) {
            GunSync.syncData(this.data);
        }
    },
    
    // Mostra notifica di sincronizzazione
    showSyncNotification(message) {
        const indicator = document.getElementById('autosave-indicator');
        if (indicator) {
            const originalHTML = indicator.innerHTML;
            indicator.innerHTML = `<i class="ph-fill ph-cloud-arrow-down"></i><span>${message}</span>`;
            indicator.style.opacity = '1';
            
            setTimeout(() => {
                indicator.style.opacity = '0';
                setTimeout(() => {
                    indicator.innerHTML = originalHTML;
                }, 300);
            }, 2500);
        }
    },

    checkWeeklyGen() {
        const now = new Date();
        const day = now.getDay(); 

        if (day >= 1 && day <= 4) return;

        const targetDate = new Date(now);
        let daysToAdd = 0;
        if (day === 5) daysToAdd = 2; 
        else if (day === 6) daysToAdd = 1; 
        else if (day === 0) daysToAdd = 0; 

        targetDate.setDate(now.getDate() + daysToAdd);
        targetDate.setHours(12, 0, 0, 0);

        const dateKey = targetDate.toISOString().split('T')[0];

        if (this.data.settings.lastAutoWeeklyGen === dateKey) return;

        const exists = this.data.reviews.find(r => r.type === 'weekly' && r.date.startsWith(dateKey));

        if (!exists) {
            this.addReview({
                id: Date.now(),
                date: targetDate.toISOString(),
                type: 'weekly',
                status: 'todo',
                rating: 0,
                mood: 'neutral',
                icon: '📅',
                generalNote: 'Revisione Settimanale',
                routine: null
            });
        }

        this.data.settings.lastAutoWeeklyGen = dateKey;
        this.save();
    },

    addTrade(t) {
        if (t.id && this.data.trades.some(x => x.id == t.id)) {
            const idx = this.data.trades.findIndex(x => x.id == t.id);
            const old = this.data.trades[idx];
            
            if (old.status === 'executed' && old.type !== 'payout') { 
                const acc = this.data.accounts.find(a => a.id == old.accountId); 
                if (acc) acc.balance -= parseFloat(old.pnl); 
            }
            
            if (t.status === 'executed' && t.type !== 'payout') { 
                const a = this.data.accounts.find(x => x.id == t.accountId); 
                if (a) a.balance += parseFloat(t.pnl); 
            }
            
            this.data.trades[idx] = t;
        } else {
            t.id = t.id || Date.now();
            t.date = t.date || new Date().toISOString();
            t.status = t.status || 'executed';
            t.type = t.type || 'trade';
            this.data.trades.unshift(t);
            
            if (t.status === 'executed' && t.type !== 'payout') { 
                const a = this.data.accounts.find(x => x.id == t.accountId); 
                if (a) a.balance += parseFloat(t.pnl); 
            }
        }
        this.save();
    },
    deleteTrade(id) {
        const t = this.data.trades.find(x => x.id == id);
        if (t && t.status === 'executed' && t.type !== 'payout') { const acc = this.data.accounts.find(a => a.id == t.accountId); if (acc) acc.balance -= parseFloat(t.pnl); }
        
        if (t && t.type === 'payout') {
            const acc = this.data.accounts.find(a => a.id == t.accountId);
            if (acc) {
                // Riemetti i soldi sul conto
                acc.balance -= parseFloat(t.pnl); 
            }
        }

        this.data.trades = this.data.trades.filter(x => x.id != id); this.save();
    },
    addAccount(a) { a.id = Date.now(); this.data.accounts.push(a); this.save(); },
    deleteAccount(id) { this.data.accounts = this.data.accounts.filter(a => a.id != id); this.save(); },

    payout(accountId, amount) {
        const acc = this.data.accounts.find(a => a.id === accountId);
        if (!acc) return;

        const val = parseFloat(amount);
        if (isNaN(val) || val <= 0) return;

        acc.balance -= val;

        if (!acc.payouts) acc.payouts = [];
        acc.payouts.push({
            date: new Date().toISOString(),
            amount: val
        });

        const payoutTrade = {
            id: Date.now(),
            type: 'payout', 
            asset: 'PAYOUT',
            date: new Date().toISOString(),
            direction: 'SHORT', 
            pnl: -val, 
            status: 'executed', 
            rr: '0R',
            accountId: accountId
        };
        this.data.trades.unshift(payoutTrade);

        this.save();
    },


    addReview(r) {
        if (r.id && this.data.reviews.some(x => x.id == r.id)) { const i = this.data.reviews.findIndex(x => x.id == r.id); this.data.reviews[i] = { ...this.data.reviews[i], ...r }; }
        else { r.id = r.id || Date.now(); r.date = r.date || new Date().toISOString(); r.status = r.status || 'completed'; this.data.reviews.unshift(r); }
        this.save();
    },
    deleteReview(id) { this.data.reviews = this.data.reviews.filter(x => x.id != id); this.save(); },
    addTodo(t) { t.id = Date.now(); t.completed = false; this.data.todos.push(t); this.save(); },
    toggleTodo(id) { const t = this.data.todos.find(x => x.id == id); if (t) t.completed = !t.completed; this.save(); },
    deleteTodo(id) { this.data.todos = this.data.todos.filter(x => x.id != id); this.save(); },
    addWeeklyGoal(t) { this.data.weeklyGoals.push({ ...t, id: Date.now(), completed: false }); this.save(); if (router.currentPage === 'review') router.review(); else if (router.currentPage === 'todo') router.todo(); },
    toggleWeeklyGoal(id) { const g = this.data.weeklyGoals.find(x => x.id == id); if (g) g.completed = !g.completed; this.save(); },
    deleteWeeklyGoal(id) { this.data.weeklyGoals = this.data.weeklyGoals.filter(x => x.id != id); this.save(); },
    updateSetting(type, action, value) {
        if (action === 'add' && value && !this.data.settings[type].includes(value)) { this.data.settings[type].push(value); } else if (action === 'remove') { this.data.settings[type] = this.data.settings[type].filter(item => item !== value); }
        this.save();
    },
    // === BROKER INTEGRATION ===
    saveBrokerConnection(broker, config) {
        this.data.settings.brokerConnections[broker] = { ...this.data.settings.brokerConnections[broker], ...config };
        this.save();
    },

    async syncTradesFromBrokers() {
        const results = { success: [], errors: [] };
        
        if (this.data.settings.brokerConnections.tradeLocker.enabled) {
            try {
                const trades = await this.fetchTradeLockerTrades();
                const imported = this.importBrokerTrades(trades, 'TradeLocker');
                results.success.push({ broker: 'TradeLocker', count: imported });
                this.data.settings.brokerConnections.tradeLocker.lastSync = new Date().toISOString();
            } catch (e) {
                results.errors.push({ broker: 'TradeLocker', error: e.message });
            }
        }
        
        if (this.data.settings.brokerConnections.mt5.enabled) {
            try {
                const trades = await this.fetchMT5Trades();
                const imported = this.importBrokerTrades(trades, 'MT5');
                results.success.push({ broker: 'MetaTrader 5', count: imported });
                this.data.settings.brokerConnections.mt5.lastSync = new Date().toISOString();
            } catch (e) {
                results.errors.push({ broker: 'MT5', error: e.message });
            }
        }
        
        this.save();
        return results;
    },

    async fetchTradeLockerTrades() {
        const config = this.data.settings.brokerConnections.tradeLocker;
        const baseUrl = config.environment === 'live' 
            ? 'https://api.tradelocker.com' 
            : 'https://demo.tradelocker.com';
        
        // Autenticazione
        const authResponse = await fetch(`${baseUrl}/backend-api/auth/jwt/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: config.email,
                password: config.password,
                server: config.server || 'demo.tradelocker.com'
            })
        });
        
        if (!authResponse.ok) throw new Error('TradeLocker: Autenticazione fallita');
        const authData = await authResponse.json();
        const token = authData.accessToken;
        
        // Recupera trade history
        const tradesResponse = await fetch(`${baseUrl}/backend-api/trade/history?accountId=${config.accountId}`, {
            headers: { 
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            }
        });
        
        if (!tradesResponse.ok) throw new Error('TradeLocker: Impossibile recuperare i trade');
        const tradesData = await tradesResponse.json();
        
        return (tradesData.d || []).map(t => ({
            externalId: `TL_${t.id}`,
            asset: t.tradableInstrumentId,
            direction: t.side === 'buy' ? 'LONG' : 'SHORT',
            entry: t.openPrice,
            exit: t.closePrice,
            lot: t.qty,
            pnl: t.profit,
            date: t.openTime,
            closeDate: t.closeTime,
            broker: 'TradeLocker'
        }));
    },

    async fetchMT5Trades() {
        const config = this.data.settings.brokerConnections.mt5;
        
        // Usando MetaApi (https://metaapi.cloud/)
        const baseUrl = 'https://mt-client-api-v1.agiliumtrade.agiliumtrade.ai';
        
        const accountResponse = await fetch(`${baseUrl}/users/current/accounts/${config.accountId}/history-storage/deals`, {
            headers: {
                'auth-token': config.apiKey,
                'Content-Type': 'application/json'
            }
        });
        
        if (!accountResponse.ok) throw new Error('MT5: Impossibile recuperare i trade');
        const deals = await accountResponse.json();
        
        // Raggruppa deal in/out per formare trade completi
        const tradeMap = {};
        deals.forEach(deal => {
            if (deal.type === 'DEAL_TYPE_BUY' || deal.type === 'DEAL_TYPE_SELL') {
                const posId = deal.positionId;
                if (!tradeMap[posId]) {
                    tradeMap[posId] = { entry: null, exit: null, direction: null, asset: deal.symbol };
                }
                
                if (deal.entry === 'DEAL_ENTRY_IN') {
                    tradeMap[posId].entry = deal.price;
                    tradeMap[posId].direction = deal.type === 'DEAL_TYPE_BUY' ? 'LONG' : 'SHORT';
                    tradeMap[posId].lot = deal.volume;
                    tradeMap[posId].date = deal.time;
                } else if (deal.entry === 'DEAL_ENTRY_OUT') {
                    tradeMap[posId].exit = deal.price;
                    tradeMap[posId].pnl = deal.profit;
                    tradeMap[posId].closeDate = deal.time;
                }
            }
        });
        
        return Object.keys(tradeMap)
            .filter(id => tradeMap[id].entry && tradeMap[id].exit)
            .map(id => ({
                externalId: `MT5_${id}`,
                ...tradeMap[id],
                broker: 'MT5'
            }));
    },

    importBrokerTrades(brokerTrades, brokerName) {
        let importCount = 0;
        
        brokerTrades.forEach(bt => {
            // Verifica se il trade esiste già (evita duplicati)
            const exists = this.data.trades.some(t => t.externalId === bt.externalId);
            if (exists) return;
            
            // Trova account corrispondente o usa il primo disponibile
            let accountId = this.data.accounts.length > 0 ? this.data.accounts[0].id : null;
            
            // Crea trade come bozza
            const newTrade = {
                id: Date.now() + importCount,
                externalId: bt.externalId,
                type: 'trade',
                asset: bt.asset,
                direction: bt.direction,
                entry: bt.entry,
                exit: bt.exit || null,
                lot: bt.lot || 0,
                pnl: bt.exit ? bt.pnl : 0,
                date: bt.date,
                closeDate: bt.closeDate || null,
                status: 'draft', // BOZZA
                accountId: accountId,
                strategy: '',
                session: '',
                rr: '',
                note: `Importato da ${brokerName}`,
                images: [],
                broker: bt.broker
            };
            
            this.data.trades.unshift(newTrade);
            importCount++;
        });
        
        if (importCount > 0) this.save();
        return importCount;
    },

    // === QR CODE DATA TRANSFER ===
    compressData() {
        try {
            const jsonStr = JSON.stringify(this.data);
            const compressed = LZString.compressToBase64(jsonStr);
            return compressed;
        } catch (e) {
            throw new Error('Impossibile comprimere i dati');
        }
    },

    decompressAndImport(compressedData) {
        try {
            const decompressed = LZString.decompressFromBase64(compressedData);
            if (!decompressed) throw new Error('Dati corrotti');
            
            const parsedData = JSON.parse(decompressed);
            
            // Valida la struttura
            if (!parsedData.trades || !parsedData.accounts || !parsedData.settings) {
                throw new Error('Struttura dati non valida');
            }
            
            // Sovrascrivi i dati locali
            this.data = parsedData;
            this.save();
            
            return true;
        } catch (e) {
            throw new Error('Impossibile importare i dati: ' + e.message);
        }
    },

    getDataSize() {
        const jsonStr = JSON.stringify(this.data);
        const sizeKB = (new Blob([jsonStr]).size / 1024).toFixed(2);
        return sizeKB;
    },

    async fetchRealNews() {
        const RSS_TO_JSON_API = 'https://api.rss2json.com/v1/api.json?rss_url=';
        const sources = [
            { url: 'https://www.investing.com/rss/stock_market.rss', category: 'Stocks', name: 'Investing.com', domain: 'investing.com' },
            { url: 'https://finance.yahoo.com/news/rssindex', category: 'Stocks', name: 'Yahoo Finance', domain: 'finance.yahoo.com' },
            { url: 'https://www.fxstreet.com/rss/news', category: 'Forex', name: 'FXStreet', domain: 'fxstreet.com' },
            { url: 'https://www.forexfactory.com/feed/news', category: 'Forex', name: 'ForexFactory', domain: 'forexfactory.com' },
            { url: 'https://www.investing.com/rss/forex_news.rss', category: 'Forex', name: 'Investing.com', domain: 'investing.com' },
            { url: 'https://cointelegraph.com/rss', category: 'Crypto', name: 'Cointelegraph', domain: 'cointelegraph.com' },
            { url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', category: 'Crypto', name: 'CoinDesk', domain: 'coindesk.com' }
        ];

        const getImpact = (text) => {
            const t = text.toLowerCase();
            if (t.match(/fed|ecb|fomc|rate|hike|cut|pause|inflation|cpi|ppi|nfp|gdp|unemployment|jobless|war|crisis|crash|record|powell|lagarde|bitcoin|etf|approval|sec|binance|blackrock/)) return 'High';
            if (t.match(/earnings|revenue|profit|loss|forecast|outlook|trend|bull|bear|support|resistance|breakout|pullback|rally|dip|quarterly|analyst/)) return 'Medium';
            return 'Low';
        };

        const categoryImages = {
            'Forex': 'https://images.unsplash.com/photo-1611974765270-ca1258634369?q=80&w=2664&auto=format&fit=crop',
            'Crypto': 'https://images.unsplash.com/photo-1518546305927-5a555bb7020d?q=80&w=2669&auto=format&fit=crop',
            'Stocks': 'https://images.unsplash.com/photo-1611974765270-ca1258634369?q=80&w=2664&auto=format&fit=crop'
        };

        try {
            const promises = sources.map(src => fetch('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(src.url))
                .then(res => res.json())
                .then(data => {
                    if (data.status === 'ok' && Array.isArray(data.items)) {
                        return data.items.map(item => ({
                            title: item.title,
                            link: item.link,
                            pubDate: item.pubDate,
                            summary: (item.description || '').replace(/<[^>]+>/g, '').substring(0, 100) + '...',
                            category: src.category,
                            sourceName: src.name,
                            sourceDomain: src.domain,
                            image: (item.enclosure && item.enclosure.link) ? item.enclosure.link : (item.thumbnail ? item.thumbnail : categoryImages[src.category]),
                            impact: getImpact((item.title || "") + " " + (item.description || ""))
                        }));
                    }
                    return [];
                })
                .catch(err => { return []; })
            );

            const results = await Promise.all(promises);
            const allNews = results.flat().sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
            const uniqueNews = Array.from(new Map(allNews.map(item => [item.title, item])).values());

            return uniqueNews.slice(0, 50);
        } catch (e) { return []; }
    }
};

// UI CONTROLLER
const ui = {
    container: null,
    tempImages: [],
    filters: { account: 'all', status: 'all' },
    dashboardFilter: 'all',
    newsFilter: 'all',
    currentCalendarMonth: new Date(),
    reviewState: { showAllWeekly: false, showAllDaily: false },
    todoTempState: { type: 'trading', importance: 'normal' },

    init() {
        this.container = document.getElementById('main-content');
        DataStore.init();
        
        const theme = localStorage.getItem('eazytrader_theme') || 'dark';
        document.documentElement.setAttribute('data-theme', theme);
        
        this.setupScrollProgress();
        this.renderInitialModals(); 
        this.populateSelects();

        const oldAlert = document.getElementById('draft-alert');
        if (oldAlert) oldAlert.style.display = 'none';

        DataStore.fetchRealNews();
        
        // Inizializza auto-sync se abilitato
        if (DataStore.data.settings.autoSync) {
            ui.startAutoSync();
        }

        // Usa sessionStorage invece di localStorage per mostrare la welcome screen ad ogni nuova sessione
        const hasSeenWelcome = sessionStorage.getItem('eazytrader_welcome_seen');
        if (hasSeenWelcome === 'true') {
            const welcomeScreen = document.getElementById('welcome-screen');
            if (welcomeScreen) welcomeScreen.style.display = 'none';
            
            document.body.classList.remove('overflow-hidden');
            const nav = document.querySelector('nav');
            if (nav) nav.classList.remove('hidden');
            
            const lastPage = localStorage.getItem('eazytrader_last_page') || 'dashboard';
            router.navigate(lastPage, true);
        }
    },

    startApp() {
        if (DataStore.data.accounts.length === 0) {
            DataStore.addAccount({ 
                name: 'Conto Principale', 
                size: 10000, 
                balance: 10000, 
                type: 'funded' 
            });
        }

        // Usa sessionStorage per mostrare la welcome screen ad ogni nuova sessione
        sessionStorage.setItem('eazytrader_welcome_seen', 'true');

        const welcomeScreen = document.getElementById('welcome-screen');
        if (welcomeScreen) welcomeScreen.style.display = 'none';
        
        document.body.classList.remove('overflow-hidden');
        const nav = document.querySelector('nav');
        if (nav) nav.classList.remove('hidden');

        // Controlla se è la prima volta che l'utente usa l'app (usa localStorage)
        const hasSeenTutorial = localStorage.getItem('eazytrader_tutorial_completed');
        if (!hasSeenTutorial) {
            // Mostra il tutorial dopo un breve delay
            setTimeout(() => {
                ui.startTutorial();
            }, 500);
        } else {
            // Vai alla dashboard normalmente
            router.navigate('dashboard');
        }
    },

    // === TUTORIAL INTERATTIVO ===
    tutorialSteps: [
        {
            target: '#nav-dashboard',
            title: '📊 Dashboard',
            description: 'Qui trovi un riepilogo delle tue performance di trading: statistiche, grafici e metriche principali.',
            position: 'top'
        },
        {
            target: '#nav-journal',
            title: '📓 Journal',
            description: 'Registra i tuoi trade con tutti i dettagli: entry, exit, strategia, note e screenshot.',
            position: 'top'
        },
        {
            target: '#nav-review',
            title: '🔍 Review',
            description: 'Analizza i tuoi trade: rivedi le operazioni, identifica pattern e migliora le tue strategie.',
            position: 'top'
        },
        {
            target: '#nav-todo',
            title: '✓ To-Do',
            description: 'Organizza le tue attività di trading: routine giornaliere, analisi da fare e promemoria.',
            position: 'top'
        },
        {
            target: '#nav-news',
            title: '📰 News',
            description: 'Resta aggiornato sulle ultime notizie dei mercati finanziari in tempo reale.',
            position: 'top'
        },
        {
            target: '#nav-system',
            title: '⚙️ Sistema',
            description: 'Gestisci i tuoi conti, impostazioni, sincronizzazione dati e preferenze dell\'app.',
            position: 'top'
        }
    ],
    currentTutorialStep: 0,

    startTutorial() {
        this.currentTutorialStep = 0;
        router.navigate('dashboard');
        setTimeout(() => {
            this.createTutorialOverlay();
            this.showTutorialStep(0);
        }, 300);
    },

    createTutorialOverlay() {
        const overlay = document.createElement('div');
        overlay.id = 'tutorial-overlay';
        overlay.innerHTML = `
            <div id="tutorial-backdrop" class="fixed inset-0 bg-black/40 backdrop-blur-sm z-[999] transition-all duration-500"></div>
            <div id="tutorial-spotlight" class="fixed rounded-3xl transition-all duration-500 z-[1000] pointer-events-none border-4 border-blue-500/60 shadow-[0_0_0_9999px_rgba(0,0,0,0.4)]" style=""></div>
            <div id="tutorial-tooltip" class="fixed z-[1001] transition-all duration-500 animate-[fade-in_0.3s_ease-out]">
                <div class="bg-[var(--bg-card)] backdrop-blur-xl rounded-2xl p-6 max-w-md shadow-2xl border border-[var(--glass-border)]">
                    <div class="flex items-start justify-between mb-4">
                        <h3 id="tutorial-title" class="text-2xl font-bold text-[var(--text-main)] flex items-center gap-2"></h3>
                        <button onclick="ui.skipTutorial()" class="w-9 h-9 rounded-xl hover:bg-[var(--input-bg)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] transition-all">
                            <i class="ph-bold ph-x text-xl"></i>
                        </button>
                    </div>
                    <p id="tutorial-description" class="text-[var(--text-muted)] mb-6 leading-relaxed text-base"></p>
                    <div class="flex items-center justify-between">
                        <div class="flex gap-2">
                            ${this.tutorialSteps.map((_, i) => 
                                `<div class="tutorial-dot w-2 h-2 rounded-full bg-[var(--input-bg)] transition-all duration-300" data-step="${i}"></div>`
                            ).join('')}
                        </div>
                        <div class="flex gap-2">
                            <button onclick="ui.previousTutorialStep()" id="tutorial-prev" style="display: none;" class="px-5 py-2.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--input-bg)] transition-all text-sm font-semibold">
                                <i class="ph-bold ph-arrow-left mr-1"></i> Indietro
                            </button>
                            <button onclick="ui.nextTutorialStep()" id="tutorial-next" class="px-6 py-2.5 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 text-white font-bold text-sm hover:shadow-lg hover:shadow-blue-500/30 transition-all hover:scale-105">
                                <span id="tutorial-next-text">Avanti</span> <i class="ph-bold ph-arrow-right ml-1"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
    },

    showTutorialStep(stepIndex) {
        const step = this.tutorialSteps[stepIndex];
        const target = document.querySelector(step.target);
        
        if (!target) {
            this.nextTutorialStep();
            return;
        }

        // Aggiorna contenuto tooltip
        document.getElementById('tutorial-title').textContent = step.title;
        document.getElementById('tutorial-description').textContent = step.description;

        // Aggiorna dots indicatori con animazione
        document.querySelectorAll('.tutorial-dot').forEach((dot, i) => {
            if (i === stepIndex) {
                dot.style.backgroundColor = '#3b82f6';
                dot.style.width = '32px';
                dot.style.height = '8px';
                dot.style.borderRadius = '4px';
            } else if (i < stepIndex) {
                dot.style.backgroundColor = '#10b981';
                dot.style.width = '8px';
                dot.style.height = '8px';
                dot.style.borderRadius = '50%';
            } else {
                dot.style.backgroundColor = 'var(--input-bg)';
                dot.style.width = '8px';
                dot.style.height = '8px';
                dot.style.borderRadius = '50%';
            }
        });

        // Mostra/nascondi pulsante indietro
        const prevBtn = document.getElementById('tutorial-prev');
        prevBtn.style.display = stepIndex === 0 ? 'none' : 'flex';

        // Cambia testo pulsante next sull'ultimo step
        const nextBtnText = document.getElementById('tutorial-next-text');
        const nextBtn = document.getElementById('tutorial-next');
        if (stepIndex === this.tutorialSteps.length - 1) {
            nextBtnText.textContent = 'Inizia!';
            nextBtn.innerHTML = '<i class="ph-bold ph-check-circle mr-1"></i> <span>Inizia!</span>';
        } else {
            nextBtn.innerHTML = '<span>Avanti</span> <i class="ph-bold ph-arrow-right ml-1"></i>';
        }

        // Posiziona spotlight e tooltip con animazione fluida
        const rect = target.getBoundingClientRect();
        const spotlight = document.getElementById('tutorial-spotlight');
        const tooltip = document.getElementById('tutorial-tooltip');
        
        // Spotlight sull'elemento con padding maggiore e glow
        const padding = 12;
        spotlight.style.top = `${rect.top - padding}px`;
        spotlight.style.left = `${rect.left - padding}px`;
        spotlight.style.width = `${rect.width + (padding * 2)}px`;
        spotlight.style.height = `${rect.height + (padding * 2)}px`;

        // Posiziona tooltip con calcolo intelligente
        setTimeout(() => {
            const tooltipRect = tooltip.getBoundingClientRect();
            const viewportHeight = window.innerHeight;
            const spaceAbove = rect.top;
            const spaceBelow = viewportHeight - rect.bottom;
            
            // Decidi posizione in base allo spazio disponibile
            if (spaceAbove > tooltipRect.height + 30) {
                // Sopra
                tooltip.style.top = `${rect.top - tooltipRect.height - 20}px`;
                tooltip.style.left = `${Math.max(20, Math.min(window.innerWidth - tooltipRect.width - 20, rect.left + (rect.width / 2) - (tooltipRect.width / 2)))}px`;
            } else if (spaceBelow > tooltipRect.height + 30) {
                // Sotto
                tooltip.style.top = `${rect.bottom + 20}px`;
                tooltip.style.left = `${Math.max(20, Math.min(window.innerWidth - tooltipRect.width - 20, rect.left + (rect.width / 2) - (tooltipRect.width / 2)))}px`;
            } else {
                // A lato se non c'è spazio sopra/sotto
                tooltip.style.top = `${Math.max(20, rect.top + (rect.height / 2) - (tooltipRect.height / 2))}px`;
                tooltip.style.left = `${rect.right + 20}px`;
            }
        }, 50);

        // Scrolla l'elemento in vista in modo fluido
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },

    nextTutorialStep() {
        if (this.currentTutorialStep < this.tutorialSteps.length - 1) {
            this.currentTutorialStep++;
            this.showTutorialStep(this.currentTutorialStep);
        } else {
            this.completeTutorial();
        }
    },

    previousTutorialStep() {
        if (this.currentTutorialStep > 0) {
            this.currentTutorialStep--;
            this.showTutorialStep(this.currentTutorialStep);
        }
    },

    skipTutorial() {
        if (confirm('Sei sicuro di voler saltare il tutorial? Potrai sempre riavviarlo dalle impostazioni.')) {
            this.completeTutorial();
        }
    },

    completeTutorial() {
        // Animazione di uscita fluida
        const overlay = document.getElementById('tutorial-overlay');
        if (overlay) {
            const backdrop = document.getElementById('tutorial-backdrop');
            const spotlight = document.getElementById('tutorial-spotlight');
            const tooltip = document.getElementById('tutorial-tooltip');
            
            if (backdrop) backdrop.style.opacity = '0';
            if (spotlight) spotlight.style.opacity = '0';
            if (tooltip) {
                tooltip.style.transform = 'scale(0.95)';
                tooltip.style.opacity = '0';
            }
            
            setTimeout(() => overlay.remove(), 400);
        }

        // Salva che l'utente ha completato il tutorial
        localStorage.setItem('eazytrader_tutorial_completed', 'true');

        // Vai alla dashboard
        router.navigate('dashboard');
    },

    // Funzione per riavviare il tutorial (può essere chiamata dalle impostazioni)
    restartTutorial() {
        localStorage.removeItem('eazytrader_tutorial_completed');
        this.startTutorial();
    },

    renderInitialModals() {
        if (!document.getElementById('modal-overlay')) {
            const overlay = document.createElement('div');
            overlay.id = 'modal-overlay';
            overlay.className = 'fixed inset-0 bg-black/60 backdrop-blur-md z-[60] hidden items-center justify-center p-4 transition-opacity duration-300'; 
            
            overlay.innerHTML = `
                <div id="modal-trade" class="modal-clean hidden scale-95 transition-all duration-300 flex flex-col max-h-[90vh]"></div>
                <div id="modal-detail" class="modal-clean hidden scale-95 transition-all duration-300 flex flex-col max-h-[90vh]"></div>
                <div id="modal-day" class="modal-clean hidden scale-95 transition-all duration-300 flex flex-col max-h-[90vh]"></div>
                <div id="modal-review" class="modal-clean hidden scale-95 transition-all duration-300 flex flex-col max-h-[90vh]"></div>
                <div id="modal-todo" class="modal-clean hidden scale-95 transition-all duration-300 flex flex-col max-h-[90vh]"></div>
                <div id="modal-account" class="modal-clean hidden scale-95 transition-all duration-300 flex flex-col max-h-[90vh]"></div>
                <div id="modal-payout" class="modal-clean hidden scale-95 transition-all duration-300 flex flex-col max-h-[90vh]"></div>
                <div id="modal-qr" class="modal-clean hidden scale-95 transition-all duration-300 flex flex-col max-h-[90vh]"></div>
                <div id="modal-sync" class="modal-clean hidden scale-95 transition-all duration-300 flex flex-col max-h-[90vh]"></div>
            `;
            document.body.appendChild(overlay);
        }
    },

    // === QR CODE TRANSFER ===
    qrScanner: null,
    currentQRMode: 'export',

    openQRTransferModal() {
        const modal = document.getElementById('modal-qr');
        
        modal.innerHTML = `
            <div class="bg-[var(--bg-card)] rounded-3xl p-8 w-full max-w-2xl max-h-[90vh] overflow-y-auto custom-scrollbar">
                <div class="flex justify-between items-center mb-6">
                    <h3 class="text-2xl font-bold">Trasferimento Dati QR</h3>
                    <button onclick="ui.closeQRModal()" class="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center">
                        <i class="ph-bold ph-x"></i>
                    </button>
                </div>

                <div class="flex gap-3 mb-6">
                    <button onclick="ui.switchQRMode('export')" id="qr-btn-export" 
                        class="flex-1 py-3 rounded-xl font-bold transition-all bg-[var(--accent-blue)] text-white">
                        <i class="ph-bold ph-qr-code"></i> Esporta
                    </button>
                    <button onclick="ui.switchQRMode('import')" id="qr-btn-import" 
                        class="flex-1 py-3 rounded-xl font-bold transition-all bg-[var(--input-bg)] text-[var(--text-muted)]">
                        <i class="ph-bold ph-scan"></i> Importa
                    </button>
                </div>

                <div id="qr-export-section" class="space-y-4">
                    <div class="bg-[var(--input-bg)] rounded-2xl p-6 text-center">
                        <div class="flex items-center justify-center gap-2 mb-4">
                            <i class="ph-bold ph-info text-[var(--accent-blue)]"></i>
                            <p class="text-sm text-[var(--text-muted)]">Dimensione dati: <span class="font-bold text-[var(--text-main)]">${DataStore.getDataSize()} KB</span></p>
                        </div>
                        <div id="qrcode-container" class="flex justify-center items-center min-h-[280px] bg-white rounded-xl p-4"></div>
                        <p class="text-xs text-[var(--text-muted)] mt-4">Scansiona questo QR Code con l'altro dispositivo</p>
                    </div>
                </div>

                <div id="qr-import-section" class="hidden space-y-4">
                    <div class="bg-[var(--input-bg)] rounded-2xl p-6">
                        <div class="flex items-center gap-2 mb-4 text-yellow-500">
                            <i class="ph-bold ph-warning"></i>
                            <p class="text-sm font-bold">Attenzione: Questo sovrascriverà tutti i dati locali</p>
                        </div>
                        <div id="qr-reader" class="rounded-xl overflow-hidden"></div>
                        <div id="qr-scan-status" class="mt-4 text-center text-sm text-[var(--text-muted)]"></div>
                    </div>
                </div>

                <div class="mt-6 p-4 bg-blue-500/10 border border-blue-500/20 rounded-xl">
                    <div class="flex items-start gap-3">
                        <i class="ph-bold ph-shield-check text-blue-500 text-xl"></i>
                        <div>
                            <h4 class="text-sm font-bold text-blue-500 mb-1">Trasferimento Sicuro</h4>
                            <p class="text-xs text-[var(--text-muted)]">I tuoi dati vengono trasferiti direttamente tra dispositivi tramite QR Code, senza passare per server esterni. Nessuna connessione internet richiesta.</p>
                        </div>
                    </div>
                </div>
            </div>
        `;

        ui.openModal('modal-qr');
        ui.currentQRMode = 'export';
        ui.generateQRCode();
    },

    switchQRMode(mode) {
        ui.currentQRMode = mode;
        const exportBtn = document.getElementById('qr-btn-export');
        const importBtn = document.getElementById('qr-btn-import');
        const exportSection = document.getElementById('qr-export-section');
        const importSection = document.getElementById('qr-import-section');

        if (mode === 'export') {
            exportBtn.className = 'flex-1 py-3 rounded-xl font-bold transition-all bg-[var(--accent-blue)] text-white';
            importBtn.className = 'flex-1 py-3 rounded-xl font-bold transition-all bg-[var(--input-bg)] text-[var(--text-muted)]';
            exportSection.classList.remove('hidden');
            importSection.classList.add('hidden');
            if (ui.qrScanner) {
                ui.qrScanner.stop();
                ui.qrScanner = null;
            }
            ui.generateQRCode();
        } else {
            exportBtn.className = 'flex-1 py-3 rounded-xl font-bold transition-all bg-[var(--input-bg)] text-[var(--text-muted)]';
            importBtn.className = 'flex-1 py-3 rounded-xl font-bold transition-all bg-[var(--accent-blue)] text-white';
            exportSection.classList.add('hidden');
            importSection.classList.remove('hidden');
            ui.startQRScanner();
        }
    },

    generateQRCode() {
        const container = document.getElementById('qrcode-container');
        if (!container) return;
        
        container.innerHTML = '<div class="flex items-center justify-center"><i class="ph-bold ph-spinner text-4xl text-[var(--accent-blue)] animate-spin"></i></div>';
        
        setTimeout(() => {
            try {
                const compressed = DataStore.compressData();
                
                // Verifica se i dati sono troppo grandi per un QR code
                if (compressed.length > 2953) {
                    container.innerHTML = `
                        <div class="text-center space-y-3">
                            <i class="ph-bold ph-warning-circle text-4xl text-yellow-500"></i>
                            <p class="text-sm text-[var(--text-muted)]">I dati sono troppo grandi per essere codificati in un singolo QR code.</p>
                            <p class="text-xs text-[var(--text-muted)]">Dimensione: ${(compressed.length / 1024).toFixed(2)} KB (max 2.9 KB)</p>
                            <button onclick="DataStore.downloadBackup()" class="mt-3 px-4 py-2 rounded-xl bg-[var(--accent-blue)] text-white text-sm font-bold">
                                <i class="ph-bold ph-download-simple"></i> Scarica Backup JSON
                            </button>
                        </div>
                    `;
                    return;
                }
                
                container.innerHTML = '';
                
                new QRCode(container, {
                    text: compressed,
                    width: 256,
                    height: 256,
                    colorDark: '#000000',
                    colorLight: '#ffffff',
                    correctLevel: QRCode.CorrectLevel.L
                });
            } catch (e) {
                console.error('QR Code generation error:', e);
                container.innerHTML = `
                    <div class="text-center space-y-3">
                        <i class="ph-bold ph-warning-circle text-4xl text-red-500"></i>
                        <p class="text-sm text-red-500 font-bold">Errore nella generazione del QR Code</p>
                        <p class="text-xs text-[var(--text-muted)]">${e.message || 'Errore sconosciuto'}</p>
                        <button onclick="DataStore.downloadBackup()" class="mt-3 px-4 py-2 rounded-xl bg-[var(--accent-blue)] text-white text-sm font-bold">
                            <i class="ph-bold ph-download-simple"></i> Scarica Backup JSON invece
                        </button>
                    </div>
                `;
            }
        }, 100);
    },

    startQRScanner() {
        const readerElement = document.getElementById('qr-reader');
        const statusElement = document.getElementById('qr-scan-status');
        
        if (!readerElement) return;
        
        statusElement.innerHTML = '<i class="ph-bold ph-spinner animate-spin"></i> Inizializzazione fotocamera...';
        
        ui.qrScanner = new Html5Qrcode('qr-reader');
        
        const config = { fps: 10, qrbox: { width: 250, height: 250 } };
        
        ui.qrScanner.start(
            { facingMode: 'environment' },
            config,
            (decodedText) => {
                // QR Code rilevato
                statusElement.innerHTML = '<i class="ph-bold ph-check-circle text-green-500"></i> QR Code rilevato! Importazione in corso...';
                
                ui.qrScanner.stop().then(() => {
                    try {
                        DataStore.decompressAndImport(decodedText);
                        statusElement.innerHTML = '<div class="text-green-500 font-bold"><i class="ph-bold ph-check-circle"></i> Dati importati con successo!</div>';
                        
                        setTimeout(() => {
                            ui.closeQRModal();
                            setTimeout(() => location.reload(), 1500);
                        }, 1500);
                    } catch (e) {
                        statusElement.innerHTML = `<div class="text-red-500"><i class="ph-bold ph-warning-circle"></i> ${e.message}</div>`;
                        setTimeout(() => ui.startQRScanner(), 2000);
                    }
                }).catch(err => {
                    console.error('Stop error:', err);
                });
            },
            (errorMessage) => {
                // Errore di scansione (normale durante la ricerca)
            }
        ).catch(err => {
            statusElement.innerHTML = `<div class="text-red-500 text-sm"><i class="ph-bold ph-warning-circle"></i> Impossibile accedere alla fotocamera. Verifica i permessi.</div>`;
            console.error('Camera error:', err);
        });
        
        statusElement.innerHTML = '<i class="ph-bold ph-camera text-[var(--accent-blue)]"></i> Inquadra il QR Code...';
    },

    closeQRModal() {
        if (ui.qrScanner) {
            ui.qrScanner.stop().catch(err => console.error('Stop error:', err));
            ui.qrScanner = null;
        }
        
        const modal = document.getElementById('modal-qr');
        const overlay = document.getElementById('modal-overlay');
        
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('scale-100');
            modal.classList.add('scale-95');
        }
        
        if (overlay) {
            overlay.classList.remove('flex');
            overlay.classList.add('hidden');
        }
    },

    // === P2P SYNC SYSTEM ===
    peer: null,
    peerConnection: null,
    syncScanner: null,
    syncMode: null, // 'send' or 'receive'
    
    openP2PSyncModal() {
        const modal = document.getElementById('modal-sync');
        
        modal.innerHTML = `
            <div class="bg-[var(--bg-card)] rounded-[32px] w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
                
                <!-- Header -->
                <div class="flex items-center justify-between px-8 py-6 border-b border-white/5 flex-shrink-0">
                    <div class="flex items-center gap-4">
                        <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500/20 to-blue-500/5 border border-blue-500/30 flex items-center justify-center">
                            <i class="ph-bold ph-arrows-left-right text-xl text-blue-400"></i>
                        </div>
                        <div>
                            <p class="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)]">Sincronizzazione P2P</p>
                            <h3 class="text-xl font-bold text-[var(--text-main)]">Trasferimento Diretto</h3>
                        </div>
                    </div>
                    <button onclick="ui.closeP2PSyncModal()" class="group w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center transition-all text-[var(--text-muted)] hover:text-[var(--text-main)]">
                        <i class="ph-bold ph-x text-lg group-hover:rotate-90 transition-transform"></i>
                    </button>
                </div>

                <!-- Content -->
                <div class="flex-1 overflow-y-auto custom-scrollbar px-8 py-6">
                    
                    <!-- Mode Selection -->
                    <div id="sync-mode-selection" class="space-y-4">
                        <div class="bg-gradient-to-br from-blue-500/10 to-blue-500/5 border border-blue-500/20 rounded-2xl p-6">
                            <div class="flex items-start gap-3 mb-6">
                                <i class="ph-bold ph-info text-blue-400 text-xl"></i>
                                <div>
                                    <h4 class="text-sm font-bold text-blue-400 mb-1">Sincronizzazione Peer-to-Peer</h4>
                                    <p class="text-xs text-[var(--text-muted)] leading-relaxed">Trasferisci i tuoi dati in modo sicuro e diretto tra dispositivi. Nessun server, nessuna registrazione, solo una connessione cifrata temporanea.</p>
                                </div>
                            </div>
                            
                            <div class="bg-white/5 rounded-xl p-4 mb-4">
                                <div class="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                                    <i class="ph-bold ph-database"></i>
                                    <span>Dimensione dati: <strong class="text-[var(--text-main)]">${DataStore.getDataSize()} KB</strong></span>
                                </div>
                            </div>
                        </div>

                        <div class="grid grid-cols-2 gap-4">
                            <button onclick="ui.startP2PSend()" class="group relative bg-gradient-to-br from-green-500/10 to-green-500/5 border-2 border-green-500/20 rounded-2xl p-6 hover:border-green-500/40 transition-all">
                                <div class="flex flex-col items-center gap-4">
                                    <div class="w-16 h-16 rounded-2xl bg-green-500/20 flex items-center justify-center group-hover:scale-110 transition-transform">
                                        <i class="ph-bold ph-upload-simple text-3xl text-green-400"></i>
                                    </div>
                                    <div class="text-center">
                                        <p class="text-base font-bold text-[var(--text-main)] mb-1">Invia Dati</p>
                                        <p class="text-xs text-[var(--text-muted)]">Genera codice QR</p>
                                    </div>
                                </div>
                            </button>
                            
                            <button onclick="ui.startP2PReceive()" class="group relative bg-gradient-to-br from-purple-500/10 to-purple-500/5 border-2 border-purple-500/20 rounded-2xl p-6 hover:border-purple-500/40 transition-all">
                                <div class="flex flex-col items-center gap-4">
                                    <div class="w-16 h-16 rounded-2xl bg-purple-500/20 flex items-center justify-center group-hover:scale-110 transition-transform">
                                        <i class="ph-bold ph-download-simple text-3xl text-purple-400"></i>
                                    </div>
                                    <div class="text-center">
                                        <p class="text-base font-bold text-[var(--text-main)] mb-1">Ricevi Dati</p>
                                        <p class="text-xs text-[var(--text-muted)]">Scansiona codice</p>
                                    </div>
                                </div>
                            </button>
                        </div>
                    </div>

                    <!-- Send Mode -->
                    <div id="sync-send-section" class="hidden space-y-4">
                        <button onclick="ui.resetP2PSync()" class="flex items-center gap-2 text-sm text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors mb-4">
                            <i class="ph-bold ph-arrow-left"></i>
                            Indietro
                        </button>
                        
                        <div class="bg-gradient-to-br from-green-500/10 to-green-500/5 border border-green-500/20 rounded-2xl p-6">
                            <div class="text-center mb-4">
                                <h4 class="text-lg font-bold text-green-400 mb-2">Modalità Invio Attiva</h4>
                                <p class="text-sm text-[var(--text-muted)]">In attesa di connessione...</p>
                            </div>
                            
                            <div id="sync-qr-container" class="bg-white rounded-2xl p-6 flex items-center justify-center min-h-[280px]">
                                <i class="ph-bold ph-spinner text-4xl text-gray-400 animate-spin"></i>
                            </div>
                            
                            <div id="sync-connection-status" class="mt-4 text-center">
                                <div class="flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
                                    <div class="w-2 h-2 rounded-full bg-yellow-500 animate-pulse"></div>
                                    <span>In attesa di connessione dal dispositivo ricevente...</span>
                                </div>
                            </div>
                            
                            <div id="sync-progress-container" class="hidden mt-4">
                                <div class="bg-white/5 rounded-xl p-4">
                                    <div class="flex items-center justify-between mb-2">
                                        <span class="text-xs font-bold text-[var(--text-muted)]">Invio in corso</span>
                                        <span id="sync-progress-text" class="text-xs font-bold text-green-400">0%</span>
                                    </div>
                                    <div class="w-full bg-white/10 rounded-full h-2 overflow-hidden">
                                        <div id="sync-progress-bar" class="h-full bg-gradient-to-r from-green-500 to-green-400 transition-all duration-300" style="width: 0%"></div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Receive Mode -->
                    <div id="sync-receive-section" class="hidden space-y-4">
                        <button onclick="ui.resetP2PSync()" class="flex items-center gap-2 text-sm text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors mb-4">
                            <i class="ph-bold ph-arrow-left"></i>
                            Indietro
                        </button>
                        
                        <div class="bg-gradient-to-br from-purple-500/10 to-purple-500/5 border border-purple-500/20 rounded-2xl p-6">
                            <div class="text-center mb-4">
                                <h4 class="text-lg font-bold text-purple-400 mb-2">Modalità Ricezione Attiva</h4>
                                <p class="text-sm text-[var(--text-muted)]">Scansiona il codice QR del dispositivo mittente</p>
                            </div>
                            
                            <div class="bg-gradient-to-br from-yellow-500/10 to-orange-500/10 border border-yellow-500/30 rounded-xl p-4 mb-4">
                                <div class="flex items-start gap-3">
                                    <i class="ph-bold ph-warning text-yellow-500 text-lg"></i>
                                    <div>
                                        <p class="text-xs font-bold text-yellow-500 mb-1">Attenzione</p>
                                        <p class="text-xs text-[var(--text-muted)]">Tutti i dati locali verranno sovrascritti con quelli ricevuti. L'app si ricaricherà automaticamente.</p>
                                    </div>
                                </div>
                            </div>
                            
                            <div id="sync-scanner-container" class="bg-black rounded-2xl overflow-hidden"></div>
                            
                            <div id="sync-receive-status" class="mt-4 text-center">
                                <div class="flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
                                    <i class="ph-bold ph-camera text-purple-400"></i>
                                    <span>Inizializzazione fotocamera...</span>
                                </div>
                            </div>
                        </div>
                    </div>

                </div>

                <!-- Footer -->
                <div class="px-8 py-5 border-t border-white/5 flex-shrink-0">
                    <div class="flex items-center gap-3 text-xs text-[var(--text-muted)]">
                        <i class="ph-bold ph-lock-simple text-blue-400"></i>
                        <span>Connessione cifrata end-to-end • Nessun dato salvato su server</span>
                    </div>
                </div>

            </div>
        `;
        
        ui.openModal('modal-sync');
    },
    
    startP2PSend() {
        document.getElementById('sync-mode-selection').classList.add('hidden');
        document.getElementById('sync-send-section').classList.remove('hidden');
        
        ui.syncMode = 'send';
        
        // Genera un ID peer univoco
        const peerId = 'eazytrader-' + Math.random().toString(36).substring(2, 15);
        
        // Inizializza PeerJS
        ui.peer = new Peer(peerId, {
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' }
                ]
            }
        });
        
        ui.peer.on('open', (id) => {
            console.log('Peer ID:', id);
            
            // Genera QR Code con l'ID
            const container = document.getElementById('sync-qr-container');
            container.innerHTML = '';
            
            try {
                new QRCode(container, {
                    text: id,
                    width: 256,
                    height: 256,
                    colorDark: '#000000',
                    colorLight: '#ffffff',
                    correctLevel: QRCode.CorrectLevel.M
                });
            } catch (e) {
                container.innerHTML = `<div class="text-red-500 text-sm"><i class="ph-bold ph-warning-circle"></i> Errore generazione QR: ${e.message}</div>`;
            }
        });
        
        ui.peer.on('connection', (conn) => {
            ui.peerConnection = conn;
            
            const statusEl = document.getElementById('sync-connection-status');
            statusEl.innerHTML = `
                <div class="flex items-center justify-center gap-2 text-sm text-green-400 font-bold">
                    <div class="w-2 h-2 rounded-full bg-green-500"></div>
                    <span>Dispositivo connesso!</span>
                </div>
            `;
            
            conn.on('open', () => {
                // Mostra progress bar
                document.getElementById('sync-progress-container').classList.remove('hidden');
                
                // Prepara i dati
                const dataToSend = JSON.stringify(DataStore.data);
                const compressed = LZString.compressToBase64(dataToSend);
                
                // Simula invio progressivo (in realtà WebRTC invia tutto insieme)
                let progress = 0;
                const interval = setInterval(() => {
                    progress += 10;
                    document.getElementById('sync-progress-bar').style.width = progress + '%';
                    document.getElementById('sync-progress-text').textContent = progress + '%';
                    
                    if (progress >= 100) {
                        clearInterval(interval);
                        
                        // Invia i dati
                        conn.send({
                            type: 'sync-data',
                            data: compressed,
                            timestamp: Date.now()
                        });
                        
                        statusEl.innerHTML = `
                            <div class="flex items-center justify-center gap-2 text-sm text-green-400 font-bold">
                                <i class="ph-bold ph-check-circle"></i>
                                <span>Dati inviati con successo!</span>
                            </div>
                        `;
                        
                        setTimeout(() => {
                            ui.closeP2PSyncModal();
                        }, 2000);
                    }
                }, 150);
            });
            
            conn.on('error', (err) => {
                console.error('Connection error:', err);
                statusEl.innerHTML = `
                    <div class="text-red-500 text-sm">
                        <i class="ph-bold ph-warning-circle"></i> Errore di connessione: ${err.message}
                    </div>
                `;
            });
        });
        
        ui.peer.on('error', (err) => {
            console.error('Peer error:', err);
            const statusEl = document.getElementById('sync-connection-status');
            statusEl.innerHTML = `
                <div class="text-red-500 text-sm">
                    <i class="ph-bold ph-warning-circle"></i> Errore: ${err.message}
                </div>
            `;
        });
    },
    
    startP2PReceive() {
        document.getElementById('sync-mode-selection').classList.add('hidden');
        document.getElementById('sync-receive-section').classList.remove('hidden');
        
        ui.syncMode = 'receive';
        
        const scannerContainer = document.getElementById('sync-scanner-container');
        const statusEl = document.getElementById('sync-receive-status');
        
        statusEl.innerHTML = `
            <div class="flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
                <i class="ph-bold ph-spinner animate-spin"></i>
                <span>Inizializzazione fotocamera...</span>
            </div>
        `;
        
        ui.syncScanner = new Html5Qrcode('sync-scanner-container');
        
        const config = { fps: 10, qrbox: { width: 250, height: 250 } };
        
        ui.syncScanner.start(
            { facingMode: 'environment' },
            config,
            (decodedText) => {
                // QR Code rilevato con Peer ID
                statusEl.innerHTML = `
                    <div class="flex items-center justify-center gap-2 text-sm text-green-400 font-bold">
                        <i class="ph-bold ph-check-circle"></i>
                        <span>Codice rilevato! Connessione in corso...</span>
                    </div>
                `;
                
                ui.syncScanner.stop().then(() => {
                    // Connetti al peer mittente
                    ui.peer = new Peer({
                        config: {
                            iceServers: [
                                { urls: 'stun:stun.l.google.com:19302' },
                                { urls: 'stun:stun1.l.google.com:19302' }
                            ]
                        }
                    });
                    
                    ui.peer.on('open', () => {
                        const conn = ui.peer.connect(decodedText);
                        ui.peerConnection = conn;
                        
                        conn.on('open', () => {
                            statusEl.innerHTML = `
                                <div class="flex items-center justify-center gap-2 text-sm text-purple-400 font-bold">
                                    <div class="w-2 h-2 rounded-full bg-purple-500 animate-pulse"></div>
                                    <span>Connesso! In attesa di dati...</span>
                                </div>
                            `;
                        });
                        
                        conn.on('data', (data) => {
                            if (data.type === 'sync-data') {
                                statusEl.innerHTML = `
                                    <div class="flex items-center justify-center gap-2 text-sm text-purple-400 font-bold">
                                        <i class="ph-bold ph-spinner animate-spin"></i>
                                        <span>Ricezione dati in corso...</span>
                                    </div>
                                `;
                                
                                try {
                                    // Decomprimi e importa i dati
                                    const decompressed = LZString.decompressFromBase64(data.data);
                                    const importedData = JSON.parse(decompressed);
                                    
                                    // Sovrascrivi localStorage
                                    localStorage.setItem('eazytrader_v11', JSON.stringify(importedData));
                                    
                                    statusEl.innerHTML = `
                                        <div class="flex items-center justify-center gap-2 text-sm text-green-400 font-bold">
                                            <i class="ph-bold ph-check-circle"></i>
                                            <span>Dati importati! Ricaricamento app...</span>
                                        </div>
                                    `;
                                    
                                    setTimeout(() => {
                                        location.reload();
                                    }, 1500);
                                    
                                } catch (e) {
                                    statusEl.innerHTML = `
                                        <div class="text-red-500 text-sm">
                                            <i class="ph-bold ph-warning-circle"></i> Errore durante l'importazione: ${e.message}
                                        </div>
                                    `;
                                }
                            }
                        });
                        
                        conn.on('error', (err) => {
                            console.error('Connection error:', err);
                            statusEl.innerHTML = `
                                <div class="text-red-500 text-sm">
                                    <i class="ph-bold ph-warning-circle"></i> Errore di connessione
                                </div>
                            `;
                        });
                    });
                    
                    ui.peer.on('error', (err) => {
                        console.error('Peer error:', err);
                        statusEl.innerHTML = `
                            <div class="text-red-500 text-sm">
                                <i class="ph-bold ph-warning-circle"></i> Errore: ${err.message}
                            </div>
                        `;
                    });
                    
                }).catch(err => {
                    console.error('Stop scanner error:', err);
                });
            },
            (errorMessage) => {
                // Errore normale durante la scansione
            }
        ).catch(err => {
            statusEl.innerHTML = `
                <div class="text-red-500 text-sm">
                    <i class="ph-bold ph-warning-circle"></i> Impossibile accedere alla fotocamera
                </div>
            `;
            console.error('Camera error:', err);
        });
        
        statusEl.innerHTML = `
            <div class="flex items-center justify-center gap-2 text-sm text-purple-400">
                <i class="ph-bold ph-camera"></i>
                <span>Inquadra il codice QR...</span>
            </div>
        `;
    },
    
    resetP2PSync() {
        // Chiudi connessioni attive
        if (ui.peerConnection) {
            ui.peerConnection.close();
            ui.peerConnection = null;
        }
        
        if (ui.peer) {
            ui.peer.destroy();
            ui.peer = null;
        }
        
        if (ui.syncScanner) {
            ui.syncScanner.stop().catch(err => console.error('Stop scanner error:', err));
            ui.syncScanner = null;
        }
        
        // Torna alla selezione modalità
        document.getElementById('sync-send-section').classList.add('hidden');
        document.getElementById('sync-receive-section').classList.add('hidden');
        document.getElementById('sync-mode-selection').classList.remove('hidden');
        
        ui.syncMode = null;
    },
    
    closeP2PSyncModal() {
        // Pulisci tutte le connessioni
        if (ui.peerConnection) {
            ui.peerConnection.close();
            ui.peerConnection = null;
        }
        
        if (ui.peer) {
            ui.peer.destroy();
            ui.peer = null;
        }
        
        if (ui.syncScanner) {
            ui.syncScanner.stop().catch(err => console.error('Stop scanner error:', err));
            ui.syncScanner = null;
        }
        
        ui.closeModals();
    },

    toggleTheme() { const n = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light'; document.documentElement.setAttribute('data-theme', n); localStorage.setItem('eazytrader_theme', n); },
    
    // ============================================
    // Gun Sync UI Functions
    // ============================================
    
    showGenerateQR() {
        const modal = document.getElementById('modal-overlay');
        modal.innerHTML = `
            <div class="modal-content max-w-md mx-auto">
                <div class="flex items-center justify-between mb-6">
                    <h3 class="text-2xl font-bold flex items-center gap-3">
                        <i class="ph-fill ph-qr-code text-blue-500"></i>
                        Collega Dispositivo
                    </h3>
                    <button onclick="ui.closeModals()" class="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center transition-all">
                        <i class="ph-bold ph-x text-xl"></i>
                    </button>
                </div>
                
                <div class="space-y-6">
                    <p class="text-sm text-[var(--text-muted)]">
                        Scansiona questo QR Code con l'altro dispositivo per collegarlo in modo sicuro. Il codice è valido per 24 ore.
                    </p>
                    
                    <div id="qr-container" class="flex items-center justify-center p-8 bg-white rounded-2xl"></div>
                    
                    <div class="p-4 rounded-2xl bg-yellow-500/5 border border-yellow-500/20">
                        <div class="flex items-start gap-3">
                            <i class="ph-fill ph-warning text-yellow-500 text-xl mt-0.5"></i>
                            <div class="text-xs text-[var(--text-muted)]">
                                <strong class="text-yellow-500">Attenzione:</strong> Non condividere questo QR Code con nessuno. Contiene le chiavi di accesso ai tuoi dati criptati.
                            </div>
                        </div>
                    </div>
                    
                    <button onclick="ui.closeModals()" class="w-full btn-primary py-3 rounded-2xl font-bold">
                        Chiudi
                    </button>
                </div>
            </div>
        `;
        modal.classList.remove('hidden');
        
        // Genera il QR Code
        setTimeout(async () => {
            try {
                await QRManager.showPairingQR('qr-container');
            } catch (error) {
                console.error('Errore generazione QR:', error);
                alert('Errore durante la generazione del QR Code');
                ui.closeModals();
            }
        }, 100);
    },
    
    showScanQR() {
        const modal = document.getElementById('modal-overlay');
        modal.innerHTML = `
            <div class="modal-content max-w-md mx-auto">
                <div class="flex items-center justify-between mb-6">
                    <h3 class="text-2xl font-bold flex items-center gap-3">
                        <i class="ph-fill ph-camera text-purple-500"></i>
                        Scansiona QR Code
                    </h3>
                    <button onclick="ui.closeScanQR()" class="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center transition-all">
                        <i class="ph-bold ph-x text-xl"></i>
                    </button>
                </div>
                
                <div class="space-y-6">
                    <p class="text-sm text-[var(--text-muted)]">
                        Inquadra il QR Code mostrato sull'altro dispositivo per collegare i tuoi dati.
                    </p>
                    
                    <div class="relative">
                        <div id="qr-reader" class="w-full rounded-2xl overflow-hidden bg-black"></div>
                        <div id="scan-status" class="mt-4 text-center text-sm text-[var(--text-muted)]">
                            Inizializzazione fotocamera...
                        </div>
                    </div>
                    
                    <button onclick="ui.closeScanQR()" class="w-full btn-secondary py-3 rounded-2xl font-bold">
                        Annulla
                    </button>
                </div>
            </div>
        `;
        modal.classList.remove('hidden');
        
        // Avvia lo scanner
        setTimeout(async () => {
            const statusEl = document.getElementById('scan-status');
            try {
                statusEl.textContent = 'Cerca il QR Code...';
                
                await QRManager.startScanner(
                    'qr-reader',
                    (data) => {
                        statusEl.textContent = '✅ QR Code rilevato! Importazione in corso...';
                        setTimeout(() => {
                            ui.closeScanQR();
                            alert('✅ Dispositivo collegato con successo!\n\nI tuoi dati verranno sincronizzati automaticamente.');
                            router.system(); // Ricarica la pagina system
                        }, 1000);
                    },
                    (error) => {
                        statusEl.textContent = '❌ ' + error.message;
                        setTimeout(() => {
                            ui.closeScanQR();
                            alert('Errore durante la scansione:\n' + error.message);
                        }, 2000);
                    }
                );
            } catch (error) {
                console.error('Errore scanner:', error);
                statusEl.textContent = '❌ Impossibile avviare la fotocamera';
                setTimeout(() => {
                    ui.closeScanQR();
                    alert('Impossibile accedere alla fotocamera.\nVerifica i permessi del browser.');
                }, 2000);
            }
        }, 300);
    },
    
    closeScanQR() {
        QRManager.stopScanner();
        ui.closeModals();
    },
    
    async manualSync() {
        if (!GunSync.isAuthenticated) {
            alert('Devi prima collegare un dispositivo per sincronizzare i dati.');
            return;
        }
        
        try {
            // Mostra indicatore di caricamento
            const indicator = document.getElementById('autosave-indicator');
            if (indicator) {
                indicator.innerHTML = '<i class="ph-fill ph-arrows-clockwise animate-spin"></i><span>Sincronizzazione...</span>';
                indicator.style.opacity = '1';
            }
            
            // Forza sincronizzazione
            await GunSync.syncData(DataStore.data);
            
            // Mostra successo
            if (indicator) {
                indicator.innerHTML = '<i class="ph-fill ph-check-circle"></i><span>Sincronizzato!</span>';
                setTimeout(() => {
                    indicator.style.opacity = '0';
                }, 2000);
            }
        } catch (error) {
            console.error('Errore sincronizzazione:', error);
            alert('Errore durante la sincronizzazione:\n' + error.message);
        }
    },
    
    disconnectSync() {
        if (!confirm('Vuoi davvero disconnettere questo dispositivo dalla sincronizzazione?\n\nI dati locali rimarranno intatti, ma non verranno più sincronizzati con gli altri dispositivi.')) {
            return;
        }
        
        GunSync.logout();
        alert('✅ Dispositivo disconnesso dalla sincronizzazione.');
        router.system(); // Ricarica la pagina system
    },
    
    populateSelects() { },

    // --- DASHBOARD ---
    dashboard() {
        const allTrades = DataStore.data.trades.filter(t => t.status === 'executed');
        let trades = ui.dashboardFilter === 'all' ? allTrades : allTrades.filter(t => t.accountId == ui.dashboardFilter);
        
        // Filtro temporale
        const timeFilter = ui.dashboardTimeFilter || 'all';
        const now = new Date();
        if (timeFilter !== 'all') {
            let cutoffDate = new Date(now);
            switch(timeFilter) {
                case '4h':
                    cutoffDate.setHours(now.getHours() - 4);
                    break;
                case '1d':
                    cutoffDate.setDate(now.getDate() - 1);
                    break;
                case '1w':
                    cutoffDate.setDate(now.getDate() - 7);
                    break;
                case '1m':
                    cutoffDate.setMonth(now.getMonth() - 1);
                    break;
                case '1y':
                    cutoffDate.setFullYear(now.getFullYear() - 1);
                    break;
            }
            trades = trades.filter(t => new Date(t.date) >= cutoffDate);
        }
        
        const startOfWeek = new Date(now);
        const day = startOfWeek.getDay() || 7;
        if (day !== 1) startOfWeek.setHours(-24 * (day - 1));
        startOfWeek.setHours(0, 0, 0, 0);
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        
        // Ottimizzazione: calcolo unico per tutti i periodi
        let pnl = 0, weeklyPnl = 0, monthlyPnl = 0, winningTrades = 0;
        trades.forEach(t => {
            const val = parseFloat(t.pnl) || 0;
            pnl += val;
            if (val > 0) winningTrades++;
            const d = new Date(t.date);
            if (!isNaN(d)) {
                if (d >= startOfWeek) weeklyPnl += val;
                if (d >= startOfMonth) monthlyPnl += val;
            }
        });
        
        const totalTrades = trades.length;
        const winRate = totalTrades > 0 ? ((winningTrades / totalTrades) * 100) : 0;
        
        ui.container.innerHTML = `
        <div class="space-y-8 fade-in">
            <div class="flex flex-col gap-4 mb-8">
                <div class="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
                    <div>
                        <div class="mb-4">
                            <p class="text-[var(--text-muted)] font-bold text-xs uppercase tracking-wide mb-2">Conto Selezionato</p>
                            <div class="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
                                <button onclick="ui.dashboardFilter='all'; ui.dashboard()" class="account-pill px-4 py-1.5 rounded-full text-xs font-bold ${ui.dashboardFilter === 'all' ? 'active' : 'bg-[var(--input-bg)] text-[var(--text-muted)]'}">Tutti</button>
                                ${DataStore.data.accounts.map(a => `<button onclick="ui.dashboardFilter='${a.id}'; ui.dashboard()" class="account-pill px-4 py-1.5 rounded-full text-xs font-bold ${ui.dashboardFilter == a.id ? 'active' : 'bg-[var(--input-bg)] text-[var(--text-muted)]'}">${a.name}</button>`).join('')}
                            </div>
                        </div>
                        <div>
                            <p class="text-[var(--text-muted)] font-bold text-xs uppercase tracking-wide mb-2">Periodo Temporale</p>
                            <div class="flex gap-1">
                                <button onclick="ui.dashboardTimeFilter='4h'; ui.dashboard()" class="px-3 py-1.5 rounded-full text-xs font-bold transition-all ${timeFilter === '4h' ? 'bg-[var(--accent-blue)] text-white' : 'bg-[var(--input-bg)] text-[var(--text-muted)] hover:bg-white/10'}">4H</button>
                                <button onclick="ui.dashboardTimeFilter='1d'; ui.dashboard()" class="px-3 py-1.5 rounded-full text-xs font-bold transition-all ${timeFilter === '1d' ? 'bg-[var(--accent-blue)] text-white' : 'bg-[var(--input-bg)] text-[var(--text-muted)] hover:bg-white/10'}">1D</button>
                                <button onclick="ui.dashboardTimeFilter='1w'; ui.dashboard()" class="px-3 py-1.5 rounded-full text-xs font-bold transition-all ${timeFilter === '1w' ? 'bg-[var(--accent-blue)] text-white' : 'bg-[var(--input-bg)] text-[var(--text-muted)] hover:bg-white/10'}">1W</button>
                                <button onclick="ui.dashboardTimeFilter='1m'; ui.dashboard()" class="px-3 py-1.5 rounded-full text-xs font-bold transition-all ${timeFilter === '1m' ? 'bg-[var(--accent-blue)] text-white' : 'bg-[var(--input-bg)] text-[var(--text-muted)] hover:bg-white/10'}">1M</button>
                                <button onclick="ui.dashboardTimeFilter='1y'; ui.dashboard()" class="px-3 py-1.5 rounded-full text-xs font-bold transition-all ${timeFilter === '1y' ? 'bg-[var(--accent-blue)] text-white' : 'bg-[var(--input-bg)] text-[var(--text-muted)] hover:bg-white/10'}">1Y</button>
                                <button onclick="ui.dashboardTimeFilter='all'; ui.dashboard()" class="px-3 py-1.5 rounded-full text-xs font-bold transition-all ${timeFilter === 'all' ? 'bg-[var(--accent-blue)] text-white' : 'bg-[var(--input-bg)] text-[var(--text-muted)] hover:bg-white/10'}">All</button>
                            </div>
                        </div>
                    </div>
                    <div class="flex gap-2"><button onclick="ui.openNewTradeModal()" class="bg-[var(--accent-blue)] text-white px-4 py-2 rounded-xl font-bold hover:opacity-90 transition-opacity flex items-center gap-2"><i class="ph-bold ph-plus"></i>Nuovo</button></div>
                </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div class="card-apple p-5"><p class="text-xs text-[var(--text-muted)] mb-2">P&L Totale</p><h3 class="text-2xl font-bold ${pnl >= 0 ? 'text-green-500' : 'text-red-500'}">${ui.formatCurrency(pnl)}</h3></div>
                <div class="card-apple p-5"><p class="text-xs text-[var(--text-muted)] mb-2">Settimana</p><h3 class="text-2xl font-bold ${weeklyPnl >= 0 ? 'text-green-500' : 'text-red-500'}">${ui.formatCurrency(weeklyPnl)}</h3></div>
                <div class="card-apple p-5"><p class="text-xs text-[var(--text-muted)] mb-2">Mese</p><h3 class="text-2xl font-bold ${monthlyPnl >= 0 ? 'text-green-500' : 'text-red-500'}">${ui.formatCurrency(monthlyPnl)}</h3></div>
                <div class="card-apple p-5"><p class="text-xs text-[var(--text-muted)] mb-2">Win Rate</p><h3 class="text-2xl font-bold">${winRate.toFixed(1)}%</h3><p class="text-xs text-[var(--text-muted)] mt-1">${winningTrades}/${totalTrades}</p></div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-4 gap-4 mt-6">
                <div class="md:col-span-3 card-apple p-5 flex flex-col min-h-[450px]">
                    <h3 class="text-sm text-[var(--text-muted)] mb-4">Equity Curve</h3>
                    <div class="flex-1 w-full"><canvas id="equityChart"></canvas></div>
                </div>
                <div class="card-apple p-5 flex flex-col min-h-[450px]"><div class="flex justify-between items-center mb-4"><h3 class="text-sm" id="cal-month-year">...</h3><div class="flex gap-1"><button onclick="ui.changeCalendarMonth(-1)" class="w-7 h-7 rounded hover:bg-white/5 flex items-center justify-center"><i class="ph-bold ph-caret-left"></i></button><button onclick="ui.changeCalendarMonth(1)" class="w-7 h-7 rounded hover:bg-white/5 flex items-center justify-center"><i class="ph-bold ph-caret-right"></i></button></div></div><div class="grid grid-cols-7 text-center text-[10px] text-[var(--text-muted)] mb-2"><div>L</div><div>M</div><div>M</div><div>G</div><div>V</div><div>S</div><div>D</div></div><div id="calendar-grid" class="grid grid-cols-7 gap-1 flex-1"></div></div>
            </div>
        </div>`;
        requestAnimationFrame(() => { ui.renderChart(trades); ui.renderCalendar(); });
    },

    // --- JOURNAL (WITH PAYOUT VISUAL) ---
    journal() {
        const filtered = ui.getFilteredTrades();
        // Ottimizzazione: singolo loop per calcolare tutte le statistiche
        const executedTrades = filtered.filter(t => t.status === 'executed' && t.type !== 'payout');
        
        let pnl = 0, winCount = 0;
        const assetMap = {}, stratMap = {};
        
        executedTrades.forEach(t => {
            const val = parseFloat(t.pnl) || 0;
            pnl += val;
            if (val > 0) winCount++;
            assetMap[t.asset] = (assetMap[t.asset] || 0) + val;
            if (t.strategy) stratMap[t.strategy] = (stratMap[t.strategy] || 0) + val;
        });

        const winRate = executedTrades.length ? (winCount / executedTrades.length) * 100 : 0;
        const bestAsset = Object.keys(assetMap).length ? Object.keys(assetMap).reduce((a, b) => assetMap[a] > assetMap[b] ? a : b) : '-';
        const bestStrat = Object.keys(stratMap).length ? Object.keys(stratMap).reduce((a, b) => stratMap[a] > stratMap[b] ? a : b) : '-';

        ui.container.innerHTML = `
        <div class="fade-in flex flex-col h-full">
            <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8">
                <h2 class="text-4xl font-bold tracking-tight">Journal</h2>
                <div class="flex flex-wrap gap-3 w-full md:w-auto items-center justify-end">
                    <select onchange="ui.filters.account=this.value; router.journal()" class="px-4 py-2 rounded-xl bg-[var(--input-bg)] text-sm appearance-none outline-none"><option value="all" ${ui.filters.account === 'all' ? 'selected' : ''}>Tutti i Conti</option>${DataStore.data.accounts.map(a => `<option value="${a.id}" ${ui.filters.account == a.id ? 'selected' : ''}>${a.name}</option>`).join('')}</select>
                    ${DataStore.data.settings.brokerConnections.tradeLocker.enabled || DataStore.data.settings.brokerConnections.mt5.enabled ? `<button onclick="ui.syncBrokerTrades()" class="px-4 py-2 rounded-xl bg-purple-500/10 hover:bg-purple-500 text-purple-400 hover:text-white border border-purple-500/30 hover:border-purple-500 text-sm font-bold flex items-center gap-2 transition-all"><i class="ph-bold ph-arrows-clockwise"></i>Sync</button>` : ''}
                    <button onclick="ui.openNewTradeModal()" class="px-4 py-2 rounded-xl bg-[var(--accent-blue)] text-white text-sm font-bold flex items-center gap-2 hover:opacity-90 transition-opacity"><i class="ph-bold ph-plus"></i>Nuovo</button>
                </div>
            </div>
            <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                <div class="stat-box"><p class="text-[10px] font-bold uppercase text-[var(--text-muted)]">P&L Totale</p><p class="text-xl font-bold mt-1 ${pnl >= 0 ? 'text-green-500' : 'text-red-500'}">${ui.formatCurrency(pnl)}</p></div>
                <div class="stat-box"><p class="text-[10px] font-bold uppercase text-[var(--text-muted)]">Win Rate</p><p class="text-xl font-bold mt-1 text-[var(--text-main)]">${winRate.toFixed(1)}%</p></div>
                <div class="stat-box"><p class="text-[10px] font-bold uppercase text-[var(--text-muted)]">Best Asset</p><p class="text-xl font-bold mt-1 text-[var(--text-main)]">${bestAsset}</p></div>
                <div class="stat-box"><p class="text-[10px] font-bold uppercase text-[var(--text-muted)]">Best Strat</p><p class="text-xl font-bold mt-1 text-[var(--text-main)] truncate">${bestStrat}</p></div>
            </div>
            <div class="flex-1 overflow-y-auto custom-scrollbar space-y-2">
                ${filtered.length ? filtered.map(t => {

                    // PAYOUT CARD RENDERING
                    if (t.type === 'payout') {
                        return `
                <div class="group flex items-center justify-between p-4 mb-3 rounded-2xl border border-[var(--glass-border)] bg-[var(--bg-card)] hover:border-red-500/50 transition-all shadow-sm">
                    <div class="flex items-center gap-4">
                        <div class="w-12 h-12 rounded-xl bg-red-500/10 flex items-center justify-center text-red-500">
                            <i class="ph-fill ph-bank text-xl"></i>
                        </div>
                        <div>
                            <div class="flex items-center gap-2">
                                <span class="font-bold text-lg text-[var(--text-main)]">PRELIEVO (Payout)</span>
                                <span class="text-xs px-2 py-0.5 rounded text-red-500 bg-red-500/10 font-bold border border-red-500/20">REGISTRATO</span>
                            </div>
                            <div class="text-xs text-[var(--text-muted)] mt-0.5 flex items-center gap-2">
                                <i class="ph ph-calendar"></i> ${ui.formatDate(t.date)}
                            </div>
                        </div>
                    </div>
                    <div class="flex items-center gap-6">
                        <span class="text-lg font-bold text-red-500">
                            -${ui.formatCurrency(Math.abs(t.pnl))}
                        </span>
                        <button onclick="event.stopPropagation(); ui.deleteTradeWrapper(event, ${t.id})"
                                class="w-8 h-8 rounded-full hover:bg-red-500/10 text-[var(--text-muted)] hover:text-red-500 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                            <i class="ph-bold ph-trash"></i>
                        </button>
                    </div>
                </div>`;
                    }

                    // STANDARD TRADE CARD RENDERING
                    const isDraft = t.status === 'draft';
                    return `
                    <div onclick="ui.showTradeDetail(${t.id})" class="group flex items-center justify-between p-4 rounded-2xl hover:bg-[var(--input-bg)] transition-all cursor-pointer border border-transparent hover:border-white/5">
                        <div class="flex items-center gap-4">
                            <div class="w-10 h-10 rounded-xl flex items-center justify-center ${t.direction === 'LONG' ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'} font-bold text-xs">${t.direction === 'LONG' ? 'L' : 'S'}</div>
                            <div>
                                <h4 class="font-bold text-base text-[var(--text-main)] flex items-center gap-2">
                                    ${t.asset}
                                    ${isDraft ? '<span class="px-1.5 py-0.5 rounded bg-yellow-500/20 text-yellow-500 text-[9px] font-bold uppercase tracking-wide">Bozza</span>' : ''}
                                    ${t.status === 'missed' ? '<span class="px-1.5 py-0.5 rounded bg-gray-500/20 text-gray-500 text-[9px] font-bold uppercase">Missed</span>' : ''}
                                </h4>
                                <p class="text-xs text-[var(--text-muted)]">${ui.formatDate(t.date)} • ${t.strategy || '-'}</p>
                            </div>
                        </div>
                        <div class="flex items-center gap-6">
                            <div class="text-right">
                                <p class="font-bold text-base ${t.pnl >= 0 ? 'text-green-500' : (t.pnl < 0 ? 'text-red-500' : 'text-[var(--text-muted)]')}">
                                    ${isDraft ? '-' : (t.status === 'missed' ? 'MISSED' : ui.formatCurrency(t.pnl))}
                                </p>
                                <p class="text-xs text-[var(--text-muted)]">${t.rr ? t.rr + 'R' : ''}</p>
                            </div>
                            <div class="flex gap-2 opacity-0 group-hover:opacity-100 transition-all">
                                <button onclick="event.stopPropagation(); ui.openEditTradeModal(${t.id})" class="w-8 h-8 rounded-full flex items-center justify-center hover:bg-blue-500/20 text-[var(--text-muted)] hover:text-blue-500"><i class="ph-bold ph-pencil-simple"></i></button>
                                <button onclick="ui.deleteTradeWrapper(event, ${t.id})" class="w-8 h-8 rounded-full flex items-center justify-center hover:bg-red-500/20 text-[var(--text-muted)] hover:text-red-500"><i class="ph-bold ph-trash"></i></button>
                            </div>
                        </div>
                    </div>`;
                }).join('') : '<div class="text-center py-20 text-[var(--text-muted)]">Nessun trade trovato.</div>'}
            </div>
        </div>`;
    },
    getFilteredTrades() {
        let trades = DataStore.data.trades;
        if (ui.filters.account !== 'all') trades = trades.filter(t => t.accountId == ui.filters.account);
        return trades.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    },

    // --- BROKER CONNECTIONS MODAL ---
    openBrokerConnectionsModal() {
        const modal = document.getElementById('modal-account');
        const tl = DataStore.data.settings.brokerConnections.tradeLocker;
        const mt = DataStore.data.settings.brokerConnections.mt5;
        
        modal.innerHTML = `
            <div class="bg-[var(--bg-card)] rounded-3xl p-8 w-full max-w-2xl max-h-[90vh] overflow-y-auto custom-scrollbar">
                <div class="flex justify-between items-center mb-6">
                    <h3 class="text-2xl font-bold">Connessioni Broker</h3>
                    <button onclick="ui.closeModals()" class="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center"><i class="ph-bold ph-x"></i></button>
                </div>
                
                <div class="space-y-6">
                    <!-- TradeLocker -->
                    <div class="bg-[var(--input-bg)] rounded-2xl p-5 border border-white/5">
                        <div class="flex items-center justify-between mb-4">
                            <div class="flex items-center gap-3">
                                <div class="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center">
                                    <i class="ph-fill ph-chart-line text-blue-500"></i>
                                </div>
                                <h4 class="text-lg font-bold">TradeLocker</h4>
                            </div>
                            <label class="relative inline-flex items-center cursor-pointer">
                                <input type="checkbox" id="tl-enabled" ${tl.enabled ? 'checked' : ''} class="sr-only peer">
                                <div class="w-11 h-6 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-500"></div>
                            </label>
                        </div>
                        <div class="space-y-3" id="tl-fields">
                            <input type="email" id="tl-email" value="${tl.email || ''}" placeholder="Email" class="w-full bg-[var(--bg-card)] rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-blue-500">
                            <input type="password" id="tl-password" value="${tl.password || ''}" placeholder="Password" class="w-full bg-[var(--bg-card)] rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-blue-500">
                            <input type="text" id="tl-accountId" value="${tl.accountId || ''}" placeholder="Account ID" class="w-full bg-[var(--bg-card)] rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-blue-500">
                            <select id="tl-env" class="w-full bg-[var(--bg-card)] rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-blue-500">
                                <option value="demo" ${tl.environment === 'demo' ? 'selected' : ''}>Demo</option>
                                <option value="live" ${tl.environment === 'live' ? 'selected' : ''}>Live</option>
                            </select>
                            ${tl.lastSync ? `<p class="text-xs text-[var(--text-muted)]">Ultimo sync: ${ui.formatDate(tl.lastSync)}</p>` : ''}
                        </div>
                    </div>
                    
                    <!-- MetaTrader 5 -->
                    <div class="bg-[var(--input-bg)] rounded-2xl p-5 border border-white/5">
                        <div class="flex items-center justify-between mb-4">
                            <div class="flex items-center gap-3">
                                <div class="w-10 h-10 rounded-xl bg-green-500/10 flex items-center justify-center">
                                    <i class="ph-fill ph-trend-up text-green-500"></i>
                                </div>
                                <div>
                                    <h4 class="text-lg font-bold">MetaTrader 5</h4>
                                    <p class="text-xs text-[var(--text-muted)]">via MetaApi</p>
                                </div>
                            </div>
                            <label class="relative inline-flex items-center cursor-pointer">
                                <input type="checkbox" id="mt5-enabled" ${mt.enabled ? 'checked' : ''} class="sr-only peer">
                                <div class="w-11 h-6 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-green-500"></div>
                            </label>
                        </div>
                        <div class="space-y-3" id="mt5-fields">
                            <input type="text" id="mt5-apiKey" value="${mt.apiKey || ''}" placeholder="MetaApi Token" class="w-full bg-[var(--bg-card)] rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-green-500">
                            <input type="text" id="mt5-accountId" value="${mt.accountId || ''}" placeholder="Account ID" class="w-full bg-[var(--bg-card)] rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-green-500">
                            <input type="text" id="mt5-server" value="${mt.server || ''}" placeholder="Server (es. ICMarkets-Demo)" class="w-full bg-[var(--bg-card)] rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-1 focus:ring-green-500">
                            ${mt.lastSync ? `<p class="text-xs text-[var(--text-muted)]">Ultimo sync: ${ui.formatDate(mt.lastSync)}</p>` : ''}
                            <div class="bg-yellow-500/10 border border-yellow-500/20 rounded-xl p-3 mt-3">
                                <p class="text-xs text-yellow-500"><i class="ph-bold ph-info"></i> Richiede account MetaApi.cloud (free tier disponibile)</p>
                            </div>
                        </div>
                    </div>
                    
                    <!-- Auto-Sync -->
                    <div class="bg-[var(--input-bg)] rounded-2xl p-5 border border-white/5">
                        <div class="flex items-center justify-between mb-3">
                            <div>
                                <h4 class="text-sm font-bold">Sincronizzazione Automatica</h4>
                                <p class="text-xs text-[var(--text-muted)] mt-1">Importa automaticamente nuovi trade</p>
                            </div>
                            <label class="relative inline-flex items-center cursor-pointer">
                                <input type="checkbox" id="auto-sync" ${DataStore.data.settings.autoSync ? 'checked' : ''} class="sr-only peer">
                                <div class="w-11 h-6 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-500"></div>
                            </label>
                        </div>
                        <select id="sync-interval" class="w-full bg-[var(--bg-card)] rounded-xl px-4 py-2.5 text-sm outline-none">
                            <option value="60000" ${DataStore.data.settings.syncInterval === 60000 ? 'selected' : ''}>Ogni 1 minuto</option>
                            <option value="300000" ${DataStore.data.settings.syncInterval === 300000 ? 'selected' : ''}>Ogni 5 minuti</option>
                            <option value="600000" ${DataStore.data.settings.syncInterval === 600000 ? 'selected' : ''}>Ogni 10 minuti</option>
                            <option value="1800000" ${DataStore.data.settings.syncInterval === 1800000 ? 'selected' : ''}>Ogni 30 minuti</option>
                        </select>
                    </div>
                </div>
                
                <div class="flex gap-3 mt-6">
                    <button onclick="ui.saveBrokerConnections()" class="flex-1 py-3 rounded-xl bg-[var(--accent-blue)] text-white font-bold hover:opacity-90">
                        <i class="ph-bold ph-floppy-disk"></i> Salva Configurazione
                    </button>
                    <button onclick="ui.syncBrokerTrades()" class="px-6 py-3 rounded-xl bg-green-500 text-white font-bold hover:opacity-90">
                        <i class="ph-bold ph-arrows-clockwise"></i> Sincronizza Ora
                    </button>
                </div>
            </div>
        `;
        
        ui.openModal('modal-account');
    },
    
    saveBrokerConnections() {
        // TradeLocker
        DataStore.saveBrokerConnection('tradeLocker', {
            enabled: document.getElementById('tl-enabled').checked,
            email: document.getElementById('tl-email').value,
            password: document.getElementById('tl-password').value,
            accountId: document.getElementById('tl-accountId').value,
            environment: document.getElementById('tl-env').value
        });
        
        // MT5
        DataStore.saveBrokerConnection('mt5', {
            enabled: document.getElementById('mt5-enabled').checked,
            apiKey: document.getElementById('mt5-apiKey').value,
            accountId: document.getElementById('mt5-accountId').value,
            server: document.getElementById('mt5-server').value
        });
        
        // Auto-sync
        const autoSyncEnabled = document.getElementById('auto-sync').checked;
        DataStore.data.settings.autoSync = autoSyncEnabled;
        DataStore.data.settings.syncInterval = parseInt(document.getElementById('sync-interval').value);
        DataStore.save();
        
        // Gestisci auto-sync
        if (autoSyncEnabled) {
            ui.startAutoSync();
        } else {
            ui.stopAutoSync();
        }
        
        ui.showToast('✅ Configurazione salvata');
        ui.closeModals();
    },

    // --- ACCOUNTS ---
    accounts() {
        const accs = DataStore.data.accounts;
        const getProgress = (a) => {
            if (a.type !== 'challenge' || !a.target || a.target <= a.size) return 0;
            const profit = a.balance - a.size;
            const goal = a.target - a.size;
            if (profit <= 0) return 0;
            let pct = (profit / goal) * 100;
            return Math.min(Math.max(pct, 0), 100);
        };

        // Calcola totali
        const totalBalance = accs.reduce((sum, a) => sum + a.balance, 0);
        const totalSize = accs.reduce((sum, a) => sum + a.size, 0);
        const totalProfit = totalBalance - totalSize;
        const totalProfitPercent = totalSize > 0 ? ((totalProfit / totalSize) * 100).toFixed(2) : 0;

        ui.container.innerHTML = `
        <div class="fade-in h-full flex flex-col w-full">
            <!-- Header con statistiche globali -->
            <div class="mb-6 px-4 md:px-6">
                <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-6">
                    <div>
                        <h2 class="text-4xl font-bold tracking-tight text-[var(--text-main)] mb-2 flex items-center gap-3">
                            <div class="w-12 h-12 rounded-2xl bg-[var(--accent-blue)] flex items-center justify-center">
                                <i class="ph-fill ph-wallet text-white text-2xl"></i>
                            </div>
                            Portfolio Conti
                        </h2>
                        <p class="text-sm text-[var(--text-muted)] ml-[60px]">Gestisci i tuoi account di trading</p>
                    </div>
                    <div class="flex items-center gap-3">
                        ${accs.length > 0 ? `
                        <button onclick="ui.openPayoutModal()" class="px-5 py-3 rounded-xl bg-green-500 hover:bg-green-600 text-white font-bold text-sm transition-all flex items-center gap-2">
                            <i class="ph-bold ph-currency-dollar text-lg"></i>
                            <span>Payout</span>
                        </button>
                        ` : ''}
                        <button onclick="ui.openNewAccountModal()" class="px-5 py-3 rounded-xl bg-[var(--accent-blue)] hover:bg-blue-600 text-white font-bold text-sm transition-all flex items-center gap-2">
                            <i class="ph-bold ph-plus text-lg"></i>
                            <span>Nuovo Conto</span>
                        </button>
                    </div>
                </div>
            </div>

            <!-- Lista Conti -->
            <div class="flex-1 overflow-y-auto custom-scrollbar px-4 md:px-6 pb-8">
                ${accs.length > 0 ? `
                <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    ${accs.map(a => {
                        const isFunded = a.type === 'funded';
                        const isLive = a.type === 'live';
                        const isChallenge = a.type === 'challenge';
                        const progress = isChallenge ? getProgress(a) : 0;
                        const hasPayout = isFunded || isLive;
                        const profitLoss = a.balance - a.size;
                        const profitPercent = ((profitLoss / a.size) * 100).toFixed(2);
                        
                        let accentColor, iconName, typeLabel;
                        if (isFunded) {
                            accentColor = 'blue';
                            iconName = 'ph-medal'; typeLabel = 'Funded';
                        } else if (isLive) {
                            accentColor = 'green';
                            iconName = 'ph-broadcast'; typeLabel = 'Live';
                        } else {
                            accentColor = 'purple';
                            iconName = 'ph-trophy'; typeLabel = 'Challenge';
                        }

                        return `
                        <div class="group relative bg-[var(--bg-card)] rounded-2xl border-2 border-${accentColor}-500/30 hover:border-${accentColor}-500 transition-all p-6 hover:shadow-2xl hover:shadow-${accentColor}-500/20">
                            <!-- Header -->
                            <div class="flex items-center justify-between mb-6 pb-4 border-b border-white/10">
                                <div class="flex items-center gap-3">
                                    <div class="w-14 h-14 rounded-xl bg-gradient-to-br from-${accentColor}-500 to-${accentColor}-600 flex items-center justify-center shadow-lg shadow-${accentColor}-500/30">
                                        <i class="ph-fill ${iconName} text-white text-2xl"></i>
                                    </div>
                                    <div>
                                        <h3 class="font-bold text-xl text-[var(--text-main)] mb-1">${a.name}</h3>
                                        <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-${accentColor}-500/20 text-${accentColor}-400 text-xs font-bold uppercase tracking-wide border border-${accentColor}-500/30">
                                            ${typeLabel}
                                        </span>
                                    </div>
                                </div>
                                <button onclick="ui.deleteAccount(event, ${a.id})" class="w-10 h-10 rounded-xl hover:bg-red-500/20 text-[var(--text-muted)] hover:text-red-400 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all border border-transparent hover:border-red-500/50">
                                    <i class="ph-bold ph-trash text-lg"></i>
                                </button>
                            </div>

                            <!-- Stats Grid -->
                            <div class="grid grid-cols-2 gap-4 mb-6">
                                <!-- Saldo -->
                                <div class="col-span-2 p-4 rounded-xl bg-gradient-to-br from-${accentColor}-500/10 to-${accentColor}-600/5 border border-${accentColor}-500/20">
                                    <div class="flex items-center justify-between mb-2">
                                        <span class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">Saldo Attuale</span>
                                        ${profitLoss !== 0 ? `
                                            <span class="flex items-center gap-1 px-2 py-1 rounded-full ${profitLoss >= 0 ? 'bg-green-500/20 text-green-400 border border-green-500/30' : 'bg-red-500/20 text-red-400 border border-red-500/30'} text-xs font-bold">
                                                <i class="ph-fill ph-trend-${profitLoss >= 0 ? 'up' : 'down'}"></i>
                                                ${profitLoss >= 0 ? '+' : ''}${profitPercent}%
                                            </span>
                                        ` : ''}
                                    </div>
                                    <p class="text-3xl font-bold text-${accentColor}-400">${ui.formatCurrency(a.balance)}</p>
                                </div>
                                
                                <!-- Capital Iniziale -->
                                <div class="p-4 rounded-xl bg-white/5 border border-white/10">
                                    <p class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">Capitale</p>
                                    <p class="text-lg font-bold text-[var(--text-main)]">${ui.formatCurrency(a.size)}</p>
                                </div>
                                
                                <!-- P&L -->
                                <div class="p-4 rounded-xl bg-white/5 border border-white/10">
                                    <p class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">P&L</p>
                                    <p class="text-lg font-bold ${profitLoss >= 0 ? 'text-green-400' : 'text-red-400'}">${profitLoss >= 0 ? '+' : ''}${ui.formatCurrency(profitLoss)}</p>
                                </div>
                            </div>

                            ${isChallenge && progress > 0 ? `
                            <!-- Progress Bar Challenge -->
                            <div class="mb-6 p-4 rounded-xl bg-gradient-to-r from-purple-500/10 to-purple-600/5 border border-purple-500/30">
                                <div class="flex items-center justify-between mb-3">
                                    <span class="text-xs font-bold uppercase tracking-wider text-purple-400">Progress Challenge</span>
                                    <span class="text-lg font-bold text-purple-400">${progress.toFixed(1)}%</span>
                                </div>
                                <div class="w-full h-3 bg-[var(--input-bg)] rounded-full overflow-hidden mb-2">
                                    <div class="h-full bg-gradient-to-r from-purple-500 to-purple-600 rounded-full transition-all duration-500 shadow-lg shadow-purple-500/50" style="width: ${progress}%"></div>
                                </div>
                                <div class="flex items-center justify-between">
                                    <span class="text-xs text-[var(--text-muted)]">Target: ${ui.formatCurrency(a.target)}</span>
                                    <span class="text-xs font-bold text-purple-400">${ui.formatCurrency(a.target - a.balance)} mancanti</span>
                                </div>
                            </div>
                            ` : ''}

                            <!-- Azioni -->
                            ${hasPayout ? `
                                <button onclick="ui.openPayoutModal(${a.id})"
                                    class="w-full py-3.5 rounded-xl bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white text-sm font-bold transition-all flex items-center justify-center gap-2 shadow-lg shadow-green-500/30 hover:shadow-green-500/50">
                                    <i class="ph-bold ph-bank text-lg"></i>
                                    <span>Richiedi Payout</span>
                                </button>
                            ` : `
                                <div class="flex items-center justify-center gap-2 py-3.5 rounded-xl bg-${accentColor}-500/10 border border-${accentColor}-500/30">
                                    <i class="ph-fill ph-check-circle text-${accentColor}-400 text-lg"></i>
                                    <span class="text-sm font-bold text-${accentColor}-400">Account Attivo</span>
                                </div>
                            `}
                        </div>`;
                    }).join('')}
                </div>` : `
                <!-- Empty State -->
                <div class="flex flex-col items-center justify-center h-[60vh]">
                    <div class="text-center max-w-lg p-10 rounded-2xl bg-[var(--bg-card)] border border-white/10">
                        <div class="relative mb-6 inline-block">
                            <div class="w-24 h-24 rounded-2xl bg-[var(--accent-blue)]/10 flex items-center justify-center mx-auto">
                                <i class="ph-duotone ph-wallet text-6xl text-[var(--accent-blue)]"></i>
                            </div>
                        </div>
                        <h3 class="text-2xl font-bold text-[var(--text-main)] mb-3">Inizia il Tuo Viaggio</h3>
                        <p class="text-sm text-[var(--text-muted)] mb-8 max-w-sm mx-auto">Aggiungi il tuo primo account di trading per iniziare a monitorare le tue performance</p>
                        <button onclick="ui.openNewAccountModal()" class="px-8 py-4 rounded-xl bg-[var(--accent-blue)] hover:bg-blue-600 text-white font-bold text-base transition-all inline-flex items-center gap-3">
                            <i class="ph-bold ph-plus text-xl"></i>
                            <span>Crea il Tuo Primo Conto</span>
                        </button>
                    </div>
                </div>
                `}
            </div>
        </div>`;
    },

    // --- NEWS ---
    async news() {
        ui.container.innerHTML = `
            <div class="flex flex-col items-center justify-center h-full fade-in w-full">
                <i class="ph-duotone ph-globe-hemisphere-east text-6xl text-[var(--accent-blue)] mb-6 animate-pulse"></i>
                <p class="text-xs font-bold text-[var(--text-muted)] tracking-[0.2em] uppercase">Analisi Mercati...</p>
            </div>`;

        const newsItems = await DataStore.fetchRealNews();
        const filteredNews = ui.newsFilter === 'all' ? newsItems : newsItems.filter(n => n.category === ui.newsFilter);
        const getImpactDot = (impact) => {
            if (impact === 'High') return '<span class="w-2 h-2 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.6)] animate-pulse"></span><span class="text-red-400">High Impact</span>';
            if (impact === 'Medium') return '<span class="w-2 h-2 rounded-full bg-yellow-500"></span><span class="text-yellow-500">Medium</span>';
            return '<span class="w-2 h-2 rounded-full bg-gray-500"></span><span class="text-gray-400">Low</span>';
        };

        const getTabStyle = (cat) => {
            const isActive = ui.newsFilter === cat;
            const base = "flex items-center gap-2 px-5 py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-wider transition-all duration-300 border shadow-sm hover:shadow-md hover:-translate-y-0.5";
            if (isActive) {
                if (cat === 'all') return `${base} bg-white text-black border-white shadow-[0_0_15px_rgba(255,255,255,0.2)] scale-105`;
                if (cat === 'Forex') return `${base} bg-emerald-500 text-white border-emerald-500 shadow-[0_0_15px_rgba(16,185,129,0.3)] scale-105`;
                if (cat === 'Crypto') return `${base} bg-orange-500 text-white border-orange-500 shadow-[0_0_15px_rgba(249,115,22,0.3)] scale-105`;
                if (cat === 'Stocks') return `${base} bg-indigo-500 text-white border-indigo-500 shadow-[0_0_15px_rgba(99,102,241,0.3)] scale-105`;
            }
            return `${base} bg-[var(--bg-card)] text-[var(--text-muted)] border-white/5 hover:bg-white/5 hover:text-white hover:border-white/10`;
        };

        ui.container.innerHTML = `
        <div class="fade-in h-full flex flex-col w-full">
            <div class="flex flex-col xl:flex-row justify-between items-end xl:items-center gap-4 mb-3 pt-2 pb-3 shrink-0 px-2 md:px-4 border-b border-white/5">
                <div>
                    <div class="flex items-center gap-2 mb-1">
                        <div class="w-1.5 h-1.5 bg-[var(--accent-blue)] rounded-full animate-pulse"></div>
                        <h2 class="text-[10px] font-bold tracking-[0.2em] uppercase text-[var(--accent-blue)]">Live Feed</h2>
                    </div>
                    <h1 class="text-3xl font-bold text-[var(--text-main)] tracking-tight">Market Pulse</h1>
                </div>

                <div class="flex gap-3 overflow-x-auto max-w-full pb-2 md:pb-0 custom-scrollbar">
                    <button onclick="ui.newsFilter='all'; ui.news()" class="${getTabStyle('all')}">
                        <i class="ph-fill ph-squares-four text-sm"></i>
                        <span>Tutti</span>
                    </button>
                    <button onclick="ui.newsFilter='Forex'; ui.news()" class="${getTabStyle('Forex')}">
                        <i class="ph-fill ph-currency-dollar text-sm"></i>
                        <span>Forex</span>
                    </button>
                    <button onclick="ui.newsFilter='Crypto'; ui.news()" class="${getTabStyle('Crypto')}">
                        <i class="ph-fill ph-currency-btc text-sm"></i>
                        <span>Crypto</span>
                    </button>
                    <button onclick="ui.newsFilter='Stocks'; ui.news()" class="${getTabStyle('Stocks')}">
                        <i class="ph-fill ph-chart-line-up text-sm"></i>
                        <span>Stocks</span>
                    </button>
                </div>
            </div>

            <div class="flex-1 overflow-y-auto custom-scrollbar px-0 md:px-1 space-y-3 pb-2">
                ${filteredNews.length > 0 ? `
                    ${(() => {
                        const hero = filteredNews[0];
                        return `
                        <a href="${hero.link}" target="_blank" class="group relative block w-full h-[55vh] min-h-[420px] md:rounded-[24px] overflow-hidden mb-3 border-y md:border border-white/10 hover:border-[var(--accent-blue)]/30 transition-all shadow-2xl">
                            <div class="absolute inset-0 bg-cover bg-center transition-transform duration-1000 group-hover:scale-105" style="background-image: url('${hero.image}');"></div>
                            <div class="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-transparent"></div>
                            <div class="absolute bottom-0 left-0 right-0 p-6 md:p-10 flex flex-col items-start gap-3">
                                <div class="flex items-center gap-3">
                                    <div class="flex items-center gap-2 bg-black/40 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10">
                                        <img src="https://www.google.com/s2/favicons?domain=${hero.sourceDomain}&sz=32" class="w-4 h-4 rounded-full" alt="${hero.sourceName}">
                                        <span class="text-[10px] font-bold text-white uppercase tracking-wider">${hero.sourceName}</span>
                                    </div>
                                    <div class="flex items-center gap-1.5 bg-black/40 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/5 text-[10px] font-bold uppercase tracking-wide">
                                        ${getImpactDot(hero.impact)}
                                    </div>
                                </div>
                                <h2 class="text-2xl md:text-5xl font-bold text-white leading-tight max-w-5xl group-hover:text-[var(--accent-blue)] transition-colors text-shadow drop-shadow-md">${hero.title}</h2>
                                <p class="text-sm md:text-base text-gray-300 max-w-3xl line-clamp-2 hidden md:block">${hero.summary}</p>
                            </div>
                        </a>
                        `;
                    })()}

                    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 px-2 md:px-0">
                        ${filteredNews.slice(1).map(n => `
                        <a href="${n.link}" target="_blank" class="flex flex-col bg-[var(--bg-card)] rounded-xl overflow-hidden border border-white/5 hover:border-[var(--accent-blue)]/30 hover:-translate-y-1 hover:shadow-xl transition-all duration-300 group h-full">
                            <div class="h-36 relative overflow-hidden shrink-0">
                                <div class="absolute inset-0 bg-cover bg-center transition-transform duration-700 group-hover:scale-110" style="background-image: url('${n.image}');"></div>
                                <div class="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent opacity-60"></div>
                                <div class="absolute bottom-2 left-3 right-3 flex justify-between items-end">
                                       <div class="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider bg-black/60 backdrop-blur-sm px-2 py-0.5 rounded-md border border-white/10">
                                           ${getImpactDot(n.impact)}
                                       </div>
                                </div>
                            </div>
                            <div class="p-4 flex flex-col flex-1">
                                <div class="flex justify-between items-center mb-2">
                                    <div class="flex items-center gap-1.5 opacity-60">
                                            <img src="https://www.google.com/s2/favicons?domain=${n.sourceDomain}&sz=16" class="w-3 h-3 rounded-full" alt="Source">
                                            <span class="text-[9px] font-bold uppercase tracking-wide">${n.sourceName}</span>
                                    </div>
                                    <span class="text-[9px] font-bold text-[var(--text-muted)]">${new Date(n.pubDate).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</span>
                                </div>
                                <h3 class="text-sm font-bold text-white leading-snug mb-1 line-clamp-3 group-hover:text-[var(--accent-blue)] transition-colors">${n.title}</h3>
                            </div>
                        </a>
                        `).join('')}
                    </div>
                ` : `
                    <div class="flex flex-col items-center justify-center py-20 opacity-50">
                        <i class="ph-duotone ph-newspaper-clipping text-6xl text-[var(--text-muted)] mb-4"></i>
                        <p class="text-lg font-bold text-[var(--text-main)]">Nessuna notizia trovata</p>
                        <p class="text-sm text-[var(--text-muted)]">Abbiamo controllato tutte le fonti. Prova a ricaricare tra poco.</p>
                    </div>
                `}
                <div class="text-center py-4 opacity-30 hover:opacity-100 transition-opacity">
                    <p class="text-[9px] font-bold text-[var(--text-muted)] uppercase tracking-widest">Powered by EazyTrader AI</p>
                </div>
            </div>
        </div>`;
    },

    // --- SETTINGS ---
    settings() {
        const s = DataStore.data.settings;
        const renderTags = (type, items) => items.map(i => `<div class="px-3 py-1.5 rounded-lg bg-[var(--input-bg)] border border-white/5 text-xs font-bold flex items-center gap-2 group">${i}<button onclick="DataStore.updateSetting('${type}', 'remove', '${i}'); ui.settings()" class="hover:text-red-500 transition-colors"><i class="ph-bold ph-x"></i></button></div>`).join('');
        ui.container.innerHTML = `
        <div class="fade-in max-w-4xl mx-auto pb-10">
            <h2 class="text-4xl font-bold tracking-tight mb-8">Impostazioni Avanzate</h2>
            <div class="space-y-6">
                <div class="bg-[var(--bg-card)] border border-white/5 rounded-3xl p-6"><h3 class="text-lg font-bold mb-4 flex items-center gap-2"><i class="ph-duotone ph-currency-circle-dollar text-[var(--accent-blue)]"></i> Asset Preferiti</h3><div class="flex flex-wrap gap-2 mb-4">${renderTags('assets', s.assets)}</div><div class="flex gap-2"><input type="text" id="new-asset" class="bg-[var(--input-bg)] rounded-xl px-4 py-2 text-sm font-bold flex-1 outline-none focus:ring-1 focus:ring-[var(--accent-blue)] transition-all" placeholder="Es. EURUSD"><button onclick="DataStore.updateSetting('assets', 'add', document.getElementById('new-asset').value.toUpperCase()); ui.settings()" class="bg-[var(--accent-blue)] text-white px-4 py-2 rounded-xl font-bold"><i class="ph-bold ph-plus"></i></button></div></div>
                <div class="bg-[var(--bg-card)] border border-white/5 rounded-3xl p-6"><h3 class="text-lg font-bold mb-4 flex items-center gap-2"><i class="ph-duotone ph-strategy text-[var(--accent-blue)]"></i> Strategie</h3><div class="flex flex-wrap gap-2 mb-4">${renderTags('strategies', s.strategies)}</div><div class="flex gap-2"><input type="text" id="new-strat" class="bg-[var(--input-bg)] rounded-xl px-4 py-2 text-sm font-bold flex-1 outline-none focus:ring-1 focus:ring-[var(--accent-blue)] transition-all" placeholder="Es. SMC"><button onclick="DataStore.updateSetting('strategies', 'add', document.getElementById('new-strat').value); ui.settings()" class="bg-[var(--accent-blue)] text-white px-4 py-2 rounded-xl font-bold"><i class="ph-bold ph-plus"></i></button></div></div>
                <div class="bg-[var(--bg-card)] border border-white/5 rounded-3xl p-6"><h3 class="text-lg font-bold mb-4 flex items-center gap-2"><i class="ph-duotone ph-clock text-[var(--accent-blue)]"></i> Sessioni</h3><div class="flex flex-wrap gap-2 mb-4">${renderTags('sessions', s.sessions)}</div><div class="flex gap-2"><input type="text" id="new-sess" class="bg-[var(--input-bg)] rounded-xl px-4 py-2 text-sm font-bold flex-1 outline-none focus:ring-1 focus:ring-[var(--accent-blue)] transition-all" placeholder="Es. New York"><button onclick="DataStore.updateSetting('sessions', 'add', document.getElementById('new-sess').value); ui.settings()" class="bg-[var(--accent-blue)] text-white px-4 py-2 rounded-xl font-bold"><i class="ph-bold ph-plus"></i></button></div></div>
                <div class="bg-[var(--bg-card)] border border-white/5 rounded-3xl p-6 relative overflow-hidden"><div class="absolute inset-0 bg-black/60 backdrop-blur-sm z-10 flex items-center justify-center"><div class="text-center"><div class="w-16 h-16 rounded-full bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center mx-auto mb-3"><i class="ph-bold ph-lock text-3xl text-white"></i></div><p class="text-lg font-bold text-white mb-1">Prossimamente</p><p class="text-xs text-gray-300">Disponibile nella v12.0</p></div></div><h3 class="text-lg font-bold mb-4 flex items-center gap-2"><i class="ph-duotone ph-plugs-connected text-[var(--accent-blue)]"></i> Connessioni Broker</h3><div class="space-y-3 opacity-50"><div class="flex items-center gap-3 p-3 bg-[var(--input-bg)] rounded-xl"><div class="w-10 h-10 rounded-lg bg-blue-500/10 flex items-center justify-center"><i class="ph-fill ph-chart-line text-blue-500"></i></div><div class="flex-1"><p class="text-sm font-bold">TradeLocker</p><p class="text-xs text-[var(--text-muted)]">Sincronizzazione automatica trade</p></div></div><div class="flex items-center gap-3 p-3 bg-[var(--input-bg)] rounded-xl"><div class="w-10 h-10 rounded-lg bg-green-500/10 flex items-center justify-center"><i class="ph-fill ph-trend-up text-green-500"></i></div><div class="flex-1"><p class="text-sm font-bold">MetaTrader 5</p><p class="text-xs text-[var(--text-muted)]">Importa trade da MT5</p></div></div></div></div>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div class="bg-[var(--bg-card)] border border-white/5 rounded-3xl p-6">
                        <h3 class="text-lg font-bold mb-4">Gestione Dati</h3>
                        <div class="space-y-3">
                            <button onclick="ui.openP2PSyncModal()" class="w-full py-3 rounded-xl bg-gradient-to-r from-green-500 to-blue-500 text-white hover:opacity-90 transition-all text-xs font-bold flex items-center justify-center gap-2 shadow-lg">
                                <i class="ph-bold ph-arrows-left-right"></i> Sincronizza altri dispositivi
                            </button>
                            <button onclick="ui.exportData()" class="w-full py-3 rounded-xl bg-[var(--input-bg)] hover:bg-[var(--accent-blue)] hover:text-white transition-all text-xs font-bold flex items-center justify-center gap-2">
                                <i class="ph-bold ph-download-simple"></i> Esporta Backup JSON
                            </button>
                            <div class="relative">
                                <button class="w-full py-3 rounded-xl bg-[var(--input-bg)] hover:bg-[var(--accent-blue)] hover:text-white transition-all text-xs font-bold flex items-center justify-center gap-2">
                                    <i class="ph-bold ph-upload-simple"></i> Importa Backup / Trades
                                </button>
                                <input type="file" onchange="ui.importData(this)" class="absolute inset-0 opacity-0 cursor-pointer">
                            </div>
                            <button onclick="if(confirm('Cancellare TUTTI i dati?')) { localStorage.removeItem('eazytrader_v11'); location.reload(); }" class="w-full py-3 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white transition-all text-xs font-bold flex items-center justify-center gap-2">
                                <i class="ph-bold ph-trash"></i> Reset Totale
                            </button>
                        </div>
                    </div>
                    <div class="bg-[var(--bg-card)] border border-white/5 rounded-3xl p-6">
                        <h3 class="text-lg font-bold mb-4">App</h3>
                        <div class="flex justify-between items-center mb-4">
                            <span class="text-sm font-medium opacity-80">Tema</span>
                            <button onclick="ui.toggleTheme()" class="w-10 h-10 rounded-full bg-[var(--input-bg)] flex items-center justify-center hover:bg-white/20 transition-all">
                                <i class="ph-fill ph-sun-dim"></i>
                            </button>
                        </div>
                        <div class="flex justify-between items-center">
                            <span class="text-sm font-medium opacity-80">Versione</span>
                            <span class="text-xs font-mono font-bold text-[var(--text-muted)]">v1.0.1</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>`;
    },

    // --- SYSTEM HUB (NEW PAGE) ---
    system() {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const syncStatus = GunSync.getStatus();
        
        ui.container.innerHTML = `
                <div class="fade-in max-w-4xl mx-auto pb-10">
                    <h2 class="text-4xl font-bold tracking-tight mb-8">System</h2>
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-6">

                        <!-- Sync Decentralizzato -->
                        <div class="card-apple p-6 col-span-full">
                            <div class="flex items-center justify-between mb-6">
                                <div class="flex items-center gap-4">
                                    <div class="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white shadow-lg">
                                        <i class="ph-fill ph-cloud-arrow-up text-2xl"></i>
                                    </div>
                                    <div>
                                        <h3 class="text-lg font-bold">Sync Decentralizzato</h3>
                                        <p class="text-xs text-[var(--text-muted)]">Sincronizza i tuoi dispositivi senza server centrali</p>
                                    </div>
                                </div>
                                <div class="flex items-center gap-2">
                                    <div id="sync-status-indicator" class="w-3 h-3 rounded-full ${syncStatus.connected ? 'bg-green-500 animate-pulse' : 'bg-red-500'} shadow-lg"></div>
                                    <span class="text-xs font-mono text-[var(--text-muted)]">${syncStatus.connected ? 'Connesso' : 'Offline'}</span>
                                </div>
                            </div>
                            
                            <!-- Info Status -->
                            <div class="grid grid-cols-2 gap-4 mb-6">
                                <div class="glass p-4 rounded-2xl">
                                    <div class="text-xs text-[var(--text-muted)] mb-1">Autenticazione</div>
                                    <div class="font-bold flex items-center gap-2">
                                        ${syncStatus.authenticated ? '<i class="ph-fill ph-check-circle text-green-500"></i> Attiva' : '<i class="ph-fill ph-x-circle text-red-500"></i> Non attiva'}
                                    </div>
                                </div>
                                <div class="glass p-4 rounded-2xl">
                                    <div class="text-xs text-[var(--text-muted)] mb-1">Relay Peers</div>
                                    <div class="font-bold">${syncStatus.peers || 0} nodi</div>
                                </div>
                                ${syncStatus.publicKey ? `
                                <div class="glass p-4 rounded-2xl col-span-full">
                                    <div class="text-xs text-[var(--text-muted)] mb-1">Chiave Pubblica</div>
                                    <div class="font-mono text-xs break-all">${syncStatus.publicKey}</div>
                                </div>
                                ` : ''}
                            </div>
                            
                            <!-- Actions -->
                            <div class="flex flex-col sm:flex-row gap-3">
                                ${!syncStatus.authenticated ? `
                                    <button onclick="ui.showGenerateQR()" class="flex-1 btn-primary py-3 rounded-2xl font-bold flex items-center justify-center gap-2 bg-gradient-to-r from-blue-500 to-cyan-500 hover:shadow-xl transition-all">
                                        <i class="ph-bold ph-qr-code"></i>
                                        Collega Nuovo Dispositivo
                                    </button>
                                    <button onclick="ui.showScanQR()" class="flex-1 btn-primary py-3 rounded-2xl font-bold flex items-center justify-center gap-2 bg-gradient-to-r from-purple-500 to-pink-500 hover:shadow-xl transition-all">
                                        <i class="ph-bold ph-camera"></i>
                                        Scansiona per Collegare
                                    </button>
                                ` : `
                                    <button onclick="ui.manualSync()" class="flex-1 btn-primary py-3 rounded-2xl font-bold flex items-center justify-center gap-2 bg-gradient-to-r from-green-500 to-emerald-500 hover:shadow-xl transition-all">
                                        <i class="ph-bold ph-arrows-clockwise"></i>
                                        Sincronizza Ora
                                    </button>
                                    <button onclick="ui.disconnectSync()" class="flex-1 btn-secondary py-3 rounded-2xl font-bold flex items-center justify-center gap-2 border-2 border-red-500/30 text-red-500 hover:bg-red-500/10 transition-all">
                                        <i class="ph-bold ph-sign-out"></i>
                                        Disconnetti
                                    </button>
                                `}
                            </div>
                            
                            <!-- Info E2EE -->
                            <div class="mt-6 p-4 rounded-2xl bg-blue-500/5 border border-blue-500/20">
                                <div class="flex items-start gap-3">
                                    <i class="ph-fill ph-shield-check text-blue-500 text-xl mt-0.5"></i>
                                    <div class="text-xs text-[var(--text-muted)]">
                                        <strong class="text-blue-500">Crittografia End-to-End:</strong> I tuoi dati sono criptati localmente prima di lasciare il dispositivo. I relay peers non possono leggere le tue informazioni.
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div onclick="router.navigate('accounts')" class="card-apple p-6 flex items-center justify-between cursor-pointer hover:border-[var(--accent-blue)]/50">
                            <div class="flex items-center gap-4">
                                <div class="w-12 h-12 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-500">
                                    <i class="ph-fill ph-bank text-2xl"></i>
                                </div>
                                <div>
                                    <h3 class="text-lg font-bold">Gestione Conti</h3>
                                    <p class="text-xs text-[var(--text-muted)]">Crea e monitora gli account.</p>
                                </div>
                            </div>
                            <i class="ph-bold ph-caret-right text-lg text-[var(--text-muted)]"></i>
                        </div>

                        <div onclick="router.navigate('settings')" class="card-apple p-6 flex items-center justify-between cursor-pointer hover:border-purple-500/50">
                            <div class="flex items-center gap-4">
                                <div class="w-12 h-12 rounded-xl bg-purple-500/10 flex items-center justify-center text-purple-500">
                                    <i class="ph-fill ph-gear text-2xl"></i>
                                </div>
                                <div>
                                    <h3 class="text-lg font-bold">Impostazioni Avanzate</h3>
                                    <p class="text-xs text-[var(--text-muted)]">Gestione asset, strategie e dati.</p>
                                </div>
                            </div>
                            <i class="ph-bold ph-caret-right text-lg text-[var(--text-muted)]"></i>
                        </div>

                        <div onclick="ui.toggleTheme()" class="card-apple p-6 flex items-center justify-between cursor-pointer hover:border-yellow-500/50">
                            <div class="flex items-center gap-4">
                                <div class="w-12 h-12 rounded-xl bg-yellow-500/10 flex items-center justify-center text-yellow-500">
                                    <i class="ph-fill ${isDark ? 'ph-sun-dim' : 'ph-moon'} text-2xl"></i>
                                </div>
                                <div>
                                    <h3 class="text-lg font-bold">Modalità ${isDark ? 'Giorno' : 'Notte'}</h3>
                                    <p class="text-xs text-[var(--text-muted)]">Passa al tema ${isDark ? 'chiaro' : 'scuro'}.</p>
                                </div>
                            </div>
                            <span class="text-xs font-bold uppercase text-[var(--accent-blue)]">Switch</span>
                        </div>
                    </div>
                </div>`;
        
        // Setup listener per aggiornamenti stato connessione
        GunSync.onConnectionChange((connected, authenticated) => {
            const indicator = document.getElementById('sync-status-indicator');
            if (indicator) {
                indicator.className = `w-3 h-3 rounded-full shadow-lg ${connected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`;
            }
        });
    },

    toastTimeout: null,
    showToast(msg) { /* Toast disabilitati */ },
    
    // Auto-sync management
    autoSyncInterval: null,
    startAutoSync() {
        if (this.autoSyncInterval) clearInterval(this.autoSyncInterval);
        const interval = DataStore.data.settings.syncInterval || 300000; // default 5 min
        this.autoSyncInterval = setInterval(() => {
            this.syncBrokerTrades(true); // silent sync
        }, interval);
    },
    stopAutoSync() {
        if (this.autoSyncInterval) {
            clearInterval(this.autoSyncInterval);
            this.autoSyncInterval = null;
        }
    },
    async syncBrokerTrades(silent = false) {
        try {
            const results = await DataStore.syncTradesFromBrokers();
            
            // Ricarica la pagina corrente se siamo su journal/dashboard
            if (router.currentPage === 'journal') router.journal();
            if (router.currentPage === 'dashboard') router.dashboard();
            if (router.currentPage === 'accounts') router.accounts();
            
            return results;
        } catch (e) {
            console.error('Sync error:', e);
            return { success: [], errors: [{ broker: 'General', error: e.message }] };
        }
    },
    
    // Calendar logic
    changeCalendarMonth(delta) { ui.currentCalendarMonth.setMonth(ui.currentCalendarMonth.getMonth() + delta); ui.renderCalendar(); },
    renderCalendar() {
        const now = ui.currentCalendarMonth; const year = now.getFullYear(); const month = now.getMonth(); const monthNames = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
        const monthYearEl = document.getElementById('cal-month-year'); if (!monthYearEl) return; monthYearEl.innerText = `${monthNames[month]} ${year}`;
        const firstDay = new Date(year, month, 1); const lastDay = new Date(year, month + 1, 0); const daysInMonth = lastDay.getDate(); let startDayIndex = firstDay.getDay() - 1; if (startDayIndex === -1) startDayIndex = 6;
        const grid = document.getElementById('calendar-grid'); if (!grid) return; 
        
        // Ottimizzazione: crea un fragment per ridurre i reflow
        const fragment = document.createDocumentFragment();
        for (let i = 0; i < startDayIndex; i++) { fragment.appendChild(document.createElement('div')); }
        
        const today = new Date(); const todayStr = today.toDateString();
        const allTrades = DataStore.data.trades;
        
        // Ottimizzazione: precalcola i trade raggruppati per data
        const tradesByDate = {};
        allTrades.forEach(t => {
            const dateKey = t.date.split('T')[0];
            if (!tradesByDate[dateKey]) tradesByDate[dateKey] = [];
            tradesByDate[dateKey].push(t);
        });
        
        for (let i = 1; i <= daysInMonth; i++) {
            const dayDate = new Date(year, month, i); 
            const dateStr = dayDate.toISOString().split('T')[0]; 
            const dayEl = document.createElement('div'); 
            dayEl.className = 'calendar-day text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-main)]'; 
            dayEl.textContent = i;
            if (todayStr === dayDate.toDateString()) dayEl.classList.add('today');
            
            const dayTrades = tradesByDate[dateStr];
            if (dayTrades && dayTrades.length > 0) { 
                const netPnl = dayTrades.reduce((acc, t) => acc + parseFloat(t.pnl || 0), 0); 
                const dot = document.createElement('div'); 
                dot.className = 'cal-dot ' + (netPnl >= 0 ? 'bg-green-500' : 'bg-red-500'); 
                dayEl.appendChild(dot); 
            }
            dayEl.onclick = () => ui.openDayDetails(dateStr); 
            fragment.appendChild(dayEl);
        }
        grid.innerHTML = '';
        grid.appendChild(fragment);
    },
    openDayDetails(dateStr) {
        const trades = DataStore.data.trades.filter(t => t.date.startsWith(dateStr)); 
        const modal = document.getElementById('modal-day'); 
        
        modal.innerHTML = ui.renderDayModalContent(dateStr, trades);
        ui.openModal('modal-day');
    },
    
    renderDayModalContent(dateStr, trades) {
        const totalDailyPnl = trades.reduce((acc, t) => acc + parseFloat(t.pnl || 0), 0);
        const winTrades = trades.filter(t => t.type !== 'payout' && parseFloat(t.pnl || 0) > 0).length;
        const lossTrades = trades.filter(t => t.type !== 'payout' && parseFloat(t.pnl || 0) < 0).length;
        const winRate = trades.length > 0 ? ((winTrades / (winTrades + lossTrades)) * 100).toFixed(0) : 0;
        
        const date = new Date(dateStr);
        const dayName = date.toLocaleDateString('it-IT', { weekday: 'long' });
        const formattedDate = date.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
        
        let summaryHTML = '';
        if (trades.length > 0) { 
            summaryHTML = `
                <div class="grid grid-cols-3 gap-3 mb-6">
                    <div class="bg-gradient-to-br from-blue-500/10 to-blue-500/5 border border-blue-500/20 p-4 rounded-2xl text-center">
                        <div class="w-10 h-10 rounded-xl bg-blue-500/20 flex items-center justify-center mx-auto mb-2">
                            <i class="ph-bold ph-chart-line text-xl text-blue-400"></i>
                        </div>
                        <p class="text-2xl font-bold ${totalDailyPnl >= 0 ? 'text-green-400' : 'text-red-400'}">${ui.formatCurrency(totalDailyPnl)}</p>
                        <p class="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider mt-1">P&L Giornaliero</p>
                    </div>
                    <div class="bg-gradient-to-br from-purple-500/10 to-purple-500/5 border border-purple-500/20 p-4 rounded-2xl text-center">
                        <div class="w-10 h-10 rounded-xl bg-purple-500/20 flex items-center justify-center mx-auto mb-2">
                            <i class="ph-bold ph-trend-up text-xl text-purple-400"></i>
                        </div>
                        <p class="text-2xl font-bold text-[var(--text-main)]">${trades.length}</p>
                        <p class="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider mt-1">Trades Totali</p>
                    </div>
                    <div class="bg-gradient-to-br from-green-500/10 to-green-500/5 border border-green-500/20 p-4 rounded-2xl text-center">
                        <div class="w-10 h-10 rounded-xl bg-green-500/20 flex items-center justify-center mx-auto mb-2">
                            <i class="ph-bold ph-percent text-xl text-green-400"></i>
                        </div>
                        <p class="text-2xl font-bold text-[var(--text-main)]">${winRate}%</p>
                        <p class="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider mt-1">Win Rate</p>
                    </div>
                </div>
            `; 
        }
        
        const tradeList = trades.length === 0 
            ? `<div class="flex flex-col items-center justify-center py-16">
                    <div class="w-20 h-20 rounded-full bg-white/5 flex items-center justify-center mb-4">
                        <i class="ph-duotone ph-ghost text-5xl text-[var(--text-muted)]"></i>
                    </div>
                    <p class="text-sm text-[var(--text-muted)] font-medium">Nessuna attività registrata</p>
                    <p class="text-xs text-[var(--text-muted)] opacity-60 mt-1">Non ci sono trade in questa giornata</p>
                </div>` 
            : `<div class="space-y-2">${trades.map(t => {
                const isPayout = t.type === 'payout';
                const pnlValue = parseFloat(t.pnl || 0);
                const pnlDisplay = isPayout ? `-${ui.formatCurrency(Math.abs(t.pnl))}` : ui.formatCurrency(t.pnl);
                const pnlColor = isPayout || pnlValue < 0 ? 'red' : 'green';
                const assetDisplay = isPayout ? 'PAYOUT' : t.asset;
                const strategyDisplay = isPayout ? 'Prelievo fondi' : t.strategy || 'Nessuna strategia';
                const directionIcon = t.direction === 'LONG' ? 'ph-arrow-up' : t.direction === 'SHORT' ? 'ph-arrow-down' : 'ph-minus';
                const directionColor = t.direction === 'LONG' ? 'text-green-400' : t.direction === 'SHORT' ? 'text-red-400' : 'text-gray-400';

                return `<div class="bg-white/5 hover:bg-white/8 border border-white/10 p-4 rounded-xl flex items-center gap-4 transition-all group cursor-pointer">
                            <div class="w-12 h-12 rounded-xl bg-gradient-to-br from-${pnlColor}-500/20 to-${pnlColor}-500/5 border border-${pnlColor}-500/30 flex items-center justify-center flex-shrink-0">
                                <i class="ph-bold ${directionIcon} text-xl ${directionColor}"></i>
                            </div>
                            <div class="flex-1 min-w-0">
                                <div class="flex items-center gap-2 mb-1">
                                    <span class="font-bold text-sm text-[var(--text-main)]">${assetDisplay}</span>
                                    ${!isPayout ? `<span class="text-[10px] px-2 py-0.5 rounded-md bg-${pnlColor}-500/10 text-${pnlColor}-400 font-bold uppercase">${t.direction}</span>` : ''}
                                </div>
                                <p class="text-xs text-[var(--text-muted)] truncate">${strategyDisplay}</p>
                            </div>
                            <div class="text-right flex-shrink-0">
                                <div class="font-mono font-bold text-lg ${pnlColor === 'red' ? 'text-red-400' : 'text-green-400'}">${pnlDisplay}</div>
                                ${t.rrr ? `<div class="text-[10px] text-[var(--text-muted)] font-medium">RRR: ${t.rrr}</div>` : ''}
                            </div>
                        </div>`;
            }).join('')}</div>`;

        return `
            <div class="absolute inset-0 bg-black/30 backdrop-blur-md transition-opacity duration-300" onclick="ui.closeModals()"></div>
            <div class="relative bg-[var(--bg-card)] rounded-[32px] overflow-hidden shadow-2xl transform transition-all scale-100 flex flex-col" style="width: 750px; max-height: 90vh;">
                
                <!-- Header con Gradient -->
                <div class="relative px-8 py-6 border-b border-white/5">
                    <div class="absolute inset-0 bg-gradient-to-r from-blue-500/10 via-purple-500/10 to-blue-500/10 opacity-50"></div>
                    <div class="relative flex items-center justify-between">
                        <div>
                            <h3 class="text-2xl font-bold text-[var(--text-main)] capitalize">${dayName}</h3>
                            <p class="text-sm text-[var(--text-muted)] font-medium mt-1">${formattedDate}</p>
                        </div>
                        <button onclick="ui.closeModals()" class="group w-11 h-11 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center transition-all text-[var(--text-muted)] hover:text-[var(--text-main)]">
                            <i class="ph-bold ph-x text-xl group-hover:rotate-90 transition-transform"></i>
                        </button>
                    </div>
                </div>

                <!-- Content -->
                <div class="flex-1 overflow-y-auto custom-scrollbar px-8 py-6">
                    ${summaryHTML}
                    
                    ${trades.length > 0 ? `
                        <div class="mb-3">
                            <h4 class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2">
                                <i class="ph-bold ph-list-bullets"></i>
                                Lista Trade
                            </h4>
                        </div>
                    ` : ''}
                    
                    ${tradeList}
                </div>

            </div>
        `;
    },

    // --- CHART ---
    renderChart(trades) {
        const ctx = document.getElementById('equityChart'); if (!ctx) return;
        if (window.myEquityChart) { window.myEquityChart.destroy(); window.myEquityChart = null; }
        const sorted = [...trades].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        let runningBalance = 0; let dataPoints = [];
        if (sorted.length > 0) {
            const firstDate = new Date(sorted[0].date).getTime();
            dataPoints.push({ x: firstDate - 86400000, y: 0 });
            sorted.forEach(t => { runningBalance += parseFloat(t.pnl || 0); dataPoints.push({ x: new Date(t.date).getTime(), y: runningBalance }); });
        } else {
            const now = Date.now(); dataPoints.push({ x: now - 86400000, y: 0 }); dataPoints.push({ x: now, y: 0 });
        }
        const isPositive = runningBalance >= 0;
        const color = isPositive ? '#22c55e' : '#ef4444';
        const bgGradientStart = isPositive ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.3)';
        const bgGradientStop = isPositive ? 'rgba(34, 197, 94, 0)' : 'rgba(239, 68, 68, 0)';

        window.myEquityChart = new Chart(ctx, {
            type: 'line',
            data: { datasets: [{ label: 'Cumulative P&L', data: dataPoints, borderColor: color, backgroundColor: (context) => { const ctx = context.chart.ctx; const gradient = ctx.createLinearGradient(0, 0, 0, 300); gradient.addColorStop(0, bgGradientStart); gradient.addColorStop(1, bgGradientStop); return gradient; }, borderWidth: 2, tension: 0.2, fill: true, pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: color }] },
            options: { responsive: true, maintainAspectRatio: false, animation: { duration: 400 }, plugins: { legend: { display: false }, tooltip: { mode: 'index', intersect: false, callbacks: { label: function (context) { return ui.formatCurrency(context.parsed.y); } } } }, interaction: { mode: 'nearest', axis: 'x', intersect: false }, scales: { x: { type: 'linear', display: false }, y: { display: true, position: 'right', grid: { color: 'rgba(255,255,255,0.05)', drawBorder: false }, ticks: { color: '#86868B', font: { family: '-apple-system', size: 10 }, callback: function (value) { return value.toFixed(0); } } } } }
        });
    },

    // --- REVIEW ---
    review() {
        const allReviews = DataStore.data.reviews.sort((a, b) => new Date(b.date) - new Date(a.date));
        const weekly = allReviews.filter(r => r.type === 'weekly');
        const daily = allReviews.filter(r => r.type === 'daily');
        const goals = DataStore.data.weeklyGoals || [];
        const now = new Date(); const startOfWeek = new Date(now); const day = startOfWeek.getDay() || 7; if (day !== 1) startOfWeek.setHours(-24 * (day - 1)); startOfWeek.setHours(0, 0, 0, 0);

        const weeklyTrades = DataStore.data.trades.filter(t => new Date(t.date) >= startOfWeek && t.status === 'executed');
        const missedTradesCount = DataStore.data.trades.filter(t => new Date(t.date) >= startOfWeek && t.status === 'missed').length;
        const weeklyPnl = weeklyTrades.reduce((acc, t) => acc + (parseFloat(t.pnl) || 0), 0);
        const executedTradesForStats = weeklyTrades.filter(t => t.type !== 'payout');
        const winCount = executedTradesForStats.filter(t => (parseFloat(t.pnl) || 0) > 0).length;
        const totalCount = executedTradesForStats.length;
        const winRate = totalCount ? ((winCount / totalCount) * 100).toFixed(1) : 0;
        const bestTrade = executedTradesForStats.length > 0 ? [...executedTradesForStats].sort((a, b) => (parseFloat(b.pnl) || 0) - (parseFloat(a.pnl) || 0))[0] : null;

        const limit = 3;
        const visibleWeekly = ui.reviewState.showAllWeekly ? weekly : weekly.slice(0, limit);
        const visibleDaily = ui.reviewState.showAllDaily ? daily : daily.slice(0, limit);
        const activeTab = ui.reviewState.reviewTab || 'daily';

        ui.container.innerHTML = `
        <div class="fade-in h-full flex flex-col lg:flex-row gap-6">
            <!-- Main Content -->
            <div class="flex-1 flex flex-col min-w-0">
                <!-- Header with Tabs and Button -->
                <div class="flex flex-col gap-4 mb-8 pb-6 border-b border-white/5">
                    <!-- Title and Tabs Row -->
                    <div class="flex items-end justify-between gap-8">
                        <div class="flex-1">
                            <h2 class="text-3xl md:text-4xl font-bold tracking-tight mb-4">Revisioni</h2>
                            <p class="text-xs text-[var(--text-muted)] font-bold uppercase tracking-widest mb-4">Analizza i tuoi progressi</p>
                            <!-- Tabs -->
                            <div class="flex gap-2">
                                <button onclick="ui.switchReviewTab('daily')" class="px-4 py-2 rounded-lg font-bold text-xs uppercase tracking-wide transition-all ${activeTab === 'daily' ? 'bg-[var(--accent-blue)] text-white shadow-lg' : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-white/5'}">
                                    <i class="ph-bold ph-notebook mr-1.5"></i>Giornaliere
                                </button>
                                <button onclick="ui.switchReviewTab('weekly')" class="px-4 py-2 rounded-lg font-bold text-xs uppercase tracking-wide transition-all ${activeTab === 'weekly' ? 'bg-[var(--accent-blue)] text-white shadow-lg' : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-white/5'}">
                                    <i class="ph-bold ph-calendar mr-1.5"></i>Settimanali
                                </button>
                            </div>
                        </div>
                        <!-- Button Right aligned -->
                        <button onclick="ui.editReview()" class="bg-[var(--accent-blue)] text-white px-4 py-2 rounded-xl font-bold hover:opacity-90 transition-opacity flex items-center gap-2">
                            <i class="ph-bold ph-plus"></i>Nuovo
                        </button>
                    </div>
                </div>

                <!-- Content -->
                <div class="flex-1 overflow-y-auto custom-scrollbar">
                    ${activeTab === 'weekly' ? `
                        <!-- Weekly Section -->
                        <div class="space-y-4 pb-6">
                            ${visibleWeekly.length > 0 ? `
                                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    ${visibleWeekly.map(r => ui.renderCompactReviewCard(r, null, 'weekly')).join('')}
                                </div>
                                ${weekly.length > limit ? `
                                    <div class="flex justify-center pt-2">
                                        <button onclick="ui.toggleReviewLimit('weekly')" class="px-4 py-2 bg-white/5 hover:bg-white/10 rounded-lg font-bold text-xs text-[var(--accent-blue)] transition-all">
                                            ${ui.reviewState.showAllWeekly ? '↑ Meno' : '↓ Tutte (' + weekly.length + ')'}
                                        </button>
                                    </div>
                                ` : ''}
                            ` : `
                                <div class="flex flex-col items-center justify-center py-12 text-center opacity-50">
                                    <i class="ph-duotone ph-calendar text-4xl mb-3 text-[var(--text-muted)]"></i>
                                    <p class="text-sm font-bold text-[var(--text-main)]">Nessuna revisione settimanale</p>
                                    <p class="text-xs text-[var(--text-muted)] mt-1">Creane una nuova</p>
                                </div>
                            `}
                        </div>
                    ` : `
                        <!-- Daily Section -->
                        <div class="space-y-3 pb-6">
                            ${visibleDaily.length > 0 ? `
                                <div class="space-y-3">
                                    ${visibleDaily.map((r, i) => { const trueCount = daily.length - i; return ui.renderCompactReviewCard(r, trueCount, 'daily'); }).join('')}
                                </div>
                                ${daily.length > limit ? `
                                    <div class="flex justify-center pt-2">
                                        <button onclick="ui.toggleReviewLimit('daily')" class="px-4 py-2 bg-white/5 hover:bg-white/10 rounded-lg font-bold text-xs text-[var(--accent-blue)] transition-all">
                                            ${ui.reviewState.showAllDaily ? '↑ Meno' : '↓ Tutti (' + daily.length + ')'}
                                        </button>
                                    </div>
                                ` : ''}
                            ` : `
                                <div class="flex flex-col items-center justify-center py-12 text-center opacity-50">
                                    <i class="ph-duotone ph-notebook text-4xl mb-3 text-[var(--text-muted)]"></i>
                                    <p class="text-sm font-bold text-[var(--text-main)]">Nessun diario giornaliero</p>
                                    <p class="text-xs text-[var(--text-muted)] mt-1">Creane uno nuovo</p>
                                </div>
                            `}
                        </div>
                    `}
                </div>
            </div>

            <!-- Right Sidebar -->
            <div class="lg:w-80 flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
                <!-- Performance Stats -->
                <div class="bg-[var(--bg-card)] border border-white/5 rounded-2xl p-5">
                    <div class="flex items-center gap-2 mb-4">
                        <i class="ph-bold ph-chart-bar text-[var(--accent-blue)] text-xl"></i>
                        <h3 class="text-sm font-bold text-[var(--text-main)]">Performance Settimanale</h3>
                    </div>
                    <div class="space-y-4">
                        <div class="p-4 rounded-xl bg-gradient-to-br from-${weeklyPnl >= 0 ? 'green' : 'red'}-500/10 to-transparent border border-${weeklyPnl >= 0 ? 'green' : 'red'}-500/20">
                            <p class="text-xs text-[var(--text-muted)] font-bold uppercase mb-2">P&L Totale</p>
                            <p class="text-3xl font-bold tracking-tight ${weeklyPnl >= 0 ? 'text-green-400' : 'text-red-400'}">${ui.formatCurrency(weeklyPnl)}</p>
                        </div>
                        <div class="grid grid-cols-3 gap-3">
                            <div class="bg-white/5 rounded-xl p-3 text-center border border-white/10">
                                <p class="text-lg font-bold text-[var(--text-main)]">${winRate}%</p>
                                <p class="text-[10px] text-[var(--text-muted)] font-bold mt-1">Win Rate</p>
                            </div>
                            <div class="bg-white/5 rounded-xl p-3 text-center border border-white/10">
                                <p class="text-lg font-bold text-[var(--text-main)]">${totalCount}</p>
                                <p class="text-[10px] text-[var(--text-muted)] font-bold mt-1">Trades</p>
                            </div>
                            <div class="bg-white/5 rounded-xl p-3 text-center border border-white/10">
                                <p class="text-lg font-bold text-[var(--text-main)]">${missedTradesCount}</p>
                                <p class="text-[10px] text-[var(--text-muted)] font-bold mt-1">Missed</p>
                            </div>
                        </div>
                        ${bestTrade ? `
                            <div onclick="ui.showTradeDetail(${bestTrade.id})" class="p-4 rounded-xl bg-gradient-to-br from-yellow-500/10 to-transparent border border-yellow-500/30 cursor-pointer hover:bg-yellow-500/20 transition-all group">
                                <div class="flex items-center gap-2 mb-2">
                                    <i class="ph-fill ph-trophy text-yellow-400 text-lg"></i>
                                    <p class="text-xs font-bold uppercase text-yellow-400">Best Trade</p>
                                </div>
                                <div class="flex justify-between items-center gap-2">
                                    <span class="text-base font-bold text-white">${bestTrade.asset}</span>
                                    <span class="text-green-400 font-mono font-bold text-base">${ui.formatCurrency(bestTrade.pnl)}</span>
                                </div>
                            </div>
                        ` : ''}
                    </div>
                </div>
            </div>
        </div>`;

        // Initialize tab state if not exists
        if (!ui.reviewState) ui.reviewState = { showAllWeekly: false, showAllDaily: false, reviewTab: 'weekly' };
    },
    switchReviewTab(tab) { if (!ui.reviewState) ui.reviewState = {}; ui.reviewState.reviewTab = tab; router.review(); },
    toggleReviewLimit(type) { if (type === 'weekly') ui.reviewState.showAllWeekly = !ui.reviewState.showAllWeekly; if (type === 'daily') ui.reviewState.showAllDaily = !ui.reviewState.showAllDaily; router.review(); },
    
    renderCompactReviewCard(r, number, type) {
        const isWeekly = r.type === 'weekly';
        const statusLabel = r.status === 'completed' ? '✓' : '○';
        const statusLabelColor = r.status === 'completed' ? 'text-green-400' : 'text-yellow-400';
        
        return `
        <div onclick="ui.viewReview(${r.id})" class="group bg-[var(--bg-card)] hover:bg-[var(--input-bg)] border border-white/5 hover:border-[var(--accent-blue)]/30 p-3 rounded-xl cursor-pointer transition-all duration-300 relative overflow-hidden hover:shadow-lg hover:shadow-blue-500/10">
            <div class="relative z-10 flex flex-col">
                <!-- Header compatto -->
                <div class="flex items-start justify-between gap-2 mb-2">
                    <div class="flex items-center gap-1.5 min-w-0">
                        ${number ? `<div class="bg-[var(--accent-blue)] text-white text-[9px] font-extrabold w-5 h-5 rounded-full flex items-center justify-center shrink-0">#${number}</div>` : ''}
                        <span class="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded ${isWeekly ? 'bg-blue-500/15 text-blue-400' : 'bg-purple-500/15 text-purple-400'} shrink-0">${isWeekly ? '📅' : '📝'}</span>
                    </div>
                    <span class="text-[10px] font-bold ${statusLabelColor} shrink-0">${statusLabel}</span>
                </div>
                
                <!-- Date compatta -->
                <p class="text-[9px] text-[var(--text-muted)] font-bold mb-1.5 line-clamp-1">
                    ${new Date(r.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: '2-digit' })}
                </p>
                
                <!-- Content -->
                <p class="text-xs text-[var(--text-main)] leading-tight line-clamp-2 opacity-90 group-hover:opacity-100 mb-2">
                    ${r.generalNote || '<span class="italic opacity-30">Nessuna nota...</span>'}
                </p>
                
                <!-- Bad trades section -->
                ${(isWeekly && r.bad) ? `
                    <div class="text-[9px] text-red-300 bg-red-500/5 rounded p-1.5 mb-2 line-clamp-1 border-l-2 border-red-500/30">
                        ${r.bad}
                    </div>
                ` : ''}
                
                <!-- Mood or Status -->
                <div class="flex items-center justify-between pt-1.5 border-t border-white/5">
                    ${r.status === 'completed' ? `
                        <div class="flex items-center gap-1.5">

                            <span class="text-[8px] font-bold uppercase tracking-wider text-[var(--text-muted)]">${r.mood === 'pessimista' ? 'Pessimista' : r.mood === 'ottimista' ? 'Ottimista' : 'Neutro'}</span>
                        </div>
                    ` : `
                        <span class="text-[8px] font-bold uppercase tracking-wider text-yellow-400">○ Bozza</span>
                    `}
                    <i class="ph-bold ph-caret-right text-[9px] text-[var(--text-muted)] group-hover:text-[var(--accent-blue)] transition-colors"></i>
                </div>
            </div>
        </div>`;
    },
    
    renderModernReviewCard(r, number, type) {
        const isWeekly = r.type === 'weekly';
        const statusColor = r.status === 'completed' ? 'bg-green-500/10 border-green-500/20' : 'bg-yellow-500/10 border-yellow-500/20';
        const statusLabel = r.status === 'completed' ? '✓ Completato' : '○ Bozza';
        const statusLabelColor = r.status === 'completed' ? 'text-green-400' : 'text-yellow-400';
        
        return `
        <div onclick="ui.viewReview(${r.id})" class="group bg-[var(--bg-card)] hover:bg-[var(--input-bg)] border border-white/5 hover:border-[var(--accent-blue)]/30 p-5 rounded-2xl cursor-pointer transition-all duration-300 relative overflow-hidden hover:shadow-lg hover:shadow-blue-500/10">
            <!-- Background accent -->
            <div class="absolute top-0 right-0 w-24 h-24 opacity-5 pointer-events-none ${isWeekly ? 'bg-gradient-to-bl from-blue-500' : 'bg-gradient-to-bl from-purple-500'} rounded-full blur-2xl"></div>
            
            <div class="relative z-10 flex flex-col h-full">
                <!-- Header -->
                <div class="flex items-start justify-between mb-4 pb-4 border-b border-white/5">
                    <div class="flex items-center gap-2">
                        ${number ? `<div class="bg-[var(--accent-blue)] text-white text-[10px] font-extrabold w-6 h-6 rounded-full flex items-center justify-center">#${number}</div>` : ''}
                        <span class="text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded ${isWeekly ? 'bg-blue-500/15 text-blue-400' : 'bg-purple-500/15 text-purple-400'}">${isWeekly ? '📅 Settimanale' : '📝 Giornaliero'}</span>
                    </div>
                    <span class="text-[10px] font-bold ${statusLabelColor}">${statusLabel}</span>
                </div>
                
                <!-- Date -->
                <div class="text-[10px] text-[var(--text-muted)] font-bold uppercase tracking-wider mb-3">
                    ${new Date(r.date).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                </div>
                
                <!-- Content -->
                <p class="text-sm text-[var(--text-main)] leading-relaxed line-clamp-3 opacity-90 group-hover:opacity-100 mb-3 flex-grow">
                    ${r.generalNote || '<span class="italic opacity-30">Nessuna nota...</span>'}
                </p>
                
                <!-- Bad trades section for weekly -->
                ${(isWeekly && r.bad) ? `
                    <div class="mt-3 pt-3 border-t border-red-500/10 bg-red-500/5 rounded-lg p-3 -mx-5 px-5">
                        <span class="text-[9px] font-bold uppercase text-red-400 flex items-center gap-1 mb-1">
                            <i class="ph-bold ph-warning"></i> Errori Principali
                        </span>
                        <p class="text-xs text-red-300 line-clamp-2 font-medium">${r.bad}</p>
                    </div>
                ` : ''}
                
                <!-- Mood or Status -->
                <div class="mt-3 pt-3 border-t border-white/5 flex items-center justify-between">
                    ${r.status === 'completed' ? `
                        <div class="flex items-center gap-2">

                            <span class="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">${r.mood === 'pessimista' ? 'Pessimista' : r.mood === 'ottimista' ? 'Ottimista' : 'Neutro'}</span>
                        </div>
                    ` : `
                        <span class="text-[10px] font-bold uppercase tracking-wider text-yellow-400">○ In Bozza</span>
                    `}
                    <i class="ph-bold ph-caret-right text-[var(--text-muted)] group-hover:text-[var(--accent-blue)] transition-colors"></i>
                </div>
            </div>
        </div>`;
    },

    renderMinimalReviewCard(r, number) { return `<div onclick="ui.viewReview(${r.id})" class="group bg-[var(--bg-card)] hover:bg-[var(--input-bg)] border border-transparent hover:border-white/5 p-5 rounded-2xl cursor-pointer transition-all relative overflow-hidden"><div class="flex justify-between items-start gap-4 relative z-10"><div class="flex-1"><div class="flex items-center mb-2">${number ? `<div class="bg-[var(--text-main)] text-[var(--bg-body)] text-[10px] font-extrabold w-6 h-6 rounded-full flex items-center justify-center shadow-md mr-3 shrink-0">#${number}</div>` : ''}<span class="text-[10px] font-bold uppercase tracking-wide text-blue-500 mr-2">${r.type === 'weekly' ? 'Weekly' : 'Daily'}</span><span class="text-[10px] font-bold text-[var(--text-muted)]">• ${new Date(r.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}</span>${r.status !== 'completed' ? '<span class="ml-2 px-1.5 py-0.5 rounded bg-yellow-500/20 text-yellow-500 text-[9px] font-bold uppercase">Bozza</span>' : ''}</div><p class="text-sm text-[var(--text-main)] leading-relaxed line-clamp-2 opacity-90 group-hover:opacity-100 mb-2">${r.generalNote || '<span class="italic opacity-30">Nessun testo...</span>'}</p>${(r.type === 'weekly' && r.bad) ? `<div class="mt-2 pt-2 border-t border-white/5"><span class="text-[9px] font-bold uppercase text-red-500 bg-red-500/10 px-1.5 py-0.5 rounded">Errori Principali</span><p class="text-xs text-red-400 mt-1 line-clamp-2 font-medium">${r.bad}</p></div>` : ''}</div><div class="text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity self-center"><i class="ph-bold ph-caret-right"></i></div></div></div>`; },

    // --- TODO ---
    todo() {
        const todos = DataStore.data.todos || [];
        const days = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
        const goals = DataStore.data.weeklyGoals || [];

        const sortTodos = (list) => {
            const importanceWeight = { 'high': 2, 'normal': 1 };
            return list.sort((a, b) => {
                if (a.completed !== b.completed) return a.completed ? 1 : -1;
                const impA = importanceWeight[a.importance] || 1;
                const impB = importanceWeight[b.importance] || 1;
                if (impA !== impB) return impB - impA;
                return a.type.localeCompare(b.type);
            });
        };

        ui.container.innerHTML = `
        <div class="fade-in h-full flex flex-col w-full">
            <div class="flex justify-between items-end mb-4 px-4 pt-2 pb-4 border-b border-white/5 shrink-0">
                <div>
                    <h2 class="text-3xl font-bold tracking-tight text-[var(--text-main)] mb-1">Weekly Focus</h2>
                    <p class="text-xs text-[var(--text-muted)] font-bold uppercase tracking-wide">Pianifica il tuo successo</p>
                </div>
                <button onclick="ui.openTodoModal('task', true)" class="bg-[var(--accent-blue)] text-white px-4 py-2 rounded-xl font-bold hover:opacity-90 transition-opacity flex items-center gap-2">
                    <i class="ph-bold ph-plus"></i>Nuovo
                </button>
            </div>

            <div class="flex-1 flex flex-col overflow-hidden px-2">
                ${goals.length > 0 ? `
                <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 mb-6 shrink-0">
                    ${goals.map(g => `
                    <div onclick="DataStore.toggleWeeklyGoal(${g.id}); router.todo()" class="relative p-4 rounded-xl border transition-all cursor-pointer overflow-hidden group ${g.completed ? 'bg-green-500/10 border-green-500/20' : 'bg-[var(--bg-card)] border-white/5 hover:border-[var(--accent-blue)]/30'}">
                        <div class="flex items-start justify-between relative z-10">
                            <div class="flex-1">
                                <div class="flex items-center gap-2 mb-1.5">
                                    <span class="text-[9px] font-bold uppercase tracking-wider ${g.completed ? 'text-green-500' : 'text-yellow-500'}">Goal</span>
                                    ${g.completed ? '<i class="ph-fill ph-check-circle text-green-500 text-xs"></i>' : ''}
                                </div>
                                <h3 class="font-bold text-sm leading-snug ${g.completed ? 'line-through opacity-50' : 'text-[var(--text-main)]'}">${g.title}</h3>
                                ${!g.completed && g.reward ? `<p class="text-[10px] text-[var(--text-muted)] mt-2 flex items-center gap-1"><i class="ph-bold ph-gift"></i> ${g.reward}</p>` : ''}
                            </div>
                            <button onclick="event.stopPropagation(); DataStore.deleteWeeklyGoal(${g.id}); router.todo()" class="w-6 h-6 rounded-full bg-white/5 hover:bg-red-500/20 hover:text-red-500 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all"><i class="ph-bold ph-trash text-xs"></i></button>
                        </div>
                    </div>`).join('')}
                </div>` : `
                <div class="mb-6 p-4 rounded-xl border border-dashed border-white/10 bg-[var(--bg-card)]/30 flex flex-row items-center justify-center gap-4 text-center cursor-pointer hover:bg-[var(--bg-card)] hover:border-white/20 transition-all group shrink-0" onclick="ui.openTodoModal('goal', false)">
                    <div class="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-[var(--text-muted)] group-hover:text-[var(--accent-blue)] transition-colors">
                        <i class="ph-duotone ph-target text-lg"></i>
                    </div>
                    <div class="text-left">
                        <p class="text-xs font-bold text-[var(--text-main)]">Nessun Obiettivo Settimanale</p>
                        <p class="text-[10px] text-[var(--text-muted)]">Imposta i tuoi focus principali.</p>
                    </div>
                    <i class="ph-bold ph-plus text-[var(--accent-blue)] opacity-0 group-hover:opacity-100 transition-opacity ml-2"></i>
                </div>
                `}

                <div class="flex-1 flex gap-4 overflow-x-auto pb-4 custom-scrollbar snap-x snap-mandatory items-stretch">
                    ${days.map(day => {
                        const rawDayTodos = todos.filter(t => t.day === day);
                        const dayTodos = sortTodos([...rawDayTodos]);
                        const isToday = new Date().toLocaleDateString('it-IT', { weekday: 'long' }).toLowerCase() === day.toLowerCase();

                        return `
                        <div ${isToday ? 'id="today-card"' : ''} class="min-w-[320px] max-w-[320px] snap-center flex flex-col h-full rounded-2xl ${isToday ? 'bg-gradient-to-b from-[var(--bg-card)] to-transparent border border-[var(--accent-blue)]/20' : 'bg-[var(--bg-card)]/40 border border-white/5'} overflow-hidden">
                            <div class="flex justify-between items-center px-4 py-3 border-b border-white/5 ${isToday ? 'bg-[var(--accent-blue)]/5' : ''} shrink-0">
                                <div class="flex items-center gap-2">
                                    <h3 class="text-sm font-bold uppercase tracking-wide ${isToday ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)]'}">${day}</h3>
                                    ${isToday ? '<span class="w-1.5 h-1.5 rounded-full bg-[var(--accent-blue)] animate-pulse"></span>' : ''}
                                </div>
                                <span class="text-[10px] font-bold bg-white/5 text-[var(--text-muted)] px-2 py-0.5 rounded text-xs">${dayTodos.length}</span>
                            </div>

                            <div class="flex-1 overflow-y-auto p-2 space-y-2 custom-scrollbar">
                                ${dayTodos.length > 0 ? dayTodos.map(t => {
                                    let typeIcon = 'ph-bold ph-circle';
                                    let typeColor = 'text-[var(--text-muted)]';
                                    let typeBg = 'bg-white/5';

                                    if (t.type === 'Trading') { typeIcon = 'ph-duotone ph-chart-line-up'; typeColor = 'text-blue-400'; typeBg = 'bg-blue-400/10'; }
                                    if (t.type === 'Salute') { typeIcon = 'ph-duotone ph-heart'; typeColor = 'text-pink-400'; typeBg = 'bg-pink-400/10'; }
                                    if (t.type === 'Studio') { typeIcon = 'ph-duotone ph-book-open'; typeColor = 'text-purple-400'; typeBg = 'bg-purple-400/10'; }

                                    const isHigh = t.importance === 'high';
                                    const displayType = t.type;

                                    return `
                                        <div onclick="DataStore.toggleTodo(${t.id}); router.todo()" class="group relative bg-[var(--bg-card)] hover:bg-[#2a2a2d] border ${isHigh && !t.completed ? 'border-red-500/30' : 'border-white/5'} hover:border-white/20 rounded-xl p-3 transition-all cursor-pointer shadow-sm hover:translate-x-1">
                                            <div class="flex gap-3 items-start">
                                                <div class="mt-0.5 w-4 h-4 rounded border ${t.completed ? 'bg-[var(--accent-blue)] border-[var(--accent-blue)]' : 'border-white/20 group-hover:border-[var(--accent-blue)]'} flex items-center justify-center transition-colors flex-shrink-0">
                                                    ${t.completed ? '<i class="ph-bold ph-check text-white text-[8px]"></i>' : ''}
                                                </div>

                                                <div class="flex-1 min-w-0">
                                                    <p class="text-xs font-semibold ${t.completed ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-main)]'} leading-snug mb-1.5 break-words">${t.title}</p>

                                                    <div class="flex flex-wrap gap-1.5 items-center">
                                                        <div class="text-[9px] font-bold px-1.5 py-0.5 rounded ${typeBg} ${typeColor} flex items-center gap-1 uppercase tracking-wide">
                                                            <i class="${typeIcon} text-[9px]"></i> ${displayType}
                                                        </div>
                                                        ${t.timeEst ? `<div class="text-[9px] font-bold text-[var(--text-muted)] flex items-center gap-1"><i class="ph-bold ph-clock"></i> ${t.timeEst}</div>` : ''}
                                                        ${isHigh ? `<i class="ph-fill ph-fire text-red-500 text-[10px]" title="Alta Priorità"></i>` : ''}
                                                    </div>
                                                </div>
                                            </div>
                                            <button onclick="event.stopPropagation(); DataStore.deleteTodo(${t.id}); router.todo()" class="absolute top-2 right-2 p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all">
                                                <i class="ph-bold ph-trash text-xs"></i>
                                            </button>
                                        </div>`;
                                }).join('') : `
                                            <div class="h-full min-h-[100px] flex flex-col items-center justify-center gap-2 opacity-30">
                                                <i class="ph-duotone ph-check-square-offset text-3xl"></i>
                                                <p class="text-[10px] font-bold uppercase tracking-wide">Empty</p>
                                            </div>
                                        `}
                            </div>
                        </div>`;
                    }).join('')}
                </div>
            </div>
        </div>`;

        requestAnimationFrame(() => {
            const todayEl = document.getElementById('today-card');
            if (todayEl) {
                todayEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
            }
        });
    },

    // --- HELPERS & MODALS ---
    
    // FIX: openModal, closeModals e renderInitialModals sono stati modificati per lavorare solo con i contenitori base e l'overlay
    openModal(id) {
        const overlay = document.getElementById('modal-overlay'); 
        if (overlay) { 
            overlay.classList.remove('hidden'); 
            overlay.classList.add('flex'); 
        }
        const m = document.getElementById(id); 
        if (m) { 
            m.classList.remove('hidden'); 
            m.classList.remove('scale-95'); 
            if (id === 'modal-trade') ui.setupDragDrop(); 
        }
    },
    
    closeModals() {
        document.querySelectorAll('.modal-clean').forEach(m => m.classList.add('scale-95'));
        
        requestAnimationFrame(() => { 
            const overlay = document.getElementById('modal-overlay'); 
            if (overlay) { 
                overlay.classList.add('hidden'); 
                overlay.classList.remove('flex'); 
            } 
            // Nasconde tutti i modali dopo l'animazione
            document.querySelectorAll('.modal-clean').forEach(m => m.classList.add('hidden')); 
        }, 300);
    },
    
    // Alias per compatibility
    closeModal() { this.closeModals(); },

    setupDragDrop() {
        const dz = document.getElementById('drop-zone'); const fi = document.getElementById('file-input'); if (!dz || !fi) return;
        dz.onclick = (e) => { if (e.target.id !== 'clear-imgs-btn') fi.click() };
        fi.onchange = (e) => { if (e.target.files && e.target.files[0]) { const reader = new FileReader(); reader.onload = (ev) => { ui.tempImages.push(ev.target.result); ui.renderTempImages(); }; reader.readAsDataURL(e.target.files[0]); } };
        const clearBtn = document.getElementById('clear-imgs-btn'); if (clearBtn) clearBtn.onclick = (e) => { e.stopPropagation(); ui.tempImages = []; ui.renderTempImages(); };
    },
    renderTempImages() {
        const c = document.getElementById('gallery-preview'); const dz = document.getElementById('drop-zone-content'); const btn = document.getElementById('clear-imgs-btn'); if (!c || !dz || !btn) return;
        c.innerHTML = ''; if (ui.tempImages.length) { c.classList.remove('hidden'); dz.classList.add('opacity-0'); btn.classList.remove('hidden'); ui.tempImages.forEach(s => { const d = document.createElement('div'); d.className = "w-16 h-16 bg-cover bg-center rounded-lg border border-white/20"; d.style.backgroundImage = `url(${s})`; d.onclick = (e) => { e.stopPropagation(); ui.viewFullImage(s); }; c.appendChild(d); }); } else { c.classList.add('hidden'); dz.classList.remove('opacity-0'); btn.classList.add('hidden'); }
    },

    // NEW HELPER: Renders the *entire* trade modal content string
    renderTradeModalContent(data, isEdit) {
        const t = data || { id: '', asset: DataStore.data.settings.assets[0] || 'EURUSD', date: new Date().toISOString().slice(0, 16), direction: 'LONG', status: 'executed', pnl: 0, rr: '', session: 'London', strategy: 'SMC', timeframe: 'M15', notes: '', mistakes: '', improvements: '', images: [], accountId: DataStore.data.accounts.length ? DataStore.data.accounts[0].id : '' };
        let safeDate = t.date; 
        if (safeDate && safeDate.length > 16) safeDate = safeDate.slice(0, 16);

        ui.tempImages = t.images ? [...t.images] : [];
        
        const modal = document.getElementById('modal-trade');
        if (!modal) return;
        
        // Sovrascrive il contenuto del modale con la struttura completa - REDESIGNED
        modal.innerHTML = `
                <div class="bg-[var(--bg-card)] w-full max-w-3xl rounded-3xl border border-white/10 shadow-2xl transform transition-all scale-100 max-h-[92vh] overflow-hidden flex flex-col">

                        <!-- Header -->
                        <div class="flex items-center justify-between px-8 py-6 border-b border-white/5 flex-shrink-0">
                            <div class="flex items-center gap-4">
                                <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500/20 to-blue-500/5 border border-blue-500/30 flex items-center justify-center">
                                    <i class="ph-bold ph-chart-line text-xl text-blue-400"></i>
                                </div>
                                <div>
                                    <p class="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)]">Registrazione Trade</p>
                                    <h3 class="text-xl font-bold text-[var(--text-main)]">${isEdit ? 'Modifica Trade' : 'Nuovo Trade'}</h3>
                                </div>
                            </div>
                            <button onclick="ui.closeModals()" class="group w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center transition-all text-[var(--text-muted)] hover:text-[var(--text-main)]">
                                <i class="ph-bold ph-x text-lg group-hover:rotate-90 transition-transform"></i>
                            </button>
                        </div>

                        <!-- Scrollable Content -->
                        <div class="flex-1 overflow-y-auto custom-scrollbar px-8 py-6">
                            <form id="trade-form" class="space-y-6">
                                <input type="hidden" id="t-id" value="${t.id}">

                                <!-- Asset & Direction -->
                                <div class="bg-gradient-to-br from-blue-500/5 to-transparent border border-blue-500/20 rounded-2xl p-5">
                                    <div class="flex items-center gap-4">
                                        <div class="flex-1">
                                            <label class="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-2">Asset</label>
                                            <div class="relative">
                                                <select id="t-asset" class="w-full bg-white/5 border border-white/10 rounded-xl text-lg font-bold text-[var(--text-main)] py-3 px-4 pr-10 outline-none appearance-none cursor-pointer hover:bg-white/10 hover:border-blue-500/30 focus:border-blue-500/50 transition-all">
                                                    ${DataStore.data.settings.assets.map(a => `<option value="${a}" ${t.asset === a ? 'selected' : ''} class="bg-[var(--bg-card)]">${a}</option>`).join('')}
                                                </select>
                                                <i class="ph-bold ph-caret-down absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-muted)]"></i>
                                            </div>
                                        </div>
                                        <div>
                                            <label class="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-2">Direzione</label>
                                            <div class="flex gap-2">
                                                <label class="cursor-pointer">
                                                    <input type="radio" name="direction_radio" value="LONG" class="peer sr-only" ${t.direction === 'LONG' ? 'checked' : ''}>
                                                    <div class="px-5 py-3 rounded-xl border-2 text-sm font-bold transition-all peer-checked:bg-green-500/15 peer-checked:border-green-500/50 peer-checked:text-green-400 border-white/10 text-[var(--text-muted)] hover:border-white/20 hover:bg-white/5 flex items-center gap-2">
                                                        <i class="ph-bold ph-arrow-up"></i>
                                                        LONG
                                                    </div>
                                                </label>
                                                <label class="cursor-pointer">
                                                    <input type="radio" name="direction_radio" value="SHORT" class="peer sr-only" ${t.direction === 'SHORT' ? 'checked' : ''}>
                                                    <div class="px-5 py-3 rounded-xl border-2 text-sm font-bold transition-all peer-checked:bg-red-500/15 peer-checked:border-red-500/50 peer-checked:text-red-400 border-white/10 text-[var(--text-muted)] hover:border-white/20 hover:bg-white/5 flex items-center gap-2">
                                                        <i class="ph-bold ph-arrow-down"></i>
                                                        SHORT
                                                    </div>
                                                </label>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <!-- P&L & Additional Info -->
                                <div class="grid grid-cols-3 gap-4">
                                    <div class="col-span-2 bg-white/5 border border-white/10 rounded-2xl px-4 py-3 hover:bg-white/[0.07] transition-all">
                                        <label class="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-1.5">Profit / Loss</label>
                                        <div class="flex items-baseline gap-2">
                                            <span class="text-2xl font-bold text-[var(--text-muted)]">$</span>
                                            <input type="number" id="t-pnl" value="${t.pnl}" step="0.01" class="w-full bg-transparent border-none outline-none text-3xl font-bold text-[var(--text-main)] placeholder-white/20 ${t.status === 'missed' ? 'opacity-50 cursor-not-allowed' : ''}" placeholder="0.00" ${t.status === 'missed' ? 'disabled' : ''}>
                                        </div>
                                    </div>
                                    <div class="space-y-4">
                                        <div class="bg-white/5 border border-white/10 rounded-2xl px-3 py-2 hover:bg-white/[0.07] transition-all">
                                            <label class="block text-[9px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-1">R:R</label>
                                            <input type="number" id="t-rr" value="${t.rr}" step="0.1" class="w-full bg-transparent border-none outline-none text-lg font-bold text-[var(--text-main)] placeholder-white/20" placeholder="0">
                                        </div>
                                        <div class="bg-white/5 border border-white/10 rounded-2xl px-3 py-2 flex items-center justify-between cursor-pointer hover:bg-white/10 transition-all" onclick="const el = document.getElementById('t-missed-check'); el.checked = !el.checked; ui.togglePnlInput(!el.checked);">
                                            <span class="text-[9px] font-bold uppercase tracking-widest text-[var(--text-muted)]">Missed</span>
                                            <div class="relative inline-flex items-center pointer-events-none">
                                                <input type="checkbox" id="t-missed-check" class="sr-only peer" ${t.status === 'missed' ? 'checked' : ''}>
                                                <div class="w-9 h-5 bg-white/10 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-gray-500"></div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <!-- Trade Details Grid -->
                                <div class="grid grid-cols-2 gap-3">
                                    <div class="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                                        <label class="block text-[9px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-1.5">Data & Ora</label>
                                        <input type="datetime-local" id="t-date" value="${safeDate}" class="bg-transparent border-none outline-none text-sm font-bold text-[var(--text-main)] w-full">
                                    </div>
                                    <div class="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                                        <label class="block text-[9px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-1.5">Conto</label>
                                        <div class="relative">
                                            <select id="t-account" class="bg-transparent border-none outline-none text-sm font-bold text-[var(--text-main)] w-full appearance-none pr-6">
                                                ${DataStore.data.accounts.map(a => `<option value="${a.id}" ${t.accountId == a.id ? 'selected' : ''} class="bg-[var(--bg-card)]">${a.name}</option>`).join('')}
                                            </select>
                                            <i class="ph-bold ph-caret-down absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-muted)] text-xs"></i>
                                        </div>
                                    </div>
                                    <div class="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                                        <label class="block text-[9px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-1.5">Strategia</label>
                                        <div class="relative">
                                            <select id="t-strategy" class="bg-transparent border-none outline-none text-sm font-bold text-[var(--text-main)] w-full appearance-none pr-6">
                                                ${DataStore.data.settings.strategies.map(s => `<option value="${s}" ${t.strategy === s ? 'selected' : ''} class="bg-[var(--bg-card)]">${s}</option>`).join('')}
                                            </select>
                                            <i class="ph-bold ph-caret-down absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-muted)] text-xs"></i>
                                        </div>
                                    </div>
                                    <div class="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                                        <label class="block text-[9px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-1.5">Sessione & Timeframe</label>
                                        <div class="flex gap-2 items-center">
                                            <div class="relative flex-1">
                                                <select id="t-session" class="bg-transparent border-none outline-none text-sm font-bold text-[var(--text-main)] w-full appearance-none pr-4">
                                                    ${DataStore.data.settings.sessions.map(s => `<option value="${s}" ${t.session === s ? 'selected' : ''} class="bg-[var(--bg-card)]">${s}</option>`).join('')}
                                                </select>
                                            </div>
                                            <span class="text-white/20 font-bold">|</span>
                                            <div class="relative flex-1">
                                                <select id="t-timeframe" class="bg-transparent border-none outline-none text-sm font-bold text-[var(--text-main)] w-full appearance-none text-right pr-4">
                                                    ${['M1', 'M5', 'M15', 'H1', 'H4', 'D1'].map(tf => `<option value="${tf}" ${t.timeframe === tf ? 'selected' : ''} class="bg-[var(--bg-card)]">${tf}</option>`).join('')}
                                                </select>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <!-- Notes Section -->
                                <div class="bg-white/5 border border-white/10 rounded-2xl p-5">
                                    <label class="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-3 flex items-center gap-2">
                                        <i class="ph-bold ph-notebook text-sm"></i>
                                        Note Operative
                                    </label>
                                    <textarea id="t-notes" class="w-full bg-transparent border-none outline-none text-sm text-[var(--text-main)] placeholder-white/30 resize-none leading-relaxed min-h-[100px]" placeholder="Descrivi il setup, motivazioni dell'entrata, condizioni di mercato...">${(t.notes || '').replace(/`/g, "'")}</textarea>
                                </div>

                                <!-- Mistakes & Improvements -->
                                <div class="grid grid-cols-2 gap-4">
                                    <div class="bg-gradient-to-br from-red-500/10 to-red-500/5 border border-red-500/20 rounded-2xl p-5">
                                        <label class="block text-[10px] font-bold uppercase tracking-widest text-red-400 mb-3 flex items-center gap-2">
                                            <div class="w-2 h-2 rounded-full bg-red-500"></div>
                                            Errori
                                        </label>
                                        <textarea id="t-mistakes" class="w-full bg-black/20 border border-red-500/10 rounded-xl p-3 outline-none text-sm text-[var(--text-main)] placeholder-white/20 resize-none min-h-[90px] focus:bg-black/30 focus:border-red-500/30 transition-all" placeholder="Cosa non ha funzionato?">${(t.mistakes || '').replace(/`/g, "'")}</textarea>
                                    </div>
                                    <div class="bg-gradient-to-br from-green-500/10 to-green-500/5 border border-green-500/20 rounded-2xl p-5">
                                        <label class="block text-[10px] font-bold uppercase tracking-widest text-green-400 mb-3 flex items-center gap-2">
                                            <div class="w-2 h-2 rounded-full bg-green-500"></div>
                                            Perfezionamenti
                                        </label>
                                        <textarea id="t-improvements" class="w-full bg-black/20 border border-green-500/10 rounded-xl p-3 outline-none text-sm text-[var(--text-main)] placeholder-white/20 resize-none min-h-[90px] focus:bg-black/30 focus:border-green-500/30 transition-all" placeholder="Cosa migliorare la prossima volta?">${(t.improvements || '').replace(/`/g, "'")}</textarea>
                                    </div>
                                </div>

                                <!-- Screenshots Upload -->
                                <div>
                                    <label class="block text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)] mb-3 flex items-center gap-2">
                                        <i class="ph-bold ph-image text-sm"></i>
                                        Screenshot
                                    </label>
                                    <div id="drop-zone" class="relative border-2 border-dashed border-white/10 rounded-2xl p-6 cursor-pointer hover:border-blue-500/50 hover:bg-blue-500/5 transition-all min-h-[120px] flex items-center justify-center">
                                        <input type="file" id="file-input" class="hidden" accept="image/*" multiple>
                                        <div id="drop-zone-content" class="${ui.tempImages.length ? 'hidden' : 'flex'} flex-col items-center gap-3">
                                            <div class="w-12 h-12 rounded-xl bg-blue-500/10 flex items-center justify-center">
                                                <i class="ph-bold ph-upload-simple text-2xl text-blue-400"></i>
                                            </div>
                                            <div class="text-center">
                                                <p class="text-sm font-bold text-[var(--text-main)] mb-1">Carica Screenshot</p>
                                                <p class="text-xs text-[var(--text-muted)]">Clicca o trascina le immagini qui</p>
                                            </div>
                                        </div>
                                        <div id="gallery-preview" class="flex gap-3 overflow-x-auto ${ui.tempImages.length ? '' : 'hidden'} w-full"></div>
                                        <button id="clear-imgs-btn" type="button" class="absolute top-3 right-3 bg-red-500/20 text-red-400 hover:bg-red-500 hover:text-white rounded-lg px-3 py-2 transition-all flex items-center gap-2 ${ui.tempImages.length ? '' : 'hidden'}">
                                            <i class="ph-bold ph-trash text-sm"></i>
                                            <span class="text-xs font-bold">Rimuovi</span>
                                        </button>
                                    </div>
                                </div>

                            </form>
                        </div>

                        <!-- Footer Actions -->
                        <div class="flex items-center justify-between px-8 py-5 border-t border-white/5 flex-shrink-0">
                            ${isEdit ? `<button type="button" onclick="ui.deleteTradeWrapper(event, ${t.id}); ui.closeModals()" class="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-500/10 text-red-400 hover:bg-red-500 hover:text-white transition-all font-bold text-sm">
                                <i class="ph-bold ph-trash"></i>
                                Elimina
                            </button>` : '<div></div>'}
                            <div class="flex gap-3">
                                <button type="button" onclick="ui.saveTrade(true)" class="px-6 py-2.5 rounded-xl border border-white/10 text-sm font-bold text-[var(--text-muted)] hover:bg-white/5 hover:text-[var(--text-main)] hover:border-white/20 transition-all">
                                    Salva Bozza
                                </button>
                                <button type="button" onclick="ui.saveTrade(false)" class="bg-[var(--accent-blue)] text-white px-8 py-2.5 rounded-xl text-sm font-bold hover:opacity-90 hover:shadow-lg hover:shadow-blue-500/30 transition-all flex items-center gap-2">
                                    <i class="ph-bold ph-check"></i>
                                    Salva Trade
                                </button>
                            </div>
                        </div>

                    </div>`;

        ui.openModal('modal-trade');
        ui.renderTempImages();
    },

    openNewTradeModal() { ui.tempImages = []; ui.renderTradeModalContent(null, false); },
    openEditTradeModal(id) { const t = DataStore.data.trades.find(x => x.id == id); if (t) ui.renderTradeModalContent(t, true); },
    togglePnlInput(show) { const pnlInput = document.getElementById('t-pnl'); if (show) { pnlInput.disabled = false; pnlInput.classList.remove('opacity-50', 'cursor-not-allowed'); } else { pnlInput.value = 0; pnlInput.disabled = true; pnlInput.classList.add('opacity-50', 'cursor-not-allowed'); } },
    saveTrade(isDraft) { ui.processSaveTrade(isDraft); },
    processSaveTrade(isDraft) {
        const id = document.getElementById('t-id').value;
        const isMissed = document.getElementById('t-missed-check').checked;
        let status = 'executed'; if (isDraft) status = 'draft'; else if (isMissed) status = 'missed';

        const trade = { id: id ? parseInt(id) : Date.now(), type: 'trade', asset: document.getElementById('t-asset').value, date: document.getElementById('t-date').value, direction: document.querySelector('input[name="direction_radio"]:checked').value, pnl: document.getElementById('t-pnl').value, status: status, rr: document.getElementById('t-rr').value, session: document.getElementById('t-session').value, strategy: document.getElementById('t-strategy').value, notes: document.getElementById('t-notes').value, mistakes: document.getElementById('t-mistakes').value, improvements: document.getElementById('t-improvements').value, screenshot: '', images: ui.tempImages, timeframe: document.getElementById('t-timeframe').value, accountId: document.getElementById('t-account').value };
        if (!trade.accountId) { return; }
        if (!trade.asset) { return; }
        if (!trade.date) { return; }
        DataStore.addTrade(trade); ui.closeModals();
        
        if (router.currentPage === 'dashboard') ui.dashboard(); 
        else if (router.currentPage === 'journal') ui.journal(); 
        else if (router.currentPage === 'drafts') ui.drafts(); 
        else if (router.currentPage === 'review') ui.review(); 
        else if (router.currentPage === 'system') ui.accounts();
        else if (router.currentPage === 'accounts') ui.accounts();
    },
    deleteDraftFromModal() { 
        const id = document.getElementById('t-id').value; 
        if (!id) { return; }
        if (confirm('Eliminare questa bozza?')) { 
            DataStore.deleteTrade(id); 
            ui.closeModals(); 
            if (router.currentPage === 'drafts') router.drafts(); 
        } 
    },
    deleteTradeWrapper(e, id) { 
        e.stopPropagation(); 
        if (!id) { return; }
        if (confirm('Eliminare questo trade? Questa azione non può essere annullata.')) { 
            DataStore.deleteTrade(id); 
            if (router.currentPage === 'journal') router.journal(); 
            else if (router.currentPage === 'dashboard') router.dashboard(); 
        } 
    },

    // NEW HELPER: Renders the *entire* detail modal content string
    renderDetailModalContent(t) {
        const account = DataStore.data.accounts.find(a => a.id == t.accountId)?.name || 'N/D';
        const isPayout = t.type === 'payout';
        const pnlValue = parseFloat(t.pnl || 0);
        const pnlDisplay = isPayout ? `-${ui.formatCurrency(Math.abs(t.pnl))}` : ui.formatCurrency(t.pnl);
        const pnlColor = isPayout || pnlValue < 0 ? 'red' : 'green';
        const pnlColorText = isPayout || pnlValue < 0 ? 'text-red-400' : 'text-green-400';
        
        const date = new Date(t.date);
        const dayName = date.toLocaleDateString('it-IT', { weekday: 'long' });
        const formattedDate = date.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
        const formattedTime = date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
        
        const directionIcon = t.direction === 'LONG' ? 'ph-arrow-up' : t.direction === 'SHORT' ? 'ph-arrow-down' : 'ph-bank';
        const directionColor = t.direction === 'LONG' ? 'green' : t.direction === 'SHORT' ? 'red' : 'blue';
        const directionText = t.direction === 'LONG' ? 'text-green-400' : t.direction === 'SHORT' ? 'text-red-400' : 'text-blue-400';

        const imgCont = (t.images && t.images.length > 0) 
            ? `<div class="mt-6">
                    <h4 class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2 mb-3">
                        <i class="ph-bold ph-image"></i>
                        Screenshot (${t.images.length})
                    </h4>
                    <div class="grid grid-cols-2 md:grid-cols-3 gap-3">
                        ${t.images.map(src => `
                            <div class="group relative aspect-video bg-black/20 rounded-xl overflow-hidden border border-white/10 hover:border-[var(--accent-blue)]/50 transition-all cursor-pointer" onclick="ui.viewFullImage('${src}')">
                                <img src="${src}" class="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300">
                                <div class="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                                    <i class="ph-bold ph-magnifying-glass-plus text-white text-2xl opacity-0 group-hover:opacity-100 transition-opacity"></i>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>` 
            : '';

        return `
            <div class="absolute inset-0 bg-black/30 backdrop-blur-md transition-opacity duration-300" onclick="ui.closeModals()"></div>
            <div class="relative bg-[var(--bg-card)] rounded-[32px] overflow-hidden shadow-2xl transform transition-all scale-100 flex flex-col" style="width: 800px; max-height: 90vh;">
                
                <!-- Header con Gradient e Badge -->
                <div class="relative px-8 py-6 border-b border-white/5">
                    <div class="absolute inset-0 bg-gradient-to-r from-${directionColor}-500/10 via-${pnlColor}-500/5 to-${directionColor}-500/10 opacity-50"></div>
                    <div class="relative flex items-center justify-between">
                        <div class="flex items-center gap-4">
                            <div class="w-16 h-16 rounded-2xl bg-gradient-to-br from-${directionColor}-500/20 to-${directionColor}-500/5 border border-${directionColor}-500/30 flex items-center justify-center flex-shrink-0">
                                <i class="ph-bold ${directionIcon} text-3xl ${directionText}"></i>
                            </div>
                            <div>
                                <div class="flex items-center gap-3 mb-1">
                                    <h3 class="text-3xl font-bold text-[var(--text-main)]">${isPayout ? 'PAYOUT' : t.asset}</h3>
                                    ${!isPayout ? `<span class="text-xs px-3 py-1 rounded-lg bg-${directionColor}-500/10 text-${directionColor}-400 font-bold uppercase border border-${directionColor}-500/30">${t.direction}</span>` : ''}
                                    ${t.status === 'missed' ? '<span class="text-xs px-3 py-1 rounded-lg bg-gray-500/20 text-gray-400 font-bold uppercase border border-gray-500/30">MISSED</span>' : ''}
                                    ${t.status === 'draft' ? '<span class="text-xs px-3 py-1 rounded-lg bg-yellow-500/20 text-yellow-400 font-bold uppercase border border-yellow-500/30">BOZZA</span>' : ''}
                                </div>
                                <p class="text-sm text-[var(--text-muted)] font-medium capitalize">${dayName}, ${formattedDate} • ${formattedTime}</p>
                            </div>
                        </div>
                        <div class="flex gap-2">
                            <input type="hidden" id="d-id" value="${t.id}">
                            ${!isPayout ? `<button onclick="ui.editTradeFromDetail()" class="w-11 h-11 rounded-xl bg-white/5 hover:bg-blue-500/20 hover:text-blue-400 text-[var(--text-muted)] flex items-center justify-center transition-all border border-white/5 hover:border-blue-500/30">
                                <i class="ph-bold ph-pencil-simple text-lg"></i>
                            </button>` : ''}
                            <button onclick="ui.closeModals()" class="group w-11 h-11 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center transition-all text-[var(--text-muted)] hover:text-[var(--text-main)] border border-white/5">
                                <i class="ph-bold ph-x text-xl group-hover:rotate-90 transition-transform"></i>
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Content Scrollable -->
                <div class="flex-1 overflow-y-auto custom-scrollbar px-8 py-6">
                    
                    <!-- P&L Card -->
                    <div class="mb-6 bg-gradient-to-br from-${pnlColor}-500/10 to-${pnlColor}-500/5 border border-${pnlColor}-500/20 rounded-2xl p-6">
                        <div class="flex items-center justify-between">
                            <div>
                                <p class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">Profit & Loss</p>
                                <p class="text-4xl font-bold font-mono ${pnlColorText}">${pnlDisplay}</p>
                            </div>
                            ${t.rr ? `<div class="text-right">
                                <p class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">Risk:Reward</p>
                                <p class="text-3xl font-bold text-[var(--text-main)]">${t.rr}R</p>
                            </div>` : ''}
                        </div>
                    </div>

                    ${!isPayout ? `
                    <!-- Trade Details Grid -->
                    <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
                        <div class="bg-white/5 border border-white/10 rounded-xl p-4 text-center">
                            <div class="w-10 h-10 rounded-lg bg-purple-500/20 flex items-center justify-center mx-auto mb-2">
                                <i class="ph-bold ph-strategy text-xl text-purple-400"></i>
                            </div>
                            <p class="text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Strategia</p>
                            <p class="text-sm font-bold text-[var(--text-main)] truncate">${t.strategy || '-'}</p>
                        </div>
                        <div class="bg-white/5 border border-white/10 rounded-xl p-4 text-center">
                            <div class="w-10 h-10 rounded-lg bg-orange-500/20 flex items-center justify-center mx-auto mb-2">
                                <i class="ph-bold ph-clock text-xl text-orange-400"></i>
                            </div>
                            <p class="text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Sessione</p>
                            <p class="text-sm font-bold text-[var(--text-main)] truncate">${t.session || '-'}</p>
                        </div>
                        <div class="bg-white/5 border border-white/10 rounded-xl p-4 text-center">
                            <div class="w-10 h-10 rounded-lg bg-blue-500/20 flex items-center justify-center mx-auto mb-2">
                                <i class="ph-bold ph-chart-line text-xl text-blue-400"></i>
                            </div>
                            <p class="text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Timeframe</p>
                            <p class="text-sm font-bold text-[var(--text-main)]">${t.timeframe || '-'}</p>
                        </div>
                        <div class="bg-white/5 border border-white/10 rounded-xl p-4 text-center">
                            <div class="w-10 h-10 rounded-lg bg-green-500/20 flex items-center justify-center mx-auto mb-2">
                                <i class="ph-bold ph-wallet text-xl text-green-400"></i>
                            </div>
                            <p class="text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Conto</p>
                            <p class="text-sm font-bold text-[var(--text-main)] truncate">${account}</p>
                        </div>
                    </div>

                    <!-- Notes Section -->
                    ${t.notes ? `
                    <div class="mb-6">
                        <h4 class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2 mb-3">
                            <i class="ph-bold ph-notebook"></i>
                            Note Operative
                        </h4>
                        <div class="bg-white/5 border border-white/10 rounded-xl p-4">
                            <p class="text-sm text-[var(--text-main)] leading-relaxed whitespace-pre-wrap">${t.notes}</p>
                        </div>
                    </div>
                    ` : ''}

                    <!-- Errors & Improvements -->
                    ${t.mistakes || t.improvements ? `
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                        ${t.mistakes ? `
                        <div class="bg-gradient-to-br from-red-500/10 to-red-500/5 border border-red-500/20 rounded-xl p-4">
                            <div class="flex items-center gap-2 mb-3">
                                <div class="w-8 h-8 rounded-lg bg-red-500/20 flex items-center justify-center">
                                    <i class="ph-bold ph-warning-circle text-lg text-red-400"></i>
                                </div>
                                <h4 class="text-xs font-bold uppercase tracking-wider text-red-400">Errori Commessi</h4>
                            </div>
                            <p class="text-sm text-[var(--text-main)] leading-relaxed whitespace-pre-wrap">${t.mistakes}</p>
                        </div>
                        ` : ''}
                        ${t.improvements ? `
                        <div class="bg-gradient-to-br from-green-500/10 to-green-500/5 border border-green-500/20 rounded-xl p-4">
                            <div class="flex items-center gap-2 mb-3">
                                <div class="w-8 h-8 rounded-lg bg-green-500/20 flex items-center justify-center">
                                    <i class="ph-bold ph-chart-line-up text-lg text-green-400"></i>
                                </div>
                                <h4 class="text-xs font-bold uppercase tracking-wider text-green-400">Miglioramenti</h4>
                            </div>
                            <p class="text-sm text-[var(--text-main)] leading-relaxed whitespace-pre-wrap">${t.improvements}</p>
                        </div>
                        ` : ''}
                    </div>
                    ` : ''}
                    ` : `
                    <!-- Payout Details -->
                    <div class="bg-gradient-to-br from-red-500/10 to-red-500/5 border border-red-500/20 rounded-2xl p-6">
                        <div class="flex items-center gap-3 mb-3">
                            <div class="w-12 h-12 rounded-xl bg-red-500/20 flex items-center justify-center">
                                <i class="ph-bold ph-bank text-2xl text-red-400"></i>
                            </div>
                            <div>
                                <h4 class="text-sm font-bold uppercase tracking-wider text-red-400">Dettagli Prelievo</h4>
                                <p class="text-xs text-[var(--text-muted)] mt-0.5">Registrazione Payout</p>
                            </div>
                        </div>
                        <p class="text-sm text-[var(--text-main)] leading-relaxed">Prelievo di <span class="font-bold text-red-400">${ui.formatCurrency(Math.abs(pnlValue))}</span> dal conto <span class="font-bold">${account}</span>.</p>
                    </div>
                    `}

                    ${imgCont}
                </div>

            </div>
        `;
    },
    
    showTradeDetail(id) {
        const t = DataStore.data.trades.find(x => x.id == id); 
        if (!t) return;
        
        const modal = document.getElementById('modal-detail');
        if (!modal) return;
        
        modal.innerHTML = ui.renderDetailModalContent(t);
        ui.openModal('modal-detail');
    },
    
    viewFullImage(src) {
        let modal = document.getElementById('dynamic-image-modal');
        if (!modal) {
            modal = document.createElement('div'); modal.id = 'dynamic-image-modal'; modal.className = 'fixed inset-0 z-[70] flex items-center justify-center bg-black/90 backdrop-blur-md opacity-0 transition-opacity duration-200 hidden';
            modal.onclick = (e) => { if (e.target === modal || e.target.closest('.close-btn')) { modal.classList.add('opacity-0'); requestAnimationFrame(() => modal.classList.add('hidden')); } };
            modal.innerHTML = `<div class="relative max-w-[95vw] max-h-[95vh] flex flex-col items-center"><img id="dynamic-full-image" src="" class="max-w-full max-h-[85vh] rounded-2xl shadow-2xl object-contain"><button class="close-btn mt-4 bg-white/10 hover:bg-white/20 text-white rounded-full p-3 transition-colors"><i class="ph-bold ph-x text-2xl"></i></button></div>`;
            document.body.appendChild(modal);
        }
        const img = modal.querySelector('#dynamic-full-image'); img.src = src; modal.classList.remove('hidden'); void modal.offsetWidth; modal.classList.remove('opacity-0');
    },
    editTradeFromDetail() { 
        const id = document.getElementById('d-id').value; 
        ui.closeModals(); 
        requestAnimationFrame(() => ui.openEditTradeModal(id)); 
    },

    // --- REVIEW ACTIONS ---
    saveReview(isDraft) { const idVal = document.getElementById('r-id').value; const r = { id: idVal ? parseInt(idVal) : Date.now(), date: new Date().toISOString(), type: document.getElementById('r-type').value, status: isDraft ? 'in_progress' : 'completed', rating: 0, mood: document.getElementById('r-mood').value, icon: '📝', generalNote: document.getElementById('r-general-note').value, errors: document.getElementById('r-errors').value, improvements: document.getElementById('r-improvements').value }; DataStore.addReview(r); ui.closeModals(); if (router.currentPage === 'review') router.review(); },
    deleteReviewFromModalView(id) { if (id && confirm('Eliminare questa pagina di diario?')) { DataStore.deleteReview(id); ui.closeModals(); if (router.currentPage === 'review') router.review(); } },
    deleteReviewFromModal() { const id = document.getElementById('r-id').value; ui.deleteReviewFromModalView(id); },
    
    // Renders the *entire* review modal content string (minimal + subtle blue accents)
    renderReviewModalContent(r, isEdit) {
        const data = r || { id: '', type: 'daily', generalNote: '', good: '', bad: '', lesson: '' };
        const isDaily = data.type === 'daily';
        const title = isEdit ? `Modifica${isDaily ? ' Diario' : ' Revisione'}` : `Nuova${isDaily ? ' Giornaliera' : ' Settimanale'}`;
        
        return `
            <div class="absolute inset-0 bg-black/20 backdrop-blur-md transition-opacity duration-300" onclick="ui.closeModals()"></div>
            <div class="relative bg-[var(--bg-card)] rounded-[32px] overflow-hidden shadow-2xl transform transition-all scale-100 flex flex-col" style="width: 600px; height: 650px;">
                
                <!-- Minimal Header with Icon -->
                <div class="flex items-center justify-between px-8 py-5 border-b border-white/5">
                    <div class="flex items-center gap-4">
                        <div class="w-12 h-12 rounded-2xl flex items-center justify-center transition-all ${isDaily ? 'bg-blue-500/15 text-blue-400' : 'bg-purple-500/15 text-purple-400'}">
                            <i class="ph-bold ${isDaily ? 'ph-notebook' : 'ph-brain'} text-lg"></i>
                        </div>
                        <div>
                            <p class="text-xs font-bold uppercase tracking-widest text-[var(--text-muted)]">${isDaily ? 'Revisione Giornaliera' : 'Revisione Settimanale'}</p>
                            <h3 class="text-lg font-bold text-[var(--text-main)]">${title}</h3>
                        </div>
                    </div>
                    <button onclick="ui.closeModals()" class="group w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center transition-all text-[var(--text-muted)] hover:text-[var(--text-main)]">
                        <i class="ph-bold ph-x text-base group-hover:rotate-90 transition-transform"></i>
                    </button>
                </div>

                <!-- Scrollable Content -->
                <div class="flex-1 overflow-y-auto custom-scrollbar px-8 py-5">
                    <input type="hidden" id="r-id" value="${data.id}">
                    <input type="hidden" id="r-type" value="${data.type}">

                    <div class="space-y-5">
                        
                        <!-- Type Selector -->
                        <div>
                            <label class="block text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mb-2">Tipo di Revisione</label>
                            <div class="grid grid-cols-2 gap-3">
                                <button id="btn-daily" onclick="ui.setReviewType('daily')" class="group relative py-3 px-4 rounded-lg border transition-all duration-200 flex items-center justify-center gap-2 text-sm ${data.type === 'daily' ? 'bg-blue-500/10 border-blue-500/50 text-blue-400' : 'bg-white/5 border-white/10 text-[var(--text-muted)] hover:border-white/20 hover:text-[var(--text-main)]'}">
                                    <i class="ph-bold ph-notebook"></i>
                                    <span class="font-semibold">Giornaliero</span>
                                </button>
                                <button id="btn-weekly" onclick="ui.setReviewType('weekly')" class="group relative py-3 px-4 rounded-lg border transition-all duration-200 flex items-center justify-center gap-2 text-sm ${data.type === 'weekly' ? 'bg-purple-500/10 border-purple-500/50 text-purple-400' : 'bg-white/5 border-white/10 text-[var(--text-muted)] hover:border-white/20 hover:text-[var(--text-main)]'}">
                                    <i class="ph-bold ph-brain"></i>
                                    <span class="font-semibold">Settimanale</span>
                                </button>
                            </div>
                        </div>

                        <!-- Main Reflection Textarea -->
                        <div>
                            <label class="block text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mb-2">Riflessione Principale</label>
                            <textarea id="r-general-note" class="w-full h-24 bg-white/5 border border-white/10 rounded-lg px-4 py-3 text-sm text-[var(--text-main)] placeholder-white/30 resize-none focus:border-[var(--accent-blue)] focus:bg-white/[0.08] transition-all focus:ring-1 focus:ring-[var(--accent-blue)]/30 font-medium" placeholder="Scrivi una breve riflessione...">${data.generalNote}</textarea>
                        </div>

                        <!-- Mood Selector -->
                        <div>
                            <label class="block text-xs font-bold uppercase tracking-widest text-[var(--text-muted)] mb-2">Il Tuo Mood</label>
                            <div class="flex items-center justify-center gap-2">
                                <button type="button" onclick="document.getElementById('r-mood').value='pessimista'; ui.updateMoodUI(this)" class="mood-btn flex items-center justify-center w-10 h-10 rounded-lg border-2 border-white/10 hover:border-red-500/50 hover:bg-red-500/10 transition-all text-2xl ${data.mood === 'pessimista' ? 'border-red-500/50 bg-red-500/10 scale-110' : ''}">
                                    😞
                                </button>
                                <button type="button" onclick="document.getElementById('r-mood').value='neutro'; ui.updateMoodUI(this)" class="mood-btn flex items-center justify-center w-10 h-10 rounded-lg border-2 border-white/10 hover:border-yellow-500/50 hover:bg-yellow-500/10 transition-all text-2xl ${data.mood === 'neutro' ? 'border-yellow-500/50 bg-yellow-500/10 scale-110' : ''}">
                                    😐
                                </button>
                                <button type="button" onclick="document.getElementById('r-mood').value='ottimista'; ui.updateMoodUI(this)" class="mood-btn flex items-center justify-center w-10 h-10 rounded-lg border-2 border-white/10 hover:border-green-500/50 hover:bg-green-500/10 transition-all text-2xl ${data.mood === 'ottimista' ? 'border-green-500/50 bg-green-500/10 scale-110' : ''}">
                                    😊
                                </button>
                            </div>
                            <input type="hidden" id="r-mood" value="${data.mood || 'neutro'}">
                        </div>

                        <!-- Two Input Fields: Errori and Miglioramenti -->
                        <div class="grid grid-cols-2 gap-4">
                            <div class="flex flex-col">
                                <div class="flex items-center gap-1.5 mb-2">
                                    <div class="w-6 h-6 rounded-lg bg-red-500/10 flex items-center justify-center">
                                        <i class="ph-bold ph-warning-circle text-sm text-red-400"></i>
                                    </div>
                                    <label class="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Errori</label>
                                </div>
                                <input type="text" id="r-errors" value="${data.errors || ''}" class="w-full bg-gradient-to-br from-white/5 to-white/[0.02] border border-white/10 rounded-xl px-3 py-2 text-xs text-[var(--text-main)] placeholder-white/20 focus:border-red-400/50 focus:bg-white/[0.08] transition-all focus:ring-2 focus:ring-red-500/10 font-medium shadow-sm" placeholder="Gestione rischio...">
                            </div>
                            
                            <div class="flex flex-col">
                                <div class="flex items-center gap-1.5 mb-2">
                                    <div class="w-6 h-6 rounded-lg bg-green-500/10 flex items-center justify-center">
                                        <i class="ph-bold ph-chart-line-up text-sm text-green-400"></i>
                                    </div>
                                    <label class="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Miglioramenti</label>
                                </div>
                                <input type="text" id="r-improvements" value="${data.improvements || ''}" class="w-full bg-gradient-to-br from-white/5 to-white/[0.02] border border-white/10 rounded-xl px-3 py-2 text-xs text-[var(--text-main)] placeholder-white/20 focus:border-green-400/50 focus:bg-white/[0.08] transition-all focus:ring-2 focus:ring-green-500/10 font-medium shadow-sm" placeholder="Stop loss fissi...">
                            </div>
                        </div>

                    </div>
                </div>

                <!-- Fixed Footer with Actions -->
                <div class="flex items-center justify-between px-8 py-4 border-t border-white/5 bg-black/20 gap-3">
                    ${isEdit && data.id ? `
                        <button onclick="ui.deleteReviewFromModal()" class="px-4 py-2 rounded-lg text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-all border border-transparent hover:border-red-500/30">
                            <i class="ph-bold ph-trash-simple mr-1"></i>Elimina
                        </button>
                    ` : '<div></div>'}
                    <div class="flex items-center gap-2 ml-auto">
                        <button onclick="ui.saveReview(true)" class="px-4 py-2 rounded-lg text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-white/10 transition-all border border-white/10 hover:border-white/20">
                            <i class="ph-bold ph-floppy-disk mr-1"></i>Bozza
                        </button>
                        <button onclick="ui.saveReview(false)" class="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[var(--accent-blue)] hover:bg-blue-600 shadow-lg shadow-blue-500/20 hover:shadow-blue-500/30 transition-all">
                            <i class="ph-bold ph-check-circle mr-1"></i>Salva
                        </button>
                    </div>
                </div>
            </div>
        `;
    },

    viewReview(id) {
        const r = DataStore.data.reviews.find(x => x.id == id); 
        if (!r) return;
        const modal = document.getElementById('modal-review'); 
        if (!modal) return;
        
        const isDaily = r.type === 'daily';
        const moodEmoji = r.mood === 'pessimista' ? '😞' : r.mood === 'ottimista' ? '😊' : '😐';
        const moodColor = r.mood === 'pessimista' ? 'red' : r.mood === 'ottimista' ? 'green' : 'yellow';
        
        modal.innerHTML = `
            <div class="absolute inset-0 bg-black/20 backdrop-blur-md transition-opacity duration-300" onclick="ui.closeModals()"></div>
            <div class="relative bg-[var(--bg-card)] rounded-[32px] overflow-hidden shadow-2xl transform transition-all scale-100 flex flex-col" style="width: 700px; max-height: 85vh;">
                
                <!-- Header -->
                <div class="flex items-center justify-between px-8 py-6 border-b border-white/5 bg-gradient-to-r from-${moodColor}-500/5 to-transparent">
                    <div class="flex items-center gap-4">
                        <div class="w-14 h-14 rounded-2xl flex items-center justify-center transition-all ${isDaily ? 'bg-blue-500/15 text-blue-400' : 'bg-purple-500/15 text-purple-400'}">
                            <i class="ph-bold ${isDaily ? 'ph-notebook' : 'ph-brain'} text-2xl"></i>
                        </div>
                        <div>
                            <h3 class="text-xl font-bold text-[var(--text-main)]">${isDaily ? 'Revisione Giornaliera' : 'Revisione Settimanale'}</h3>
                            <p class="text-xs text-[var(--text-muted)] font-medium mt-1">${new Date(r.date).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
                        </div>
                    </div>
                    <button onclick="ui.closeModals()" class="group w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center transition-all text-[var(--text-muted)] hover:text-[var(--text-main)]">
                        <i class="ph-bold ph-x text-lg group-hover:rotate-90 transition-transform"></i>
                    </button>
                </div>

                <!-- Content -->
                <div class="flex-1 overflow-y-auto custom-scrollbar px-8 py-6">
                    <div class="space-y-6">
                        
                        <!-- Mood Display -->
                        <div class="flex items-center justify-center">
                            <div class="flex items-center gap-3 px-5 py-3 rounded-2xl border-2 border-${moodColor}-500/30 bg-${moodColor}-500/10">
                                <div class="text-center">
                                    <p class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">Mood</p>
                                    <p class="text-lg font-bold text-[var(--text-main)] capitalize">${r.mood}</p>
                                </div>
                            </div>
                        </div>

                        <!-- Main Reflection -->
                        ${r.generalNote ? `
                        <div class="bg-white/5 border border-white/10 rounded-2xl p-5">
                            <div class="flex items-center gap-2 mb-3">
                                <i class="ph-bold ph-chat-text text-lg text-[var(--accent-blue)]"></i>
                                <h4 class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">Riflessione</h4>
                            </div>
                            <p class="text-sm text-[var(--text-main)] leading-relaxed">${r.generalNote}</p>
                        </div>
                        ` : ''}

                        <!-- Errors and Improvements -->
                        <div class="grid grid-cols-2 gap-4">
                            ${r.errors ? `
                            <div class="bg-gradient-to-br from-red-500/5 to-red-500/[0.02] border border-red-500/20 rounded-xl p-4">
                                <div class="flex items-center gap-2 mb-2">
                                    <div class="w-7 h-7 rounded-lg bg-red-500/20 flex items-center justify-center">
                                        <i class="ph-bold ph-warning-circle text-base text-red-400"></i>
                                    </div>
                                    <h4 class="text-xs font-bold uppercase tracking-wider text-red-400">Errori</h4>
                                </div>
                                <p class="text-xs text-[var(--text-main)] leading-relaxed pl-9">${r.errors}</p>
                            </div>
                            ` : '<div></div>'}
                            
                            ${r.improvements ? `
                            <div class="bg-gradient-to-br from-green-500/5 to-green-500/[0.02] border border-green-500/20 rounded-xl p-4">
                                <div class="flex items-center gap-2 mb-2">
                                    <div class="w-7 h-7 rounded-lg bg-green-500/20 flex items-center justify-center">
                                        <i class="ph-bold ph-chart-line-up text-base text-green-400"></i>
                                    </div>
                                    <h4 class="text-xs font-bold uppercase tracking-wider text-green-400">Miglioramenti</h4>
                                </div>
                                <p class="text-xs text-[var(--text-main)] leading-relaxed pl-9">${r.improvements}</p>
                            </div>
                            ` : '<div></div>'}
                        </div>

                    </div>
                </div>

                <!-- Footer Actions -->
                <div class="flex items-center justify-between px-8 py-5 border-t border-white/5 bg-black/10 gap-3">
                    <button onclick="if(confirm('Eliminare questa revisione?')) { DataStore.deleteReview(${r.id}); ui.closeModals(); router.review(); }" class="px-5 py-2.5 rounded-xl text-sm font-semibold text-red-400 hover:text-white hover:bg-red-500/20 transition-all border border-red-500/30 hover:border-red-500/50 flex items-center gap-2">
                        <i class="ph-bold ph-trash text-lg"></i>
                        <span>Elimina</span>
                    </button>
                    <button onclick="ui.editReview(${r.id});" class="px-6 py-2.5 rounded-xl text-sm font-semibold text-white bg-[var(--accent-blue)] hover:bg-blue-600 shadow-lg shadow-blue-500/20 hover:shadow-blue-500/30 transition-all flex items-center gap-2">
                        <i class="ph-bold ph-pencil-simple text-lg"></i>
                        <span>Modifica</span>
                    </button>
                </div>
            </div>
        `;
        
        ui.openModal('modal-review');
    },
    
    editReview(id) {
        let r = null; 
        if (id) r = DataStore.data.reviews.find(x => x.id == id);
        const modal = document.getElementById('modal-review'); 
        if (!modal) return;
        
        modal.innerHTML = ui.renderReviewModalContent(r, true);
        ui.openModal('modal-review');
    },
    
    setReviewType(type) { 
        document.getElementById('r-type').value = type; 
        const btnD = document.getElementById('btn-daily'); 
        const btnW = document.getElementById('btn-weekly'); 
        if (type === 'daily') { 
            btnD.className = "group relative py-3 px-4 rounded-2xl border transition-all duration-200 flex items-center justify-center gap-2 bg-blue-500/10 border-blue-500/50 text-blue-400"; 
            btnW.className = "group relative py-3 px-4 rounded-2xl border transition-all duration-200 flex items-center justify-center gap-2 bg-white/5 border-white/10 text-[var(--text-muted)] hover:border-white/20 hover:text-[var(--text-main)]"; 
        } else { 
            btnW.className = "group relative py-3 px-4 rounded-2xl border transition-all duration-200 flex items-center justify-center gap-2 bg-purple-500/10 border-purple-500/50 text-purple-400"; 
            btnD.className = "group relative py-3 px-4 rounded-2xl border transition-all duration-200 flex items-center justify-center gap-2 bg-white/5 border-white/10 text-[var(--text-muted)] hover:border-white/20 hover:text-[var(--text-main)]"; 
        } 
    },

    updateMoodUI(btn) {
        const moodBtns = document.querySelectorAll('.mood-btn');
        moodBtns.forEach(b => {
            b.classList.remove('border-red-500/50', 'border-yellow-500/50', 'border-green-500/50', 'bg-red-500/10', 'bg-yellow-500/10', 'bg-green-500/10', 'scale-110');
        });
        btn.classList.add('scale-110');
        if (btn.textContent.includes('😞')) {
            btn.classList.add('border-red-500/50', 'bg-red-500/10');
        } else if (btn.textContent.includes('😊')) {
            btn.classList.add('border-green-500/50', 'bg-green-500/10');
        } else if (btn.textContent.includes('😐')) {
            btn.classList.add('border-yellow-500/50', 'bg-yellow-500/10');
        }
    },

    // --- OTHER UI UTILS ---
    toggleTodoModalMode() { const mode = document.querySelector('input[name="todo_mode"]:checked').value; if (mode === 'task') { document.getElementById('form-task').classList.remove('hidden'); document.getElementById('form-goal').classList.add('hidden'); } else { document.getElementById('form-task').classList.add('hidden'); document.getElementById('form-goal').classList.remove('hidden'); } },
    
    // Renders the *entire* todo modal content string
    renderTodoModalContent(mode = 'task', allowSwitch = true) {
        ui.todoTempState = { type: 'trading', importance: 'normal' };
        const todayLower = new Date().toLocaleDateString('it-IT', { weekday: 'long' }).toLowerCase();

        return `
                <div class="absolute inset-0 bg-black/60 backdrop-blur-md transition-opacity duration-300 ease-out" onclick="ui.closeModals()"></div>
                <div id="todo-content" class="relative bg-[var(--bg-card)] w-full max-w-lg rounded-[32px] p-8 border border-white/10 shadow-2xl transform transition-all duration-300 ease-out scale-100">
                    <div class="flex justify-between items-center mb-6">
                        <h3 class="text-2xl font-bold text-white tracking-tight" id="todo-modal-title">${mode === 'task' ? 'Nuovo Task' : 'Nuovo Obiettivo'}</h3>
                        <button onclick="ui.closeModals()" class="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center transition-all"><i class="ph-bold ph-x"></i></button>
                    </div>
                    ${allowSwitch ? `
                    <div class="bg-black/20 p-1 rounded-2xl flex relative mb-8">
                        <button id="tab-task" onclick="ui.switchTodoMode('task')" class="flex-1 py-3 rounded-xl text-xs font-bold transition-all ${mode === 'task' ? 'bg-[var(--bg-card)] shadow-lg text-white' : 'text-[var(--text-muted)] hover:text-white'}">
                            Task Giornaliero
                        </button>
                        <button id="tab-goal" onclick="ui.switchTodoMode('goal')" class="flex-1 py-3 rounded-xl text-xs font-bold transition-all ${mode === 'goal' ? 'bg-[var(--bg-card)] shadow-lg text-white' : 'text-[var(--text-muted)] hover:text-white'}">
                            Obiettivo Weekly
                        </button>
                    </div>` : ''}
                    <input type="hidden" id="todo-mode-input" value="${mode}">
                    <div id="form-container">
                        <form id="form-task" onsubmit="event.preventDefault(); ui.addTodo('task');" class="${mode === 'task' ? '' : 'hidden'} space-y-6">
                            <div class="bg-white/5 rounded-2xl px-4 py-3 border border-transparent focus-within:border-[var(--accent-blue)] transition-all">
                                <label class="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Cosa devi fare?</label>
                                <input type="text" id="todo-title" class="w-full bg-transparent border-none outline-none text-base font-bold text-white placeholder-white/20" placeholder="Es. Backtesting EURUSD 2024...">
                            </div>
                            <div class="grid grid-cols-2 gap-4">
                                <div class="bg-white/5 rounded-2xl px-4 py-3">
                                    <label class="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Giorno</label>
                                    <select id="todo-day" class="w-full bg-transparent border-none outline-none text-sm font-bold text-white appearance-none cursor-pointer">
                                        ${['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'].map(d => `<option value="${d}" class="bg-[#1c1c1e]" ${d.toLowerCase() === todayLower ? 'selected' : ''}>${d}</option>`).join('')}
                                    </select>
                                </div>
                                <div class="bg-white/5 rounded-2xl px-4 py-3">
                                    <label class="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-1">Tempo Stimato</label>
                                    <input type="text" id="todo-time" class="w-full bg-transparent border-none outline-none text-sm font-bold text-white placeholder-white/20" placeholder="Es. 30m">
                                </div>
                            </div>
                            <div>
                                <label class="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-2">Categoria</label>
                                <div class="grid grid-cols-3 gap-3">
                                    <button type="button" onclick="ui.setTaskType('Trading', this)" class="type-btn active flex flex-col items-center justify-center gap-2 p-3 rounded-2xl border border-transparent bg-white/5 hover:bg-white/10 transition-all">
                                        <i class="ph-bold ph-chart-line-up text-xl text-[var(--accent-blue)]"></i>
                                        <span class="text-[10px] font-bold">Trading</span>
                                    </button>
                                    <button type="button" onclick="ui.setTaskType('Salute', this)" class="type-btn flex flex-col items-center justify-center gap-2 p-3 rounded-2xl border border-transparent bg-white/5 hover:bg-white/10 transition-all text-[var(--text-muted)]">
                                        <i class="ph-bold ph-heart text-xl"></i>
                                        <span class="text-[10px] font-bold">Salute</span>
                                    </button>
                                    <button type="button" onclick="ui.setTaskType('Studio', this)" class="type-btn flex flex-col items-center justify-center gap-2 p-3 rounded-2xl border border-transparent bg-white/5 hover:bg-white/10 transition-all text-[var(--text-muted)]">
                                        <i class="ph-bold ph-student text-xl"></i>
                                        <span class="text-[10px] font-bold">Studio</span>
                                    </button>
                                </div>
                            </div>
                            <div>
                                <label class="block text-[10px] font-bold uppercase text-[var(--text-muted)] mb-2">Priorità</label>
                                <div class="grid grid-cols-2 gap-3">
                                    <button type="button" onclick="ui.setTaskImp('normal', this)" class="imp-btn active flex items-center justify-center gap-2 p-3 rounded-2xl border border-transparent bg-blue-500/10 text-blue-500 ring-1 ring-blue-500/50 transition-all">
                                        <i class="ph-bold ph-check-circle"></i>
                                        <span class="text-xs font-bold">Normale</span>
                                    </button>
                                    <button type="button" onclick="ui.setTaskImp('high', this)" class="imp-btn flex flex-col items-center justify-center gap-2 p-3 rounded-2xl border border-transparent bg-white/5 text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 transition-all">
                                        <i class="ph-bold ph-fire"></i>
                                        <span class="text-xs font-bold">Alta Priorità</span>
                                    </button>
                                </div>
                            </div>
                            <button type="submit" class="w-full mt-8 bg-[var(--accent-blue)] text-white py-4 rounded-2xl font-bold text-sm shadow-lg shadow-blue-500/30 hover:scale-[1.02] active:scale-[0.98] transition-all">Salva Task</button>
                        </form>
                        
                        <form id="form-goal" onsubmit="event.preventDefault(); ui.addTodo('goal');" class="${mode === 'goal' ? '' : 'hidden'} space-y-5">
                            
                            <!-- Main Goal -->
                            <div>
                                <label class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2 block">Obiettivo</label>
                                <input type="text" id="goal-title" class="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-base font-semibold text-white placeholder-white/30 outline-none focus:border-blue-500/50 transition-all" placeholder="Es. +5% di profitto questa settimana">
                            </div>

                            <!-- Reward & Punishment -->
                            <div class="grid grid-cols-2 gap-3">
                                <div>
                                    <label class="text-xs font-bold uppercase tracking-wider text-green-400 mb-2 block flex items-center gap-1.5">
                                        <i class="ph-bold ph-check-circle text-sm"></i>
                                        Premio
                                    </label>
                                    <input type="text" id="goal-reward" class="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white placeholder-white/30 outline-none focus:border-green-500/50 transition-all" placeholder="Es. Cena fuori">
                                </div>
                                
                                <div>
                                    <label class="text-xs font-bold uppercase tracking-wider text-red-400 mb-2 block flex items-center gap-1.5">
                                        <i class="ph-bold ph-x-circle text-sm"></i>
                                        Penitenza
                                    </label>
                                    <input type="text" id="goal-punishment" class="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white placeholder-white/30 outline-none focus:border-red-500/50 transition-all" placeholder="Es. 100 flessioni">
                                </div>
                            </div>

                            <!-- Submit Button -->
                            <button type="submit" class="w-full bg-[var(--accent-blue)] hover:bg-blue-600 text-white py-3 rounded-xl font-semibold text-sm transition-all mt-6">
                                Salva Obiettivo
                            </button>
                        </form>
                    </div>
                </div>
                `;
    },
    
    openTodoModal(mode = 'task', allowSwitch = true) {
        const modal = document.getElementById('modal-todo'); 
        if (!modal) return;
        
        modal.innerHTML = ui.renderTodoModalContent(mode, allowSwitch);
        ui.openModal('modal-todo');
    },

    setTaskType(type, btn) {
        ui.todoTempState.type = type;
        document.querySelectorAll('#form-task .type-btn').forEach(b => {
            b.classList.remove('active', 'bg-[var(--bg-card)]', 'ring-1', 'ring-[var(--accent-blue)]', 'text-white');
            b.classList.add('bg-white/5', 'text-[var(--text-muted)]');
            b.querySelector('i').classList.remove('text-[var(--accent-blue)]');
        });

        btn.classList.remove('bg-white/5', 'text-[var(--text-muted)]');
        btn.classList.add('active', 'bg-[var(--bg-card)]', 'ring-1', 'ring-[var(--accent-blue)]', 'text-white');
        btn.querySelector('i').classList.add('text-[var(--accent-blue)]');
    },

    setTaskImp(imp, btn) {
        ui.todoTempState.importance = imp;
        document.querySelectorAll('#form-task .imp-btn').forEach(b => {
            b.className = "imp-btn flex items-center justify-center gap-2 p-3 rounded-2xl border border-transparent bg-white/5 text-[var(--text-muted)] transition-all";
        });

        if (imp === 'high') {
            btn.className = "imp-btn active flex items-center justify-center gap-2 p-3 rounded-2xl border border-transparent bg-red-500/10 text-red-500 ring-1 ring-red-500/50 transition-all";
        } else {
            btn.className = "imp-btn active flex items-center justify-center gap-2 p-3 rounded-2xl border border-transparent bg-blue-500/10 text-blue-500 ring-1 ring-blue-500/50 transition-all";
        }
    },

    switchTodoMode(mode) {
        document.getElementById('todo-mode-input').value = mode;
        const taskForm = document.getElementById('form-task');
        const goalForm = document.getElementById('form-goal');
        const btnTask = document.getElementById('tab-task');
        const btnGoal = document.getElementById('tab-goal');
        const title = document.getElementById('todo-modal-title');

        if (btnTask && btnGoal) {
            if (mode === 'task') {
                title.innerText = 'Nuovo Task';
                taskForm.classList.remove('hidden');
                goalForm.classList.add('hidden');
                btnTask.className = 'flex-1 py-3 rounded-xl text-xs font-bold transition-all bg-[var(--bg-card)] shadow-lg text-white';
                btnGoal.className = 'flex-1 py-3 rounded-xl text-xs font-bold transition-all text-[var(--text-muted)] hover:text-white';
            } else {
                title.innerText = 'Nuovo Obiettivo';
                taskForm.classList.add('hidden');
                goalForm.classList.remove('hidden');
                btnGoal.className = 'flex-1 py-3 rounded-xl text-xs font-bold transition-all bg-[var(--bg-card)] shadow-lg text-white';
                btnTask.className = 'flex-1 py-3 rounded-xl text-xs font-bold transition-all text-[var(--text-muted)] hover:text-white';
            }
        }
    },

    addTodo(mode) {
        if (mode === 'task') {
            const t = {
                title: document.getElementById('todo-title').value,
                day: document.getElementById('todo-day').value,
                timeEst: document.getElementById('todo-time').value,
                importance: ui.todoTempState.importance,
                type: ui.todoTempState.type
            };
            if (!t.title) { return; }
            DataStore.addTodo(t);
        } else if (mode === 'goal') {
            const t = {
                title: document.getElementById('goal-title').value,
                reward: document.getElementById('goal-reward').value,
                punishment: document.getElementById('goal-punishment').value
            };
            if (!t.title) { return; }
            DataStore.addWeeklyGoal(t);
        }

        ui.closeModals();

        if (router.currentPage === 'todo') router.todo();
        else if (router.currentPage === 'review') router.review();
        else if (router.currentPage === 'dashboard') router.dashboard();
    },
    
    // Renders the *entire* account modal content string
    renderAccountModalContent(data) {
        const a = data || { name: '', size: 0, balance: 0, type: 'challenge', target: 0 };
        const isEdit = !!data;
        
        const typeColor = a.type === 'live' ? 'green' : a.type === 'funded' ? 'blue' : 'orange';
        
        return `
            <div class="absolute inset-0 bg-black/60 backdrop-blur-md transition-opacity duration-300" onclick="ui.closeModals()"></div>
            <div class="relative bg-gradient-to-br from-[var(--bg-card)] to-[var(--input-bg)] rounded-3xl overflow-hidden shadow-2xl transform transition-all scale-100 flex flex-col border border-white/10" style="width: 650px; max-height: 90vh;">
                
                <!-- Header -->
                <div class="relative px-8 py-6 border-b border-white/10">
                    <div class="relative flex items-center justify-between">
                        <div class="flex items-center gap-4">
                            <div class="w-14 h-14 rounded-2xl bg-[var(--accent-blue)] flex items-center justify-center">
                                <i class="ph-fill ph-wallet text-white text-3xl"></i>
                            </div>
                            <div>
                                <h3 class="text-2xl font-bold text-[var(--text-main)] tracking-tight">${isEdit ? 'Modifica Conto' : 'Crea Nuovo Conto'}</h3>
                                <p class="text-sm text-[var(--text-muted)] flex items-center gap-2 mt-1">
                                    <i class="ph-fill ph-gear text-xs"></i>
                                    Configura il tuo account di trading
                                </p>
                            </div>
                        </div>
                        <button onclick="ui.closeModals()" class="group w-11 h-11 rounded-xl bg-white/5 hover:bg-red-500/20 border border-white/10 hover:border-red-500/50 flex items-center justify-center transition-all duration-300 hover:rotate-90 hover:scale-110">
                            <i class="ph-bold ph-x text-xl text-[var(--text-muted)] group-hover:text-red-400 transition-colors"></i>
                        </button>
                    </div>
                </div>

                <!-- Content -->
                <div class="flex-1 overflow-y-auto custom-scrollbar px-8 py-6">
                    <form onsubmit="event.preventDefault(); ui.saveAccount(${isEdit ? a.id : ''})" class="space-y-6">
                        
                        <!-- Account Type -->
                        <div class="p-5 rounded-2xl bg-white/5 border border-white/10">
                            <label class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-4 flex items-center gap-2">
                                <i class="ph-bold ph-identification-card text-sm"></i>
                                Tipo di Account
                            </label>
                            <div class="grid grid-cols-3 gap-3" onchange="ui.toggleAccountFields()">
                                <label class="cursor-pointer group">
                                    <input type="radio" name="acc_type" value="live" class="peer sr-only" ${a.type === 'live' ? 'checked' : ''}>
                                    <div class="relative py-5 px-3 rounded-xl border-2 border-white/10 bg-white/5 peer-checked:border-[var(--accent-blue)] peer-checked:bg-[var(--accent-blue)]/10 hover:border-white/20 transition-all flex flex-col items-center gap-3">
                                        <i class="ph-fill ph-broadcast text-2xl text-[var(--text-muted)] peer-checked:text-[var(--accent-blue)]"></i>
                                        <span class="text-sm font-bold text-[var(--text-main)]">Live</span>
                                        <i class="ph-fill ph-check-circle absolute top-2 right-2 text-[var(--accent-blue)] opacity-0 peer-checked:opacity-100 transition-opacity"></i>
                                    </div>
                                </label>
                                <label class="cursor-pointer group">
                                    <input type="radio" name="acc_type" value="funded" class="peer sr-only" ${a.type === 'funded' ? 'checked' : ''}>
                                    <div class="relative py-5 px-3 rounded-xl border-2 border-white/10 bg-white/5 peer-checked:border-[var(--accent-blue)] peer-checked:bg-[var(--accent-blue)]/10 hover:border-white/20 transition-all flex flex-col items-center gap-3">
                                        <i class="ph-fill ph-medal text-2xl text-[var(--text-muted)] peer-checked:text-[var(--accent-blue)]"></i>
                                        <span class="text-sm font-bold text-[var(--text-main)]">Funded</span>
                                        <i class="ph-fill ph-check-circle absolute top-2 right-2 text-[var(--accent-blue)] opacity-0 peer-checked:opacity-100 transition-opacity"></i>
                                    </div>
                                </label>
                                <label class="cursor-pointer group">
                                    <input type="radio" name="acc_type" value="challenge" class="peer sr-only" ${a.type === 'challenge' ? 'checked' : ''}>
                                    <div class="relative py-5 px-3 rounded-xl border-2 border-white/10 bg-white/5 peer-checked:border-[var(--accent-blue)] peer-checked:bg-[var(--accent-blue)]/10 hover:border-white/20 transition-all flex flex-col items-center gap-3">
                                        <i class="ph-fill ph-trophy text-2xl text-[var(--text-muted)] peer-checked:text-[var(--accent-blue)]"></i>
                                        <span class="text-sm font-bold text-[var(--text-main)]">Challenge</span>
                                        <i class="ph-fill ph-check-circle absolute top-2 right-2 text-[var(--accent-blue)] opacity-0 peer-checked:opacity-100 transition-opacity"></i>
                                    </div>
                                </label>
                            </div>
                        </div>
                        
                        <!-- Account Name -->
                        <div>
                            <label class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-3 flex items-center gap-2">
                                <i class="ph-bold ph-tag text-sm"></i>
                                Nome Account
                            </label>
                            <input type="text" id="a-name" value="${a.name}" placeholder="Es. FTMO 100k" required class="w-full px-5 py-4 bg-white/5 border border-white/10 rounded-xl text-[var(--text-main)] placeholder-[var(--text-muted)] focus:border-[var(--accent-blue)] focus:bg-white/10 focus:outline-none transition-all font-semibold">
                        </div>
                        
                        <!-- Balance Fields -->
                        <div class="grid grid-cols-2 gap-4">
                            <div>
                                <label class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2 block flex items-center gap-2">
                                    <i class="ph-bold ph-coins text-sm"></i>
                                    Capitale Iniziale
                                </label>
                                <div class="relative">
                                    <span class="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)] font-bold">$</span>
                                    <input type="number" id="a-size" value="${a.size}" placeholder="10000" step="100" required class="w-full pl-8 pr-4 py-3 bg-white/5 border border-white/10 rounded-xl text-[var(--text-main)] placeholder-[var(--text-muted)] focus:border-blue-500/50 focus:bg-white/10 focus:outline-none transition-all font-semibold">
                                </div>
                            </div>
                            <div>
                                <label class="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2 block flex items-center gap-2">
                                    <i class="ph-bold ph-trend-up text-sm"></i>
                                    Bilancio Attuale
                                </label>
                                <div class="relative">
                                    <span class="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)] font-bold">$</span>
                                    <input type="number" id="a-balance" value="${a.balance}" placeholder="10000.00" step="0.01" required class="w-full pl-8 pr-4 py-3 bg-white/5 border border-white/10 rounded-xl text-[var(--text-main)] placeholder-[var(--text-muted)] focus:border-blue-500/50 focus:bg-white/10 focus:outline-none transition-all font-semibold">
                                </div>
                            </div>
                        </div>
                        
                        <!-- Challenge Target (conditional) -->
                        <div id="eval-fields" class="${a.type === 'challenge' ? '' : 'hidden'}">
                            <div class="bg-orange-500/5 border border-orange-500/20 rounded-xl p-4">
                                <div class="flex items-center gap-2 mb-3">
                                    <i class="ph-bold ph-target text-lg text-orange-400"></i>
                                    <label class="text-xs font-bold uppercase tracking-wider text-orange-400">Target Challenge</label>
                                </div>
                                <div class="relative">
                                    <span class="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)] font-bold">$</span>
                                    <input type="number" id="a-target" value="${a.target}" placeholder="11000.00" step="0.01" class="w-full pl-8 pr-4 py-3 bg-white/10 border border-white/20 rounded-xl text-[var(--text-main)] placeholder-[var(--text-muted)] focus:border-orange-500/50 focus:bg-white/15 focus:outline-none transition-all font-semibold">
                                </div>
                                <p class="text-xs text-[var(--text-muted)] mt-2">Imposta il target di profitto da raggiungere per superare la challenge</p>
                            </div>
                        </div>

                    </form>
                </div>

                <!-- Footer -->
                <div class="flex items-center justify-end px-8 py-6 border-t border-white/10 bg-black/10 gap-3">
                    <button onclick="ui.closeModals()" class="px-6 py-3 rounded-xl text-sm font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-white/10 transition-all border border-white/10">
                        Annulla
                    </button>
                    <button onclick="event.preventDefault(); ui.saveAccount(${isEdit ? a.id : ''})" class="px-8 py-3 rounded-xl text-sm font-bold text-white bg-[var(--accent-blue)] hover:bg-blue-600 transition-all flex items-center gap-2">
                        <i class="ph-bold ph-check-circle text-lg"></i>
                        <span>${isEdit ? 'Salva Modifiche' : 'Crea Conto'}</span>
                    </button>
                </div>
            </div>
        `;
    },
    
    openNewAccountModal() {
        const modal = document.getElementById('modal-account');
        if (!modal) return;
        modal.innerHTML = ui.renderAccountModalContent(null);
        ui.openModal('modal-account');
    },
    
    toggleAccountFields() {
        const type = document.querySelector('input[name="acc_type"]:checked').value;
        const div = document.getElementById('eval-fields');
        if (type === 'challenge') div.classList.remove('hidden');
        else div.classList.add('hidden');
    },
    
    saveAccount(id) {
        const type = document.querySelector('input[name="acc_type"]:checked').value;
        let target = 0;
        if (type === 'challenge') {
            target = parseFloat(document.getElementById('a-target').value) || 0;
            if (!target) {
                return;
            }
        }

        const a = {
            id: id || Date.now(),
            name: document.getElementById('a-name').value,
            size: parseFloat(document.getElementById('a-size').value) || 0,
            balance: parseFloat(document.getElementById('a-balance').value) || 0,
            type: type,
            target: target
        };

        if (!a.name || !a.size) { return; }

        if(id) {
            const idx = DataStore.data.accounts.findIndex(acc => acc.id === id);
            if(idx !== -1) DataStore.data.accounts[idx] = a;
        } else {
            DataStore.data.accounts.push(a);
        }
        
        DataStore.save();
        ui.closeModals();
        if (router.currentPage === 'accounts') router.navigate('accounts');
        else if (router.currentPage === 'system') router.navigate('system');
    },
    
    deleteAccount(e, id) { e.stopPropagation(); if (confirm('Eliminare conto?')) { DataStore.deleteAccount(id); if (router.currentPage === 'accounts') router.navigate('accounts'); else if (router.currentPage === 'system') router.navigate('system'); } },
    
    // NEW HELPER: Select Account in Payout Modal
    selectAccountInPayoutModal(id, btn) {
        document.getElementById('p-acc-id').value = id;
        document.querySelectorAll('.payout-acc-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
    },

    // Renders the *entire* Payout modal content string
    renderPayoutModalContent(defaultAccountId) {
        const accs = DataStore.data.accounts.filter(a => a.type === 'live' || a.type === 'funded');
        const buttonsHtml = accs.map((a, index) => {
            const isActive = a.id == defaultAccountId; 
            return `
                        <button type="button" 
                            onclick="ui.selectAccountInPayoutModal(${a.id}, this)"
                            class="payout-acc-btn px-4 py-2.5 rounded-xl font-bold text-sm ${isActive ? 'bg-green-500/20 border-2 border-green-500 text-green-400' : 'bg-[var(--input-bg)] border-2 border-white/10 text-[var(--text-muted)] hover:border-white/20'} transition-all" 
                            data-id="${a.id}">
                            <div class="flex items-center gap-2">
                                <i class="ph-fill ph-wallet"></i>
                                <span>${a.name}</span>
                                <span class="text-xs opacity-70">(${ui.formatCurrency(a.balance)})</span>
                            </div>
                        </button>
                    `;
        }).join('');

        return `
                    <div class="absolute inset-0 bg-black/60 backdrop-blur-md" onclick="ui.closeModals()"></div>
                    <div class="relative bg-gradient-to-br from-[var(--bg-card)] to-[var(--input-bg)] w-full max-w-lg rounded-3xl overflow-hidden border border-white/10 shadow-2xl transform transition-all scale-95">
                        <!-- Header -->
                        <div class="relative px-8 py-6 border-b border-white/10">
                            <div class="relative flex justify-between items-center">
                                <div class="flex items-center gap-4">
                                    <div class="w-14 h-14 rounded-2xl bg-green-500 flex items-center justify-center">
                                        <i class="ph-fill ph-bank text-white text-3xl"></i>
                                    </div>
                                    <div>
                                        <h3 class="text-2xl font-bold text-white tracking-tight">Richiesta Payout</h3>
                                        <p class="text-sm text-[var(--text-muted)] mt-1">
                                            Preleva i tuoi profitti
                                        </p>
                                    </div>
                                </div>
                                <button onclick="ui.closeModals()" class="w-11 h-11 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center transition-all">
                                    <i class="ph-bold ph-x text-xl text-[var(--text-muted)]"></i>
                                </button>
                            </div>
                        </div>

                        <!-- Body -->
                        <div class="px-8 py-6 space-y-6">
                            <input type="hidden" id="p-acc-id" value="${defaultAccountId}">

                            <!-- Selezione Account -->
                            <div class="p-5 rounded-2xl bg-white/5 border border-white/10">
                                <label class="flex items-center gap-2 text-xs font-bold text-[var(--text-muted)] uppercase mb-4">
                                    <i class="ph-bold ph-wallet text-sm"></i>
                                    Seleziona Conto
                                </label>
                                <div id="p-acc-buttons" class="flex flex-col gap-2">
                                    ${buttonsHtml}
                                </div>
                            </div>

                            <!-- Importo -->
                            <div>
                                <label class="flex items-center gap-2 text-xs font-bold text-[var(--text-muted)] uppercase mb-3">
                                    <i class="ph-bold ph-currency-dollar text-sm"></i>
                                    Importo Payout
                                </label>
                                <div class="relative flex items-center">
                                    <span class="absolute left-5 text-2xl font-bold text-green-400 z-10 pointer-events-none">$</span>
                                    <input type="number" id="p-amount" step="0.01"
                                        class="w-full pl-12 pr-6 py-4 bg-white/5 border border-white/10 focus:border-green-500 rounded-xl text-[var(--text-main)] placeholder-[var(--text-muted)] focus:bg-white/10 focus:outline-none transition-all font-bold text-2xl"
                                        placeholder="0.00">
                                </div>
                            </div>

                            <!-- Info Box -->
                            <div class="p-4 bg-white/5 rounded-xl border border-white/10 flex gap-3">
                                <i class="ph-fill ph-info text-[var(--text-muted)] text-lg"></i>
                                <p class="text-xs text-[var(--text-muted)] leading-relaxed">Il payout verrà sottratto automaticamente dal saldo del conto e registrato nello storico dei trade.</p>
                            </div>

                            <!-- Pulsante Conferma -->
                            <button onclick="ui.processPayout()"
                                class="w-full bg-green-500 hover:bg-green-600 text-white font-bold py-4 rounded-xl transition-all flex items-center justify-center gap-2">
                                <i class="ph-bold ph-check-circle text-xl"></i>
                                <span>Conferma Payout</span>
                            </button>
                        </div>
                    </div>
                `;
    },

    // UPDATED: openPayoutModal
    openPayoutModal(defaultAccId) {
        const accs = DataStore.data.accounts.filter(a => a.type === 'live' || a.type === 'funded');
        if (accs.length === 0) {
            ui.showToast('Nessun account Live o Funded disponibile');
            return;
        }
        
        const initialAccId = defaultAccId || accs[0].id;
        const modal = document.getElementById('modal-payout');
        if (!modal) return;
        
        modal.innerHTML = ui.renderPayoutModalContent(initialAccId);
        
        // Assicura che l'input amount sia vuoto
        document.getElementById('p-amount').value = '';
        
        ui.openModal('modal-payout');
    },
    
    // UPDATED: processPayout
    processPayout() { 
        const id = document.getElementById('p-acc-id').value; 
        const amt = document.getElementById('p-amount').value; 
        
        if (!id) {
            ui.showToast('Seleziona un conto');
            return;
        }
        
        if (!amt || isNaN(parseFloat(amt)) || parseFloat(amt) <= 0) {
            ui.showToast('Inserisci un importo valido');
            return;
        }
        
        if (id && amt) { 
            DataStore.payout(parseInt(id), parseFloat(amt)); 
            ui.closeModals(); 
            // Ricarica la dashboard per aggiornare la chart
            router.navigate('dashboard'); 
            ui.showToast('Payout registrato!'); 
        } 
    },
    
    exportData() { const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(DataStore.data)); const downloadAnchorNode = document.createElement('a'); downloadAnchorNode.setAttribute("href", dataStr); downloadAnchorNode.setAttribute("download", "eazytrader_backup_" + new Date().toISOString().slice(0, 10) + ".json"); document.body.appendChild(downloadAnchorNode); downloadAnchorNode.click(); downloadAnchorNode.remove(); },
    
    // LOGICA DI IMPORT MODIFICATA PER SUPPORTO ARRAY DI TRADE
    importData(input) {
        const file = input.files[0];
        if (!file) return;
        const reader = new FileReader();

        reader.onload = (e) => {
            try {
                const json = JSON.parse(e.target.result);
                const firstAccountId = DataStore.data.accounts.length ? DataStore.data.accounts[0].id : '';

                // 1. Importazione Backup COMPLETO
                if (typeof json === 'object' && json !== null && Array.isArray(json.trades)) {
                    if (confirm('Importare il backup COMPLETO? I dati attuali verranno sovrascritti.')) {
                        DataStore.data = { ...DataStore.data, ...json };
                        DataStore.save();
                        ui.showToast('Backup completo importato con successo!');
                        setTimeout(() => location.reload(), 500);
                    }
                }
                // 2. Importazione Array di Trade (MT4/MT5 Export style)
                else if (Array.isArray(json) && json.length > 0) {
                    if (!firstAccountId) {
                        ui.showToast('⚠️ Crea almeno un conto prima di importare');
                        return;
                    }

                    if (confirm(`Importare ${json.length} nuovi trade? I trade verranno AGGIUNTI allo storico attuale.`)) {
                        let newTradesCount = 0;
                        
                        // Mappa e normalizza i trade importati
                        const newTrades = json.map(t => {
                            // Validazione minimale
                            if (!t.asset || !t.date || typeof t.pnl === 'undefined') return null;

                            newTradesCount++;
                            return {
                                id: Date.now() + newTradesCount, // ID Unico
                                type: 'trade',
                                asset: (t.asset || 'N/A').toUpperCase(),
                                date: new Date(t.date).toISOString(), // Normalizza data
                                direction: (t.direction || (t.pnl >= 0 ? 'LONG' : 'SHORT')).toUpperCase(),
                                pnl: parseFloat(t.pnl) || 0,
                                status: 'executed',
                                rr: t.rr || '',
                                session: t.session || 'N/A',
                                strategy: t.strategy || 'N/A',
                                notes: t.notes || 'Importato da Export Esterno.',
                                mistakes: t.mistakes || '',
                                improvements: t.improvements || '',
                                images: t.images || [],
                                timeframe: t.timeframe || 'H4',
                                accountId: firstAccountId // Assegna al primo conto disponibile
                            };
                        }).filter(t => t !== null);

                        if (newTrades.length > 0) {
                            // Aggiungi i trade in testa all'array
                            DataStore.data.trades.unshift(...newTrades);
                            DataStore.save();
                            ui.showToast(`${newTrades.length} trade importati con successo!`);
                            
                            if (router.currentPage === 'journal') router.journal();
                            else if (router.currentPage === 'dashboard') router.dashboard();
                            else if (['system', 'settings', 'accounts'].includes(router.currentPage)) router.navigate('system');
                            
                        } else {
                            ui.showToast('⚠️ Nessun trade valido nel file');
                        }
                    }
                }
                // 3. File non valido
                else {
                    ui.showToast('⚠️ File non valido. Usa un backup EazyTrader');
                }

            } catch (err) {
                ui.showToast('❌ Errore durante l\'analisi del file JSON');
            }
        };

        reader.readAsText(file);
    },
    
    formatCurrency(n) { return isNaN(n) ? '$0.00' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n); },
    formatDate(s) { return new Date(s).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); },
    
    setupScrollProgress() {
        const progress = document.getElementById('scroll-progress');
        if (!progress) return;
        
        window.addEventListener('scroll', () => {
            const winScroll = document.documentElement.scrollTop;
            const height = document.documentElement.scrollHeight - document.documentElement.clientHeight;
            const scrolled = (winScroll / height) * 100;
            progress.style.width = scrolled + '%';
        });
    },
    
    celebrateSuccess() {
        const confetti = document.createElement('div');
        confetti.className = 'fixed inset-0 pointer-events-none z-[100] flex items-center justify-center';
        confetti.innerHTML = `
            <div class="text-8xl animate-bounce">🎉</div>
        `;
        document.body.appendChild(confetti);
        setTimeout(() => confetti.remove(), 2000);
    }
};

window.ui = ui;
window.DataStore = DataStore;
window.router = router;

// MOBILE OPTIMIZATIONS
const MobileOptimizer = {
    init() {
        this.detectDevice();
        this.setupTouchEvents();
        this.preventDoubleTapZoom();
        this.setupKeyboardHandling();
        this.setupOrientationChange();
        this.setupPWA();
    },

    detectDevice() {
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
        
        if (isMobile) {
            document.body.classList.add('is-mobile');
        }
        if (isIOS) {
            document.body.classList.add('is-ios');
        }
    },

    setupTouchEvents() {
        // Migliora responsività al touch rimuovendo il delay di 300ms
        let lastTouchEnd = 0;
        document.addEventListener('touchend', (e) => {
            const now = Date.now();
            if (now - lastTouchEnd <= 300) {
                e.preventDefault();
            }
            lastTouchEnd = now;
        }, { passive: false });

        // Aggiungi feedback haptic su dispositivi supportati
        if ('vibrate' in navigator) {
            document.querySelectorAll('button, .dock-icon').forEach(btn => {
                btn.addEventListener('touchstart', () => {
                    navigator.vibrate(10);
                }, { passive: true });
            });
        }
    },

    preventDoubleTapZoom() {
        // Previene zoom con doppio tap
        let lastTouchEnd = 0;
        document.addEventListener('touchend', (e) => {
            const now = Date.now();
            if (now - lastTouchEnd <= 300) {
                e.preventDefault();
            }
            lastTouchEnd = now;
        }, false);
    },

    setupKeyboardHandling() {
        // Gestisce la tastiera mobile per evitare che copra gli input
        if ('visualViewport' in window) {
            let prevHeight = window.visualViewport.height;
            
            window.visualViewport.addEventListener('resize', () => {
                const currentHeight = window.visualViewport.height;
                const diff = prevHeight - currentHeight;
                
                // Tastiera aperta
                if (diff > 0) {
                    const focusedElement = document.activeElement;
                    if (focusedElement && (focusedElement.tagName === 'INPUT' || focusedElement.tagName === 'TEXTAREA' || focusedElement.tagName === 'SELECT')) {
                        setTimeout(() => {
                            focusedElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }, 300);
                    }
                }
                
                prevHeight = currentHeight;
            });
        }

        // Auto-scroll quando un input ottiene focus (fallback)
        document.addEventListener('focusin', (e) => {
            if (e.target.matches('input, textarea, select')) {
                setTimeout(() => {
                    e.target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 300);
            }
        });
    },

    // Scroll progress indicator
    setupScrollProgress() {
        const progressBar = document.getElementById('scroll-progress');
        const mainContent = document.getElementById('main-content');
        
        if (progressBar && mainContent) {
            mainContent.addEventListener('scroll', () => {
                const scrollTop = mainContent.scrollTop;
                const scrollHeight = mainContent.scrollHeight - mainContent.clientHeight;
                const scrollPercent = scrollHeight > 0 ? (scrollTop / scrollHeight) * 100 : 0;
                progressBar.style.width = `${Math.min(scrollPercent, 100)}%`;
            });
        }
    },

    setupOrientationChange() {
        // Gestisce il cambio di orientamento
        window.addEventListener('orientationchange', () => {
            // Piccolo delay per permettere al browser di adattarsi
            setTimeout(() => {
                // Forza un reflow per evitare problemi di layout
                document.body.style.display = 'none';
                document.body.offsetHeight; // Force reflow
                document.body.style.display = '';
            }, 100);
        });
    },

    setupPWA() {
        // Service Worker per PWA
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js')
                .then(() => {
                    // Service Worker registrato con successo
                })
                .catch(() => {
                    // Registrazione fallita - l'app funziona comunque
                });
        }

        // Gestisce l'installazione PWA
        let deferredPrompt;
        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            deferredPrompt = e;
        });

        window.addEventListener('appinstalled', () => {
            deferredPrompt = null;
            ui.showToast('App installata con successo! ✨');
        });
    },

    // Confetti effect for milestones
    celebrateSuccess() {
        const colors = ['#0A84FF', '#30D158', '#FF453A', '#FF9F0A', '#BF5AF2'];
        const confettiCount = 60;
        const container = document.createElement('div');
        container.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:9999;overflow:hidden;';
        document.body.appendChild(container);

        for (let i = 0; i < confettiCount; i++) {
            const confetti = document.createElement('div');
            const size = Math.random() * 8 + 6;
            const left = Math.random() * 100;
            const duration = Math.random() * 2 + 2;
            const delay = Math.random() * 0.5;
            
            confetti.style.cssText = `
                position: absolute;
                width: ${size}px;
                height: ${size}px;
                background: ${colors[Math.floor(Math.random() * colors.length)]};
                left: ${left}%;
                top: -20px;
                opacity: 1;
                border-radius: ${Math.random() > 0.5 ? '50%' : '2px'};
                transform: rotate(${Math.random() * 360}deg);
                animation: confettiFall ${duration}s ease-out ${delay}s forwards;
                box-shadow: 0 0 10px rgba(0,0,0,0.1);
            `;
            container.appendChild(confetti);
        }

        // Stile animazione confetti
        if (!document.getElementById('confetti-style')) {
            const style = document.createElement('style');
            style.id = 'confetti-style';
            style.textContent = `
                @keyframes confettiFall {
                    0% {
                        transform: translateY(0) rotate(0deg) scale(1);
                        opacity: 1;
                    }
                    100% {
                        transform: translateY(110vh) rotate(${Math.random() * 720 - 360}deg) scale(0.5);
                        opacity: 0;
                    }
                }
            `;
            document.head.appendChild(style);
        }

        setTimeout(() => container.remove(), 5000);
    }
};

document.addEventListener('DOMContentLoaded', () => {
    ui.init();
    MobileOptimizer.init();
});