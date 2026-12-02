# hTracker — Work Hours Manager (Cloud & PWA)

Applicazione web multi-utente per gestire ore lavorative, straordinari, trasferte, ferie, obiettivi mensili e pagamenti con accesso **Google**, database **Firebase Firestore** in tempo reale, export **PDF / CSV / JSON** e installazione **PWA** su iPhone, Android e Desktop.

---

## Pubblicazione automatica su GitHub Pages

Il progetto include già il workflow automatico `.github/workflows/deploy-pages.yml` configurato per i percorsi relativi di GitHub Pages e il manifest PWA.

### 1. Carica il codice su GitHub
Crea un repository su GitHub (es. `htracker`) e carica i file sul branch `main`:

```bash
git init
git add .
git commit -m "Initial release hTracker v2.0.0"
git branch -M main
git remote add origin https://github.com/<TUO-USERNAME>/<NOME-REPO>.git
git push -u origin main
```

### 2. Deploy automatico tramite GitHub Actions
Al primo push su `main` (o `master`), il workflow `.github/workflows/deploy-pages.yml`:
1. Configura e attiva automaticamente **GitHub Pages** tramite `actions/configure-pages@v5` (se hai un repository privato o se preferisci impostarlo manualmente, vai su **Settings → Pages → Source: GitHub Actions**).
2. Rileva automaticamente il percorso base corretto (`/<NOME-REPO>/`, `/` per siti `<username>.github.io` oppure dominio personalizzato), compila l'app PWA e la pubblica online.
3. Puoi seguire lo stato e ottenere il link finale nella scheda **Actions** del repository:
   `https://<TUO-USERNAME>.github.io/<NOME-REPO>/`

### 3. Autorizza il dominio in Firebase Authentication (Passaggio obbligatorio)
Per consentire il **Login con Google** dal sito pubblicato su GitHub Pages:
1. Apri la [Firebase Console](https://console.firebase.google.com/) e seleziona il tuo progetto Firebase.
2. Vai su **Authentication → Settings → Authorized domains**.
3. Clicca **Add domain** e aggiungi `<TUO-USERNAME>.github.io` (oppure il tuo eventuale dominio personalizzato).

> **Sicurezza**: prima di aprire l'app a molti utenti esterni, verifica e rafforza eventualmente le regole in `firestore.rules` e limita la chiave browser per HTTP referrer nella Google Cloud Console.

### 4. Collega la migrazione dalla vecchia app Google Apps Script
Nel file `index.html` della tua vecchia app imposta `NEW_APP_URL` con il parametro `?migrate=1`:

```javascript
var NEW_APP_URL = 'https://<TUO-USERNAME>.github.io/<NOME-REPO>/?migrate=1';
```

In questo modo, quando gli utenti cliccano **Aggiorna ora**, scaricano `hTracker_migrazione.csv` e all'apertura della nuova app vedranno subito il wizard pronto per importare giorni, pagamenti, tariffe e obiettivi mensili in un solo passaggio.

---

## Sviluppo Locale

```bash
npm install
npm run dev
```

Altri comandi utili:
- `npm run build` — genera la build di produzione in `dist/` (usa `VITE_BASE_PATH=/nome-repo/ npm run build` per simulare un sottopercorso)
- `npm run preview` — anteprima locale della build di produzione
- `npm run lint` — controllo TypeScript (`tsc --noEmit`)
