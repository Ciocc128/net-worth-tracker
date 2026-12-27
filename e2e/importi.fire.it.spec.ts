/** The typed figures of FIRE and Impostazioni in an Italian browser: the cases are in `importiFireCases.ts`. */
import { test } from '@playwright/test';
import { defineImportiFireCases } from './importiFireCases';

test.use({ locale: 'it-IT', launchOptions: { args: ['--lang=it-IT'] } });

defineImportiFireCases('it-IT');
