import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

/**
 * "Nasıl çalışır" paneli: yatırımcıya ve yeni kullanıcıya CAELUS'un ne yaptığını
 * dört adımda, abartısız anlatır. Neyin canlı, neyin deneysel olduğunu açıkça söyler.
 */
interface HowItWorksCopy {
  open: string;
  title: string;
  lead: string;
  steps: ReadonlyArray<{ title: string; body: string }>;
  honestTitle: string;
  honestBody: string;
  close: string;
}

const TR: HowItWorksCopy = {
  open: 'Nasıl çalışır',
  title: 'CAELUS nasıl çalışır',
  lead: 'Bir deniz rotasının yapılabilir olup olmadığını dakikalar içinde gösteren bir karar aracı.',
  steps: [
    { title: '1. Limanları seç', body: 'Çıkış ve varış limanını seçersin. Mesafe ve geçilen boğazlar hemen hesaplanır.' },
    { title: '2. Veriyi topla', body: 'Hava, deniz durumu ve boğaz trafiği, bağlı olan kaynaklardan çekilir. Bağlı olmayan kaynak boş görünür, uydurulmaz.' },
    { title: '3. Kuralları kontrol et', body: 'Rota; derinlik, hız ve güvenlik kurallarından geçirilir. Kuralı geçemeyen rota önerilmez.' },
    { title: '4. Kararı paylaş', body: 'Sonuç, yönetim için tek sayfalık özet ve indirilebilir kurul paketi olarak hazırlanır.' },
  ],
  honestTitle: 'Bugün ne hazır',
  honestBody:
    'Rota, mesafe, liman rehberi ve raporlar çalışıyor. Canlı deniz verisi ve öğrenen motor, yerel motor bağlıyken çalışır ve deneysel durumdadır.',
  close: 'Kapat',
};

const EN: HowItWorksCopy = {
  open: 'How it works',
  title: 'How CAELUS works',
  lead: 'A decision tool that shows in minutes whether a sea route is feasible.',
  steps: [
    { title: '1. Pick the ports', body: 'You choose an origin and a destination. Distance and the straits on the way are worked out at once.' },
    { title: '2. Gather the data', body: 'Weather, sea state and strait traffic come from the sources that are connected. A source that is not connected stays empty and is never made up.' },
    { title: '3. Check the rules', body: 'The route is run through depth, speed and safety rules. A route that fails a rule is not recommended.' },
    { title: '4. Share the decision', body: 'The result becomes a one-page summary for management and a downloadable board pack.' },
  ],
  honestTitle: 'What is ready today',
  honestBody:
    'Routes, distances, the port directory and reports work now. Live sea data and the learning engine run when the local engine is connected and are still experimental.',
  close: 'Close',
};

function howItWorksCopy(locale: string): HowItWorksCopy {
  return locale === 'tr' ? TR : EN;
}

export const HowItWorksDialog: React.FC<{ locale: string; onClose: () => void }> = ({ locale, onClose }) => {
  const copy = howItWorksCopy(locale);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      data-testid="how-it-works-backdrop"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        background: 'rgba(0, 0, 0, 0.7)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="how-it-works-title"
        data-testid="how-it-works-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(640px, 100%)',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: '#0A0D12',
          border: '1px solid #333842',
          color: '#FFFFFF',
          padding: '24px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
          <h2 id="how-it-works-title" style={{ margin: 0, fontSize: '22px', fontWeight: 600 }}>
            {copy.title}
          </h2>
          <button
            ref={closeRef}
            type="button"
            data-testid="how-it-works-close"
            onClick={onClose}
            aria-label={copy.close}
            className="caelus-btn-ghost"
            style={{ width: '36px', height: '36px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={16} />
          </button>
        </div>
        <p style={{ margin: '10px 0 18px', fontSize: '15px', color: '#D8DDE4', lineHeight: 1.55 }}>{copy.lead}</p>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '12px' }}>
          {copy.steps.map((step) => (
            <li key={step.title} style={{ borderLeft: '2px solid #E5CE9F', paddingLeft: '12px' }}>
              <div style={{ fontSize: '15px', fontWeight: 700 }}>{step.title}</div>
              <div style={{ fontSize: '14px', color: '#B4BCC6', lineHeight: 1.5 }}>{step.body}</div>
            </li>
          ))}
        </ol>
        <div style={{ marginTop: '18px', paddingTop: '14px', borderTop: '1px solid #222222' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, letterSpacing: '0.08em', color: '#E5CE9F', textTransform: 'uppercase' }}>
            {copy.honestTitle}
          </div>
          <p style={{ margin: '6px 0 0', fontSize: '14px', color: '#B4BCC6', lineHeight: 1.55 }}>{copy.honestBody}</p>
        </div>
      </div>
    </div>
  );
};
