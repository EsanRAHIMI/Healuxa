import Link from "next/link";
import type { ComponentProps, HTMLAttributes, ReactNode } from "react";

import { cn } from "./cn";

/**
 * Button hierarchy (one primary per view):
 * - primary: Deep Botanical fill, Cream Ivory label.
 * - secondary: Soft Nude fill, Deep Botanical label.
 * - ai: Electric Emerald fill for AI and interactive actions.
 * - special: Neon Lime fill, reserved for a rare high-priority action. Never place it beside `ai`.
 * - tertiary: Deep Botanical outline. ghost: text only. danger: destructive, outlined.
 */
type Variant = "primary" | "secondary" | "ai" | "special" | "tertiary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-medium tracking-[0.005em] no-underline select-none " +
  "transition-[background-color,color,box-shadow,transform] duration-[var(--hx-duration-fast)] ease-standard active:scale-[0.98] " +
  "disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 hover:no-underline";
const variants: Record<Variant, string> = {
  primary: "bg-[var(--hx-button-primary-bg)] text-[var(--hx-button-primary-fg)] hover:bg-[var(--hx-button-primary-bg-hover)] shadow-sm",
  secondary: "bg-[var(--hx-button-secondary-bg)] text-[var(--hx-button-secondary-fg)] hover:bg-[var(--hx-button-secondary-bg-hover)]",
  ai: "bg-[var(--hx-button-ai-bg)] text-[var(--hx-button-ai-fg)] hover:bg-[var(--hx-button-ai-bg-hover)] hover:shadow-glow",
  special: "bg-[var(--hx-button-special-bg)] text-[var(--hx-button-special-fg)] hover:bg-[var(--hx-button-special-bg-hover)] shadow-sm",
  tertiary: "border border-[var(--hx-button-tertiary-border)] text-[var(--hx-button-tertiary-fg)] hover:bg-[var(--hx-button-tertiary-bg-hover)]",
  ghost: "text-[var(--hx-button-ghost-fg)] hover:bg-[var(--hx-button-ghost-bg-hover)]",
  danger: "border border-[var(--hx-button-danger-border)] bg-[var(--hx-button-danger-bg)] text-[var(--hx-button-danger-fg)] hover:bg-[var(--hx-button-danger-bg-hover)]",
};
const sizes: Record<Size, string> = {
  sm: "min-h-9 px-4 text-sm",
  md: "min-h-11 px-5 text-base",
  lg: "min-h-13 px-7 text-base md:text-lg",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string): string {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({ variant = "primary", size = "md", className, type = "button", ...props }: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({ variant = "primary", size = "md", className, ...props }: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

type CardTone = "default" | "nude" | "peach" | "raised";
const cardTones: Record<CardTone, string> = {
  default: "border-[var(--hx-card-default-border)] bg-[var(--hx-card-default-bg)]",
  nude: "border-[var(--hx-card-nude-border)] bg-[var(--hx-card-nude-bg)]",
  peach: "border-[var(--hx-card-peach-border)] bg-[var(--hx-card-peach-bg)]",
  raised: "border-[var(--hx-card-raised-border)] bg-[var(--hx-card-raised-bg)] shadow-md",
};

/** Surface for grouped content. `nude` and `peach` are warm feature zones; `raised` floats above the page. */
export function Card({
  className,
  as: As = "div",
  tone = "default",
  ...props
}: HTMLAttributes<HTMLElement> & { as?: "div" | "article" | "section" | "li"; tone?: CardTone; "data-testid"?: string }) {
  return <As className={cn("rounded-lg border p-5 text-text md:p-6", cardTones[tone], className)} {...props} />;
}

type Tone = "neutral" | "primary" | "accent" | "ai" | "success" | "warning" | "danger" | "info";
const badgeTones: Record<Tone, string> = {
  neutral: "bg-surface-muted text-text ring-1 ring-inset ring-border",
  ai: "bg-accent-soft text-on-accent-soft",
  primary: "bg-primary-soft text-on-primary-soft",
  accent: "bg-accent-soft text-on-accent-soft",
  success: "bg-success-soft text-on-success-soft",
  warning: "bg-warning-soft text-on-warning-soft",
  danger: "bg-danger-soft text-on-danger-soft",
  info: "bg-info-soft text-on-info-soft",
};

export function Badge({ tone = "neutral", className, ...props }: ComponentProps<"span"> & { tone?: Tone }) {
  return <span className={cn("inline-flex max-w-full shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-medium", badgeTones[tone], className)} {...props} />;
}

const alertTones: Record<Exclude<Tone, "neutral" | "primary" | "accent" | "ai">, string> = {
  success: "border-success bg-success-soft text-on-success-soft",
  warning: "border-warning bg-warning-soft text-on-warning-soft",
  danger: "border-danger bg-danger-soft text-on-danger-soft",
  info: "border-info bg-info-soft text-on-info-soft",
};

export function Alert({
  tone = "info",
  title,
  children,
  className,
  role,
}: {
  tone?: keyof typeof alertTones;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  role?: "alert" | "status" | "note";
}) {
  return (
    <div role={role} className={cn("rounded-md border-s-[3px] px-4 py-3 text-sm", alertTones[tone], className)}>
      {title ? <p className="font-semibold">{title}</p> : null}
      {children ? <div className={title ? "mt-1" : undefined}>{children}</div> : null}
    </div>
  );
}

export function PageHeader({ title, lead, eyebrow, actions }: { title: ReactNode; lead?: ReactNode; eyebrow?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-10 flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
      <div className="max-w-3xl">
        {eyebrow ? <p className="hx-kicker mb-3">{eyebrow}</p> : null}
        <h1 className="text-4xl md:text-5xl">{title}</h1>
        {lead ? <p className="mt-4 max-w-2xl text-lg text-text-muted">{lead}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
    </header>
  );
}

export function EmptyState({ title, body, action }: { title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-surface px-6 py-12 text-center">
      <span aria-hidden="true" className="mx-auto mb-4 block size-12 rounded-full bg-[image:var(--hx-gradient-aura)] shadow-sm" />
      <p className="font-serif text-xl">{title}</p>
      {body ? <p className="mx-auto mt-2 max-w-prose text-text-muted">{body}</p> : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function DefinitionList({ items, className }: { items: { term: ReactNode; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-3 sm:grid-cols-[minmax(8rem,auto)_1fr]", className)}>
      {items.map((item, i) => (
        <div key={i} className="contents">
          <dt className="text-sm text-text-muted">{item.term}</dt>
          <dd className="font-medium">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Section({ title, description, children, actions, id }: { title: ReactNode; description?: ReactNode; children: ReactNode; actions?: ReactNode; id?: string }) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section aria-labelledby={headingId} className="mt-10 first:mt-0">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="text-2xl">
            {title}
          </h2>
          {description ? <p className="mt-1 text-text-muted">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}
