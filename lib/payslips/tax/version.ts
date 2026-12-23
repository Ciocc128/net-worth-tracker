/**
 * The version of the app's payslip calculations (doc/buste-paga/README.md § 20.4 R5, D-BP53). A closed year keeps the value it
 * was closed with and shows it in its «Fonti e calcolo», so the person can tell why today's engine would give another figure.
 *
 * Change it BY HAND, in the same PR, whenever a change moves a figure of the Anno fiscale (the engine in `lib/payslips/tax/`,
 * the builders in `lib/payslips/summary/fiscalYear.ts`, the parameter files, the surtax datasets' formulas). A change that moves
 * no figure (words, layout) leaves it as it is. Shape: `'YYYY.MM-n'`.
 */
export const PAYSLIP_ENGINE_VERSION = '2026.12-3';
