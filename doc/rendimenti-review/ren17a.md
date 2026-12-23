# REN17a — Independent dated XIRR solver

```
Categoria: Critico (D-REN32)
Motivo: AssetMovementsDialog calls computeAssetXirr, which can select the first root.
        performanceService calls calculateIRR, whose annual cap can hide a valid period result.
Specifica: Codex | Critica: Claude | Codice: Claude | Review: Codex (sessione nuova)
Verifica: REN17.1–3 by hand, targeted Vitest regressions, independent root and residual checks.
```

2026-12-23 · Base `2680311f` · [Phase 1](tasks.md#ren17a--independent-xirr-solver) · No prerequisite.
[D-REN6, D-REN7 and D-REN32–34](README.md) apply. [Audit](audit.md) T08 and B7.
Revised after Claude's independent critique. Giorgio approved the specification
and all cases (D-REN35). Performance limits await measurement during implementation.
Implementation requires separate authorization.

## 1. Outcome and scope (AFU)

Given dated EUR cash flows from the investor's perspective, answer whether exactly
one constant growth factor explains them. A short investment can have a measurable
period gain even when its annual equivalent is unusable. If two rates fit, neither
is the investor's single return. A repeated solution still identifies one rate.

Deliver a pure module `lib/utils/datedXirr.ts` and `__tests__/datedXirr.test.ts`.
Leave both existing solvers, callers, persisted results, UI and reports untouched.
REN5 owns instrument cash flows, closed-position dates and display eligibility.
REN17b owns portfolio signs, estimates shared with Dietz, period selection and reader
integration. Both must rerun the applicable cases through their adapters. This task
does not settle the proposed 365-day instrument display threshold.

## 2. Boundary and results (ATE)

`solveDatedXirr({ durationDays, flows, includeAnnual })` takes a read-only list of
`{ offsetDays, amountCents }`. Day zero is the caller's opening instant. D = durationDays
is the full measurement span, even if an endpoint nets to zero. Use elapsed civil days
and allow half days for exact midpoints. The caller resolves the Italian calendar,
data completeness, signs (outlay negative, receipt positive) and D-REN7 eligibility.
No Date, current clock, guessed endpoint, TWR dependency or implicit annualization.

Under D-REN33, pass signed safe integer EUR cents. REN5 and
REN17b must convert each monetary leg once at source precision to settled cents
before calling, reusing reconciled cents where available. REN17b must use the
same cents for Dietz and convert fractions to legacy percentages only at the
reader boundary. Test N6 with the actual JS product in both adapters. The solver
receives +330 and −330. Apply these rules in order.

| Condition | Result |
| --- | --- |
| Amount fails Number.isSafeInteger or time is nonfinite, negative D, offset outside [0,D], or doubled time outside safe integers | `invalidInput` |
| Empty input or D = 0 | `insufficientDates` |
| After grouping identical offsets every coefficient vanishes | `indeterminate` (every positive factor fits) |
| One surviving leg or all remaining legs of one sign | `noRoot` |
| Full coverage proves zero roots or two distinct positive roots are certified | `noRoot` or `multiple` («non univoco») |
| Proof, precision or resource limit prevents classification or a usable period value | `unresolved` |
| Exactly one certified factor passing § 3 | `unique` with `periodReturn` and `annual` |

Use a discriminated union keyed by `status`. Only `unique` carries values. Its
`annual` is `{ status: 'omitted' }` when includeAnnual is false (skip the power),
`{ status: 'available', value }` on success or `{ status: 'unresolved' }` on conversion
failure. Preserve a valid period result in the latter case. Zero is a valid return.
No rounding for display, percent scaling, clamping, sentinels or chosen candidate
on failure. Do not mutate inputs. Sum cents with BigInt at each identical
offset, even when intermediate sums exceed safe integer range. Drop exact zeros
only. Never combine distinct offsets. Reject fractional cents and unsafe inputs.

## 3. Root isolation and error bounds

Solve Σ Cᵢ q^(−dᵢ/D) = 0 over **all** q > 0 (D-REN34). Return q − 1 and, only on request,
q^(365/D) − 1. Both are fractions. Use the following proof or demonstrate equivalent
coverage in critique before substituting a method.

1. After netting, let hᵢ = 2dᵢ, H = 2D and g = gcd of all hᵢ − min hⱼ.
   Only surviving differences enter g. Put x = q^(g/H). Multiplying the
   equation by q^((max hⱼ)/H) gives P(x) = Σ Cᵢ x^((max hⱼ − hᵢ)/g).
   This polynomial has integer exponents and a nonzero constant term. The
   bijection on positive factors preserves multiplicity. Translating all dates
   or extending D leaves P unchanged. Recover q = x^(H/g) and, if requested,
   annual factor x^(730/g). Either exponent may be fractional. See N1.
2. Count x = 1 exactly by summing coefficients. Cover (0,1) with P and (1,∞)
   with the reversed polynomial on (0,1) in 1/x. This covers the tails without
   an annual rate cap. Count shared subdivision endpoints once. Two disjoint
   certified roots suffice for `multiple`. A single candidate requires excluding
   every other interval. Never merge by rate tolerance.
3. For one coefficient sign change, Descartes gives at most one positive root
   and opposite endpoint signs guarantee existence. Bisect on the appropriate
   side of 1. For several changes and reduced degree ≤ 16 use exact rational
   Sturm counts on P / gcd(P,P′). The square-free part preserves distinct roots,
   including tangencies. Use one-sided endpoint variations and bisect by counts.
   Keep this direct route (critique B1). A tangent can exhaust an interval
   search before a fallback gets a chance to count it. Use BigInt(...) with
   module constants throughout exact arithmetic. ES2017 precludes bigint literals.
   Keep the existing TypeScript target.
4. For larger degrees keep sparse terms. On [a,b] within [0,1], enclose each
   power by [a^k,b^k] with outward rounding, reversing bounds for negative
   coefficients. Apply also to the derivative. Discard boxes excluding zero.
   A strictly signed derivative proves monotonicity, so certified endpoint signs
   decide whether the interior contains one root. Otherwise subdivide. Handle
   exact endpoint zeros separately. An undecided box, including a possible
   high-degree tangency, prevents `unique` and `noRoot`. A small residual alone
   cannot prove existence. Use exact or outward-bounded arithmetic for sign
   decisions, including the fast path.
5. After validation and exact grouping, cap surviving distinct offsets at
   16384 and H at 131072 ticks for isolation. Across both sides and refinement
   allow at most 512 visited intervals and 2500000 term-interval pairs
   (sum of surviving term counts over visits, including repeated visits).
   Count a point refinement as a visit. Limit depth to 128, interval fractional
   precision to 256 bits and exact intermediates to 65536 bits per integer.
   Check budgets before further work. Keep storage sparse. Exhaustion without
   proof gives `unresolved`. Never classify by elapsed wall time.
6. Carry positive factor bounds through the power conversions with directed
   rounding or verified error bounds, including fractional exponents. For each
   required factor f (period or annual), refine until both bounds are within
   1e−12 × f of the internal estimate. At that estimate require
   |Σ Cᵢ f^(−dᵢ/L)| / Σ |Cᵢ f^(−dᵢ/L)| ≤ 1e−10, with L = D or 365 respectively.
   Scale terms to avoid overflow. Continue refining if the residual fails.
   Never reconstruct f by adding one to a rounded return. Use log1p/expm1
   near zero return. A return must be finite, greater than −1 and within
   1e−10 × max(1, |return|) of both transformed bounds. Reject zero denominators
   and nonpositive or nonfinite factors. Finish period certification first.
   Failure or exhausted budget during annual conversion affects only `annual`.

## 4. Acceptance and implementation order

First write failing tests with the hand derivations beside the assertions.
The three independent [plan cases](tasks.md#ren17a--independent-xirr-solver) are
mandatory. Use offsets 0, 365, 730 and D = 730 for triples unless specified.
With z = √q the equation is C₀z² + C₁z + C₂ = 0.

| Case | Signed EUR | Expected evidence |
| --- | --- | --- |
| REN17.1 | −1000, −1000, +2310 | (z−1.1)(z+2.1) = 0. Only 1.1 qualifies. Period 0.21, annual 0.10 requested. |
| REN17.2 | −1000, +2300, −1320 | −1000(z−1.1)(z−1.2). Period factors 1.21 and 1.44. Require `multiple` even with annual omitted. |
| REN17.3 | −1000 at 0, +2000 at D = 30 | 2000/q = 1000. Period 1, annual omitted. |

Additional regression checks reviewed by Claude:

- −1000, +2200, −1210 gives −1000(z−1.1)². Require the same unique
  result as REN17.1. Change the last amount to −1210.01 and the maximum
  becomes −0.01, hence `noRoot`. For −10000000000, +22000000000,
  −12099999999.99 EUR, (z−1.1)² = 0.01/10^10 = 10^(−12). The two roots
  are 1.1 ± 0.000001, hence `multiple` despite a tiny residual at the midpoint.
- −1000, +2000, −1000 gives a double root at 1. Require zero for both returns.
  −1000, +2500, −1000 gives factors z = 0.5 and 2, one on each side of 1.
- D = 3, offsets 0, 1.5, 3 with −1000, −1000, +2310 give the same quadratic
  in √q and period 0.21. Shuffle, split a leg, negate all signs and rescale
  by 100. Each transformation preserves the result.
- D = 730, −1000 at 0, +1100 at 365, +50 and −50 at 730 give √q = 1.1,
  period 0.21. Removing the cancelled pair must preserve D. At a single
  offset +0.1, +0.2, −0.3 net to zero exactly. Check every § 2 guard,
  including D = 0 with cancelling legs and a nonzero single leg with D > 0.
  Reject 0.5 cents and 2^53 cents. Append M, 2, −M, −2 cents at the same
  offset to REN17.1 with M = 2^53 − 1. Exact net zero preserves the result.
- −1000 → +500 over 365 days gives −0.5. −1000 → +10000 over one day
  gives 9. Request annual conversion in the latter unit test only. 10^365
  exceeds binary64. Keep 9 with annual unresolved.
- Exercise sparse isolation with D = 31 and offsets 0, 1, 31. Amounts
  −1000, +2000, −1000 yield P(1) = 0 and P′(1) = 29000 > 0.
  P tends to −∞, proving a second positive root. Require `multiple`.
  At x = 1.9, P/1000 = 0.1 × 1.9^30 − 1 > 0. The second q exceeds
  1.9^31. Its magnitude cannot disqualify it.
  For 360 monthly deposits of −100 and one final +36000 the sum vanishes
  and one sign change proves a unique zero return. Also measure a nonzero
  final gain to exercise refinement.

### 4.1 Independent additions from Claude

All amounts below are EUR. Require `unique` unless specified otherwise.

| Case | Offsets and amounts | Evidence |
| --- | --- | --- |
| N1 | −1000, +2200, −1210 at 1/366/731 with D = 731, then 0/365/730 with D = 800 | Both reduce to degree 2 with g = 730 and double root 1.1. Annual 0.10, period 1.1^(D/365) − 1 (≈ 0.2103160010 and 0.2323205577). |
| N2 | 0/10/20/31, D = 31, −1000, +300, −300, +1000 | At factor 1 the balances are 1000, 700, 1000, 0. Period 0. |
| N3 | 0/1/2/17, D = 17, −1000, +1000, −1000, +98304000 | Daily factor 2 gives 2000−1000 = 1000, then 2000+1000 = 3000 and 3000 × 2^15 = 98304000. Period 131071. Count reciprocal endpoint 1/2 once. |
| N4 | Same offsets and D as N3, −262144, +65536, −65536, +3 | Daily factor 1/2 gives 131072−65536 = 65536, then 32768+65536 = 98304 and 98304/2^15 = 3. Period 2^(−17) − 1. |
| N5 | 0/1/31, D = 31, −1000, +1000, −1000 | `noRoot`. P/−1000 = 1 + x^30(x−1) ≥ 1 for x ≥ 1. Below 1, x^30(1−x) < 1. |
| N6 | −1000 at 0, +1100 at 365, +3.30 and −33 × 0.10 at D = 730. Separately −1000 → +10 over 365 days. | Last pair cancels, leaving √q = 1.1 and period 0.21. Second stream gives q = 0.01 and period −0.99. |

N2–N4 exercise the sparse path. At the stated daily factor every intermediate
balance is positive and the final balance zero. A larger positive factor leaves
a strictly larger balance after every step, a smaller one a strictly smaller
balance by induction. This proves uniqueness independently of the solver.
Also check −100000 → +0.01 over 365 days. The internal factor is 10^(−7).
Adding one back to the rounded return would fail the residual check.

### 4.2 Resource checks and delivery

- Repeat REN17.1 with over 4096 cancelling legs at existing dates. Check identical
  results. Force each isolation limit separately with a reduced internal budget.
  Include a high-degree tangent, e.g. −30, +31, −1 at 0/1/31 with D = 31.
  P′(x) = 930x^29(1−x) and P(1) = 0. Under forced exhaustion require
  `unresolved`, never `noRoot` or `multiple`.
- Benchmark the complete solver including grouping, refinement and annual
  conversion on 30 years of monthly and daily flows, plus the exhaustion case.
  Include mixed signs, duplicate dates and a nonzero gain. Report raw legs,
  surviving offsets, visits, term-interval pairs, outcomes and elapsed times
  (cold and maximum of ten warm runs). Require a certified answer for ordinary
  fixtures. Claude's prototype measured isolation only. Its timings cannot
  establish a bound for the complete implementation.
- Proposed integration limit is 50 ms of uninterrupted main-thread work.
  Measure on Mac and verify on a physical iPhone before enabling synchronous
  readers. Record outstanding device checks in the handoff. If exceeded, require
  off-main-thread execution or chunking in REN5/REN17b before shipping those
  readers. Keep scheduling outside this pure module.

After writing the tests, implement normalization, counting and conversion in that order. Verify
residuals independently from the original flows. Run targeted Vitest in UTC and
Europe/Rome, typecheck, lint, full Vitest and the Mac implementation checks in
[WORKFLOW](../../WORKFLOW.md). Verify the diff introduces no runtime consumer.
No UI tour for this isolated module. Reader tests remain due in REN5 and REN17b.
