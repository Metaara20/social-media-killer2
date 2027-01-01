import type { ReactNode } from "react";

export type CardVariant = "plain" | "highlight" | "warning";

/**
 * One card for the whole app: same padding, a 1 px border and one shadow.
 * - plain: normal content
 * - highlight: a friendly nudge (still calm)
 * - warning: attention needed, close to a limit
 */
export function Card({
  variant = "plain",
  className = "",
  children,
  ...rest
}: {
  variant?: CardVariant;
  className?: string;
  children: ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, "className" | "children">) {
  return (
    <section className={`card card-${variant}${className ? ` ${className}` : ""}`} {...rest}>
      {children}
    </section>
  );
}
