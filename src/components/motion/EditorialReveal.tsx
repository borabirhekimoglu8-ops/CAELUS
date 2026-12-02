import React, { useEffect, useState } from "react";

interface EditorialRevealProps {
  lines: string[];
  className?: string;
  staggerMs?: number;
  showHairline?: boolean;
}

export const EditorialReveal: React.FC<EditorialRevealProps> = ({
  lines,
  className = "",
  staggerMs = 45,
  showHairline = true,
}) => {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className={className}>
      {lines.map((line, idx) => (
        <div key={`${idx}-${line}`} style={{ overflow: "hidden", paddingBottom: "2px" }}>
          <div
            style={{
              transform: visible ? "translateY(0)" : "translateY(100%)",
              opacity: visible ? 1 : 0,
              transition: `transform 480ms cubic-bezier(0.16, 1, 0.3, 1) ${idx * staggerMs}ms, opacity 480ms cubic-bezier(0.16, 1, 0.3, 1) ${idx * staggerMs}ms`,
              willChange: "transform, opacity",
            }}
          >
            {line}
          </div>
        </div>
      ))}
      {showHairline && (
        <div
          style={{
            height: "1px",
            marginTop: "12px",
            backgroundColor: "rgba(148, 179, 214, 0.14)",
            transformOrigin: "left center",
            transform: visible ? "scaleX(1)" : "scaleX(0)",
            transition: "transform 480ms cubic-bezier(0.16, 1, 0.3, 1) 120ms",
          }}
        />
      )}
    </div>
  );
};
