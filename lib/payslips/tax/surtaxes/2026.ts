/**
 * Default surtax rates, tax year 2026 (D-BP36; doc/buste-paga/README.md § 16.5). Rates in %. Every row was read on its
 * source on the date it carries; `presumed` = the municipality has no 2026 act on the MEF site, so the last act's rates are
 * assumed (the MEF reports them «d'ufficio» after 20 December). An update of this file is a pull request (D-BP39 C1 + K1).
 */
import type { SurtaxDataset } from './dataset';

const MEF = (pr: string, cc: string) =>
  `https://www1.finanze.gov.it/finanze2/dipartimentopolitichefiscali/fiscalitalocale/nuova_addcomirpef/risultato.htm?anno=9999&pr=${pr}&cc=${cc}&r=1`;

const IRPEF_BANDS = [15000, 28000, 50000] as const;
const bands = (r1: number, r2: number, r3: number, r4: number) => [
  { upTo: IRPEF_BANDS[0], rate: r1 },
  { upTo: IRPEF_BANDS[1], rate: r2 },
  { upTo: IRPEF_BANDS[2], rate: r3 },
  { upTo: null, rate: r4 },
];

export const SURTAXES_2026: SurtaxDataset = {
  year: 2026,
  updatedOn: '2026-12-09',
  regions: {
    puglia: {
      name: 'Puglia',
      brackets: bands(1.33, 2.13, 3.23, 3.33),
      act: 'Decreto del Presidente della Regione n. 3 del 28/05/2026 (commissario ad acta), per il periodo d’imposta 2026',
      sources: ['https://www.regione.puglia.it/web/tributi/addizionale-regionale-irpef/aliquote'],
      collectedOn: '2026-12-09',
      status: 'verified',
      note: 'Aliquote 2025: 1,33 / 1,43 / 1,63 / 1,85%.',
    },
    lombardia: {
      name: 'Lombardia',
      brackets: bands(1.23, 1.58, 1.72, 1.73),
      act: 'L.R. 10/2003 art. 72, scaglioni adeguati dalla L.R. 5/2022 (dal 2022)',
      sources: ['https://www.regione.lombardia.it/bollo-auto-e-tributi-regionali/red-addizionale-regionale-irpef'],
      collectedOn: '2026-12-09',
      status: 'verified',
    },
    veneto: {
      name: 'Veneto',
      brackets: [{ upTo: null, rate: 1.23 }],
      act: 'Aliquota unica regionale (pagina aggiornata il 12/08/2026)',
      sources: ['https://www.regione.veneto.it/web/tributi-regionali/addirpef-determinazione-dellimposta'],
      collectedOn: '2026-12-09',
      status: 'verified',
      note: 'L’aliquota dello 0,90% per contribuenti con disabilità non è calcolata.',
    },
    piemonte: {
      name: 'Piemonte',
      brackets: bands(1.62, 2.68, 3.31, 3.33),
      act: 'L.R. 6 agosto 2025 n. 16 (anni d’imposta 2026 e 2027)',
      sources: ['https://www.regione.piemonte.it/web/temi/tributi/addizionali-regionali/addizionale-regionale-allirpef'],
      collectedOn: '2026-12-09',
      status: 'verified',
      note: 'Le detrazioni regionali per carichi di famiglia non sono calcolate.',
    },
    lazio: {
      name: 'Lazio',
      brackets: bands(1.73, 3.33, 3.33, 3.33),
      rules: [
        { kind: 'flatBelow', upTo: 28000, rate: 1.73 },
        { kind: 'deduction', from: 28000, to: 30000, amount: 60 },
      ],
      act: 'L.R. 20/2025 art. 2 c. 2–3',
      sources: ['https://www.regione.lazio.it/sites/default/files/2026-01/Addizionale-regionale-2026.pdf'],
      collectedOn: '2026-12-09',
      status: 'verified',
      note: 'Fino a 28.000 € l’1,73% su tutto il reddito; fra 28.001 e 30.000 € una detrazione di 60 € l’anno.',
    },
  },
  municipalities: {
    A662: {
      code: 'A662',
      name: 'Bari',
      province: 'BA',
      regionId: 'puglia',
      dataYear: 2025,
      rate: 0.8,
      exemptionThreshold: 15000,
      act: 'Delibera n. 42 del 31/07/2012, confermata',
      sources: [MEF('BA', 'A662')],
      collectedOn: '2026-12-09',
      status: 'presumed',
    },
    F205: {
      code: 'F205',
      name: 'Milano',
      province: 'MI',
      regionId: 'lombardia',
      dataYear: 2025,
      rate: 0.8,
      exemptionThreshold: 23000,
      act: 'Delibera n. 46 del 28/09/2020, confermata',
      sources: [MEF('MI', 'F205')],
      collectedOn: '2026-12-09',
      status: 'presumed',
    },
    G224: {
      code: 'G224',
      name: 'Padova',
      province: 'PD',
      regionId: 'veneto',
      dataYear: 2026,
      brackets: [
        { upTo: 28000, rate: 0.78 },
        { upTo: 50000, rate: 0.79 },
        { upTo: null, rate: 0.8 },
      ],
      exemptionThreshold: 15000,
      act: 'Delibera n. 91 del 20/10/2025',
      sources: [MEF('PD', 'G224')],
      collectedOn: '2026-12-09',
      status: 'verified',
    },
    L219: {
      code: 'L219',
      name: 'Torino',
      province: 'TO',
      regionId: 'piemonte',
      dataYear: 2025,
      brackets: [
        { upTo: 28000, rate: 0.8 },
        { upTo: 50000, rate: 1.1 },
        { upTo: null, rate: 1.2 },
      ],
      exemptionThreshold: 11790,
      act: 'Delibera n. 195 del 29/03/2022, confermata',
      sources: [MEF('TO', 'L219')],
      collectedOn: '2026-12-09',
      status: 'presumed',
    },
    H501: {
      code: 'H501',
      name: 'Roma',
      province: 'RM',
      regionId: 'lazio',
      dataYear: 2025,
      rate: 0.9,
      exemptionThreshold: 14000,
      act: 'Delibera dell’Assemblea capitolina n. 186 del 19/12/2024',
      sources: [MEF('RM', 'H501')],
      collectedOn: '2026-12-09',
      status: 'presumed',
      note: 'Il taglio annunciato a novembre 2026 non è deliberato.',
    },
  },
};
