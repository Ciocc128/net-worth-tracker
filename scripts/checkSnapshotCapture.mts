/**
 * What the copy of the running month weighs and costs (doc/rendimenti-review/ren15b.md § 7, the writer's gates).
 *
 *   npm run snapshot-capture:check -- --email <email>   # reads one account, writes nothing
 *   npm run snapshot-capture:check -- --prova           # an invented account, written and then deleted
 *   npm run snapshot-capture:check:emulator -- …        # the same against the emulators
 *
 * Against PRODUCTION by default (the service account of `.env.local`). `--prova` asks for the project id typed: it shows
 * what the emulator cannot, how long a trade recorded DURING a snapshot waits. Its account is a random id outside
 * `allowed-users`, so no cron and no page ever sees it. No real figure is printed: rows, bytes and times only.
 */
import { randomUUID } from 'node:crypto';
import { backupAdminApp } from './lib/backup/adminApp';
import { confirmProductionWrite } from './lib/confirmProduction';
import { waitForAll } from './lib/waitForAll';

const USAGE = 'usage: npm run snapshot-capture:check -- (--email <email> | --prova)';
const CAPTURES = 5;
const EXPENSES = 300;
const TRADES_ALONE = 10;
/** Accents and an emoji, so that the stored string is also read back byte by byte. */
const LONG_NAME = 'Perché no 🦩'.repeat(50);

const ms = (value: number) => `${Math.round(value)} ms`;
const summary = (times: number[]) => {
  const sorted = [...times].sort((a, b) => a - b);
  return `mediana ${ms(sorted[Math.floor(sorted.length / 2)] ?? 0)}, massimo ${ms(sorted.at(-1) ?? 0)} (${times.length})`;
};

async function dryRun(uid: string) {
  const { readMonthAtOneInstant } = await import('../lib/server/snapshotCapture');
  const { buildSnapshotCapture, CAPTURE_MAX_BYTES } = await import('../lib/utils/runningMonthCapture');
  const { getItalyDateIso, getItalyMonthYear } = await import('../lib/utils/dateHelpers');
  const now = new Date();
  const started = performance.now();
  const reading = await readMonthAtOneInstant(uid, getItalyDateIso(now), getItalyMonthYear(now));
  const elapsed = performance.now() - started;
  if ('dayChanged' in reading) throw new Error('È appena passata la mezzanotte: riprova.');
  if ('error' in reading.sources) throw reading.sources.error;
  const { sources } = reading;
  const { bytes, capture } = buildSnapshotCapture({ userId: uid, captureId: randomUUID(), ...reading.month, capturedAt: reading.readAt, captureDay: reading.day, sources });
  console.info(`lettura unica: ${ms(elapsed)} · ${reading.assets.length} strumenti`);
  console.info(`movimenti del mese: ${sources.expenses.length} spese ed entrate · ${sources.trades.length} operazioni · ${sources.dividends.length} dividendi · ${sources.contributions.length} contributi`);
  console.info(`copia: ${bytes} byte, ${((bytes / CAPTURE_MAX_BYTES) * 100).toFixed(1)}% del limite${capture.oversize ? ' — TROPPO GRANDE' : ''}`);
  console.info('(niente è stato scritto)');
}

async function trial(db: FirebaseFirestore.Firestore) {
  const { Timestamp } = await import('firebase-admin/firestore');
  const { createPortfolioSnapshot } = await import('../lib/server/portfolioSnapshot');
  const { SNAPSHOT_CAPTURES_COLLECTION } = await import('../lib/utils/runningMonthCapture');
  const uid = `prova-cattura-${randomUUID()}`;
  const etf = db.collection('assets').doc(`${uid}-etf`);
  const cash = db.collection('assets').doc(`${uid}-conto`);
  let units = 0;
  console.info(`conto di prova: ${uid}`);

  /** One unit at 1 € paid from the account: the total never moves, and the holding counts the trades. */
  const trade = async () => {
    const started = performance.now();
    await db.runTransaction(async (tx) => {
      const [holding, account] = [await tx.get(etf), await tx.get(cash)];
      tx.set(db.collection('assetTransactions').doc(), { userId: uid, assetId: etf.id, type: 'buy', date: Timestamp.now(), quantity: 1, pricePerUnit: 1 });
      tx.update(etf, { quantity: holding.data()!.quantity + 1 });
      tx.update(cash, { quantity: account.data()!.quantity - 1 });
    });
    units++;
    return performance.now() - started;
  };

  try {
    const batch = db.batch();
    batch.set(etf, { userId: uid, type: 'etf', assetClass: 'equity', ticker: 'PROVA', name: 'Fenicottero', quantity: 0, currentPrice: 1, currency: 'EUR', autoUpdatePrice: false });
    batch.set(cash, { userId: uid, type: 'cash', assetClass: 'cash', ticker: 'CONTO', name: 'Conto di prova', quantity: 1000, currentPrice: 1, currency: 'EUR', autoUpdatePrice: false });
    for (let i = 0; i < EXPENSES; i++) batch.set(db.collection('expenses').doc(), { userId: uid, date: Timestamp.now(), amount: -50, type: 'variable', currency: 'EUR', categoryId: 'prova', categoryName: LONG_NAME });
    await batch.commit();

    const alone: number[] = [];
    for (let i = 0; i < TRADES_ALONE; i++) alone.push(await trade());

    const captures: number[] = [];
    const during: number[] = [];
    const problems: string[] = [];
    for (let i = 0; i < CAPTURES; i++) {
      let running = true;
      const started = performance.now();
      const photo = createPortfolioSnapshot(uid, { writtenBy: 'cron' }).finally(() => {
        running = false;
        captures.push(performance.now() - started);
      });
      const writer = (async () => {
        while (running) during.push(await trade());
      })();
      const [result] = await waitForAll([photo, writer]);
      if (result.status === 'no-assets') throw new Error('conto di prova senza strumenti');

      if (result.capture !== 'saved') {
        problems.push(`copia ${result.capture}`);
        continue;
      }
      const snapshot = (await db.collection('monthly-snapshots').doc(result.snapshotId).get()).data()!;
      const copy = (await db.collection(SNAPSHOT_CAPTURES_COLLECTION).doc(uid).get()).data()!;
      const rows = JSON.parse(copy.rows) as { expenses: Array<{ categoryName: string }>; trades: unknown[] };
      const held = snapshot.byAsset.find((row: { assetId: string }) => row.assetId === etf.id).quantity;
      if (snapshot.captureId !== copy.captureId || !snapshot.updatedAt.isEqual(copy.capturedAt)) problems.push('snapshot e copia non sono della stessa lettura');
      if (snapshot.totalNetWorth !== 1000) problems.push(`totale ${snapshot.totalNetWorth} invece di 1000`);
      if (rows.trades.length !== held) problems.push(`${rows.trades.length} operazioni copiate, ${held} quote`);
      if (rows.expenses.length !== EXPENSES || rows.expenses.some((row) => row.categoryName !== LONG_NAME)) problems.push('spese non rilette per intero');
    }
    console.info(`${CAPTURES} snapshot: ${summary(captures)}`);
    console.info(`operazione registrata da sola: ${summary(alone)}`);
    console.info(`operazione registrata durante uno snapshot: ${summary(during)}`);
    console.info(problems.length === 0 ? `✓ valore e copia sempre della stessa lettura (${units} operazioni)` : `✗ ${[...new Set(problems)].join(' · ')}`);
    if (problems.length > 0) process.exitCode = 1;
  } finally {
    for (const name of ['assets', 'expenses', 'assetTransactions', 'monthly-snapshots']) {
      const mine = await db.collection(name).where('userId', '==', uid).get();
      for (let i = 0; i < mine.docs.length; i += 400) {
        const batch = db.batch();
        mine.docs.slice(i, i + 400).forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
      }
    }
    for (const name of [SNAPSHOT_CAPTURES_COLLECTION, 'dashboardOverviewSummaries']) await db.collection(name).doc(uid).delete();
    console.info('conto di prova cancellato');
  }
}

async function main() {
  const [flag, value] = process.argv.slice(2);
  if (flag !== '--prova' && !(flag === '--email' && value)) throw new Error(USAGE);
  // First of all: the app's own Admin module then takes this app, and so this project.
  const target = await backupAdminApp();
  const { getFirestore } = await import('firebase-admin/firestore');
  if (flag === '--email') {
    const { getAuth } = await import('firebase-admin/auth');
    await dryRun((await getAuth(target.app).getUserByEmail(value.trim().toLowerCase())).uid);
    return;
  }
  if (target.source === 'production') await confirmProductionWrite(target.projectId, 'snapshot-capture:check --prova (conto inventato, poi cancellato)');
  await trial(getFirestore(target.app));
}

main().then(
  () => process.exit(),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
