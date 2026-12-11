import type { ButtonHTMLAttributes, ReactNode } from "react";

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "ghost" | "danger";

export function buttonClass(variant: Variant = "secondary", size: "sm" | "md" = "md", extra?: string) {
  return cn(
    "inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition-colors select-none disabled:opacity-45",
    size === "md" ? "h-11 px-4 text-[15px]" : "h-9 px-3 text-[14px]",
    variant === "primary" && "bg-accent text-white hover:bg-accent-ink",
    variant === "secondary" && "border border-line bg-surface text-ink hover:bg-raised",
    variant === "ghost" && "text-ink-2 hover:bg-raised",
    variant === "danger" && "border border-line bg-surface text-danger hover:bg-danger-soft",
    extra,
  );
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  return <button type="button" className={buttonClass(variant, size, className)} {...props} />;
}

/** 아이콘만 있는 버튼. 반드시 label 을 준다 */
export function IconButton({
  label,
  active,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        "inline-flex size-10 items-center justify-center rounded-xl transition-colors disabled:opacity-40",
        active ? "bg-accent-soft text-accent-ink" : "text-ink-2 hover:bg-raised",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; icon?: ReactNode }[];
  onChange: (v: T) => void;
  label: string;
}) {
  // 칸이 많으면 아이콘을 글자 위에 쌓아 좁은 화면에서도 글자가 깨지지 않게 한다
  const stacked = options.length >= 5;
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-raised p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors",
            stacked ? "h-12 flex-col gap-0.5 px-1 text-[12px]" : "h-9 gap-1.5 px-2 text-[14px]",
            value === o.value ? "bg-surface text-ink shadow-sm" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-[14px]">
        <span className="font-medium text-ink">{label}</span>
        <span className="tabular text-ink-2">
          {value}
          {unit}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={`${value}${unit ?? ""}`}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1.5 w-full accent-[var(--color-accent)]"
      />
      {hint && <span className="mt-0.5 block text-[13px] text-ink-3">{hint}</span>}
    </label>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  unit,
  id,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  unit?: string;
  id: string;
}) {
  return (
    <label htmlFor={id} className="block min-w-0">
      <span className="text-[13px] font-medium text-ink-2">{label}</span>
      <span className="mt-1 flex h-10 items-center rounded-lg border border-control bg-surface px-2.5 focus-within:border-accent">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (e.target.value !== "" && Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v)));
          }}
          className="tabular w-full min-w-0 bg-transparent text-[15px] outline-none"
        />
        {unit && <span className="ml-1 shrink-0 text-[13px] text-ink-3">{unit}</span>}
      </span>
    </label>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "danger"; children: ReactNode }) {
  return (
    <p
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "rounded-xl px-3 py-2.5 text-[14px] leading-snug",
        tone === "info" && "bg-accent-soft text-accent-ink",
        tone === "warn" && "bg-[#fdf1e4] text-warn",
        tone === "danger" && "bg-danger-soft text-danger",
      )}
    >
      {children}
    </p>
  );
}
