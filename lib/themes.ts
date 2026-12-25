import type { Theme } from "./types";

/**
 * Theme token model
 * -----------------
 * Themes only NEED to define a small primary palette: bg, text, accent, etc.
 * Surface tokens (--card, --border, --nav-glass, --panel-glass) are derived in
 * CSS via color-mix() (Classic maps them onto --ui-*; edit chrome in components/EditMode.css).
 *
 * Themes MAY still override any derived token by including it in their tokens map;
 * the per-theme value wins over the derived default. The set below documents which
 * keys we recognize, but missing keys are fine — color-mix fills in.
 */
export const THEMABLE_TOKENS = [
  // Primary (recommended for every theme)
  "bg",
  "bg-soft",
  "text",
  "muted",
  "accent",
  "accent-glow",
  "green",
  // Optional explicit overrides for surfaces (otherwise derived)
  "card",
  "card-hover",
  "border",
  "border-hover",
  "nav-glass",
  "panel-glass",
  // Optional typography override — themes may swap the body font (e.g. terminal)
  "font",
] as const;

export type ThemeTokenKey = (typeof THEMABLE_TOKENS)[number];
export type ThemeTokens = Partial<Record<ThemeTokenKey, string>>;

/** Slug used when no theme is saved in localStorage. */
export const DEFAULT_THEME_SLUG = "github-light";

/** localStorage key for the user's persisted choice. */
export const THEME_STORAGE_KEY = "rithvik-theme";
/** localStorage: the current look's accent colour, resolved (DesignProvider writes it, the mock interview reads it). */
export const ACCENT_KEY = "rithvik-accent";

/** Rithvik Dark — primary palette only; surfaces derive in CSS. */
export const DEFAULT_DARK_TOKENS: ThemeTokens = {
  bg:            "#08080e",
  "bg-soft":     "#0d0d16",
  text:          "#eeeef6",
  muted:         "#82829a",
  accent:        "#c2305e",
  "accent-glow": "rgba(194,48,94,0.22)",
  green:         "#4ade80",
};

/** Rithvik Light — primary palette only; surfaces derive in CSS. */
export const DEFAULT_LIGHT_TOKENS: ThemeTokens = {
  bg:            "#fafaf7",
  "bg-soft":     "#f3f1ed",
  text:          "#0e0b0a",
  muted:         "#6a655f",
  accent:        "#c2305e",
  "accent-glow": "rgba(194,48,94,0.14)",
  green:         "#16a34a",
};

/** Rithvik Terminal — green-on-black matrix style; swaps the body font to mono. */
export const DEFAULT_TERMINAL_TOKENS: ThemeTokens = {
  bg:            "#001a00",
  "bg-soft":     "#002a00",
  text:          "#00ff41",
  muted:         "#008f24",
  accent:        "#39ff14",
  "accent-glow": "rgba(57,255,20,0.28)",
  green:         "#39ff14",
  font:          "var(--mono)",
};

/** GitHub Light — the default theme; tokens mirror themes_add_editor_themes.sql. */
export const DEFAULT_GITHUB_LIGHT_TOKENS: ThemeTokens = {
  bg:            "#ffffff",
  "bg-soft":     "#f6f8fa",
  text:          "#1f2328",
  muted:         "#656d76",
  accent:        "#0969da",
  "accent-glow": "rgba(9,105,218,0.18)",
  green:         "#1a7f37",
};

/** Fallback theme list used if the themes table is empty (migration not run). */
export const FALLBACK_THEMES: Theme[] = [
  {
    id: "fallback-github-light",
    slug: "github-light",
    name: "GitHub Light",
    tokens: DEFAULT_GITHUB_LIGHT_TOKENS as Record<string, string>,
    sort_order: 0,
    published: true,
    created_at: "",
    updated_at: "",
  },
  {
    id: "fallback-light",
    slug: "rithvik-light",
    name: "Rithvik Light",
    tokens: DEFAULT_LIGHT_TOKENS as Record<string, string>,
    sort_order: 1,
    published: true,
    created_at: "",
    updated_at: "",
  },
  {
    id: "fallback-dark",
    slug: "rithvik-dark",
    name: "Rithvik Dark",
    tokens: DEFAULT_DARK_TOKENS as Record<string, string>,
    sort_order: 10,
    published: true,
    created_at: "",
    updated_at: "",
  },
  {
    id: "fallback-terminal",
    slug: "rithvik-terminal",
    name: "Rithvik Terminal",
    tokens: DEFAULT_TERMINAL_TOKENS as Record<string, string>,
    sort_order: 11,
    published: true,
    created_at: "",
    updated_at: "",
  },
];

const SLUG_RE = /^[a-z0-9-]+$/;
// Colors, lengths, var()/calc(), font stacks. Excludes ; { } < > \ @ so a value can't leave its declaration.
const VALUE_RE = /^[a-zA-Z0-9#%.,()\s\-_+/'"]+$/;

/** True if a token value is safe to interpolate into a <style> block. */
function isSafeTokenValue(v: unknown): v is string {
  return typeof v === "string" && VALUE_RE.test(v) && !/url\s*\(/i.test(v);
}

/** Converts a tokens map to a CSS rule body, skipping any invalid key or value. */
export function tokensToCss(tokens: Record<string, string>): string {
  return Object.entries(tokens)
    .filter(([key, value]) => SLUG_RE.test(key) && isSafeTokenValue(value))
    .map(([key, value]) => `  --${key}: ${value};`)
    .join("\n");
}

/** Builds the full <style> body for every theme as data-theme selectors; themes with an invalid slug are skipped. */
export function buildThemeStyleSheet(themes: Theme[]): string {
  return themes
    .filter((t) => SLUG_RE.test(t.slug))
    .map((t) => `:root[data-theme="${t.slug}"] {\n${tokensToCss(t.tokens)}\n}`)
    .join("\n\n");
}
