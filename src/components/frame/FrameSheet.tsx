/** A flat, square sheet over the page: from the bottom on a phone, in the middle on a desk. */
import { useEffect, useId, useRef, type ReactNode } from 'react';

export function FrameSheet({ title, closeLabel, testId, wide = false, onClose, children }: {
  readonly title: string;
  readonly closeLabel: string;
  readonly testId: string;
  readonly wide?: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useEffect(() => {
    const dialog = box.current;
    if (!dialog || dialog.open) return;
    // The browser's own modal keeps the focus inside, closes on Escape and gives the focus back.
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => {
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={box}
      className="hf-sheet caelus-no-print"
      data-testid={testId}
      data-wide={wide || undefined}
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // A press on the dialog element itself is a press on the dimmed page around the sheet.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hf-sheet-body">
        <header>
          <h2 id={heading}>{title}</h2>
          <button type="button" data-testid={`${testId}-close`} onClick={onClose}>{closeLabel}</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
