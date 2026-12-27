/** The typed amounts of Buste paga in an English browser: the cases are in `importiBusteCases.ts`. */
import { test } from '@playwright/test';
import { defineImportiBusteCases } from './importiBusteCases';

test.use({ locale: 'en-US', launchOptions: { args: ['--lang=en-US'] } });

defineImportiBusteCases('en-US');
