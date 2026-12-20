/**
 * Firestore rules for the Buste paga collections (BP3, doc/buste-paga/README.md § 10.3, D-BP6).
 * Runs through `npm run test:rules`. Names and sizes are invented.
 *
 * Actors: A uploader/owner, M a delegated member of A (canAccess true — and still refused), B an
 * allowed stranger, C an Auth user NOT on the allowed-users list.
 */
import { readFileSync } from 'node:fs'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import { Bytes, Timestamp, addDoc, collection, deleteDoc, deleteField, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

let env: RulesTestEnvironment
const A = 'uid-alice'
const B = 'uid-bruno'
const M = 'uid-marta'
const C = 'uid-carlo'

const db = (uid: string) => env.authenticatedContext(uid).firestore()
const now = () => Timestamp.fromDate(new Date('2026-06-15T12:00:00Z'))
const pdf = (size: number) => Bytes.fromUint8Array(new Uint8Array(size))

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-net-worth',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  })
})
afterAll(async () => { await env?.cleanup() })

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const s = ctx.firestore()
    for (const uid of [A, B, M]) await setDoc(doc(s, 'allowed-users', uid), { allowedAt: now() })
    await setDoc(doc(s, 'account-access', A), { memberUids: [M] })
    await setDoc(doc(s, 'payslips', 'p-a'), { userId: A, period: '2026-03', employerId: 'fenicottero' })
    await setDoc(doc(s, 'payslipFiles', 'f-a'), { userId: A, payslipId: 'p-a', bytes: pdf(10), size: 10 })
    await setDoc(doc(s, 'payslipSettings', A), { userId: A, employers: [] })
  })
})

describe('payslips: the uploader only', () => {
  it('the owner reads, lists, creates, updates and deletes her own', async () => {
    await assertSucceeds(getDoc(doc(db(A), 'payslips', 'p-a')))
    await assertSucceeds(getDocs(query(collection(db(A), 'payslips'), where('userId', '==', A))))
    await assertSucceeds(addDoc(collection(db(A), 'payslips'), { userId: A, period: '2026-04' }))
    await assertSucceeds(updateDoc(doc(db(A), 'payslips', 'p-a'), { employerId: 'ornitorinco' }))
    await assertSucceeds(deleteDoc(doc(db(A), 'payslips', 'p-a')))
  })
  it('a delegated member of the account (canAccess true) does NOT read the owner\'s payslips', async () => {
    await assertFails(getDoc(doc(db(M), 'payslips', 'p-a')))
    await assertFails(getDocs(query(collection(db(M), 'payslips'), where('userId', '==', A))))
    await assertFails(updateDoc(doc(db(M), 'payslips', 'p-a'), { employerId: 'x' }))
    await assertFails(deleteDoc(doc(db(M), 'payslips', 'p-a')))
    await assertFails(addDoc(collection(db(M), 'payslips'), { userId: A, period: '2026-05' }))
  })
  it('an allowed stranger cannot read, write, delete or create for the owner', async () => {
    await assertFails(getDoc(doc(db(B), 'payslips', 'p-a')))
    await assertFails(updateDoc(doc(db(B), 'payslips', 'p-a'), { employerId: 'x' }))
    await assertFails(deleteDoc(doc(db(B), 'payslips', 'p-a')))
    await assertFails(addDoc(collection(db(B), 'payslips'), { userId: A }))
  })
  it('a user NOT on the allowed list is refused even on her own documents', async () => {
    await assertFails(addDoc(collection(db(C), 'payslips'), { userId: C, period: '2026-03' }))
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'payslips', 'p-c'), { userId: C })
    })
    await assertFails(getDoc(doc(db(C), 'payslips', 'p-c')))
  })
  it('userId is immutable on update', async () => {
    await assertFails(updateDoc(doc(db(A), 'payslips', 'p-a'), { userId: B }))
  })
})

describe('payslipFiles: the PDF', () => {
  it('the owner creates a PDF up to 900.000 bytes and reads and deletes it', async () => {
    await assertSucceeds(setDoc(doc(db(A), 'payslipFiles', 'f-new'), { userId: A, bytes: pdf(900_000) }))
    await assertSucceeds(getDoc(doc(db(A), 'payslipFiles', 'f-a')))
    await assertSucceeds(deleteDoc(doc(db(A), 'payslipFiles', 'f-a')))
  })
  it('a PDF over 900.000 bytes is refused', async () => {
    await assertFails(setDoc(doc(db(A), 'payslipFiles', 'f-big'), { userId: A, bytes: pdf(900_001) }))
  })
  it('a file without bytes is refused', async () => {
    await assertFails(setDoc(doc(db(A), 'payslipFiles', 'f-nobytes'), { userId: A, bytes: 'not bytes' }))
  })
  it('a file never changes: update is refused, even by the owner', async () => {
    await assertFails(updateDoc(doc(db(A), 'payslipFiles', 'f-a'), { size: 11 }))
    await assertFails(setDoc(doc(db(A), 'payslipFiles', 'f-a'), { userId: A, bytes: pdf(5) }))
  })
  it('the member and the stranger neither read nor delete it', async () => {
    for (const who of [M, B]) {
      await assertFails(getDoc(doc(db(who), 'payslipFiles', 'f-a')))
      await assertFails(deleteDoc(doc(db(who), 'payslipFiles', 'f-a')))
    }
    await assertFails(setDoc(doc(db(B), 'payslipFiles', 'f-steal'), { userId: A, bytes: pdf(5) }))
  })
})

describe('payslipSettings: id = uid', () => {
  it('the owner reads, overwrites and deletes hers; userId must equal the id', async () => {
    await assertSucceeds(getDoc(doc(db(A), 'payslipSettings', A)))
    await assertSucceeds(setDoc(doc(db(A), 'payslipSettings', A), { userId: A, employers: [{ id: 'x', name: 'Acme' }] }))
    await assertFails(setDoc(doc(db(A), 'payslipSettings', A), { userId: B }))
    await assertSucceeds(deleteDoc(doc(db(A), 'payslipSettings', A)))
  })
  it('the member and the stranger cannot read it, and nobody can squat another uid\'s document', async () => {
    await assertFails(getDoc(doc(db(M), 'payslipSettings', A)))
    await assertFails(getDoc(doc(db(B), 'payslipSettings', A)))
    await assertFails(setDoc(doc(db(B), 'payslipSettings', A), { userId: B }))
    await assertFails(setDoc(doc(db(B), 'payslipSettings', A), { userId: A }))
  })
})

describe('DB3: the salary in Cashflow (§ 21.6 C-R6)', () => {
  const day = (iso: string) => Timestamp.fromDate(new Date(`${iso}T11:00:00Z`))
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'expenses', 'e-a'), { userId: A, type: 'income', amount: 2100, date: day('2026-11-01') })
    })
  })
  it('the uploader writes the income row (net pay, value date, pointer) and the payslip\'s pointer', async () => {
    await assertSucceeds(updateDoc(doc(db(A), 'expenses', 'e-a'), { amount: 1800, date: day('2026-11-27'), balancePending: true, linkedPayslipId: 'p-a' }))
    await assertSucceeds(updateDoc(doc(db(A), 'payslips', 'p-a'), { linkedExpenseId: 'e-a' }))
    await assertSucceeds(addDoc(collection(db(A), 'expenses'), { userId: A, type: 'income', amount: 1800, date: day('2026-11-27'), linkedPayslipId: 'p-a' }))
  })
  it('a delegated member who uploads writes the ACCOUNT\'s row; the expenses\' shape still holds', async () => {
    await assertSucceeds(updateDoc(doc(db(M), 'expenses', 'e-a'), { amount: 1800, linkedPayslipId: 'p-m' }))
    await assertFails(updateDoc(doc(db(M), 'expenses', 'e-a'), { amount: '1800', linkedPayslipId: 'p-m' }))
  })
  it('deleting the row: the member clears the row\'s side, but cannot touch the owner\'s private payslip (read then as no link)', async () => {
    await assertSucceeds(updateDoc(doc(db(M), 'expenses', 'e-a'), { linkedPayslipId: deleteField() }))
    await assertFails(updateDoc(doc(db(M), 'payslips', 'p-a'), { linkedExpenseId: deleteField() }))
    await assertSucceeds(updateDoc(doc(db(A), 'payslips', 'p-a'), { linkedExpenseId: deleteField() }))
  })
  it('a stranger cannot point a row at a payslip, nor a payslip at a row', async () => {
    await assertFails(updateDoc(doc(db(B), 'expenses', 'e-a'), { linkedPayslipId: 'p-b' }))
    await assertFails(updateDoc(doc(db(B), 'payslips', 'p-a'), { linkedExpenseId: 'e-b' }))
  })
})
