# Una nuova istanza da zero · guida passo passo

> Dossier del 2026-12-13. Per chi vuole la **sua** copia dell'app: la sua fork, il suo progetto Firebase, il suo
> progetto Vercel, i suoi dati. Vale per chiunque faccia la fork; il primo caso è un amico del proprietario che
> preferisce un'istanza sua a un account nell'istanza del proprietario. Codice letto: `main` a `1cb71d1`.
> Stato: **decisioni prese** il 2026-12-13 (§ 9).
>
> SETUP.md resta la guida tecnica di upstream (sviluppo locale, emulatori, Playwright); questa è la lista dei passi
> per mettere in piedi una istanza **di produzione privata** per una persona sola, e rimanda a SETUP.md dove serve.

## 1. Obiettivo

Una persona apre la sua app su `https://<suo-progetto>.vercel.app`, si registra **solo lei**, porta dentro la sua
storia e da lì in poi la usa e la personalizza senza toccare l'istanza di nessun altro. Gli aggiornamenti del fork
d'origine le arrivano con un clic.

## 2. Perimetro

**Incluso**: gli account da creare, Firebase (progetto, Auth, Firestore, regole, indici, credenziali), Vercel
(progetto, variabili, cron), la prima registrazione e la chiusura delle iscrizioni, i servizi facoltativi, i backup,
gli aggiornamenti dalla fork, l'import dei dati da un foglio di calcolo, i controlli finali.

**Escluso**: codice nuovo (D-NI4); la demo pubblica (`NEXT_PUBLIC_DEMO_*`); il vault e la wiki (`WIKI_*`), che sono
del proprietario d'origine; un dominio proprio; il piano Blaze.

## 3. Chi fa cosa

Due ruoli. La **persona** è chi avrà l'istanza; l'**aiutante** è chi la installa con lei (nel primo caso, il
proprietario della fork d'origine, dal suo computer con la repo e `firebase-tools`).

| Passo | Persona | Aiutante |
| --- | --- | --- |
| 4.1 Fork su GitHub | ✔ | |
| 4.2 Progetto Firebase, Auth, Firestore | ✔ | |
| 4.2 Aggiungere l'aiutante come Editor del progetto | ✔ | |
| 4.3 Regole e indici | | ✔ |
| 4.4 Credenziali (config web, chiave di servizio) | ✔ (le scarica) | |
| 4.5 Progetto Vercel e variabili | ✔ (le incolla) | ✔ (dice quali) |
| 4.6 Prima registrazione | ✔ | |
| 4.7 Chiudere le iscrizioni | ✔ (Vercel) | ✔ (console Firebase) |
| 6 Import dei dati | ✔ | ✔ (prepara il CSV) |
| 7 Backup | ✔ (se ha un Mac) | ✔ (altrimenti) |
| Togliere l'aiutante dal progetto Firebase, a setup finito | ✔ | |

La chiave di servizio (Admin) dà accesso completo al database: la scarica e la custodisce la persona, la incolla
lei su Vercel. L'aiutante lavora con il **suo** login di `firebase-tools` come membro del progetto (D-NI5), e per gli
script Admin (`users:allow`, `backup:export`) solo con una chiave che la persona gli passa per quella sessione e
che poi si revoca (Firebase › Impostazioni › Account di servizio).

## 4. I passi

### 4.1 La fork

1. GitHub › `Ciocc128/net-worth-tracker` › **Fork** sul proprio account. La fork di una repo pubblica è pubblica
   (D-NI3): i dati non stanno mai nella repo, solo in Firebase, quindi non è un problema; lo è solo per ciò che si
   committa (mai `.env.local`, mai file con dati veri).
2. **Actions**: sulle fork le GitHub Actions sono spente finché non le si accende. `ci.yml` (test a ogni push) è
   utile; «Addizionali, aggiorna dal MEF» apre PR due volte l'anno (22/12, 10/4) e chiede i permessi di scrittura
   in Settings › Actions › General. Se non si personalizza il codice, si lasciano spente entrambe: gli
   aggiornamenti arrivano dalla fork d'origine (§ 5).

### 4.2 Il progetto Firebase

Come SETUP.md › Firebase Setup, Step 1–3, con queste scelte:

1. Nuovo progetto, Google Analytics **no**. Resta sul piano **Spark** (gratuito): 50.000 letture e 20.000 scritture
   al giorno su Firestore, poi si ferma fino al giorno dopo. Per una persona sola basta largamente.
2. **Authentication** › Metodi di accesso: **Email/Password**. Google è facoltativo: se lo si attiva, il dominio
   Vercel va aggiunto in Authentication › Impostazioni › **Domini autorizzati**, o il popup fallisce.
3. **Firestore** in modalità produzione, località **`eur3` (Europa)**: le funzioni Vercel girano a Francoforte
   (`vercel.json` › `regions: ["fra1"]`). La località non si cambia più.
4. Impostazioni del progetto › **Utenti e autorizzazioni** › aggiungere l'aiutante come **Editor** (D-NI5).

### 4.3 Regole e indici (aiutante)

Dalla repo, sul computer dell'aiutante:

```bash
firebase login                              # una volta
firebase deploy --only firestore --project <id-del-progetto-nuovo>
```

**Sempre `--project`**: `.firebaserc` della repo punta al progetto di **upstream** (`net-worth-tracker-3e914`), e un
deploy senza `--project` andrebbe lì (e fallirebbe per permessi). In alternativa `firebase use --add` nella fork della
persona. Gli indici impiegano qualche minuto (console › Firestore › Indici).

Tutte le regole stanno in `firestore.rules`: un solo deploy pubblica anche quelle che sull'istanza d'origine si sono
pubblicate a mano una per volta (`allowed-users`, `expense-totals`, `cron-runs`, `deliveries`, `payslips`…).

### 4.4 Le credenziali (persona)

- **Config web**: Impostazioni del progetto › Le tue app › Web (`</>`), un nome qualsiasi, copiare i sei valori
  (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).
- **Chiave di servizio**: Impostazioni del progetto › Account di servizio › **Genera nuova chiave privata**. È un JSON:
  si incolla intero su Vercel (`FIREBASE_SERVICE_ACCOUNT_KEY`, vedi VERCEL_SETUP.md) e poi lo si conserva in un posto
  sicuro, fuori da ogni repo.

### 4.5 Il progetto Vercel (persona, con l'aiutante)

1. Vercel (piano **Hobby**, gratuito per uso personale) › Add New › Project › importare la fork. Framework Next.js,
   tutto di default. Node 24 viene da `package.json`.
2. **Variabili d'ambiente**, in Production e Preview (tabella sotto). Le `NEXT_PUBLIC_*` entrano nel bundle al build:
   dopo averle cambiate serve un **Redeploy**.
3. Deploy. I tre cron di `vercel.json` (dividendi 17, snapshot 18, riepiloghi 19 UTC) partono da soli sulla
   produzione: su Hobby ognuno gira una volta al giorno, in un minuto qualsiasi della sua ora.

| Variabile | Valore | Note |
| --- | --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY` … `NEXT_PUBLIC_FIREBASE_APP_ID` | i sei valori della config web | obbligatorie |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | il JSON della chiave, intero | obbligatoria |
| `CRON_SECRET` | una stringa casuale lunga (`openssl rand -hex 32`) | obbligatoria; Vercel la passa ai cron |
| `NEXT_PUBLIC_APP_URL` | `https://<progetto>.vercel.app` | obbligatoria |
| `NEXT_PUBLIC_REGISTRATION_WHITELIST_ENABLED` | `true` | **prima** della registrazione (4.6) |
| `REGISTRATION_WHITELIST` | la sola email della persona | idem |
| `NEXT_PUBLIC_REGISTRATIONS_ENABLED` | `false` | **dopo** la registrazione (4.7) |
| `NEXT_PUBLIC_ASSISTANT_AI_ENABLED` | `false` | finché non c'è una chiave Anthropic sua (D-NI6) |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | chiave di un account Resend **suo**, `onboarding@resend.dev` | facoltative: senza, niente email. Il mittente condiviso consegna solo all'email del proprietario dell'account Resend, cioè a lei |
| `EMAIL_RECIPIENT_ALLOWLIST` | la sua email | consigliata: le email partono solo verso questi indirizzi |
| `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `FRED_API_KEY` | vuote, o chiavi **sue** | senza OpenRouter le email partono senza commento AI; senza FRED Rendimenti usa il tasso scritto in Impostazioni |
| `WIKI_*`, `NEXT_PUBLIC_DEMO_*` | vuote | fuori perimetro |

**Ai default l'app ammette chiunque si registri** (`lib/server/registrationPolicy.ts`): per questo la whitelist va
messa prima di aprire l'URL a chiunque.

### 4.6 La prima registrazione (persona)

1. Aprire `https://<progetto>.vercel.app/register` e registrarsi con l'email della whitelist. La registrazione crea il
   profilo e l'allocazione di default e ammette l'utente (`POST /api/auth/activate` → `allowed-users/{uid}`); il primo
   accesso è nella vista **Essenziale** (Impostazioni › Funzioni › «Cosa vedi» per passare a Completa).
2. **Non** creare l'utente dalla console Firebase: salta profilo e allocazione di default, e poi va ammesso con
   `npm run users:allow -- <email>`.

### 4.7 Chiudere le iscrizioni

1. Vercel: `NEXT_PUBLIC_REGISTRATIONS_ENABLED=false` in Production e Preview, Redeploy.
2. Console Firebase › Authentication › Impostazioni › Azioni utente: togliere «Abilita creazione (registrazione)».
   Così nemmeno il popup di Google o l'API di Firebase creano utenti nuovi.
3. Verifica: `/register` dice che le registrazioni sono chiuse; un'altra email non entra.

## 5. Gli aggiornamenti

La fork d'origine continua a cambiare. Sulla fork della persona: GitHub › **Sync fork** › Update branch. Vercel fa il
deploy da solo. Se un aggiornamento cambia `firestore.rules` o `firestore.indexes.json` (si vede nel diff, e
CLAUDE.md lo dice con «publish by hand»), si ripete il deploy del § 4.3. Chi personalizza il codice risolve i
conflitti nella sua fork come in qualunque merge.

## 6. Portare i dati da un foglio di calcolo

L'app non legge un Excel: legge il **CSV dell'import** di Impostazioni › Cashflow › Import CSV
(`lib/utils/expenseImport.ts`): `data;importo;tipo;categoria;sottocategoria;note;valuta`, `;` come separatore,
virgola decimale, UTF-8. Il lavoro è convertire il foglio in quel CSV, una volta:

1. Mappare ogni foglio e colonna: cosa diventa una riga, cosa una categoria, cosa resta fuori (un risparmio scritto
   come spesa, una caparra, un saldo con altre persone…).
2. Scrivere un convertitore usa e getta che produce il CSV e un riepilogo per mese (righe, entrate, uscite), e
   quadrarlo contro i totali del foglio, spiegando ogni differenza.
3. Provarlo sugli emulatori su un account nuovo (SETUP.md › Step 6), poi caricarlo sull'istanza vera. L'anteprima
   dice righe, scartate, categorie da creare e totali; «Annulla import» cancella tutto il lotto.
4. A mano, il primo giorno: conti con il saldo di oggi (l'import non collega le righe ai conti, apposta), budget,
   spese ricorrenti **dal primo mese non importato**.

Convertitore, CSV e riepilogo hanno dati veri: **non vanno nella repo**, nemmeno nella fork (D-NI2). L'esempio
`esempio-import.csv` qui accanto è inventato e mostra il formato.

## 7. I backup

Spark non ha ripristino nel tempo né backup pianificati: la sola copia è quella che si prende (doc/backup/README.md).

- **Con un Mac**: la repo sul computer, `.env.local` con la chiave di servizio, `npm run backup:schedule` (ogni
  domenica alle 21, in `~/net-worth-tracker-backup` o `BACKUP_DIR`).
- **Senza**: un `npm run backup:export` a mano una volta al mese, fatto dall'aiutante con una chiave che la persona
  gli passa per quella volta e poi revoca (D-NI7).

## 8. Controlli finali (criteri di accettazione)

- **CA1** `/register` con un'email fuori whitelist risponde che non è autorizzata; dopo 4.7 risponde che le
  registrazioni sono chiuse, anche con l'email della persona.
- **CA2** La persona entra e Panoramica, Cashflow, Impostazioni si aprono senza errori di permesso (le regole sono
  pubblicate) né di indice mancante (la console del browser non mostra link «create index»).
- **CA3** Il giorno dopo il deploy, Vercel › Logs mostra i tre cron con risposta 200.
- **CA4** Dopo l'import, Tracciamento mostra per ogni mese le entrate e le uscite del riepilogo del convertitore.
- **CA5** Un backup esiste fuori dal progetto Firebase.
- **CA6** Nessuna chiave, nessun dato vero nella fork (`git log -p` non contiene né `.env.local` né il CSV).

## 9. Decisioni

Prese il 2026-12-13 dal proprietario.

| ID | Decisione | Alternative scartate e perché |
| --- | --- | --- |
| **D-NI1** | La guida sta in repo, generica, in `doc/nuova-istanza/README.md`, collegata da SETUP.md e dall'indice di CLAUDE.md. | *Riscrivere SETUP.md*: è un file di upstream, conflitti a ogni riallineamento. *Solo nei file del progetto*: chi fa la fork non li vede. |
| **D-NI2** | Ciò che riguarda una persona precisa (il suo foglio, la mappa delle sue voci, il convertitore, il CSV, le risposte alle sue domande) resta fuori dalla repo, che è pubblica; qui solo il metodo e un esempio inventato. | *Committare il dossier di migrazione della persona*: niente cifre, ma dettagli della sua vita in una repo pubblica e in ogni fork. |
| **D-NI3** | La repo della persona è una **fork pubblica** e si aggiorna con «Sync fork». | *Copia privata* (import della repo): niente «Sync fork», gli aggiornamenti vanno presi a mano con un remote; nessun vantaggio, perché i dati non sono nella repo. |
| **D-NI4** | Nessun codice nuovo: tutto si configura con variabili d'ambiente e con `--project`. Si aggiungono solo le variabili mancanti a `.env.local.example` e questa guida. | *Rendere configurabile `.firebaserc`*: è di upstream, e `--project` / `firebase use --add` bastano. *Uno script di setup*: si usa una volta per istanza. |
| **D-NI5** | Gli account li crea la persona; l'aiutante entra come **Editor** del progetto Firebase per regole, indici e ammissione, e ne esce a setup finito. | *Fa tutto la persona*: Node, `firebase-tools` e terminale. *L'aiutante tiene le chiavi Admin*: tiene le chiavi dei dati altrui, contro lo scopo dell'istanza separata. |
| **D-NI6** | Servizi facoltativi spenti all'inizio: assistente AI spento, email dal Resend della persona senza commento AI, FRED facoltativo, wiki e demo vuote. Mai le chiavi di un altro. | *Le chiavi dell'aiutante*: le paga lui e i dati della persona passano dai suoi account. |
| **D-NI7** | Backup con `backup:schedule` se la persona ha un Mac, altrimenti `backup:export` mensile fatto dall'aiutante con una chiave temporanea. | *Nessun backup*: un errore cancella la storia. *Blaze con backup gestiti*: serve una carta, per una persona non vale. |

## 10. Punti aperti

- **P-NI1** La prova della guida sugli emulatori (§ 11) non prova Vercel, la console Firebase né i cron veri:
  quelli si vedono il giorno del setup (CA1–CA3).

## 11. Prove fatte

2026-12-13, container cloud, emulatori (`npm run emulators` + `npm run dev:emulator`), `main` a `1cb71d1`, nessun
`.env.local`; solo `NEXT_PUBLIC_REGISTRATION_WHITELIST_ENABLED=true`, `REGISTRATION_WHITELIST=<un'email>` e
`NEXT_PUBLIC_ASSISTANT_AI_ENABLED=false`; uno script Playwright usa e getta:

- un'email fuori whitelist è rifiutata a `/register` prima che Firebase crei l'utente (nessun utente Auth nuovo);
- l'email della whitelist si registra ed entra: `allowed-users/{uid}` con `source: 'registration'`, `viewPreset:
  'essenziale'`;
- un CSV vero di circa 900 righe convertito da un foglio di calcolo: anteprima con 0 scartate e le categorie da creare,
  «Importa» scrive tutte le righe, le somme per mese in Firestore coincidono con il riepilogo del convertitore (a meno
  di un centesimo di arrotondamento), nessuna riga ha un conto collegato, `expense-totals` è scritto;
- Tracciamento e Budget si aprono sui dati importati.

Non provato qui (P-NI1): Vercel, la console Firebase, i cron veri.

## 12. Fonti dei limiti (verificate il 2026-12-13)

- Vercel Cron, Hobby: fino a 100 cron per progetto, al massimo una volta al giorno, precisione oraria —
  https://vercel.com/docs/cron-jobs/usage-and-pricing
- Vercel Functions, Hobby: 300 s di default e di massimo con Fluid compute — https://vercel.com/docs/functions/limitations
- Firebase Spark: 50.000 letture e 20.000 scritture al giorno su Firestore —
  https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- Resend, mittente `onboarding@resend.dev`: consegna solo al proprietario dell'account (`.env.local.example`).
