"use client";

import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/components/ui";

/*
  A kolam: the rice-flour pattern drawn at Tamil doorsteps each morning to welcome people.
  A grid of dots with one continuous-looking line looping around them. On load the line
  draws itself once; with reduced motion it simply appears.
*/

const STEP = 40;

/** Loops around each dot of an n×n grid (the "pulli kolam" petal form), plus the dots. */
function kolamPaths(n: number) {
  const loops: string[] = [];
  const r = STEP / 2;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const cx = STEP / 2 + col * STEP;
      const cy = STEP / 2 + row * STEP;
      // a rounded diamond around each dot; neighbouring loops touch, so the eye reads one woven line
      loops.push(
        `M ${cx} ${cy - r} Q ${cx + r} ${cy - r} ${cx + r} ${cy} Q ${cx + r} ${cy + r} ${cx} ${cy + r} Q ${cx - r} ${cy + r} ${cx - r} ${cy} Q ${cx - r} ${cy - r} ${cx} ${cy - r} Z`,
      );
    }
  }
  // the outer petals that close the pattern on each side
  const size = n * STEP;
  const mid = size / 2;
  const petals = [
    `M ${mid} 0 Q ${mid + STEP} ${-STEP} ${mid} ${-STEP * 1.6} Q ${mid - STEP} ${-STEP} ${mid} 0`,
    `M ${mid} ${size} Q ${mid + STEP} ${size + STEP} ${mid} ${size + STEP * 1.6} Q ${mid - STEP} ${size + STEP} ${mid} ${size}`,
    `M 0 ${mid} Q ${-STEP} ${mid + STEP} ${-STEP * 1.6} ${mid} Q ${-STEP} ${mid - STEP} 0 ${mid}`,
    `M ${size} ${mid} Q ${size + STEP} ${mid + STEP} ${size + STEP * 1.6} ${mid} Q ${size + STEP} ${mid - STEP} ${size} ${mid}`,
  ];
  const dots: [number, number][] = [];
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) dots.push([STEP / 2 + col * STEP, STEP / 2 + row * STEP]);
  return { loops, petals, dots, size };
}

export function Kolam({
  n = 5,
  className,
  stroke = "var(--accent)",
  dotColor = "currentColor",
  duration = 2.4,
}: {
  n?: number;
  className?: string;
  stroke?: string;
  dotColor?: string;
  duration?: number;
}) {
  const reduce = useReducedMotion();
  const { loops, petals, dots, size } = kolamPaths(n);
  const pad = STEP * 1.8;
  const all = [...loops, ...petals];

  return (
    <svg
      viewBox={`${-pad} ${-pad} ${size + pad * 2} ${size + pad * 2}`}
      className={cn("overflow-visible", className)}
      aria-hidden
      focusable="false"
    >
      <g transform={`rotate(45 ${size / 2} ${size / 2})`}>
        {all.map((d, i) => (
          <motion.path
            key={i}
            d={d}
            fill="none"
            stroke={stroke}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={reduce ? { duration: 0 } : { duration: duration * 0.45, delay: (i / all.length) * duration * 0.55, ease: "easeInOut" }}
          />
        ))}
        {dots.map(([x, y], i) => (
          <motion.circle
            key={i}
            cx={x}
            cy={y}
            r={2.6}
            fill={dotColor}
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={reduce ? { duration: 0 } : { duration: 0.3, delay: i * 0.02 }}
          />
        ))}
      </g>
    </svg>
  );
}

/** The small kolam mark used as the app's logo. Static. */
export function KolamMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden focusable="false">
      <g transform="rotate(45 16 16)" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
        <path d="M11 5 Q17 5 17 11 Q17 17 11 17 Q5 17 5 11 Q5 5 11 5 Z" />
        <path d="M21 5 Q27 5 27 11 Q27 17 21 17 Q15 17 15 11 Q15 5 21 5 Z" opacity="0.9" />
        <path d="M11 15 Q17 15 17 21 Q17 27 11 27 Q5 27 5 21 Q5 15 11 15 Z" opacity="0.9" />
        <path d="M21 15 Q27 15 27 21 Q27 27 21 27 Q15 27 15 21 Q15 15 21 15 Z" />
      </g>
      <g fill="currentColor">
        <circle cx="16" cy="9" r="1.6" />
        <circle cx="9" cy="16" r="1.6" />
        <circle cx="23" cy="16" r="1.6" />
        <circle cx="16" cy="23" r="1.6" />
      </g>
    </svg>
  );
}
