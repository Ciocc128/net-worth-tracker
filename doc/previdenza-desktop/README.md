# Previdenza su desktop (dossier)

```
Categoria proposta: diffuso (PD1, PD3); critico PD2 — da confermare dal proprietario con la specifica tecnica
Motivo: PD1 e PD3 cambiano disposizione e testi su primitive condivise (`useFillRows`, `tileFill`, `PageVerdict`), non i
        numeri; PD2 mostra un numero nuovo su cui si giudica il fondo.
```

> Card Todoist «review anche alla UI desktop della pagina Previdenza» (`6j9j8X382R2HVv9J`). Review di design del
> 23 dicembre 2026. D-PD1–D-PD7 prese dal proprietario lo stesso giorno («Tutte e sette, con i miei consigli»).
> La specifica tecnica (§ 8) si scrive dopo l'unione della PR #355 (TB4).
>
> **Riferimento visivo** (WORKFLOW.md regola 8): https://claude.ai/artifact/9APieH3fXXN2vgwSqxDGyC, oggi e proposta. Le
> proposte sono montate sulla pagina vera con dati inventati; i testi nuovi sono una prima stesura. Dove schizzo e testo
> dicono due cose diverse vale il testo.

## 1. Obiettivo

La pagina risponde a «il fondo sta lavorando?» senza ripetere le cifre, senza buchi e senza una lista che ne occupa
quasi metà. Misure a 1440, dall'alto della pagina al fondo dell'ultimo tile:

| Caso | Oggi | Proposta |
| --- | --- | --- |
| Un fondo, 7 mesi, TFR e datore | 1.707 px | 1.067 px |
| Due fondi, 11 mesi, tre nature | 2.064 px | 1.079 px |

Problemi trovati: tabella Versamenti stretta e centrata, con circa 375 px vuoti per lato a 1440 e 615 a 1920; righe da
49 px per un cestino invisibile; «registrato il…» su ogni riga; Versato ripete il registro; le letture ripetono le cifre
sotto; note finali di 3–4 righe contro la regola di una; bianco in Anno fiscale di 52 px con un fondo e 164 con due.

## 2. Perimetro

**Incluso**: la griglia di Previdenza da `desktop:` in su; i tile Il fondo oggi, Rendimento, Anno fiscale, Versato e
Versamenti; Dettaglio; le loro frasi in `pensionNarrative.ts`.
**Escluso**: le finestre «Registra versamento» e «Aggiorna valore»; il tastierino con la virgola (card madre); le formule
di rendimento e fisco; il verdetto.

**Effetti sotto `desktop:`**: la riga chiusa «Versato» si unisce a «Versamenti», che si apre con i totali per natura e poi
la lista di oggi; le celle della striscia che aprivano Versato aprono Versamenti; le frasi più corte valgono anche lì;
Dettaglio sparisce; il pulsante «Aggiorna valore» nel tile resta.

## 3. Casi d'uso

1. Apro la pagina e vedo se in un mese manca il TFR o la quota del datore.
2. Ho registrato un importo sbagliato: apro il mese ed elimino quel versamento.
3. A gennaio c'è un mese solo, a dicembre dodici: nessun tile cambia posto e non ci sono buchi.
4. Voglio sapere da dove viene la crescita: apro «Come si calcola» in Rendimento.
5. Guardo il grafico e distinguo quello che ho versato da quello che ha fatto il mercato.
6. Due persone confrontano i loro fondi riga per riga.

## 4. Composizione

Il fondo oggi 5 (due righe) | Rendimento 3 · Anno fiscale 4, sotto Versamenti 7. Il grafico assorbe la differenza, da 180 a
560 px. Versamenti mostra i mesi che ci stanno, i più recenti, poi «Mostra tutti gli N mesi»: 7 con un fondo e 11 mesi, 5
con due fondi. Quando si apre un mese o l'elenco intero la pagina si allunga e il grafico può superare il massimo.

## 5. Regole

- **Riga del mese**: raggruppa per mese della `date`, dentro l'anno d'imposta scelto. Una colonna per ogni natura presente
  nell'anno, più il totale. Due versamenti della stessa natura si sommano. Una natura assente nel mese stampa «–».
- **Mese aperto**: una riga per versamento con natura, data, data di registrazione se di un mese successivo, note, conto,
  fondo (se più di uno), importo ed eliminazione in due clic, come oggi.
- **Riga dei totali**: importo, quota e deducibilità per natura. Sempre visibile, anche con l'elenco ridotto, e calcolata
  su tutto l'anno.
- **Centesimi**: euro interi nelle cifre di sintesi; centesimi nel valore del fondo, nella tabella e nel conto della crescita.
- **Capitale entrato** (D-PD5): valore al primo mese della finestra misurata più i versamenti di ogni natura, nel mese in cui
  muovono il valore (`valueEffectMonth`). All'ultimo punto, valore meno capitale entrato è il «Guadagno di mercato».
  Se il rendimento non è misurabile la linea non si disegna.

## 6. Decisioni

| ID | Stato | Decisione | Alternative scartate e motivo |
| --- | --- | --- | --- |
| D-PD1 | **Presa** (23/12) | Versamenti diventa una tabella con una riga per mese e una colonna per natura, accanto al grafico. Supera D-UM13 (N6) per Versamenti. | La lista di oggi larga e più bassa (656 px): resta in fondo, con data e importo lontani, e in un anno pieno ha 24 righe. |
| D-PD2 | **Presa** (23/12) | Il tile Versato sparisce: i totali per natura sono l'ultima riga della tabella. | Tenerlo: stesse cifre due volte, e manca il posto accanto al grafico. |
| D-PD3 | **Presa** (23/12) | Letture brevi che non ripetono le cifre del tile; note di una riga con il metodo dietro «Come si calcola». Resta visibile «Stima, non consulenza fiscale». Le spiegazioni degli stati non misurabili restano intere. | Testi di oggi: ripetono e allungano i tile. |
| D-PD4 | **Presa** (23/12) | Dettaglio sparisce: il conto della crescita si apre da «Come si calcola» in Rendimento, le istruzioni stanno in «Aggiorna valore». Al primo uso, senza niente di misurato, le istruzioni restano in pagina. | Sezione in fondo, come oggi: in parte ripete Rendimento e lascia circa 100 px vuoti. |
| D-PD5 | **Presa** (23/12) | Il grafico mostra anche il capitale entrato; lo spazio fra le linee è il mercato. In una PR a parte. | Una curva sola: i versamenti sembrano rendimento. |
| D-PD6 | **Presa** (23/12) | Con due contribuenti, Rendimento e Anno fiscale hanno una colonna per persona, senza la barra del tetto. Da tre in su, blocchi. | Blocchi impilati: 164 px vuoti in Anno fiscale. |
| D-PD7 | **Presa** (23/12) | Su desktop «Aggiorna valore» sta solo nella fascia in alto, che non scorre. | Anche nel tile: doppione sempre visibile, che a 1440 va a capo. |

## 7. Criteri di accettazione

1. Sonda «niente buchi» (`e2e/noHoles.ts`) verde a 1440 e 1920 con 1, 2, 7 e 11 mesi e, dopo PD3, con due fondi. Negli
   schizzi il bianco in più è al massimo 17 px per tile.
2. La somma dei mesi è uguale alla riga dei totali, anche con l'elenco ridotto.
3. Ogni versamento si raggiunge e si elimina da tastiera; la conferma dice la conseguenza come oggi.
4. A 390 e 768 cambia solo ciò che elenca il § 2.
5. **Caso di riferimento di D-PD5** (inventato): valore iniziale 3.018 €, sette mesi da 200 € di TFR e 150 € del datore,
   valore finale 5.575 €. Capitale entrato 3.018 + 7 × 350 = 5.468 €; mercato 5.575 − 5.468 = 107 €. Gli altri casi si
   preparano prima del codice (D-WF-21).
6. `perf:budget` e `mobile:budget` entro i tetti, sul Mac.

## 8. Specifica tecnica (ATE)

Da scrivere dopo l'unione della PR #355, che cambia `useFillRows`, `tileFill` e `noHoles`. Ordine dei lavori:

| Task | Cosa | Decisioni | Categoria proposta |
| --- | --- | --- | --- |
| PD1 | La pagina: tabella per mese, disposizione, testi, Dettaglio, pulsante, centesimi | D-PD1–4, D-PD7 | diffuso |
| PD2 | Il grafico con il capitale entrato | D-PD5 | critico |
| PD3 | Due contribuenti in colonne | D-PD6 | diffuso |

Previdenza esce da TB6 ([tile-senza-buchi](../tile-senza-buchi/README.md) § 7.4): la regola la applica PD1, con due fondi PD3.
La tabella di TB6 si aggiorna con la specifica tecnica, perché la PR #355 sta modificando lo stesso file.

## 9. Punti aperti

- Riga di un versamento pagato a gennaio con competenza dell'anno prima: l'etichetta del mese deve dire l'anno.
- I testi definitivi delle letture, stato per stato.
- Dove va, sotto `desktop:`, il conto della crescita: anche lì «Come si calcola» in Rendimento.
