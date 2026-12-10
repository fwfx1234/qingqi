// 语义化样式 token：页面只用这些常量，不直接写色值或调色板类。
// 颜色语义来自 nsh 的 shadcn token，尺寸来自 Tailwind 刻度。

export const surface = {
  app: "bg-background text-foreground",
  panel: "bg-card text-card-foreground border border-border",
  muted: "bg-muted text-muted-foreground",
  hover: "hover:bg-accent hover:text-accent-foreground",
  selected: "bg-primary text-primary-foreground",
} as const;

export const text = {
  primary: "text-foreground",
  secondary: "text-muted-foreground",
  faint: "text-muted-foreground/70",
  danger: "text-destructive",
} as const;

export const control = {
  base: "rounded-(--radius) border border-input bg-background px-3 py-1.5 text-sm text-foreground",
  button: "rounded-(--radius) bg-primary px-4 py-2 text-primary-foreground active:opacity-90",
  ghost: "rounded-(--radius) px-3 py-1.5 text-muted-foreground hover:bg-accent active:opacity-80",
  focus: "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40",
} as const;

/** 面板圆角与间距刻度，供页面统一复用。 */
export const metrics = {
  radius: "rounded-(--radius)",
  gap: { xs: "gap-1", sm: "gap-2", md: "gap-3", lg: "gap-4" },
  pad: { sm: "p-2", md: "p-4", lg: "p-6" },
} as const;
