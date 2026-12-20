# Ribilanciamento 2027 — aree A e B: il target finale e lo stato per classe (dossier)

> Fonte: il passaggio «regola di ribilanciamento 2027 → allineamento dell'app» del 19/12/2026 (sessione di analisi,
> allegato al thread «Separare il target finale dal modello del piano» con lo script `ribilanciamento_sim.py`). Questo
> dossier copre le aree **A** (target finale separato dal modello del piano) e **B** (stato per classe al posto di
> «fuori target», destino del punteggio di equilibrio). Le aree C (revisione trimestrale), D (da esposizione a euro),
> E (imposte, ETF/ETC, zainetto), F, G, H restano fuori: C avrà un dossier suo dopo un thread di ricerca fiscale.
>
> **Stato: AFU scritta il 2026-12-19 su main `4256426`; D-RB1–D-RB13 PRESE da Giorgio il 2026-12-19, D-RB14 il 2026-12-20** (§ 6); schizzi approvati; **ATE nel § 9 (task RB1 → RB2)**. RB1 su main (#330); RB2 implementata il 2026-12-20 (criterio 17b corretto, D-RB14). Il repo è pubblico: le cifre di questo dossier sono inventate e tonde
> (WORKFLOW.md § 1 regola 7); la verifica sui numeri veri del portafoglio sta in Library,
> `ribilanciamento-2027/verifica-con-dati-reali.md`.

## 1. In breve

La regola decisa per il 2027 misura le bande **sul target finale per classe** (es. 70 · 20 · 20 · 10 · 10, leva 1,30×),
non sul mix del modello del PAC; vende solo le classi **sovrappeso fuori banda**, fino a **metà banda**, con un ordine
minimo; il sottopeso lo correggono i versamenti.

Leggendo il codice, la pagina misura **già** le bande sui target per classe di Strategia, in Bilanciamento e in Accumulo
(§ 2). Quello che manca è altro:

- **i pesi finali per strumento non esistono come tali**: l'unico set salvato, il portafoglio modello, oggi è una tappa
  (calcolata «raggiungibile», senza vendere), e nulla controlla che il suo mix per classe stia dentro le bande del target;
- **la pagina parla con un punteggio e con «fuori target»**, e il Piano propone sempre di vendere e comprare fino al target:
  non sa dire «sei in banda, non fare nulla» né «il sottopeso lo sistemano i versamenti»;
- **la regola salvata non conosce il modo deciso** (vendere solo il sovrappeso fino a metà banda, con un minimo).

Proposta in una riga: **i target per classe sono il target finale; il portafoglio modello diventa i pesi finali per
strumento e deve essere coerente con quei target; il piano di accumulo è la tappa; ogni classe ha uno di tre stati; il
punteggio esce dalla pagina e l'anello mostra gli stati; la regola salvata ha un terzo modo, «Taglia il sovrappeso».**

## 2. Stato di partenza e verifica del passaggio (main `4256426`)

Il § 3 del passaggio viene da screenshot. Ogni affermazione, verificata nel codice:

| # | Affermazione del passaggio | Nel codice | Esito |
|---|---|---|---|
| 1 | Esiste un selettore di regola (±2%, ±5%, 5/25, Personalizza), oggi 5/25 | `RegolaTile.tsx` in Strategia salva `assetAllocationTargets/{uid}.rebalanceRule = { band, method }` (AR4); `BandToggle` in Bilanciamento la prova per la sessione; `DEFAULT_REBALANCE_RULE` = 5/25 + `trade` (`allocationUtils.ts:117`) | **Vero.** `method` ha due valori: `trade` (vendi e compra fino al target), `contributionsOnly` (solo versamenti). Il modo deciso non c'è. |
| 2 | La banda è misurata sui target di classe, che il modello del PAC non raggiunge per costruzione; per questo «3 classi su 5 fuori target» anche con gli strumenti al peso del modello | `compareAllocations` → `applyRebalanceBand` → `bandForTarget` contro i target **effettivi** di Strategia (Bilanciamento); `projectClassTrajectory` contro gli stessi target con la regola salvata (Accumulo, D-AR1) | **In parte.** Il riferimento è davvero il target per classe, cioè già il target finale. Ma sui pesi del passaggio il mix del modello (68,5 · 23,5 · 18 · 8 · 7,6) sta **dentro** tutte le bande 5/25 del target finale (Carry −2,4 su ±2,5). I tre fuori banda di oggi vengono dai pesi correnti, non da quelli del modello, e dagli strumenti fuori modello che allargano la base e diluiscono Materie prime e Carry (calcolo in Library). La causa è il punto di metà piano, non la regola. |
| 3 | Punteggio di equilibrio (91), `computeBalanceScore` in `allocationUtils.ts`, scostamento grezzo indipendente dalle bande | `computeBalanceScore` (`allocationUtils.ts:401`): `100 − misallocation − |Σd|`, indipendente dalla banda per scelta; titolo del verdetto «Allineato al N%» (`buildAllocazioneVerdict`, `allocazioneNarrative.ts:262`); anello `BalanceRing` nel tile | **Vero.** Il PDF ha un **secondo** punteggio con un'altra formula (`pdfDataService.ts:691`: `100 − media|d| × 5`). |
| 4 | Proiezione delle classi fino a fine piano, con quando rientrano in banda | `projectClassTrajectory` + `describeBandReentry` («Nella banda: … da marzo», «a prezzi di oggi»), tile Classi del piano e coda del verdetto di Accumulo | **Vero.** |
| 5 | «Ricalcola» ha «Con vendite mirate» con un tetto di imposte | `optimizeWeights` modo `targeted`, `taxCapEur`, «Non vendere» (`IdealCompositionDialog`, Strategia › Portafoglio modello) | **Vero.** Tre modi: Ideale, Con vendite mirate, Raggiungibile (`doc/guide/ottimizzatore.md`). |
| 6 | Esistono l'ottimizzatore, il PAC e il ledger con il costo medio | `weightOptimizer.ts`, `accumulationPlanUtils.ts`, `averageCostEur` / `costBasisPerUnitEur` | **Vero.** |
| 7 | Tabella degli strumenti con peso attuale, del modello e differenza in euro | `describeModelVsToday` (`modelPortfolio.ts:238`), tile Portafoglio modello | **Vero.** La base è la somma degli strumenti del modello; quelli fuori modello sono sommati a parte. |
| 8 | EIMI e ALLW sono fuori dal modello | dato dell'account, non del codice | Non verificabile qui (serve il mirror, con l'OK di Giorgio). |

Trovati leggendo, fuori dal passaggio:

- **Il mix per classe del modello è calcolato senza look-through** in Effetto dei target (`modelWeightByClass`,
  `targetsEffect.ts:83`): somma il peso di mercato per `asset.assetClass`. Un composito 90/60 conta tutto Azioni e niente
  Obbligazioni, un ETF 2× conta una volta. La riga «il modello pesa una classe ≥ 1 punto dal nuovo target» oggi è sbagliata
  su ogni strumento composito o a leva. La matrice giusta esiste: `exposurePerEuro` (`accumulationPlanUtils.ts:68`), che
  usano già la traiettoria e l'ottimizzatore.
- **Il prompt del commento AI dell'email scrive «regola 5/25» fisso** (`monthlyEmailService.ts:601`) anche se la classifica
  segue la regola salvata (`:1628`): un resto di AR4.
- **Il Piano › Versa divide dentro la classe per sotto-target e `specificAssets`**, non per i pesi del modello (M4 lo
  aveva rimandato, `doc/allocazione-strategia/README.md` § 3). Conta per la cascata di C.
- **La matrice di esposizione per l'area D esiste**: `exposurePerEuro` dà gli euro nozionali per euro di mercato per
  classe (composizione × leva). D potrà riusarla.

**La simulazione del passaggio** (`ribilanciamento_sim.py`) misura le bande sul **mix del modello** (`M_CLASS = W_MODEL @
E`), compra verso i pesi del modello e vende pro quota senza guardare le imposte; i versamenti sono mensili
(750 · 1.500 · 3.000 € nel `main`, 500 € nella tabella del passaggio). Rifatta sulla regola decisa (bande sul target finale,
500 €/mese versati a trimestre), dà **più vendite e più mesi fuori banda** della tabella del passaggio, e molti di più se si
continua a comprare ai pesi del modello attuale: il modello ha Carry e Materie prime sul bordo basso e Obbligazioni oltre
metà banda, quindi i versamenti lo tengono fuori e le vendite riportano giù ciò che i versamenti riportano su. I numeri
sono in Library. Ne viene la regola di coerenza di D-RB4. **La regola resta una scelta di Giorgio** (P6): questo dossier
non la rimette in discussione, ne segnala il costo misurato.

## 3. Obiettivo e perimetro

**Obiettivo.** Una sola risposta a due domande, in tutta l'app: «rispetto a cosa misuro?» (il target finale) e «devo fare
qualcosa?» (in banda: no; sottopeso: i versamenti; sovrappeso fuori banda: una vendita alla revisione).

**Incluso**
- A: il ruolo dei target per classe (target finale) e del portafoglio modello (pesi finali per strumento); la coerenza fra i
  due; il piano di accumulo come tappa; gli strumenti fuori modello; il passaggio a fine piano.
- B: lo stato per classe in Bilanciamento (verdetto, tile, Per classe, striscia del telefono), in Accumulo (Classi del
  piano), nell'email mensile e nel PDF; il destino del punteggio; il terzo modo della regola salvata (dato e lettura).
- I due difetti trovati (mix del modello senza look-through, «5/25» fisso nel prompt).

**Escluso**
- C: la revisione trimestrale (cascata sugli 1–2 strumenti più sottopeso, ordini, registrazione), la cadenza.
- D: la conversione degli ordini da esposizione a euro di capitale per strumento.
- E: imposte, ETF contro ETC, zainetto, scelta dello strumento da vendere. Prima serve un thread di ricerca.
- F commissioni, G registro delle revisioni, H simulatore, I wiki.
- Il Ribilancia del Piano con il modo nuovo: resta com'è finché C non lo ridisegna (D-RB11).
- L'ottimizzatore: nessun motore cambia, cambia solo l'etichetta del risultato salvato (D-RB3).

## 4. Casi d'uso

| # | Chi, quando | Oggi | Dopo |
|---|---|---|---|
| U1 | Apro Bilanciamento e tutte le classi sono dentro la banda | «Allineato al 92%», «Fuori posizione 4,0%», un Piano che propone di ribilanciare | «Tutte le classi sono in banda.» Nessuna azione proposta; lo scarto resta leggibile per classe |
| U2 | Obbligazioni sono 6 punti sopra un target del 20% | «VENDI» e un Ribilancia fino al target (6.000 € su 100.000) | «Obbligazioni sopra la banda: alla revisione si vende fino a metà banda, 3.500 € di esposizione» |
| U3 | Azioni 6 punti sotto il target, regola «solo il sovrappeso» | «COMPRA» e un Ribilancia che vende altro per comprarle | «Azioni sotto la banda: le correggono i prossimi versamenti.» Nessuna vendita proposta |
| U4 | Ho un PAC attivo e una classe è fuori banda ma la traiettoria la riporta dentro prima della fine | «fuori target», chip VENDI | «Sopra la banda, rientra con il piano a marzo.» Nessuna vendita |
| U5 | Ricalcolo il portafoglio modello | il risultato si salva qualunque sia il suo mix per classe; Effetto lo legge senza look-through | il tile dice se il modello è coerente con i target (ogni classe entro metà banda), con il look-through |
| U6 | Salvo come modello un risultato «Raggiungibile» | indistinguibile da un Ideale | il modello porta «tappa: raggiungibile senza vendere»; il tile propone di ricalcolarlo in Ideale per avere i pesi finali |
| U7 | Il PAC finisce a febbraio | il riferimento non cambia, ma nulla lo dice | idem, e Accumulo dice che i prossimi soldi seguono la regola (la revisione arriva con C) |
| U8 | Possiedo strumenti che il modello non nomina | contano nella base, la tabella del modello li somma a parte | contano nella base e nella classe; in Per classe e nel modello sono «fuori dal modello»; la cascata non li compra mai |
| U9 | Leggo l'email mensile | «fuori target» per classe e «regola 5/25» nel prompt | lo stato per classe e la regola salvata nelle sue parole |

## 5. Regole di calcolo

### 5.1 Il riferimento (A; D-RB1)

- **Il target finale per classe è `targets[classe].targetPercentage` di Strategia**, letto come oggi attraverso
  `resolveEffectiveTargets` e riespresso sulla base di mercato da `compareAllocations` (target effettivi). La somma può
  superare 100: è la leva target (`deriveTargetLeverageRatio`).
- **L'esposizione corrente per classe** è quella di oggi: nozionale (`expandAssetExposure`, composizione × leva) sulla base
  di mercato del portafoglio allocato (`tradable` + `frozen`; `excluded` fuori, prestiti secondo
  `resolveAllocationRoleWithin`).
- **Bande, stati, vendite e cascata** si misurano sempre contro questo target. Mai sul mix del modello, mai sulle posizioni
  del piano. In Bilanciamento e in Accumulo è già così: la regola diventa scritta e vale anche per C.

### 5.2 La banda (invariata)

`b(T) = min(5, 0,25 × T)` per 5/25, `b = pp` per una soglia fissa (`bandForTarget`). Con scarto `d = x − T` (punti):

- **in banda** se `|d| ≤ b`; **un punto esattamente sul bordo è in banda** (confronto stretto di `deriveAction`, `≤ b +
  1e-9` della traiettoria; nessun cambio);
- sopra se `d > b`, sotto se `d < −b`.

Esempio, target 70 · 20 · 20 · 10 · 10: bande 5 · 5 · 5 · 2,5 · 2,5.

### 5.3 Lo stato per classe (B; D-RB5, D-RB6)

Uno di tre stati, funzione pura (nome di lavoro `classBandState`), dalla stessa riga `AllocationData` che oggi dà l'azione:

| Stato | Condizione | Cosa dice la pagina, per modo della regola |
|---|---|---|
| **In banda** | `|d| ≤ b` | nessuna azione; lo scarto in punti resta stampato, senza colore d'azione |
| **Sotto la banda** | `d < −b` | `trade`: «compra» (come oggi). `contributionsOnly` e `excessOnly`: «la correggono i versamenti» |
| **Sopra la banda** | `d > b` | `trade`: «vendi fino al target». `excessOnly`: «alla revisione si vende fino a metà banda: X € di esposizione» (§ 5.4). `contributionsOnly`: «la diluiscono i versamenti» |

- **Con un piano di accumulo attivo** (D-RB8): una classe fuori banda oggi la cui traiettoria (`projectClassTrajectory`, a
  prezzi di oggi) rientra in banda entro l'ultima rata porta «rientra con il piano a {mese}» al posto dell'azione, in ogni
  modo. Una classe che non rientra mantiene l'azione del suo modo. Il mese è quello che `describeBandReentry` già calcola.
- Lo stato non dipende dal punteggio; il conteggio «N classi su M fuori banda» conta sotto + sopra.
- La prova di sessione di `BandToggle` cambia gli stati di Bilanciamento come oggi cambia i chip; Accumulo, modello, email e
  PDF leggono la regola salvata (D-AR1, D-AR2 restano).

### 5.4 L'eccedenza fino a metà banda (B; D-RB9)

Per una classe **sopra la banda**, con base di mercato `M` (euro) e il modo `excessOnly`:

```
eccedenza nozionale (€) = (x − (T + b/2)) / 100 × M
```

- **Base costante**: si assume che il ricavato della vendita si reinvesta nella stessa revisione (la cascata di C), quindi
  `M` non cambia. È la convenzione dell'esempio del passaggio (13% su 120.000 € → 2.100 €).
- La cifra è **esposizione**, non capitale: per uno strumento 2× il capitale da vendere è la metà. La conversione per
  strumento è D; la scelta dello strumento è E.
- **Ordine minimo** `minSaleEur` (default 1.000 €): se l'eccedenza nozionale è sotto il minimo, lo stato resta «sopra la
  banda» ma la frase dice «sotto l'ordine minimo di 1.000 €: nessuna vendita, la diluiscono i versamenti». Il confronto è
  sull'esposizione (P2: con strumenti a leva può differire dal capitale).
- Per confronto, nello stesso stato: fino al bordo `(x − (T + b))/100 × M`, fino al target `(x − T)/100 × M`. Non si
  stampano: servono ai criteri.

### 5.5 Il terzo modo della regola (B; D-RB7)

```ts
export type RebalanceMethod = 'trade' | 'contributionsOnly' | 'excessOnly';
export interface RebalanceRule {
  band: RebalanceBand;
  method: RebalanceMethod;
  /** Solo con excessOnly: dove si ferma la vendita. Oggi un valore solo. */
  sellTo?: 'halfBand';
  /** Solo con excessOnly: sotto questa eccedenza non si vende (euro). Default 1.000. */
  minSaleEur?: number;
}
```

- `parseRebalanceRule` accetta il terzo modo; `minSaleEur` fuori da 0–100.000 o non numerico vale il default; `sellTo`
  assente vale `halfBand`. Un valore non valido continua a valere `DEFAULT_REBALANCE_RULE` intero.
- `DEFAULT_REBALANCE_RULE` **non cambia** (5/25 + `trade`, D-RA4): il modo nuovo si sceglie.
- Il tile Regola: «Come ribilanci» passa da due a tre voci, con nomi che dicono cosa succede (D-RB7, P4): **Riporta al
  target** (`trade`, oggi «Vendendo e comprando») · **Taglia il sovrappeso** (`excessOnly`) · **Solo versamenti**
  (`contributionsOnly`, oggi «Solo con nuovi versamenti»), pillola `sm`. Sotto la pillola una frase per la voce scelta:
  - Riporta al target: «Se una classe esce dalla banda, compri e vendi finché torna al suo target.»
  - Taglia il sovrappeso: «I versamenti vanno alle classi sotto. Vendi solo una classe sopra la banda, fino a metà banda,
    e solo se la vendita supera {minimo}.»
  - Solo versamenti: «Non vendi mai. I nuovi soldi vanno alle classi sotto target; una classe sopra rientra solo perché
    le altre crescono.»
  e un esempio sul target della classe più grande: «Azioni 70%: banda 65–75. Sopra 75 vendi fino a 72,5.» (con «Riporta
  al target»: «… fino a 70»; con «Solo versamenti»: «Sopra 75 non vendi: i versamenti vanno alle altre classi.»). Con «Taglia il sovrappeso»
  compare il campo «Ordine minimo [1.000] €». Lettura
  (`describeRebalanceRule`): «5/25: … Vendi solo le classi sopra la banda, fino a metà banda, con ordini da almeno 1.000 €;
  le classi sotto la banda le correggono i versamenti.»
- Le cinque sedi delle impostazioni (`doc/guide/impostazioni.md` § the FIVE places): tipo, lettura, i due rami di
  `setSettings`, la bozza dei target, `STORED_SETTINGS` / `WRITTEN_KEYS`. Nessuna regola Firestore nuova.
- Il Piano si apre su **Versa** anche con `excessOnly` (come con `contributionsOnly`); Ribilancia resta il motore di oggi
  fino a C (D-RB11).

### 5.6 Il punteggio (B; D-RB6)

- Il titolo del verdetto di Bilanciamento nasce dagli stati, non dal punteggio:
  - tutte in banda: «Tutte le classi sono in banda.» (tono positivo);
  - solo sotto la banda, modo senza vendite: «Azioni sotto la banda: le correggono i versamenti.» (neutro);
  - almeno una sopra la banda oltre il minimo: «Obbligazioni sopra la banda: vendita alla prossima revisione.» (avviso);
  - con `trade`, qualunque fuori banda: come il punto precedente, con l'azione del modo.
  Con più classi, la più lontana dal bordo per prima e «e altre N».
- **Il titolo «Allineato al N%» esce; l'anello resta e cambia contenuto** (Giorgio, 2026-12-19): non porta più il
  punteggio ma **gli stati**. Un arco per classe con target, lungo quanto il suo target (Σ dei target = giro intero), del
  colore del suo stato (in banda · sotto · sopra, gli stessi delle chip di Per classe); al centro «N su M» con sotto «in
  banda». Classi senza target fuori dall'anello (le dice già «Senza target»). `computeBalanceScore` resta come funzione (lo
  usano `misallocationPct` e `leverageGapPp`); `BalanceRing` diventa `BandRing` (stessa misura, stessa posizione).
- Il tile tiene «Fuori posizione» (misura senza banda, utile per seguire la convergenza) e sostituisce «Fuori target N su M»
  con **«Fuori banda N su M»** e i nomi, con il verso («Obbligazioni sopra, Azioni sotto»).
- La striscia del telefono: «Fuori posizione» resta; la seconda cella diventa «Fuori banda N su M» (oggi «Scarto maggiore»).
- Il PDF: il suo `allocationScore` diventa «classi in banda N su M» con la regola salvata.
- Lo schizzo oggi / proposta (WORKFLOW.md regola 8) precede l'ATE (P1).

### 5.7 I pesi finali per strumento (A; D-RB2, D-RB3, D-RB4)

- **Il portafoglio modello (`modelPortfolios/{uid}`) è il set dei pesi finali per strumento.** Un solo set (M4). Il piano di
  accumulo tiene le sue posizioni (`accumulationPlans/*.positions`): sono la tappa.
- **L'origine** si legge da `origin` e da `optimizerSnapshot.mode`: `manual`, `ideal` o `targeted` → «pesi finali»;
  `reachable` → «tappa: raggiungibile senza vendere», con l'invito «Ricalcola in Ideale per i pesi finali». Nessun campo
  nuovo.
- **Coerenza** (`modelClassMix` con look-through, `exposurePerEuro` del compratore per ogni riga, membri del gruppo dal
  compratore): per ogni classe con target, `d_m = mix del modello − T`:
  - `|d_m| ≤ b/2`: **coerente**;
  - `b/2 < |d_m| ≤ b`: **avviso** «Il modello porta Obbligazioni a 24%: oltre metà banda, la regola venderebbe ciò che i
    versamenti comprano»;
  - `|d_m| > b`: **problema** «Il modello è fuori banda su Carry: i versamenti lo terrebbero fuori».
  Il mix si calcola sui pesi di mercato del modello (Σ 100), nozionale su base di mercato, come la pagina. Si legge nel tile
  Portafoglio modello e nella cella 2 della catena («coerente» · «da rivedere»).
- **`modelWeightByClass` passa al look-through** (stessa funzione), così Effetto dei target dice il vero.
- Nessun blocco: un modello incoerente si salva, con l'avviso. La cascata di C lo userà comunque, ma C mostrerà l'avviso.
- **L'ottimizzatore tiene le classi entro metà banda (D-RB13).** Oggi le classi sono un criterio a peso 1000 («essenziale»,
  `LAMBDA` in `weightOptimizer.ts`) accanto a leva, secondo livello e geografia: il solutore accetta uno scarto di classe
  per avvicinarsi agli altri (sul modello vero «scarto max 2,6 pp», oltre la banda di una classe da 10%). Con D-RB13 lo
  scarto di ogni classe con target è un **vincolo**, `|mix_c − T_c| ≤ b_c/2` sul mix con look-through; gli altri criteri si
  ottimizzano nello spazio che resta, con i loro pesi di oggi. Vale in Ideale e Con vendite mirate; Raggiungibile resta
  una tappa e non lo applica (non può vendere per rientrare).
  - **Spazio vuoto**: se nessuna combinazione degli strumenti candidati tiene tutte le classi entro metà banda (es. una
    classe senza strumenti, o la leva che non ci sta), l'ottimizzatore lo dice e nomina il motivo — «Con le classi entro
    metà banda la leva arriva a 1,22× (criterio 1,30×)» oppure «Carry: nessuno strumento candidato» — e restituisce il
    risultato più vicino, segnato «problema» dal controllo di coerenza. Non allarga il vincolo da solo.
  - Il report dell'ottimizzatore (`ObjectiveBars`) mostra la riga Classi come vincolo («entro metà banda · scarto max
    N pp») e non più come criterio con priorità; la priorità delle classi esce dal dialogo dei criteri.
  - Dentro la metà banda resta una spinta leggera verso il target (D-RB14).
  - Come risolverlo (scelta dell'ATE): il solutore di oggi tiene solo i limiti per strumento e una somma; il vincolo per
    classe è lineare (due disuguaglianze per classe). Due vie: estendere l'insieme attivo a vincoli lineari generali, o
    alzare in modo deterministico il peso delle sole classi oltre il limite fino a rientrare (pochi giri, poi «spazio
    vuoto»).

### 5.8 Strumenti fuori dal modello (A; D-RB10)

- Uno strumento `tradable` di valore positivo che il modello non nomina (né come compratore né come membro) **conta nella
  base e nella sua classe** come oggi (è esposizione vera).
- Si legge «fuori dal modello» in Per classe (sotto-riga) e nel tile del modello (la somma a parte esiste già,
  `describeModelVsToday.outside`).
- La cascata di C non lo compra mai; quando la sua classe è sopra la banda è il primo candidato alla vendita, se E lo
  conferma con le imposte. Qui solo lo si dice.

### 5.9 A fine piano (A; D-RB11)

- Nessun interruttore: il riferimento per classe era già il target finale, e resta.
- Il piano «concluso» dice, dopo «Chiudilo per aprirne un altro.», «I prossimi soldi seguono la regola di
  ribilanciamento.» se la regola è `excessOnly` o `contributionsOnly`.
- Il messaggio «Il piano differisce dal portafoglio modello su N strumenti» (`comparePlanToModel`) resta; con un modello
  «pesi finali» diventa «Il piano è una tappa: differisce dai pesi finali su N strumenti». «Rivedi dal modello» resta
  facoltativo.

## 6. Decisioni

Tutte prese da Giorgio il 2026-12-19: D-RB1 e D-RB3–D-RB12 («Ok le altre decisioni»), D-RB2 dopo il chiarimento del suo testo («Ok vai»).

| ID | Proposta | Alternative scartate e motivo |
|---|---|---|
| D-RB1 | **Il target finale è il target per classe di Strategia**; bande, stati, vendite e cascata si misurano solo su di esso (§ 5.1). | Misurare sul mix del modello (come lo script): il modello è una tappa e cambia a ogni ricalcolo, la banda si sposterebbe con lui. Un terzo set «target finale» per classe accanto a quello di Strategia: due risposte alla stessa domanda. |
| D-RB2 | **Il portafoglio modello resta la traduzione del target per classe in pesi per strumento, e quindi i pesi finali; la tappa sono le posizioni del PAC, non il modello** (§ 5.7). Lo scopo del modello non cambia: cambia che un modello calcolato «Raggiungibile» (senza vendere) non vale come traduzione del target, e che il look-through del modello si controlla contro il target (D-RB4). | Un secondo set di pesi per strumento nel documento del modello: torna il problema dei pesi in più posti che M4 ha chiuso. Pesi finali derivati al volo dai target per classe: con compositi e strumenti a leva la soluzione non è unica. |
| D-RB3 | **Pesi finali sia dall'ottimizzatore (Ideale) sia a mano**, come oggi; un modello salvato da «Raggiungibile» si legge «tappa» e invita a ricalcolare in Ideale. | Solo ottimizzatore: Giorgio corregge spesso a mano. Vietare di salvare un Raggiungibile: chi non vuole vendere ha bisogno di vederlo. |
| D-RB4 | **Coerenza modello ↔ target**: ogni classe entro metà banda = coerente, fra metà banda e banda = avviso, oltre = problema; mix con look-through (§ 5.7). Corregge `modelWeightByClass`. | Uguaglianza esatta: le quote intere e gli arrotondamenti non la raggiungono mai. Nessun controllo: la simulazione mostra che comprare a pesi incoerenti tiene il portafoglio fuori banda per la maggior parte del tempo. Soglia sulla banda intera: un modello a +4 su ±5 fa vendere a +5 fino a +2,5 ciò che i versamenti riportano a +4, per sempre. |
| D-RB5 | **Tre stati per classe**: in banda · sotto la banda · sopra la banda; «sotto» e «sopra» solo oltre la banda; il bordo è in banda (§ 5.2–5.3). | «Sottopeso» per ogni scarto negativo: con la leva sotto il target quasi ogni classe sarebbe sottopeso, rumore. Quattro stati (in banda sopra/sotto): il verso lo dice già lo scarto stampato. |
| D-RB6 | **Il punteggio esce** (titolo «Allineato al N%» e numero nell'anello); **l'anello resta e mostra gli stati**: un arco per classe lungo quanto il target, del colore del suo stato, al centro «N su M in banda» (scelta A di Giorgio, 2026-12-19; scartati: quota del portafoglio in classi in banda, margine consumato dalla classe peggiore); il titolo nasce dagli stati; resta «Fuori posizione» come misura senza banda; «Fuori target» → «Fuori banda»; il PDF conta le classi in banda (§ 5.6). | Tenerlo com'è: «Allineato al 92%» con tutto in banda dice che c'è qualcosa da fare. Un punteggio che legge la banda: un altro numero da imparare. Anello senza titolo: resta un voto. |
| D-RB7 | **Terzo modo della regola, «Taglia il sovrappeso»** (`excessOnly`, vendita fino a metà banda, `minSaleEur` 1.000); i tre modi si chiamano «Riporta al target» · «Taglia il sovrappeso» · «Solo versamenti», ognuno con una frase e un esempio sul target (Giorgio, 2026-12-19); il default resta 5/25 + `trade` (§ 5.5). | Cambiare il significato di `trade`: cambia la pagina a chi l'ha già salvata. Metà banda come interruttore a parte: combinazioni (es. `contributionsOnly` + metà banda) senza senso. Fermarsi al bordo o al target come opzioni: la decisione è metà banda; si aggiunge un valore a `sellTo` quando servirà. |
| D-RB8 | **Con un PAC attivo**, una classe fuori banda che la traiettoria riporta dentro entro la fine del piano dice «rientra con il piano a {mese}» e non propone vendite (§ 5.3). | Ignorare il piano: è proprio il fastidio da cui nasce l'area B (vendite proposte mentre il piano sta convergendo). Nascondere lo stato durante il piano: la traiettoria può sbagliare (a prezzi di oggi), lo stato resta visibile. |
| D-RB9 | **L'eccedenza si mostra per classe, in euro di esposizione, a base costante** (ricavato reinvestito nella stessa revisione), con il minimo applicato a quella cifra (§ 5.4). | Euro di capitale per strumento: richiede la scelta dello strumento (E) e la conversione (D). Base che scende con la vendita: dà 2.366 € invece di 2.100 nell'esempio del passaggio, e la revisione reinveste comunque. |
| D-RB10 | **Gli strumenti fuori modello restano nella base e nella classe**, si leggono «fuori dal modello», la cascata non li compra (§ 5.8). | Toglierli dalla base: nasconde esposizione vera e rompe la regola «si partiziona a monte» di `compareAllocations`. Segnarli `frozen`: li toglierebbe anche dalle vendite. |
| D-RB11 | **Nessun passaggio a fine piano**; il Piano si apre su Versa con `excessOnly`; Ribilancia resta quello di oggi fino a C (§ 5.5, § 5.9). | Ridisegnare Ribilancia qui: è il cuore di C (cascata, minimi, imposte). Togliere Ribilancia con `excessOnly`: resta utile come esplorazione. |
| D-RB13 | **Nell'ottimizzatore le classi sono un vincolo entro metà banda**, non un criterio a peso: leva, secondo livello e geografia si ottimizzano dentro quello spazio; se lo spazio è vuoto lo dice e nomina il criterio in conflitto (§ 5.7). Scelta A di Giorgio, 2026-12-19. | Spostare il target al mix che l'ottimizzatore raggiunge: meno vendite (8 contro 15 in 10 anni nella simulazione), ma Materie prime e Carry sotto il 70/20/20/10/10 deciso. Lasciare il compromesso con il solo avviso: la regola venderebbe ciò che i versamenti comprano, il caso peggiore della simulazione. |
| D-RB14 | **Dentro la metà banda ogni classe tende ancora al target, con una spinta leggera** (peso «bassa»): il vincolo di D-RB13 è rigido sul bordo della metà banda, e dentro leva, secondo livello e geografia vincono sulla spinta; senza altri criteri il modello resta sul target (Giorgio, 2026-12-20, in RB2). | Solo il vincolo: senza altri criteri il modello resterebbe vicino ai pesi di oggi, fino a metà banda dal target, e non tradurrebbe più il target (D-RB2). Classi a peso 1000 come nell'ATE con il vincolo solo oltre metà banda: risultati identici a oggi, ma la spinta forte tiene le classi sul target e la leva di 17b si ferma a 1,35×: gli altri criteri non usano lo spazio che D-RB13 apre. |
| D-RB12 | **I due difetti si correggono con B**: `modelWeightByClass` con look-through, il prompt dell'email con la regola salvata e gli stati (§ 2). | Una card fix a parte: toccano le stesse funzioni di B. |

## 7. Punti aperti

- **P1 Schizzi.** Verdetto, tile Bilanciamento senza anello, chip di stato in Per classe, tile Regola a tre voci, riga di
  coerenza del modello: uno schizzo oggi / proposta sul render vero (fixture `census@example.com`, DOM di `SegmentedPill`
  clonato) prima dell'ATE (WORKFLOW.md regola 8). Chiuso: fatti il 2026-12-19 (pagina oggi / proposta nel thread, sorgente in Library `ribilanciamento-2027/schizzi-b/`), commenti di Giorgio: anello tenuto con gli stati (D-RB6), nomi dei modi (D-RB7); classi come vincolo entro metà banda nell'ottimizzatore (D-RB13).
- **P2 Minimo e leva.** Il minimo è confrontato con l'eccedenza in esposizione; per uno strumento 2× il capitale venduto è
  la metà. Si chiude in C con D.
- **P3 Cascata e pesi del modello.** Versa divide dentro la classe per sotto-target e `specificAssets`, non per i pesi del
  modello (M4 rimandato). C deve decidere se la cascata legge il modello (proposta: sì, è il motivo di D-RB2).
- **P4 Etichetta del modo.** Chiuso il 2026-12-19: «Riporta al target» · «Taglia il sovrappeso» · «Solo versamenti» (§ 5.5).
- **P5 L'esempio del passaggio.** «Al target sarebbero 3,9k»: con la base costante sono 3.600 € (13 − 10 = 3 punti su
  120.000), con la base che scende 4.000. 2.100 e 600 tornano solo a base costante: la base costante (D-RB9) è la lettura
  coerente. Da confermare.
- **P6 Il costo della regola.** La simulazione rifatta sulla regola decisa dà più vendite, più imposte e più mesi fuori banda
  della tabella del passaggio (Library). La regola resta di Giorgio; se la conferma, D-RB4 diventa più importante.
- **P7 Card Todoist.** L'epic «Ribilanciamento 2027» c'è (Backlog, label `epic-ribilanciamento-2027`); questa AFU è la sua
  sotto-card A+B. Le decisioni sono prese; la card va in Spec pronta dopo gli schizzi (P1) e l'ATE.

## 8. Criteri di accettazione

Portafoglio di riferimento inventato, valori di mercato in euro. Target finale **70 · 20 · 20 · 10 · 10** (Azioni,
Obbligazioni, Trend, Materie prime, Carry; Σ 130, leva target 1,30×), regola **5/25**, bande **5 · 5 · 5 · 2,5 · 2,5**.
Strumenti: **Composito** (0,9 Azioni + 0,6 Obbligazioni per euro), **Obbligazioni** (1×), **Trend** (1×), **Azioni** (1×),
**Azioni 2×**, **Oro ETC** (1× Materie prime), **Carry** (1×). Ogni valore è calcolato a mano; i passaggi sono qui sotto.

**R1 — tutto in banda.** Composito 40.000, Trend 18.000, Azioni 20.000, Azioni 2× 6.000, Oro 8.000, Carry 8.000 (M =
100.000).
- Esposizione: Azioni 36.000 + 20.000 + 12.000 = 68.000 → **68,0%**; Obbligazioni 24.000 → **24,0%**; Trend **18,0%**;
  Materie prime **8,0%**; Carry **8,0%**; Σ 126 → leva **1,26×**.
- Scarti −2 · +4 · −2 · −2 · −2: **tutte in banda**.
1. Il titolo è «Tutte le classi sono in banda.», tono positivo; nessun «Allineato al»; l'anello ha cinque archi del colore «in banda» e al centro «5 su 5».
2. Oggi lo stesso caso dà «Allineato al 92%»: Σd = −4 → leva −4; Σ|d| = 12 → fuori posizione (12 − 4)/2 = **4,0%**;
   punteggio 100 − 4 − 4 = **92**. Dopo, «Fuori posizione 4,0%» resta nel tile e nella striscia.
3. «Fuori banda **0 su 5**».

**R2 — una sopra, una sotto.** Composito 40.000, Obbligazioni 2.000, Trend 18.000, Azioni 16.000, Azioni 2× 6.000, Oro
10.000, Carry 8.000 (M = 100.000).
- Azioni 36.000 + 16.000 + 12.000 = **64,0%** (−6, sotto la banda); Obbligazioni 24.000 + 2.000 = **26,0%** (+6, sopra);
  Trend **18,0%** (in banda); Materie prime **10,0%** (in banda); Carry **8,0%** (in banda).
4. Con `excessOnly`: Obbligazioni «sopra la banda», eccedenza a metà banda (26 − 22,5) / 100 × 100.000 = **3.500 €** di
   esposizione ≥ 1.000 → «vendita alla prossima revisione»; Azioni «sotto la banda: le correggono i versamenti»; titolo
   «Obbligazioni sopra la banda: vendita alla prossima revisione.», tono avviso; «Fuori banda **2 su 5**».
5. Per confronto (non stampati): fino al bordo (26 − 25) = **1.000 €**, fino al target (26 − 20) = **6.000 €**.
6. Con `trade` la pagina resta quella di oggi: Ribilancia vende Obbligazioni e compra Azioni fino al target.
7. Con `contributionsOnly`: Obbligazioni «la diluiscono i versamenti», nessuna vendita nel titolo.
8. Il Piano si apre su Versa con `excessOnly` e con `contributionsOnly`, su Ribilancia con `trade`.

**R3 — classe piccola, bordo esatto.** Composito 40.000, Trend 18.000, Azioni 17.000, Azioni 2× 6.000, Oro 13.000, Carry
6.000 (M = 100.000).
- Azioni 36.000 + 17.000 + 12.000 = **65,0%**: scarto −5,0 = −b → **in banda** (bordo); Obbligazioni **24,0%** (+4, in
  banda); Trend **18,0%**; Materie prime **13,0%** (+3 > 2,5, sopra); Carry **6,0%** (−4 < −2,5, sotto).
9. Azioni è «in banda» (il bordo è in banda).
10. Materie prime: metà banda 10 + 1,25 = 11,25 → eccedenza (13 − 11,25) / 100 × 100.000 = **1.750 €**; al bordo
    (13 − 12,5) = **500 €**; al target (13 − 10) = **3.000 €**. Stessa proporzione dell'esempio del passaggio su 120.000 €
    (2.100 · 600 · 3.600).

**R4 — sotto l'ordine minimo.** M = 60.000: Composito 24.000, Trend 12.000, Azioni 10.440, Azioni 2× 3.600, Oro 7.560,
Carry 2.400.
- Azioni 21.600 + 10.440 + 7.200 = 39.240 → **65,4%** (in banda); Obbligazioni 14.400 → **24,0%** (in banda); Trend
  **20,0%**; Materie prime 7.560 → **12,6%** (+2,6, sopra); Carry 2.400 → **4,0%** (sotto).
11. Materie prime: eccedenza (12,6 − 11,25) / 100 × 60.000 = **810 €** < 1.000 → «sopra la banda, sotto l'ordine minimo di
    1.000 €: nessuna vendita»; il titolo non annuncia una vendita.
12. Con `minSaleEur` 500 la stessa classe annuncia la vendita (810 ≥ 500).

**R5 — PAC attivo, rientro.** Il portafoglio di R2 con `excessOnly` e un piano attivo che compra solo **Azioni**, 5.000 € al
mese per 4 rate.
- Dopo la prima rata (M = 105.000): Obbligazioni 26.000 / 105.000 = **24,76%** ≤ 25 → in banda; Azioni (64.000 + 5.000) /
  105.000 = **65,71%**, scarto −4,29 ≥ −5 → in banda. Entrambe rientrano **alla prima rata**.
13. Obbligazioni e Azioni dicono «rientra con il piano a {mese della prima rata}»; nessuna vendita nel titolo, in ogni
    modo. (Carry, in banda oggi, esce alla seconda rata: 8.000 / 110.000 = 7,27% < 7,5. Lo stato di oggi resta «in banda»;
    lo dice già la traiettoria di Classi del piano.)

**R6 — coerenza del modello.**
- Modello A: Composito 40 · Trend 18 · Azioni 20 · Azioni 2× 6 · Oro 8 · Carry 8 (Σ 100). Look-through: Azioni 36 + 20 +
  12 = **68**, Obbligazioni **24**, Trend **18**, Materie prime **8**, Carry **8**.
14. Metà banda: Azioni e Trend 2,5, Obbligazioni 2,5, Materie prime e Carry 1,25. Obbligazioni +4 > 2,5 (≤ 5) →
    **avviso**; Materie prime −2 e Carry −2: |−2| > 1,25 (≤ 2,5) → **avviso**; Azioni −2 e Trend −2: ≤ 2,5 → **coerenti**.
    Il tile dice «da rivedere» e nomina Obbligazioni, Materie prime e Carry.
15. Oggi `modelWeightByClass` dà per lo stesso modello Azioni 40 + 20 + 6 = **66** e Obbligazioni **0** (senza
    look-through); dopo, **68** e **24**.
- Modello B: Composito 33,33 · Trend 20 · Azioni 13,33 · Azioni 2× 13,33 · Oro 10 · Carry 10 (Σ 99,99, arrotondato).
  Look-through: Azioni 0,9 × 33,33 + 13,33 + 2 × 13,33 = 30,00 + 13,33 + 26,66 = **69,99**; Obbligazioni 0,6 × 33,33 =
  **20,00**; Trend **20**; Materie prime **10**; Carry **10**.
16. Modello B è **coerente** (ogni |d_m| ≤ 0,01).
17. Un modello salvato con `optimizerSnapshot.mode = 'reachable'` si legge «tappa» con l'invito a ricalcolare in Ideale;
    `manual`, `ideal`, `targeted` si leggono «pesi finali».
17b. **Ottimizzatore con le classi a vincolo (D-RB13).** Stessi candidati del modello A, target 70 · 20 · 20 · 10 · 10,
    criterio di leva **1,45×** (alta). *Corretto in RB2 (2026-12-20)*: la prima stesura dava Σ(T + b/2) = **1,40×**, ma
    ignorava che i pesi sommano 100. Pesi `c` Composito, `a` Azioni 2×, `z` Azioni, `t`, `o`, `k` Trend, Oro, Carry:
    leva = Σ esposizione = 100 + 0,5c + a. Con Azioni al bordo 72,5 (0,9c + z + 2a = 72,5) e Σ = 100 viene
    a = t + o + k + 0,1c − 27,5 e z = 127,5 − 1,1c − 2(t + o + k) ≥ 0, quindi leva = 72,5 + 0,6c + (t + o + k) ≤
    136,25 + 0,05c, massima con c = 37,5 (Obbligazioni 0,6 × 37,5 = 22,5, il suo bordo): **138,125 → 1,38125×**, con
    z = 0, a = 19,375, t + o + k = 43,125 (verificato anche con un risolutore lineare). Il risultato ha leva **1,38×**
    (± 0,005), ogni classe entro metà banda (scarto ≤ b/2 + 0,01) e il report dice «Con le classi entro metà banda la leva
    arriva a 1,38× (criterio 1,45×)». Il solutore di prima (classi a peso 1000) sullo stesso input si ferma a **1,35×**
    (misurato in RB2).
    Un input senza candidati Carry dice «Carry: nessuno strumento candidato» e il controllo di coerenza segna **problema**.

**Regola salvata e superfici**
18. `parseRebalanceRule({ band: { type: 'rule525' }, method: 'excessOnly' })` → `sellTo: 'halfBand'`, `minSaleEur: 1000`;
    `minSaleEur: -5` → 1.000; `method: 'boh'` → `DEFAULT_REBALANCE_RULE`.
19. «Salva» di Impostazioni non scrive né perde `rebalanceRule` con il modo nuovo (round-trip, `STORED_SETTINGS`).
20. L'email mensile usa la regola salvata nel prompt (nessun «5/25» fisso con una regola ±5) e lo stato per classe.
21. Il PDF stampa «classi in banda N su M» con la regola salvata; per R2 con 5/25: **3 su 5**.
22. Accumulo (Classi del piano, verdetto) e il tile del modello leggono la regola salvata, mai la prova di sessione.
23. Il piano concluso con `excessOnly` aggiunge «I prossimi soldi seguono la regola di ribilanciamento.».

## 9. Piano di implementazione (ATE)

Due task, in sequenza, un thread impl ciascuna. Le regole sono quelle del § 5; qui solo dove si toccano e come si prova.
Nessuna regola Firestore nuova, nessuna migrazione: `rebalanceRule` resta nel documento dei target e si legge sempre con
`resolveRebalanceRule`; un valore salvato prima di RB1 si legge com'è.

### 9.1 RB1 — regola, stati e anello (B; D-RB5–D-RB9, D-RB11, D-RB12 metà email)

**Dato e lettura** (`types/assets.ts`, `lib/utils/allocationUtils.ts`)
- `RebalanceMethod` con `'excessOnly'`; `RebalanceRule` con `sellTo?: 'halfBand'` e `minSaleEur?: number` (§ 5.5).
  `parseRebalanceRule` / `resolveRebalanceRule`: il modo nuovo, i default (`halfBand`, 1.000), i valori non validi.
- Le cinque sedi (`doc/guide/impostazioni.md` § the FIVE places): tipo, `getSettings`, i due rami di `setSettings`, la
  bozza dei target (`lib/utils/targetsDraft.ts`: `snapshotTargets` confronta anche `minSaleEur`), `STORED_SETTINGS` in
  `__tests__/fixtures/storedSettings.ts` con `{ band: { type: 'rule525' }, method: 'excessOnly', minSaleEur: 1500 }` e
  `WRITTEN_KEYS`.
- Funzioni pure nuove in `allocationUtils.ts`: `classBandState(data, band)` → `'in' | 'below' | 'above'` (§ 5.3, bordo in
  banda); `excessToHalfBand(data, band, marketBase)` (§ 5.4, base costante, euro di esposizione); `countOutOfBand`.
  `deriveAction` e `applyRebalanceBand` restano come sono (li leggono Piano e Ribilancia, che C riscrive).

**Parole** (`lib/utils/allocazioneNarrative.ts`)
- `buildAllocazioneVerdict`: il titolo dagli stati (§ 5.6), mai «Allineato al N%»; tono positivo solo con 0 fuori banda.
- `describeRebalanceRule`: le tre letture; nuova `describeRebalanceMethod(method, rule, largestTarget)` per la frase sotto
  la pillola e l'esempio (§ 5.5). `describeBandChange` e la riga «La tua regola · …» restano.
- La frase di riga di Per classe per stato e modo (§ 5.3), con «rientra con il piano a {mese}» da `describeBandReentry`
  quando c'è un PAC attivo (D-RB8).

**Superfici**
- `components/allocation/tiles/RegolaTile.tsx`: tre voci (`Riporta al target · Taglia il sovrappeso · Solo versamenti`),
  frase ed esempio sotto la pillola, campo «Ordine minimo» (0–100.000, passo 100) solo con `excessOnly`. Demo: disabilitato.
- `components/allocation/BalanceRing.tsx` → `BandRing.tsx` (stessa misura 84 px, stesso posto nel tile): un arco per
  classe con target, lungo quanto il target sulla somma dei target, del colore del suo stato da `useActionColors` (in banda
  = OK, sopra = VENDI, sotto = COMPRA, come i chip), 3° di spazio fra gli archi, al centro «N su M» e «in banda»; ogni arco
  ha un `<title>` con classe e stato; il ruolo `img` con `aria-label` «3 classi su 5 in banda: Obbligazioni sopra, Azioni
  sotto». Sotto il tile, la legenda degli stati con i nomi (schizzo).
- `BilanciamentoTile.tsx`: «Fuori target» → «Fuori banda N su M» con il verso; «Fuori posizione» resta; la prop `score`
  esce. `bilanciamentoTileLifted.test.ts` si adegua.
- `PerClasseTile.tsx`: chip «in banda · sotto la banda · sopra la banda», la fascia chiara della banda sulla barra, la
  sotto-riga dello stato (schizzo); la nota a piè «La fascia chiara è la banda della regola …».
- `lib/utils/allocazioneSummary.ts` (`selectAllocazioneStrip`): seconda cella «Fuori banda N su M» (§ 5.6).
- `PianoTile.tsx`: con `excessOnly` si apre su Versa (D-RB11); Ribilancia invariato.
- Accumulo (`accumulationNarrative.ts`, `ClassiDelPianoTile`): con `excessOnly` legge come `contributionsOnly` per il
  verdetto; il piano concluso aggiunge «I prossimi soldi seguono la regola di ribilanciamento.» (§ 5.9).
- Email (`lib/server/monthlyEmailService.ts:601`, `lib/utils/emailPortfolio.ts`): la frase della regola da
  `describeRebalanceRule` della regola salvata, mai «5/25» fisso; lo stato per classe al posto di «fuori target» (D-RB12).
- PDF (`lib/services/pdfDataService.ts:691`): `allocationScore` esce; «classi in banda N su M» con la regola salvata.
- `computeBalanceScore` resta (lo usano `misallocationPct` e `leverageGapPp`); `settingsNarrative.ts` se cita il punteggio.

**Test** — Vitest: `rebalanceRule.test.ts` (criterio 18), `allocationUtils.test.ts` (stati e eccedenza: R1–R4, criteri
1–11), `allocazioneNarrative.test.ts` (titoli, frasi per modo, esempio), `allocazioneSummary.test.ts` (striscia),
`settingsRoundTrip` / `STORED_SETTINGS` (criterio 19), email e PDF (20, 21), Accumulo (22, 23). E2E nel cloud:
`e2e/allocation.spec.ts` e `allocation.mobile.spec.ts` sostituiscono le attese su «Allineato al» e sull'anello; un caso
che sceglie «Taglia il sovrappeso», salva, ricarica e ritrova ordine minimo e frase.

### 9.2 RB2 — il modello come pesi finali e le classi a vincolo (A; D-RB2–D-RB4, D-RB10, D-RB13, D-RB12 metà modello)

**Look-through e coerenza** (`lib/utils/modelPortfolio.ts`, `lib/utils/targetsEffect.ts`)
- Una sola funzione `modelClassMix(model, assets)` con `exposurePerEuro` del compratore di ogni riga (§ 5.7);
  `modelWeightByClass` di `targetsEffect.ts` la usa (criterio 15).
- `assessModelCoherence(mix, targets, band)` → per classe `{ d, state: 'coherent' | 'warning' | 'problem' }` e il riepilogo
  (§ 5.7, D-RB4); la banda è quella salvata.
- `describeModelOrigin(model)`: `reachable` → «tappa», il resto → «pesi finali» (D-RB3, criterio 17).

**Ottimizzatore** (`lib/utils/weightOptimizer.ts`, D-RB13)
- Le righe di classe (`buildClassRows`) diventano vincoli `|mix_c − T_c| ≤ b_c/2` in Ideale e Con vendite mirate;
  Raggiungibile resta con le classi a peso (è una tappa).
- **Fatto (RB2)**: la via semplice basta, ma sulle cerniere dei bordi della metà banda e non sulla riga verso il
  target (che a peso alto terrebbe le classi sul target, D-RB14): `λ = 10⁴` × 10 fino a 4 volte; 17b tiene a 1,38×.
  Senza `classBand` (e in Raggiungibile) il risultato è quello di prima bit per bit; con la banda cambia per ogni
  input, perché la spinta verso il target scende a «bassa».
- **Come** (ATE originale): prima si prova la via semplice e deterministica — si risolve con i pesi di oggi; se una classe supera
  `b_c/2`, si moltiplica per 10 il peso delle sole classi oltre il limite e si risolve di nuovo, al più 4 giri; se dopo il
  quarto una classe è ancora oltre, è «spazio vuoto». Se i giri non bastano a rispettare il criterio 17b entro ± 0,005 di
  leva, la task estende `solvePiecewiseQP` / `solveQP` a vincoli lineari di disuguaglianza (due per classe) e lo dice
  nella PR. In entrambi i casi la soluzione di un input senza violazioni resta identica a oggi bit per bit (test).
- «Spazio vuoto»: il risultato porta `classConstraint: { satisfied: false, reason }` con il criterio in conflitto (leva,
  secondo livello, geografia) o la classe senza candidati; `weightOptimizerNarrative.ts` lo dice (criterio 17b).
- La priorità delle classi esce dal dialogo dei criteri (`IdealAllocationTile.tsx`, `ObiettiviTile.tsx`):
  `classPriority` resta nel tipo e nel documento (letto e ignorato, nessuna migrazione); `ObjectiveBars` /
  `OptimizerReport.tsx` mostrano la riga Classi come «vincolo · entro metà banda · scarto max N pp».

**Superfici**
- `PortafoglioModelloTile.tsx`: lettura con l'origine («tappa» + «Ricalcola in Ideale» per `reachable`), riquadro
  «Coerenza col target» con una riga per classe (target, mix del modello, stato) e la frase del caso peggiore (schizzo);
  la riga «fuori dal modello» per gli strumenti che il modello non nomina (D-RB10, `describeModelVsToday.outside`).
- `PerClasseTile.tsx`: sotto-riga «fuori dal modello» per lo strumento che la classe tiene e il modello no.
- `lib/utils/allocationChain.ts` + `AllocazioneChain.tsx`: la cella del modello dice «coerente» o «da rivedere».
- Email (D-RB12, metà modello): nessuna; il modello non entra nell'email.

**Test** — Vitest: `modelPortfolio.test.ts` (R6, criteri 14–17), `targetsEffect.test.ts` (15), `weightOptimizer.test.ts`
e `weightOptimizerTargeted.test.ts` (17b, identità bit per bit senza violazioni, spazio vuoto, una classe senza
candidati), `allocationChain.test.ts`. E2E nel cloud: Strategia mostra il riquadro di coerenza su un modello «da rivedere»
della fixture e «tappa» su uno `reachable`.

### 9.3 Interfaccia, accessibilità e misure

- **Accessibilità.** La pillola dei modi resta `radiogroup`; la frase sotto è testo visibile collegato con
  `aria-describedby`. L'anello è `role="img"` con l'etichetta che nomina gli stati; i colori non sono l'unico segnale (la
  legenda e «Fuori banda» dicono i nomi).
- **Movimento.** Nessuna animazione nuova: gli archi non si animano al cambio di soglia (la prova di sessione cambia gli
  stati di colpo, come oggi i chip).
- **Composizione mobile.** Bilanciamento: l'anello resta nel tile aperto; la striscia cambia solo la seconda cella.
  Strategia: il riquadro di coerenza dentro la riga chiusa del modello.
- **Sul Mac** (non nel cloud): `perf:build` + `perf:budget` per entrambe; `mobile:census` + `mobile:budget` per
  `allocazione` (RB1) e `allocazione-strategia` (RB1, RB2); giudizio visivo a 1440 e 390 in Lime Frost e Graphite
  (contrasto dei tre colori dell'anello sul fondo); lo schizzo come riferimento.

### 9.4 Piano

| Task | Cosa | Decisioni | Dipende da | Modello |
|---|---|---|---|---|
| **RB1** regola, stati e anello | `excessOnly`, stati, verdetto, anello degli stati, Per classe, striscia, Regola, Piano, Accumulo, email, PDF (§ 9.1) | D-RB5–D-RB9, D-RB11, D-RB12 | — | Opus 5.5 |
| **RB2** modello e ottimizzatore | look-through, coerenza, origine, classi a vincolo, fuori modello, catena (§ 9.2) | D-RB2–D-RB4, D-RB10, D-RB13 | RB1 (banda salvata e stati, stessi tile) | Opus 5.5 |

Ordine: RB1 → RB2, poi un solo giro sul Mac per entrambe. Nessun altro thread su Allocazione in parallelo. Opus per
entrambe: RB1 tocca molte superfici e le parole, RB2 il solutore.

## 10. Seguiti

- **C, revisione trimestrale**: parte da D-RB1, D-RB2, D-RB7, D-RB9; chiude P2, P3. Prima un thread di ricerca fiscale per
  E (ETF contro ETC in regime amministrato, zainetto e scadenze, costo medio).
  **Scritta il 2026-12-20** in `doc/ribilanciamento-2027/revisione-trimestrale.md` (D-RC1–D-RC14, ATE RC1 → RC3); P2 chiuso
  da D-RC8, P3 da D-RC10.
- **ATE di A+B**: scritta il 2026-12-19 (§ 9), task RB1 → RB2.
