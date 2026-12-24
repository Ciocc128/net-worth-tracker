/** The typed figures in an English browser: the cases are in `importiCases.ts`. `--lang` is what a number field reads. */
import { test } from '@playwright/test';
import { defineImportiCases } from './importiCases';

test.use({ locale: 'en-US', launchOptions: { args: ['--lang=en-US'] } });

defineImportiCases('en-US');
