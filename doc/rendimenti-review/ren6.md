# REN6 — Remove the total return tile from Dividendi

```
Categoria: Critico (D-REN32), without Codex by the owner's waiver
Motivo: the tile shows a wrong total (audit R08, M03, T06). It is removed instead of corrected. No calculation is added.
Specifica: Claude | Critica: none (waiver) | Codice: Claude | Review: Claude (new session)
Verifica: route fixture compared key by key, Vitest, the existing Dividendi e2e, a look at 1440 and 390.
```

2026-12-26 · [Phase 1](tasks.md#ren6--remove-the-total-return-tile-from-dividendi) · After [REN5](ren5.md), which edits some of the same files.
**D-REN73 is taken**: Giorgio does not use this tile and chose the removal on 2026-12-26. The code starts on his go.
An aligned version of the tile, with its cases, was specified first and set aside: it is in the history of this file, commit `47c673ff`.

## 1. Outcome and scope (AFU)

«Rendimento totale per strumento» leaves Cashflow › Dividendi › Dettaglio. The total of an instrument is read in one place, Patrimonio › Movimenti, where REN5 computes it.

**What is lost**: the list that ranked all instruments by total, with the best and the worst. Movimenti shows one instrument at a time.
**Unchanged**: YOC, current yield, dividend growth, payments, calendar, every net tally, Movimenti.

## 2. What changes on screen

«Oggi / proposta» sketch: [page](https://claude.ai/artifact/FCSV4Yd58HBTHjAzetkuNb), invented figures.

| Element | Oggi | Proposta |
| --- | --- | --- |
| Dettaglio, closed | crescita del dividendo e rendimento totale | crescita del dividendo per azione |
| Dettaglio, open | Growth on 7 columns, total on 5 | Growth on the whole row |
| Dettaglio without growth data | Total alone | No Dettaglio |

## 3. Code (ATE)

- **Route** `app/api/dividends/stats/route.ts`: delete the `totalReturnAssets` block, `computeDividendReturnPercentage` and `resolveLedgerAssetValueEur`. Nothing else there uses the operations, so the
  read of `assetTransactions` goes too: one collection fewer at every opening of the tab. The snapshots stay, for the start of the current holding (YOC).
- **Types and texts**: delete `TotalReturnAsset` and both `totalReturnAssets` fields in `types/dividend.ts`, `summarizeTotalReturn` and `TotalReturnSummary` in `dividendAnalytics.ts`,
  `describeTotalReturn` in `dividendiNarrative.ts`.
- **Tile** `components/dividends/DividendiDettaglio.tsx`: delete the second cell and the `Badge` import. The growth cell becomes `desktop:col-span-12`. The guard is `if (!growth) return null`.
- **Shared**: delete `computeAssetTotalReturn`, `AssetTotalReturn` and their tests in `assetTransactionUtils`. On main Movimenti still calls them: REN5 removes that call, hence the order.
- `Dividend.costPerShare` stays. The payment's detail window reads it and the writers do not change.
- A page opened before the deploy finds no `totalReturnAssets` and hides the tile: the field was already optional.
- **Docs**: `README.md` (Total Return per Asset), `doc/guide/cashflow-dividendi.md`, `doc/guide/registro-operazioni.md` (the two paths), `doc/guide/convenzioni.md` (its pointer to them), `doc/cronologia.md`.

## 4. Acceptance

| Case | Expected |
| --- | --- |
| Route fixture, four queries | The captured answer without `totalReturnAssets`, every other key identical |
| Reads per request | `dividends`, `assets`, `monthly-snapshots`, once each. No `assetTransactions` |
| `assetTransactions` unreadable | The measures are still answered. The case «`stats: null` with the registry» moves to a failed read of `assets` |
| Growth present | One tile on the whole row at 1440, no empty space beside it |
| Growth absent | No Dettaglio |
| Search in the repo | No reader of the deleted names |

## 5. Gates

`tsc`, ESLint, Vitest in both timezones, `e2e/cashflow.dividendi*.spec.ts`, `perf:build` and `perf:budget`. A new Claude session reviews the diff. Look at the open Dettaglio at 1440 and 390.
