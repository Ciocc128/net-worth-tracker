# Stato del progetto

> **Aggiornato il 22/12/2026** dal coordinatore. Per cambiamenti significativi, un coordinatore alla volta
> integra gli handoff nella versione più recente (D-WF-03). Le altre voci conservano le fonti originali.
>
> **Fonte di ogni voce**: `[codice]` verificata nella repo o su GitHub (commit, PR, dossier) · `[memoria-hub]` nota
> solo dalla memoria del progetto claude.ai · `[da-confermare]` incerta, da validare con il proprietario.
>
> Il repo è **pubblico**: qui niente cifre reali, nomi di terzi, uid o identificativi di produzione. La storia di cosa
> è stato rilasciato è `doc/cronologia.md`; le decisioni `doc/decisions.md`; le spec `doc/specs/README.md`.

## 1. Fotografia

- Per lo stato corrente consulta Git per il codice, GitHub per le PR e Todoist per le attività.
- Ultima suite completa nota: Vitest verde (9.179 test) nel giro Mac del 20/12; e2e con 3 rossi del modulo dividendi,
  noti e intermittenti. `[memoria-hub]`
- Il backlog sta su Todoist (progetto Net-Worth-Tracker); il 20/12 è stato ripulito: priorità p1 urgente · p2 presto ·
  p3 quando c'è tempo · p4 facoltativo; label di costo `costo-S`, `costo-M`, `costo-L`. `[memoria-hub]`

## 2. Epic e lavori attivi

| Lavoro | Stato | Prossimo passo | Fonte |
| --- | --- | --- | --- |
| **Rendimenti · review calcoli** | [D-REN1–35](rendimenti-review/README.md) prese, critica di Claude recepita da Codex, 64 casi indipendenti verificati a mano. Nessuna correzione applicata | Dossier su main (#348). Fase 0 · [FIX Movimenti](rendimenti-review/fix-movimenti.md) separato prima di REN5, critica di Claude recepita, specifica e tre casi approvati da Giorgio. Prossimo passo per il FIX · riproduzione su emulatore. [REN17a](rendimenti-review/ren17a.md) rivisto dopo la critica di Claude, specifica e tutti i casi approvati (D-REN35). Avvio da autorizzare, limiti prestazionali da misurare in implementazione. Validare [25 task](rendimenti-review/tasks.md) e prove delle parti divise. Nucleo su branch di integrazione, rilascio unico. | `[codice]` |
| **Esperimento Claude + Codex** | Step A e B integrati (#338, #340), responsabilità su STATUS chiarita (#339). Step C completato secondo l’handoff del 21/12 | Workflow v1 e prima review incrociata nella [PR #341](https://github.com/Ciocc128/net-worth-tracker/pull/341#issuecomment-7928569141). Valutazione il **17/01/2027** | `[codice]` · Step C da handoff, senza nuova verifica Todoist |
| **Pianificazione guidata dei budget** (p1, entro il 31/12/2026) | Dossier su `main` (#337), D-PB1–D-PB16 prese | PB1 calcoli → PB2 finestra → giro Mac | `[codice]` |
| **Alleggerire Cashflow, Allocazione e Panoramica** (p1) | Dopo #336 restano rossi `perf:budget` di Cashflow, Allocazione, Panoramica e la prima schermata a 390 di Allocazione, Strategia, Tracciamento | Thread da proporre: alleggerire, non alzare i tetti | `[memoria-hub]` |
| **Ribilanciamento 2027** (epic, `epic-ribilanciamento-2027`) | A+B (RB1, RB2) e C (RC1–RC3) su `main`; giro Mac fatto il 20/12 (#336) | Aree D–H dell'handoff da specificare; RB-I «zainetto per broker» (P-C2); regola `rebalanceReviews` già pubblicata | `[codice]` aree D–H `[memoria-hub]` |
| **Review UI/UX del piano di accumulo** (p2, entro il 15/01/2027) | Card nuova del 20/12; proposta di unirci AR6 e la parte Allocazione dell'alleggerimento, senza risposta | Decidere il perimetro | `[memoria-hub]` |
| **Buste paga** | v1 e seguiti (BP1–BP16, BU1–BU3, PA1, CH1–CH3, DB1–DB3) su `main` | Ricerca di gennaio 2027 (PA1, PA2); rileggere i punti della CU 2027 (card entro il 20/01/2027); Sell to Cover di dicembre «non stimato» | `[codice]` card `[memoria-hub]` |
| **Contributi verso upstream** | Composizione mobile M1–M5 fatta; quattro PR verso upstream preparate come testi, pubblicate dal proprietario | U1 Accumulo → U2 modello e ottimizzatore → U3 vendite mirate, una PR alla volta | `[memoria-hub]` stato delle PR su upstream `[da-confermare]` |
| **Riallineamento con upstream** | Ultimo: undicesimo, fino a `9a5b318e` (#476) | Il prossimo porta le modifiche dell'`AGENTS.md` di upstream in `doc/guide/convenzioni.md` | `[codice]` |
| **Movimento della UI (F15)** | UM1–UM4 e UM5a su `main` | UM5b (N6, N9–N11, N13, N16, N17) in un thread nuovo | `[memoria-hub]` |
| **Istanza privata per un amico** | Guida `doc/nuova-istanza/` su `main` (#301) | Aspetta i suoi account e i suoi dati; il dossier personale resta fuori dal repo | `[codice]` attesa `[memoria-hub]` |
| **Widget iPhone** | Esplorazione del 19/12, decisioni D-WG1–D-WG4 solo proposte | Nessuna; non è nel repo | `[memoria-hub]` |
| **Allineamento delle email** (citato nell'handoff) | Non trovato come lavoro aperto; noto solo un difetto: il prompt AI dell'email cita la regola «5/25» scritta a mano | Chiarire cosa si intende | `[da-confermare]` |

## 3. Giri sul Mac ancora dovuti

I controlli che non girano nel cloud (WORKFLOW.md § 3): `perf:budget`, `mobile:budget`, giudizio visivo, dati reali.

| Per | Cosa manca | Fonte |
| --- | --- | --- |
| Alleggerimento | `perf:budget` rosso su `/dashboard`, `/dashboard/allocation`, `/dashboard/cashflow`; `mobile:budget` rosso su Allocazione, Strategia, Cashflow › Tracciamento (rossi di proposito, `doc/cronologia.md` 20/12) | `[codice]` |
| Chiudi anno e piano azionario (CH1–CH3, PA1) | `perf:build`/`perf:budget` di Buste paga, `mobile:budget` dell'Anno fiscale, aspetto a 1440 e 390; PA3/PA11 sui cedolini veri; card p1 «Giro Mac di Chiudi anno e PA1» | `[memoria-hub]` |
| Migliaia sempre separate (#302, #303) | `mobile:budget` e census, e2e, aspetto a 390 delle celle della striscia | `[memoria-hub]` |
| FIRE F10 | Giro sul mirror (serve l'OK esplicito del proprietario per `mirror:seed`) | `[codice]` (`doc/cronologia.md`) |
| UM2, UM4, UM5a | `perf:budget`, `mobile:census`/`mobile:budget` a 390, e2e `modal.origin` e `motion.layout.mobile` | `[memoria-hub]` |
| Promemoria (P3) | Letture a freddo di Cashflow con la finestra futura | `[codice]` |
| Totali mensili | Regole `expense-totals` e indice `expenses(userId, updatedAt)` pubblicati a mano? | `[da-confermare]` |

## 4. Fatti operativi da sapere

- Vercel deploya da `main`; le regole Firestore e gli indici si pubblicano **a mano** dal checkout di `main` (un
  worktree nuovo punta al progetto di upstream in `.firebaserc`). `[codice]` (`doc/nuova-istanza`, `doc/indice.md`)
- Le email periodiche partono solo verso una lista di destinatari ammessi (`EMAIL_RECIPIENT_ALLOWLIST`); mittente
  Resend senza dominio verificato. `[memoria-hub]`
- Registrazioni Firebase chiuse; ammessi solo gli utenti in `allowed-users` (`npm run users:allow`). `[codice]`
  (`doc/sicurezza/S2-utenti-ammessi.md`) La chiusura in console `[memoria-hub]`
- Backup settimanale da un job `launchd` sul Mac del proprietario (`npm run backup:schedule`); da rilanciare dopo un
  cambio di Node. `[memoria-hub]`
- Sul Mac più thread possono condividere il checkout: ognuno lavora nel suo worktree. `[memoria-hub]`
- `mobile:census` e `mobile:budget` girano solo tra il 5 e il 29 del mese. `[memoria-hub]`
- Test noti: `cashflow.dividendi.spec.ts` intermittente in una run completa, `modal.origin` intermittente
  (`doc/indice.md` § Known Issues); `cashflow.transfer-fee` rosso solo nel cloud. `[codice]` ultimo `[memoria-hub]`

## 5. Punti aperti

I punti aperti trasversali sono in `doc/decisions.md` § 3; quelli di una feature nella sezione Punti aperti del suo
dossier. Da confermare con il proprietario in questo passaggio:

- le voci `[da-confermare]` di questo file e di `doc/decisions.md` § 3 (TFR variante A o B, back-fill del ledger,
  allineamento delle email, serie `D-T` dei test);
- se le idee a bassa priorità della memoria (FIRE P3, P7, P9–P16; 50/30/20 nelle email; un passaggio su Esposizione;
  target tattili di Lime Frost) vanno su Todoist come card p4. `[memoria-hub]`

## 6. Prossimi passi

1. PB1 → PB2 della pianificazione dei budget entro il 31/12/2026.
2. Thread «Alleggerire Cashflow, Allocazione e Panoramica».
3. Gennaio 2027: ricerca fiscale (Buste paga PA1/PA2, P-F5 del ribilanciamento), CU 2027, review del piano di
   accumulo entro il 15/01.
4. **17/01/2027**: revisione dell'esperimento Claude + Codex (D-EXP-10).
