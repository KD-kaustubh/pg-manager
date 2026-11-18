"use client";

// Adapted from Magic UI's Number Ticker (MIT, magicui.design): Indian number grouping,
// optional prefix, and it shows the final value straight away when reduced motion is on.

import { useEffect, useRef, type ComponentPropsWithoutRef } from "react";
import { useInView, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { cn } from "@/components/ui";

interface NumberTickerProps extends Omit<ComponentPropsWithoutRef<"span">, "prefix"> {
  value: number;
  decimalPlaces?: number;
  /** e.g. "₹" */
  prefix?: string;
  suffix?: string;
  delay?: number;
}

export function NumberTicker({ value, decimalPlaces = 0, prefix = "", suffix = "", delay = 0, className, ...props }: NumberTickerProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const motionValue = useMotionValue(0);
  // close to critically damped: counts up in under a second without overshooting
  const spring = useSpring(motionValue, { damping: 30, stiffness: 220 });
  const inView = useInView(ref, { once: true, margin: "0px" });
  const format = (n: number) =>
    `${prefix}${new Intl.NumberFormat("en-IN", { minimumFractionDigits: decimalPlaces, maximumFractionDigits: decimalPlaces }).format(
      Number(n.toFixed(decimalPlaces)),
    )}${suffix}`;

  useEffect(() => {
    if (!inView) return;
    if (reduce) {
      motionValue.jump(value);
      if (ref.current) ref.current.textContent = format(value);
      return;
    }
    const t = setTimeout(() => motionValue.set(value), delay * 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, reduce, value, delay, motionValue]);

  useEffect(
    () =>
      spring.on("change", (latest) => {
        // with reduced motion the final value is written once in the effect above; ignore the spring
        if (ref.current && !reduce) ref.current.textContent = format(latest);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spring, reduce, decimalPlaces, prefix, suffix],
  );

  // a spring only gets very close to its target, so finish on the exact figure
  useEffect(
    () =>
      spring.on("animationComplete", () => {
        if (ref.current) ref.current.textContent = format(value);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spring, value, decimalPlaces, prefix, suffix],
  );

  // Screen readers get the real value straight away; the visible number counts up to it.
  return (
    <span className={cn("tabular inline-block", className)} {...props}>
      <span className="sr-only">{format(value)}</span>
      <span ref={ref} aria-hidden>
        {format(0)}
      </span>
    </span>
  );
}
