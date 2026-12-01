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
            background: 'rgba(3, 10, 14, 0.84)',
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
              borderRadius: '18px',
              border: '2px dashed #E5CE9F',
              background: 'rgba(7, 19, 28, 0.96)',
              textAlign: 'center',
              boxShadow: '0 28px 64px rgba(0, 0, 0, 0.72)',
            }}
          >
            <div
              style={{
                width: '54px',
                height: '54px',
                borderRadius: '14px',
                margin: '0 auto 14px',
                background: 'rgba(12, 83, 155, 0.35)',
                border: '1px solid rgba(229, 206, 159, 0.48)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FileUp size={26} color="#E5CE9F" />
            </div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#E5CE9F' }}>
              Evrensel Belge Yutucu — Dosyayı Buraya Bırakın
            </div>
            <div style={{ fontSize: '12.5px', color: '#CFCFCF', marginTop: '8px', lineHeight: 1.55 }}>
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
            background: 'rgba(6, 16, 24, 0.96)',
            border: '1px solid rgba(180, 153, 111, 0.38)',
            borderRadius: '12px',
            padding: '10px 12px',
            boxShadow: '0 16px 36px rgba(0, 0, 0, 0.65)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
              {latestJob.status === 'done' ? (
                <CheckCircle2 size={15} color="#E5CE9F" style={{ flexShrink: 0 }} />
              ) : (
                <Loader2 size={15} color="#B4996F" style={{ flexShrink: 0 }} />
              )}
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 700,
                    color: '#E5CE9F',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {latestJob.filename}
                </div>
                <div style={{ fontSize: '10px', color: '#B4996F' }}>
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
                color: '#ACACAC',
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
              background: '#030A0E',
              borderRadius: '999px',
              overflow: 'hidden',
              margin: '8px 0 6px',
            }}
          >
            <div
              style={{
                width: `${latestJob.progressPct}%`,
                height: '100%',
                background:
                  latestJob.status === 'done'
                    ? 'linear-gradient(90deg, #0C539B, #E5CE9F)'
                    : '#0C539B',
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
              color: '#CFCFCF',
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
                  background: '#0C539B',
                  color: '#E5CE9F',
                  border: 'none',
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
