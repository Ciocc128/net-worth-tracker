/** The figures of Patrimonio in an English browser: the cases are in `importiStrumentiCases.ts`. `--lang` is what a number field reads. */
import { test } from '@playwright/test';
import { defineImportiStrumentiCases } from './importiStrumentiCases';

test.use({ locale: 'en-US', launchOptions: { args: ['--lang=en-US'] } });

defineImportiStrumentiCases('en-US');
