/** The typed figures of FIRE and Impostazioni in an English browser: the cases are in `importiFireCases.ts`. */
import { test } from '@playwright/test';
import { defineImportiFireCases } from './importiFireCases';

test.use({ locale: 'en-US', launchOptions: { args: ['--lang=en-US'] } });

defineImportiFireCases('en-US');
