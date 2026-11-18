// Adapted from Magic UI's Shimmer Button (MIT, magicui.design): uses the app's colours,
// a visible focus ring, and a disabled state. The shimmer stops when reduced motion is on
// (handled globally in globals.css).

import React, { type ComponentPropsWithoutRef, type CSSProperties } from "react";
import { cn } from "@/components/ui";

export interface ShimmerButtonProps extends ComponentPropsWithoutRef<"button"> {
  shimmerColor?: string;
  shimmerSize?: string;
  borderRadius?: string;
  shimmerDuration?: string;
  background?: string;
}

export const ShimmerButton = React.forwardRef<HTMLButtonElement, ShimmerButtonProps>(
  (
    {
      shimmerColor = "#f5c14d",
      shimmerSize = "0.08em",
      shimmerDuration = "3s",
      borderRadius = "14px",
      background = "var(--primary)",
      className,
      children,
      ...props
    },
    ref,
  ) => (
    <button
      ref={ref}
      style={
        {
          "--spread": "90deg",
          "--shimmer-color": shimmerColor,
          "--radius": borderRadius,
          "--speed": shimmerDuration,
          "--cut": shimmerSize,
          "--bg": background,
        } as CSSProperties
      }
      className={cn(
        "group relative z-0 flex cursor-pointer items-center justify-center gap-2 overflow-hidden [border-radius:var(--radius)] border border-white/10 px-6 py-3 font-medium whitespace-nowrap text-primary-fg [background:var(--bg)]",
        "transform-gpu transition-transform duration-200 ease-out active:scale-[0.98] disabled:pointer-events-none disabled:opacity-60",
        className,
      )}
      {...props}
    >
      {/* spark */}
      <div className="@container-[size] absolute inset-0 -z-30 overflow-visible blur-[2px]">
        <div className="animate-shimmer-slide absolute inset-0 aspect-square h-[100cqh] rounded-none [mask:none]">
          <div className="animate-spin-around absolute -inset-full w-auto [translate:0_0] rotate-0 [background:conic-gradient(from_calc(270deg-(var(--spread)*0.5)),transparent_0,var(--shimmer-color)_var(--spread),transparent_var(--spread))]" />
        </div>
      </div>
      {children}
      {/* highlight */}
      <div className="absolute inset-0 size-full shadow-[inset_0_-8px_10px_#ffffff1f] transition-shadow duration-300 group-hover:shadow-[inset_0_-6px_10px_#ffffff3f] group-active:shadow-[inset_0_-10px_10px_#ffffff3f] [border-radius:var(--radius)]" />
      {/* backdrop */}
      <div className="absolute inset-(--cut) -z-20 [border-radius:var(--radius)] [background:var(--bg)]" />
    </button>
  ),
);
ShimmerButton.displayName = "ShimmerButton";
