/** VI3a in an English browser: the cases are in `importiAllocazioneCases.ts`. */
import { test } from '@playwright/test';
import { defineImportiAllocazioneCases } from './importiAllocazioneCases';

test.use({ locale: 'en-US', launchOptions: { args: ['--lang=en-US'] } });

defineImportiAllocazioneCases('en-US');
