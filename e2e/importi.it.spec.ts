/** The typed figures in an Italian browser: the cases are in `importiCases.ts`. `--lang` is what a number field reads. */
import { test } from '@playwright/test';
import { defineImportiCases } from './importiCases';

test.use({ locale: 'it-IT', launchOptions: { args: ['--lang=it-IT'] } });

defineImportiCases('it-IT');
