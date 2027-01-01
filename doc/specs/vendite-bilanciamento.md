# Avvisi di vendita in Bilanciamento senza un piano attivo

```
Categoria: critico — approvata dal proprietario il 01/01/2027
Motivo: la pagina e le email annunciano vendite, e il loro importo, che la revisione non propone: su quelle parole si
        decide. `buildPageBandRows` e `selectCountedGaps` (`lib/utils/allocazioneSummary.ts`) tornano al calcolo teorico
        di `buildClassBandRows` quando manca il piano; `summarizeEmailAllocation` (`lib/utils/emailPortfolio.ts`) lo usa sempre.
Specifica: Claude | Critica: nessuna, scelta del proprietario (nessun calcolo nuovo, si legge il motore esistente) | Codice: Claude | Review: Codex sul diff
Verifica: i casi di § 4, calcolati a mano e approvati dal proprietario prima del codice; e2e di Allocazione; giro sul Mac
```

> Card Todoist `6jH9HQWG9mh6Hj6J`. Nasce dai rilievi D2 e B1 di [accumulo-semplice](../accumulo-semplice/README.md) § 18,
> lasciati fuori da SP4. Schizzo oggi / proposta: https://claude.ai/artifact/CyiEPkDKCNr2NGqVMhzrE2 (privato, cifre inventate).

## 1. Obiettivo

Bilanciamento e le email annunciano una vendita solo se la propone la revisione (Ordini), con lo stesso importo.

## 2. Perimetro

**Incluso**: titolo, frase, «Per classe», anello e conteggi di Bilanciamento senza un piano attivo; il riquadro Allocazione delle
email e il testo passato al loro commento.

**Escluso**: il motore della revisione; la pagina con un piano attivo (chiusa da SP4); i consigli di acquisto; «Fuori posizione»; le
email di chi ha un piano attivo, che oggi non lo leggono.

## 3. Regole

1. Senza un piano, le classi che contano sono quelle con un target oggi. Una classe posseduta con target 0 è nominata a parte
   («Liquidità non ha un target»), senza stato né vendita: la regola di D-SP37, estesa.
2. Le righe leggono gli ordini di `buildRebalanceReview` anche senza un piano. Se non c'è vendita, dicono perché (`noSaleWhy`).
3. La banda di prova decide stati e conteggi; la banda salvata decide che cosa si dice della vendita (D-SP15).
4. Con una revisione confermata e aperta valgono i suoi ordini: titolo e frase non citano una proposta nuova.
5. Titoli nuovi, perché senza un piano il titolo nasce dalla classe:
   - nessuna vendita: «Liquidità sopra la banda: nessuna vendita alla revisione.»;
   - ordine sotto il minimo: «Azioni sopra la banda, sotto l'ordine minimo: nessuna vendita.»;
   - solo la prova è superata: «Azioni sopra la banda di prova: con la tua regola nessuna vendita.»;
   - vendita già confermata: «Azioni sopra la banda: vendita confermata, da registrare.».
6. Nessuna classe con un target: il titolo non dice «Tutte le classi sono in banda», ma «Nessuna classe ha un target.».
7. Le email usano lo stesso motore sui valori di fine periodo, con il modello e lo zainetto salvati. Una classe senza target ha
   la didascalia «senza target»; con una revisione confermata e aperta valgono i suoi ordini.

8. Nelle email una lettura fallita non vale «niente di salvato». Modello o revisioni illeggibili: lo stato della classe resta, la
   vendita no («se c'è da vendere lo dice Ordini»). Impostazioni illeggibili, o traguardi illeggibili quando decidono i target: il
   riquadro Allocazione non c'è.
9. L'importo in Bilanciamento è l'**esposizione** che l'ordine toglie (D-RB9); Ordini mostra gli euro da vendere. Coincidono senza leva:
   con uno strumento a leva 2× un ordine di 1.200 € toglie 2.400 € di esposizione.

## 4. Casi di riferimento (a mano)

Portafogli da 20.000 €, quote da 100 € salvo E, «Taglia il sovrappeso», ordine minimo predefinito.

| Caso | Dati | Conto | Oggi | Atteso |
| --- | --- | --- | --- | --- |
| A | Azioni 9.000, Obbligazioni 9.000, Liquidità 2.000; target 50/50/0; banda 5 | Liquidità 10% con target 0: il motore non la vende | vendita di 1.500 €, 2 su 3 | nessuna vendita, 2 su 2, Liquidità senza target |
| B | 11.600 / 8.400; target 50/50; regola 10, prova 5 | scarto 58 − 50 = 8, sotto 10 | vendita di 1.100 € | fuori dalla banda di prova, nessuna vendita |
| C | 13.000 / 7.000; target 50/50; regola 5, prova 20 | (15 − 2,5)% × 20.000 = 2.500 = 25 quote | vendita taciuta | vendita di 2.500 € «con la tua regola» |
| D | 8.000 / 8.000 / 4.000; target 45/45/10; banda 5 | Liquidità 20%, ma un conto non è uno strumento da vendere | vendita di 1.500 € | nessuna vendita, 2 su 3 |
| E | come C con regola 5 e quota da 1.625 € | 2.500 / 1.625 = 1,53 → 1 quota | 2.500 € | 1.625 € |

Nelle email A e D oggi annunciano la vendita; attesi gli stessi esiti della pagina.

## 5. Decisioni

| ID | Decisione | Alternativa scartata | Stato |
| --- | --- | --- | --- |
| D-BV1 | Senza un piano, una classe con target 0 esce dai conteggi ed è nominata a parte, come con un piano | Contarla senza annunciare la vendita: resterebbe quasi sempre fuori banda | presa 01/01/2027 |
| D-BV2 | La vendita e l'importo sono quelli del motore della revisione, in pagina e nelle email | Togliere l'importo: si perde l'informazione e D resta sbagliato | presa 01/01/2027 |
| D-BV3 | Il caso D (liquidità con un target) entra in questa correzione | Una card a parte: la stessa riga di codice lo chiude | presa 01/01/2027 |

## 6. Criteri di accettazione

- I casi A–E sono test che falliscono senza la correzione, in pagina; A e D anche nelle email.
- Per ogni caso le classi vendute dal titolo, da «Per classe» e da Ordini coincidono.
- Le suite esistenti di Allocazione e delle email restano verdi.

## 7. Review del diff (Codex, 01/01/2027)

Su `99bddd5d`: «approvabile con correzioni», 4 bloccanti, tutti nelle email, riprodotti e accolti. I casi sono in
`__tests__/emailAllocationReads.test.ts`, che passa dalle letture vere di `buildPeriodEmailData`.

| Rilievo | Correzione |
| --- | --- |
| B1 un PMC in dollari letto come euro: lo strumento sembra in perdita e la vendita di 2.500 € sparisce | il costo è quello dello strumento vero (`costOf`), non della copia a fine periodo; senza un costo in euro è sconosciuto |
| B2 modello illeggibile: si annuncia una vendita che non c'è | `unverified`: nessuna vendita detta né negata; un ordine già confermato resta |
| B3 revisioni illeggibili: torna una proposta nuova al posto dell'ordine confermato | come B2 |
| B4 impostazioni illeggibili: target e regola predefiniti fanno vendere chi usa «Solo versamenti» | niente riquadro Allocazione né «revisione da fare»; lo stesso se i target vengono dai traguardi e questi non si leggono |
| N3 importo di Ordini ed esposizione diversi con la leva | § 3.9 |
| N4 i test non passavano dalle letture | il file qui sopra |

**Ricontrollo** (01/01, su `83cf7cdd`): «approvabile», B1–B4 chiusi, nessun bloccante nuovo.

**In Backlog** (card `6jHhPJxrGjQ8HrXr`, scelta del proprietario): N1, azzerando il target dopo la conferma una vendita aperta sparisce dagli avvisi (§ 3.1 contro
§ 3.4); N2, nelle email una classe tornata in banda non nomina la vendita confermata ancora da registrare.
