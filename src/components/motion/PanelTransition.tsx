import React, { useEffect, useState } from "react";

interface PanelTransitionProps {
  children: React.ReactNode;
  transitionKey: string;
  className?: string;
}

/**
 * GPU-Only 180ms Aerospace Drawer/Tab Transition (transform + opacity only).
 */
export const PanelTransition: React.FC<PanelTransitionProps> = ({
  children,
  transitionKey,
  className = "",
}) => {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    setEntered(false);
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, [transitionKey]);

  return (
    <div
      className={className}
      style={{
        opacity: entered ? 1 : 0,
        transform: entered ? "translateY(0)" : "translateY(6px)",
        transition:
          "transform var(--dur-panel, 180ms) var(--ease-aerospace, cubic-bezier(0.16, 1, 0.3, 1)), opacity var(--dur-panel, 180ms) var(--ease-aerospace, cubic-bezier(0.16, 1, 0.3, 1))",
        willChange: "transform, opacity",
      }}
    >
      {children}
    </div>
  );
};
