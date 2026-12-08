'use client';

/**
 * Page 1 of the payslip, painted from the bytes in the browser (D-BP20), with a box on the field the reader selected
 * (`FieldSource`: PDF user space, bottom-left origin, `x` the right edge of an amount). The PDF is read on the device
 * (D-BP1): nothing here touches the network.
 */
import { useEffect, useRef, useState } from 'react';
import { renderPdfPage, type RenderedPage } from '@/lib/payslips/pdfText';
import type { FieldSource } from '@/types/payslip';

interface PdfPagePreviewProps {
  bytes: Uint8Array;
  source?: FieldSource;
  width?: number;
}

export function PdfPagePreview({ bytes, source, width = 520 }: PdfPagePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState<RenderedPage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderPdfPage(bytes, 1, canvas, width)
      .then((r) => !cancelled && setRendered(r))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [bytes, width]);

  const box =
    rendered && source && source.page === 1
      ? {
          left: (source.x - source.width) * rendered.scale - 3,
          top: (rendered.pageHeight - source.y - source.height) * rendered.scale - 2,
          width: source.width * rendered.scale + 6,
          height: source.height * rendered.scale + 6,
        }
      : null;

  return (
    <div className="min-w-0">
      <div className="relative inline-block max-w-full overflow-hidden rounded-md border border-border bg-white" style={{ width }}>
        <canvas ref={canvasRef} data-testid="payslip-pdf-canvas" aria-label="Pagina 1 del cedolino" role="img" />
        {box && (
          <div
            data-testid="payslip-pdf-highlight"
            aria-hidden="true"
            className="pointer-events-none absolute rounded-sm border-2 border-primary bg-primary/10"
            style={box}
          />
        )}
      </div>
      <p className="mt-1.5 text-center text-[11px] text-muted-foreground" role="status">
        {failed ? 'Non riesco a mostrare il PDF.' : source ? 'Il riquadro segna il campo selezionato.' : 'Seleziona un campo per vederlo sul PDF.'}
      </p>
    </div>
  );
}
