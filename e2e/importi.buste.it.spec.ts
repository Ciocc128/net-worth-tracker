/** The typed amounts of Buste paga in an Italian browser: the cases are in `importiBusteCases.ts`. */
import { test } from '@playwright/test';
import { defineImportiBusteCases } from './importiBusteCases';

test.use({ locale: 'it-IT', launchOptions: { args: ['--lang=it-IT'] } });

defineImportiBusteCases('it-IT');
