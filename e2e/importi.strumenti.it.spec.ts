/** The figures of Patrimonio in an Italian browser: the cases are in `importiStrumentiCases.ts`. `--lang` is what a number field reads. */
import { test } from '@playwright/test';
import { defineImportiStrumentiCases } from './importiStrumentiCases';

test.use({ locale: 'it-IT', launchOptions: { args: ['--lang=it-IT'] } });

defineImportiStrumentiCases('it-IT');
