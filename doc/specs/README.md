# Indice delle spec

> Dove sta la spec di ogni lavoro. Le AFU e le ATE **restano nei dossier** `doc/<feature>/README.md`, dove ogni sezione
> è citata dal codice, dalle guide e dalle PR: questo file le indicizza senza spostarle. **Una spec nuova** può nascere
> qui come file proprio (`doc/specs/<slug>.md`, slug legato alla card Todoist) quando non appartiene a un dossier
> esistente; una feature grande resta un dossier (formato AFU: Obiettivo · Perimetro · Casi d'uso · Regole di calcolo ·
> Decisioni · Punti aperti · Criteri di accettazione).
>
> **Stato**: *in corso* = task ancora da implementare; *implementata* = tutte le task su `main` (può restare un giro
> Mac, vedi `doc/STATUS.md`); *chiusa* = nessun lavoro residuo. Le decisioni di ogni spec sono indicizzate in
> `doc/decisions.md`. La card Todoist di una spec porta nella descrizione il percorso della riga qui sotto.

## Spec in corso o con lavoro residuo

| Spec | AFU | ATE · task | Stato |
| --- | --- | --- | --- |
| Virgola negli importi | [virgola-importi](virgola-importi.md) § 1 | §§ 2–7 · § 8: VI1 → VI2 → VI3a–c, VI1 prima di PD1 | Critico e diffuso, D-VI1–9 prese; VI1 su `main` (#367); VI2 scritta, da rivedere (Codex); VI3 da fare |
| Patrimonio — FIX Movimenti | [Specifica](../rendimenti-review/fix-movimenti.md) § 1 | §§ 2–5 · fase 0, prima di REN5 | Critico (D-REN32), unita (#350); la prova su Safari resta da fare |
| Rendimenti — REN11 · Calendario italiano | [Specifica](../rendimenti-review/ren11.md) § 1 | §§ 2–5 · fase 0, prima di REN3a e REN12a | Critico e diffuso · unita il 23/12 (#364), collaudo concluso |
| Rendimenti — REN17a · XIRR | [Specifica](../rendimenti-review/ren17a.md) § 1 | §§ 2–4 · fase 1, prima di REN5 e REN17b | Critico (D-REN32), unita (#354), usata da Movimenti con REN5; misura su iPhone del 25/12: 17 ms per strumento, 54 ms per il portafoglio ([REN5](../rendimenti-review/ren5.md) § 7) |
| Rendimenti — REN12a · Risultati e spese | [Specifica](../rendimenti-review/ren12a.md) § 1 | §§ 2–5 · fase 0, prima di REN3a | Critico e diffuso · specifica approvata (D-REN43–47), codice scritto il 25/12, in attesa della review di Codex; Codex verifica R1 nella review del codice |
| Rendimenti — REN9 · Modelli ribilanciati a fine anno | [Specifica](../rendimenti-review/ren9.md) § 1 | §§ 2–4 · fase 0, indipendente | Critico · specifica approvata (D-REN48–50), codice scritto il 25/12, review di una nuova sessione di Claude senza bloccanti (deroga del proprietario alla review di Codex); restano i controlli sul Mac |
| Rendimenti — REN3a · PDF annuale | [Specifica](../rendimenti-review/ren3a.md) § 1 | §§ 2–4 · fase 0, dopo REN12a | Critico (D-REN32) · specifica approvata (D-REN51–54), codice scritto il 25/12, review fatta da un Claude nuovo in deroga (#385), PDF e pagina confrontati dal proprietario il 26/12 |
| Rendimenti — REN15a · Totali per giorno e conto | [Specifica](../rendimenti-review/ren15a.md) § 1 | §§ 2–6 · fase 1, prima di REN15b | Critico e diffuso · specifica approvata (D-REN65–72), codice scritto e rivisto da un nuovo Claude (scelta di Giorgio, 26/12) |
| Rendimenti — REN15b · Movimenti allineati allo snapshot | [Specifica](../rendimenti-review/ren15b.md) § 1 | §§ 2–7 · fase 2, dopo REN15a, prima di REN1 | Critico e diffuso · specifica approvata (D-REN74–83), tre PR: la prima (§ 3.4) unita il 28/12/2026 (PR #409), la seconda (§§ 3.1–3.3) unita il 28/12/2026 (PR #412); codice della terza scritto il 29/12/2026, solo nel branch `integrazione/rendimenti-nucleo` |
| Rendimenti — REN1 (include REN2) · Riconciliare i flussi fra snapshot e i cambi in euro | [Specifica](../rendimenti-review/ren1.md) § 1 | §§ 2–8 · fase 2, dopo REN15b, prima di REN16 | Critico e diffuso · specifica e schizzi approvati il 30/12/2026 (D-REN91–99), chiarimenti del 31/12/2026 (D-REN100–101), [PR 1](https://github.com/Ciocc128/net-worth-tracker/pull/429) unita il 31/12, PR 2 scritta il 02/01/2027 |
| Rendimenti — REN5 · Rendimento storico dello strumento | [Specifica](../rendimenti-review/ren5.md) § 1 | §§ 2–6 · fase 1, dopo REN17a, prima di REN6 | Critico e diffuso · specifica approvata (D-REN55–64), misura su iPhone fatta (17 ms), codice scritto il 26/12, in attesa della review di Codex |
| Rendimenti — REN6 · Via il rendimento totale da Dividendi | [Specifica](../rendimenti-review/ren6.md) § 1 | §§ 2–4 · fase 1, subito dopo REN5 | Critico (D-REN32) · specifica approvata (D-REN73), codice scritto il 26/12, si unisce dopo REN5; senza Codex per deroga del proprietario, review di un Claude nuovo |
| Rendimenti — REN18 · Tasso BCE storico | [Specifica](../rendimenti-review/ren18.md) § 1 | §§ 2–7 · fase 4, prima di REN19 | Critico e diffuso · implementata (D-REN84–90); il tasso si accende con REN19 |
| Rendimenti — revisione calcoli | [rendimenti-review](../rendimenti-review/README.md) §§ 1–3, 5–6 · [audit](../rendimenti-review/audit.md) | § 4 · [25 task](../rendimenti-review/tasks.md) | D-REN1–99 prese, critica recepita, specifiche e categorie residue da approvare |
| Pianificazione guidata dei budget | [pianificazione-budget](../pianificazione-budget/README.md) §§ 1–6, 10 | § 7: PB1 calcoli → PB2 finestra, entro il 31/12/2026 | PB1 su main (#343), PB2 su main (#344) |
| Previsioni del piano dei budget (correzione) | [pianificazione-budget](../pianificazione-budget/README.md) § 11 | § 11.5: PB3 una spesa una volta → PB4 quando fare il piano | PB3 in review (28/12/2026); PB4 spec pronta |
| Tile senza buchi | [tile-senza-buchi](../tile-senza-buchi/README.md) §§ 1–6 | § 7: TB1 pilota Strategia → TB2–TB8 | TB1–TB5 unite (#346, #351, #353, #355, #365), TB6 in corso (prima parte, Tracciamento, terza riga di Patrimonio e Centri di costo unite, #370, #371, #372 e #375, con «Afflussi» di Coast FIRE, #374) |
| Piano di accumulo più semplice | [accumulo-semplice](../accumulo-semplice/README.md) §§ 1–8 | § 10: SP1 calendario vivo → SP2 rata → SP3 finestra → SP4–SP6 | Critico e diffuso · D-SP1–19 prese; critica e verifica di Codex recepite, ultime due correzioni da rileggere nella review del codice |
| Previdenza su desktop | [previdenza-desktop](../previdenza-desktop/README.md) §§ 1–7 | § 8: PD1 pagina → PD2 grafico → PD3 due contribuenti | D-PD1–11 prese; PD1 (PR #376) e PD3 (PR #394) su main, PD2 scritta e da rivedere |
| Ribilanciamento 2027 — target, modello, regola (RB-A+B) | [ribilanciamento-2027](../ribilanciamento-2027/README.md) §§ 1–8 | § 9: RB1, RB2 | implementata; seguiti in § 10 |
| Ribilanciamento 2027 — revisione trimestrale (RB-C) | [revisione-trimestrale](../ribilanciamento-2027/revisione-trimestrale.md) §§ 1–8 | § 9: RC1 fisco, RC2 motore, RC3 schermate | implementata; RB-I (zainetto per broker) da specificare |
| Ribilanciamento 2027 — aree D–H dell'handoff | non ancora scritte | sotto-card dell'epic su Todoist (RB-D+E, RB-F, RB-G, RB-H) | da specificare |
| Buste paga | [buste-paga](../buste-paga/README.md) §§ 1, 12, 15 | §§ 13 (BP1–BP8), 16 (BP10–BP16), 17 (BU1–BU3), 18 (PA1), 19 (BP16), 20 (CH1–CH3), 21 (DB1–DB3) | implementata; punti aperti § 15 (ricerca di gennaio 2027) |
| Revisione di Cashflow | [cashflow-revisione](../cashflow-revisione/README.md) §§ 1–6, 10 | § 7: CF1–CF11 (+ CF6b, § 5.5.1); CF12 → CF13 (Andamento, § 5.2.1) | CF1–CF13 implementate; punti aperti § 9 |
| Promemoria delle ricorrenze | [promemoria-ricorrenze](../promemoria-ricorrenze/README.md) §§ 1–6, 10 | § 7: PR1–PR3 | implementata |
| Impegni da pagare | [impegni-da-pagare](../impegni-da-pagare/README.md) §§ 1–6, 9, 10 | § 9.5: IM4 «Hai pagato?» → IM5 mese senza «Fuori dal budget» → IM6a + IM6b accantonamento (escono insieme) | IM1, IM2, IM3 unite (PR #388, #391, #383, #389). IM4 e IM5 unite (PR #407, #408). IM6 (Critico): codice scritto (27/12), PR da aprire |
| Revisione di Allocazione | [allocazione-revisione](../allocazione-revisione/README.md) §§ 1–6, 10 | § 7: AR1–AR6 | implementata; D-RA8 Esposizione aperta (§ 9) |
| Nuova istanza da un fork | [nuova-istanza](../nuova-istanza/README.md) §§ 1–8 | guida operativa, nessun codice | chiusa lato repo; l'istanza si prepara fuori dal repo |
| Riordino UI, ondate 1–3 | [riordino-ui](../riordino-ui/README.md), [ondata-2](../riordino-ui/ondata-2.md), [ondata-3](../riordino-ui/ondata-3.md) | RU1–RU12 | implementata; giri Mac in `doc/STATUS.md` |
| Movimento della UI (F15) | [ui-movimento](../ui-movimento/README.md) | UM1–UM5 | in corso: UM1–UM5a su `main`, resta UM5b |
| Contributi verso upstream | [contributi-upstream](../contributi-upstream/README.md), [composizione-mobile](../contributi-upstream/composizione-mobile.md) | M1–M5 (fatte), U1–U3, C1–C4, S1–S6 | in corso, una PR verso upstream alla volta |

## Spec implementate (riferimento)

| Spec | Dossier · sezioni |
| --- | --- |
| Essenziale (F17) | [essenziale](../essenziale/README.md) § 11 ES1, § 12 ES2 |
| Allocazione › Strategia (RU8) | [allocazione-strategia](../allocazione-strategia/README.md) |
| Calendario dei campi data | [calendario-campi-data](../calendario-campi-data/README.md) |
| Calendario delle spese (CS1) | [calendario-spese](../calendario-spese/README.md) |
| Andamento del mese (AM1) | [andamento-spese](../andamento-spese/README.md) |
| Animazioni (AN1–AN3) | [animazioni](../animazioni/README.md) |
| Fascia in alto · fascicolo desktop | [fascia](../fascia/README.md) · [fascia-desktop](../fascia-desktop/README.md) |
| Cron serale | [cron-serale](../cron-serale/README.md) |
| Totali mensili (fasi A e B) | [totali-mensili](../totali-mensili/README.md) |
| Backup (F03) | [backup](../backup/README.md) |
| Cancellare uno strumento (F14) | [cancellazione-strumenti](../cancellazione-strumenti/README.md) |
| Snapshot integri (F07) | [snapshot-integri](../snapshot-integri/README.md) |
| Dividendi alla quantità (F09) | [dividendi-quantita](../dividendi-quantita/README.md) |
| Misura dei rendimenti (F08) | [rendimenti-misura](../rendimenti-misura/README.md) |
| Sicurezza S1–S3 (F04, F11) | [sicurezza](../sicurezza/README.md), [S2-utenti-ammessi](../sicurezza/S2-utenti-ammessi.md), [S3-regole](../sicurezza/S3-regole.md) |
| Simulazioni FIRE in un worker (F12) | [simulazioni-worker](../simulazioni-worker/README.md) |
| Previdenza per data di competenza | [previdenza-competenza](../previdenza-competenza/README.md) |
| FIRE: ipotesi, flussi, obiettivi, Coast, correzioni | [fire-ipotesi](../fire-ipotesi/README.md) §§ 9–23 |
| Monte Carlo T1–T5, Q1–Q5 | [montecarlo](../montecarlo/README.md) §§ 3–14 |
| PAC e ottimizzatore | [pac-ottimizzatore](../pac-ottimizzatore/README.md); storici [pac-ate](../pac-ate.md), [weight-optimizer-ate](../weight-optimizer-ate.md), [weight-optimizer-targeted-ate](../weight-optimizer-targeted-ate.md) |
| Allineamento dei flussi PAC ↔ modello (AL1–AL6) | [allineamento](../allineamento/README.md) |
| Riallineamenti con upstream (decimo, undicesimo) | [allineamento-upstream](../allineamento-upstream/README.md), [undicesimo](../allineamento-upstream/undicesimo.md) |
| AI aperti e Wiki (F1–F6) | [ai-open-models-wiki](../ai-open-models-wiki.md) |
| Revisione anti-slop della UI | [unslop](../unslop/README.md) |

Le note di issue e PR scritte per upstream (`doc/*-pr.md`, `doc/*-issue.md`) non sono spec: sono testi da pubblicare.
