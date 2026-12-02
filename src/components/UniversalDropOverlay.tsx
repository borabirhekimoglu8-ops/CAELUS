import React, { useEffect, useState } from 'react';
import { FileUp, CheckCircle2, Loader2, ArrowUpRight, X } from 'lucide-react';
import type { IngestProgressEvent } from '../ingestion/universalDocumentIngestor';

interface UniversalDropOverlayProps {
  onFilesDropped: (files: File[]) => void;
  jobs: IngestProgressEvent[];
  onDismissJob: (jobId: string) => void;
  onOpenJobTarget: (job: IngestProgressEvent) => void;
}

export const UniversalDropOverlay: React.FC<UniversalDropOverlayProps> = ({
  onFilesDropped,
  jobs,
  onDismissJob,
  onOpenJobTarget,
}) => {
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    let dragCounter = 0;

    const handleDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      dragCounter += 1;
      setIsDragging(true);
    };

    const handleDragOver = (e: DragEvent) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    };

    const handleDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) {
        setIsDragging(false);
      }
    };

    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setIsDragging(false);
      const dropped = Array.from(e.dataTransfer?.files || []);
      if (dropped.length > 0) {
        onFilesDropped(dropped);
      }
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, [onFilesDropped]);

  const latestJob = jobs[0];

  return (
    <>
      {/* Tam Pencere Sürükle-Bırak Algılama Örtüsü */}
      {isDragging && (
        <div
          data-testid="universal-drop-veil"
          className="no-print"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 95,
            background: 'rgba(6, 11, 20, 0.65)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              width: '540px',
              maxWidth: '90vw',
              padding: '36px 32px',
              borderRadius: '8px',
              border: '2px dashed #38BDF8',
              background: 'rgba(15, 25, 45, 0.94)',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                width: '54px',
                height: '54px',
                borderRadius: '6px',
                margin: '0 auto 14px',
                background: 'rgba(11, 20, 38, 0.85)',
                border: '1px solid var(--caelus-border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FileUp size={26} color="#38BDF8" />
            </div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#F1F5F9' }}>
              Evrensel Belge Yutucu — Dosyayı Buraya Bırakın
            </div>
            <div style={{ fontSize: '12.5px', color: '#CBD5E1', marginTop: '8px', lineHeight: 1.55 }}>
              PDF manifesto, Excel/CSV tarife, sözleşme, İngilizce/Yunanca/Fransızca liman e-postası
              veya gemi fotoğrafı otomatik tanınıp ilgili boru hattına yönlendirilir.
            </div>
          </div>
        </div>
      )}

      {/* Sağ Altta Sessiz Arka Plan İlerleme Çubuğu (Asistan düğmesiyle sıfır çakışma) */}
      {latestJob && (
        <div
          data-testid="universal-ingest-progress"
          className="no-print"
          style={{
            position: 'fixed',
            bottom: '70px',
            right: '18px',
            width: '348px',
            maxWidth: 'calc(100vw - 36px)',
            zIndex: 48,
            background: 'rgba(15, 25, 45, 0.92)',
            backdropFilter: 'blur(12px)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '6px',
            padding: '10px 12px',
            color: '#F1F5F9',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
              {latestJob.status === 'done' ? (
                <CheckCircle2 size={15} color="#34D399" style={{ flexShrink: 0 }} />
              ) : (
                <Loader2 size={15} color="#38BDF8" style={{ flexShrink: 0 }} />
              )}
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: '#F1F5F9',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {latestJob.filename}
                </div>
                <div style={{ fontSize: '10px', color: '#94A3B8' }}>
                  {latestJob.pipelineLabelTr}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onDismissJob(latestJob.jobId)}
              aria-label="İlerleme kartını kapat"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#94A3B8',
                cursor: 'pointer',
                padding: '2px',
              }}
            >
              <X size={13} />
            </button>
          </div>

          {/* İlerleme Çubuğu */}
          <div
            style={{
              height: '4px',
              background: 'rgba(148, 179, 214, 0.16)',
              borderRadius: '2px',
              overflow: 'hidden',
              margin: '8px 0 6px',
            }}
          >
            <div
              style={{
                width: `${latestJob.progressPct}%`,
                height: '100%',
                background: latestJob.status === 'done' ? '#34D399' : '#38BDF8',
                transition: 'width 0.25s ease',
              }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              fontSize: '10.5px',
              color: '#CBD5E1',
            }}
          >
            <span style={{ lineHeight: 1.4 }}>{latestJob.summaryTr}</span>
            {latestJob.status === 'done' && latestJob.targetAction && (
              <button
                type="button"
                data-testid="ingest-open-result-btn"
                onClick={() => onOpenJobTarget(latestJob)}
                style={{
                  whiteSpace: 'nowrap',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                  background: 'var(--caelus-accent-btn-gradient)',
                  color: '#F8FAFC',
                  border: '1px solid rgba(56, 189, 248, 0.4)',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  fontSize: '10.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <span>Aç</span>
                <ArrowUpRight size={11} />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
