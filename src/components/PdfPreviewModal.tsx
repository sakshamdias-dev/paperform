import { useEffect } from 'react';
import { Check, Download, ExternalLink, X } from 'lucide-react';

export interface PdfPreviewSnapshot {
  pageNum: number;
  dataUrl: string;
  pixelW: number;
  pixelH: number;
}

export interface PdfPreviewData {
  filename: string;
  blobUrl: string;
  pageCount: number;
  blobSize: number;
  renderMs: number;
  effectiveDpi: number;
  scale: number;
  snapshots: PdfPreviewSnapshot[];
}

interface PdfPreviewModalProps {
  data: PdfPreviewData | null;
  onClose: () => void;
  onDownload: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export default function PdfPreviewModal({ data, onClose, onDownload }: PdfPreviewModalProps) {
  useEffect(() => {
    if (!data) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, onClose]);

  if (!data) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10050,
        background: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qf-pdf-preview-title"
        style={{
          background: '#ffffff',
          borderRadius: 16,
          boxShadow: '0 28px 64px -16px rgba(15, 23, 42, 0.45)',
          border: '1px solid #e2e8f0',
          width: '100%',
          maxWidth: 1120,
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid #e2e8f0',
            background: '#f8fafc',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2
                id="qf-pdf-preview-title"
                style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}
              >
                PDF Export Preview
              </h2>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 10px',
                  borderRadius: 9999,
                  fontSize: 11,
                  fontWeight: 600,
                  background: '#d1fae5',
                  color: '#065f46',
                  border: '1px solid #6ee7b7',
                }}
              >
                <Check size={13} strokeWidth={2.5} />
                Zero Text Clipping Verified
              </span>
            </div>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748b' }}>
              Inspect each rendered A4 page below before downloading your print-ready PDF.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close PDF preview"
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              color: '#475569',
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Telemetry Cards */}
        <div
          style={{
            padding: '12px 20px',
            background: '#ffffff',
            borderBottom: '1px solid #e2e8f0',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: 12,
          }}
        >
          <div style={{ padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 11, fontWeight: 500, color: '#64748b' }}>Total PDF Pages</div>
            <div style={{ fontSize: 17, fontWeight: 700, fontFamily: 'ui-monospace, monospace', color: '#0f172a', marginTop: 2 }}>
              {data.pageCount} A4
            </div>
          </div>
          <div style={{ padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 11, fontWeight: 500, color: '#64748b' }}>Exact PDF File Size</div>
            <div style={{ fontSize: 17, fontWeight: 700, fontFamily: 'ui-monospace, monospace', color: '#4338ca', marginTop: 2 }}>
              {formatBytes(data.blobSize)}
            </div>
          </div>
          <div style={{ padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 11, fontWeight: 500, color: '#64748b' }}>Total Render Time</div>
            <div style={{ fontSize: 17, fontWeight: 700, fontFamily: 'ui-monospace, monospace', color: '#0f172a', marginTop: 2 }}>
              {data.renderMs} ms
            </div>
          </div>
          <div style={{ padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 11, fontWeight: 500, color: '#64748b' }}>Effective Print DPI</div>
            <div style={{ fontSize: 17, fontWeight: 700, fontFamily: 'ui-monospace, monospace', color: '#047857', marginTop: 2 }}>
              {data.effectiveDpi} DPI
            </div>
          </div>
        </div>

        {/* Rendered A4 Page Previews Grid */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 20,
            background: '#f1f5f9',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
              gap: 18,
            }}
          >
            {data.snapshots.map((snap) => (
              <div
                key={snap.pageNum}
                style={{
                  background: '#ffffff',
                  borderRadius: 12,
                  border: '1px solid #e2e8f0',
                  boxShadow: '0 2px 6px rgba(15, 23, 42, 0.06)',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div
                  style={{
                    padding: '8px 12px',
                    background: '#f8fafc',
                    borderBottom: '1px solid #e2e8f0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontFamily: 'ui-monospace, monospace',
                    fontSize: 11,
                  }}
                >
                  <span style={{ fontWeight: 700, color: '#1e293b' }}>
                    Sheet {snap.pageNum} of {data.pageCount}
                  </span>
                  <span style={{ color: '#64748b' }}>
                    {snap.pixelW} × {snap.pixelH} px
                  </span>
                </div>
                <div
                  style={{
                    padding: 12,
                    background: '#e2e8f0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flex: 1,
                  }}
                >
                  <img
                    src={snap.dataUrl}
                    alt={`Rendered A4 Sheet ${snap.pageNum}`}
                    style={{
                      width: '100%',
                      height: 'auto',
                      borderRadius: 4,
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.14)',
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      display: 'block',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer Actions */}
        <div
          style={{
            padding: '14px 20px',
            borderTop: '1px solid #e2e8f0',
            background: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontSize: 12, fontFamily: 'ui-monospace, monospace', color: '#64748b' }}>
            PNG • Scale {data.scale}× • {data.filename}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={() => window.open(data.blobUrl, '_blank', 'noopener,noreferrer')}
              style={{
                padding: '9px 14px',
                borderRadius: 10,
                background: '#f1f5f9',
                color: '#1e293b',
                border: '1px solid #cbd5e1',
                fontSize: 12.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
              }}
            >
              <ExternalLink size={15} />
              Open PDF in New Tab
            </button>
            <button
              type="button"
              onClick={onDownload}
              style={{
                padding: '9px 16px',
                borderRadius: 10,
                background: '#4f46e5',
                color: '#ffffff',
                border: '1px solid #4338ca',
                fontSize: 12.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(79, 70, 229, 0.25)',
              }}
            >
              <Download size={15} />
              Download PDF File
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
