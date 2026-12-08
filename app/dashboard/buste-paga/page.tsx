'use client';

/**
 * Buste paga — the payslips the person uploaded, read on the device and checked (doc/buste-paga/README.md § 11).
 *
 * Lives in «Entrate e spese» after Analisi spese; its view area is `bustePaga`, off in Essenziale (D-BP11). BP6 brings the
 * Cedolini tab with the Esploso, the upload and the review window; Anno fiscale and the other tiles follow (BP7).
 * «Carica cedolino» is the page's one filled button and lives in the header's actions slot.
 */
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PayslipHeaderActions } from '@/components/payslips/PayslipHeaderActions';
import { PayslipsCedolini } from '@/components/payslips/PayslipsCedolini';

export default function BustePagaPage() {
  return (
    <PageContainer>
      <PageHeader title="Buste paga" actions={<PayslipHeaderActions />} />
      <PayslipsCedolini />
    </PageContainer>
  );
}
