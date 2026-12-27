/** VI3a in an Italian browser: the cases are in `importiAllocazioneCases.ts`. */
import { test } from '@playwright/test';
import { defineImportiAllocazioneCases } from './importiAllocazioneCases';

test.use({ locale: 'it-IT', launchOptions: { args: ['--lang=it-IT'] } });

defineImportiAllocazioneCases('it-IT');
