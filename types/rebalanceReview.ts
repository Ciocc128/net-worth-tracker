/**
 * The saved rebalance review (RC3; doc/ribilanciamento-2027/revisione-trimestrale.md § 5.8, D-RC13).
 *
 * «Conferma la revisione» freezes the orders the engine proposed (`buildRebalanceReview`) into ONE document of
 * `rebalanceReviews/{id}`: from then on the rows are the orders given, never recomputed. «Registra» links a row to
 * the ledger trade it became (`executed` + `transactionId`), «Salta» marks it `skipped`; the review closes when no
 * row is `todo`. At most one `open` review per account. G (the register of reviews) will read these documents.
 */
import type { TaxLossRow } from '@/types/assets';
import type { RebalanceRule } from '@/lib/utils/allocationUtils';
import type { ReviewOrder } from '@/lib/utils/rebalanceReview';

export type SavedReviewOrderStatus = 'todo' | 'executed' | 'skipped';

export interface SavedReviewOrder extends ReviewOrder {
  status: SavedReviewOrderStatus;
  /** The ledger trade a «Registra» created (D-RC13, the PAC's RP5 schema). */
  transactionId?: string;
  /** ISO day the row was registered or skipped. */
  executedAt?: string;
  /** What the trade really did, when registered (quantity × price, fees excluded, as the PAC). */
  executedQuantity?: number;
  executedAmountEur?: number;
}

export type SavedReviewStatus = 'open' | 'closed';

export interface SavedReview {
  id: string;
  /** The OWNER's uid (shared account: the viewer may differ). */
  userId: string;
  /** The review's date, ISO Italian day: the date the user confirmed it FOR (the field «Data»). */
  date: string;
  createdAt: Date;
  /** A copy of the saved rule the review followed. */
  rule: RebalanceRule;
  cashInEur: number;
  /** The cash account the money came from and the trades settle on; absent = none chosen. */
  cashAssetId?: string;
  /** The carry-forward rows the estimates used (copy), and what they should be after the sales. */
  losses: TaxLossRow[];
  lossesAfter: TaxLossRow[];
  /** The figures of the proposal, kept for the head of the saved review. */
  proceedsEur: number;
  taxEur: number;
  lossesUsedEur: number;
  cashAvailableEur: number;
  cashLeftEur: number;
  noBuys: 'noModel' | 'activePlan' | null;
  orders: SavedReviewOrder[];
  status: SavedReviewStatus;
  closedAt?: Date;
}

/** What `confirmReview` writes (no id, no timestamps: the service adds them). */
export type SavedReviewInput = Omit<SavedReview, 'id' | 'createdAt' | 'status' | 'closedAt'>;

/** One row's change: registered with its trade, skipped, or back to todo. */
export type SavedReviewOrderPatch =
  | { status: 'executed'; transactionId: string; executedAt: string; executedQuantity: number; executedAmountEur: number }
  | { status: 'skipped'; executedAt: string }
  | { status: 'todo' };
