/**
 * Tax parameters of 2026 (doc/buste-paga/README.md § 4, § 9.1). Every number has its source in `sources`, read on
 * Normattiva on `verifiedOn` in the text in force in 2026 (`!vig=2026-06-30`). A test fails when a numeric field has no
 * source. Do not edit from memory: a new year is a new file, written by the January research thread.
 */
import type { TaxSource, TaxYearParams } from '@/types/payslip';

const NORMATTIVA = 'https://www.normattiva.it/uri-res/N2Ls?';
const VIG = '!vig=2026-06-30';
const TUIR = 'urn:nir:presidente.repubblica:decreto:1986-12-22;917';
const L207 = 'urn:nir:stato:legge:2024-12-30;207';
const DLGS360 = 'urn:nir:stato:decreto.legislativo:1998-09-28;360';

/** `'c. 1 lett. a): 1.955 € …'` → the clause `c. 1 lett. a)` and what it says; the law's name carries the article (D-BU14). */
const source = (url: string, law: string, note: string): TaxSource => {
  const cut = note.indexOf(': ');
  const clause = cut === -1 ? '' : `, ${note.slice(0, cut)}`;
  return { law: `${law}${clause}`, url, note: cut === -1 ? note : note.slice(cut + 2) };
};
const tuir = (art: string, note: string) => source(`${NORMATTIVA}${TUIR}~${art}${VIG}`, `TUIR art. ${art.replace('art', '')}`, note);
const l207 = (note: string) => source(`${NORMATTIVA}${L207}~art1${VIG}`, 'L. 207/2024, art. 1', note);
const dlgs360 = (note: string) => source(`${NORMATTIVA}${DLGS360}~art1${VIG}`, 'D.Lgs. 360/1998, art. 1', note);

export const TAX_YEAR_2026: TaxYearParams = {
  year: 2026,
  formulaSet: 'tuir-2025',
  verifiedOn: '2026-12-08',
  irpefBrackets: [
    { upTo: 28000, rate: 23 },
    { upTo: 50000, rate: 33 },
    { upTo: null, rate: 43 },
  ],
  employment: {
    base15k: 1955,
    floor: 690,
    floorFixedTerm: 1380,
    mid: { base: 1910, extra: 1190, top: 28000, span: 13000 },
    high: { base: 1910, top: 50000, span: 22000 },
    bonus: { amount: 65, from: 25000, to: 35000 },
  },
  further: { full: 1000, from: 20000, fullUpTo: 32000, zeroAt: 40000, prorated: true },
  mealVoucherExempt: { electronic: 10, paper: 4 },
  municipalAdvanceRate: 0.3,
  installments: { balanceMax: 11, advanceMax: 9, advanceFromMonth: 3 },
  checks: { inpsRateRange: [0.09, 0.095] },
  sources: {
    irpefBrackets: tuir('art11', 'c. 1: 23% fino a 28.000, 33% fino a 50.000, 43% oltre (testo dall’1/1/2026)'),
    'employment.base15k': tuir('art13', 'c. 1 lett. a): 1.955 € fino a 15.000 €'),
    'employment.floor': tuir('art13', 'c. 1 lett. a): minimo 690 €'),
    'employment.floorFixedTerm': tuir('art13', 'c. 1 lett. a): minimo 1.380 € a tempo determinato'),
    'employment.mid.base': tuir('art13', 'c. 1 lett. b): 1.910 €'),
    'employment.mid.extra': tuir('art13', 'c. 1 lett. b): + 1.190 × (28.000 − R) / 13.000'),
    'employment.mid.top': tuir('art13', 'c. 1 lett. b): 28.000 €'),
    'employment.mid.span': tuir('art13', 'c. 1 lett. b): 13.000 €'),
    'employment.high.base': tuir('art13', 'c. 1 lett. c): 1.910 € × (50.000 − R) / 22.000'),
    'employment.high.top': tuir('art13', 'c. 1 lett. c): 50.000 €'),
    'employment.high.span': tuir('art13', 'c. 1 lett. c): 22.000 €'),
    'employment.bonus.amount': tuir('art13', 'c. 1.1: +65 €'),
    'employment.bonus.from': tuir('art13', 'c. 1.1: reddito oltre 25.000 €'),
    'employment.bonus.to': tuir('art13', 'c. 1.1: fino a 35.000 €'),
    'further.full': l207('c. 6: 1.000 €'),
    'further.from': l207('c. 6: reddito oltre 20.000 €'),
    'further.fullUpTo': l207('c. 6: 1.000 € fino a 32.000 €'),
    'further.zeroAt': l207('c. 6: 1.000 × (40.000 − R) / 8.000 fino a 40.000 €'),
    'further.prorated': l207('c. 6: «rapportata al periodo di lavoro» (D-BP5)'),
    'mealVoucherExempt.electronic': tuir('art51', 'c. 2 lett. c): 10 € al giorno elettronici'),
    'mealVoucherExempt.paper': tuir('art51', 'c. 2 lett. c): 4 € al giorno cartacei'),
    municipalAdvanceRate: dlgs360('c. 4: acconto 30% dell’addizionale comunale'),
    'installments.balanceMax': dlgs360('c. 5: saldo in massimo 11 rate (regionale: ipotesi dell’AFU, PA1)'),
    'installments.advanceMax': dlgs360('c. 4: acconto in massimo 9 rate'),
    'installments.advanceFromMonth': dlgs360('c. 4: acconto trattenuto a partire da marzo'),
    'checks.inpsRateRange': { convention: 'Convenzione dell’app, non una norma: quadratura Q7 (doc/buste-paga/README.md § 7)' },
  },
};
