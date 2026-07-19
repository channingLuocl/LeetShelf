import * as path from "node:path";

export interface SupportedLanguage {
  id: string;
  label: string;
  extension: string;
  configurationValue: string;
}

export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = [
  { id: "typescript", label: "TypeScript", extension: "ts", configurationValue: "typescript" },
  { id: "javascript", label: "JavaScript", extension: "js", configurationValue: "javascript" },
  { id: "python3", label: "Python 3", extension: "py", configurationValue: "python3" },
  { id: "java", label: "Java", extension: "java", configurationValue: "java" },
  { id: "cpp", label: "C++", extension: "cpp", configurationValue: "cpp" },
  { id: "c", label: "C", extension: "c", configurationValue: "c" },
  { id: "golang", label: "Go", extension: "go", configurationValue: "go" },
  { id: "rust", label: "Rust", extension: "rs", configurationValue: "rust" },
];

export function normalizeLanguage(value: string | undefined): string {
  if (!value) return "typescript";
  const alias = value === "go" ? "golang" : value;
  return SUPPORTED_LANGUAGES.some((language) => language.id === alias) ? alias : "typescript";
}

export function languageInfo(value: string | undefined): SupportedLanguage {
  const normalized = normalizeLanguage(value);
  return SUPPORTED_LANGUAGES.find((language) => language.id === normalized)!;
}

export function languageFromFile(filePath: string): string | undefined {
  const extension = path.extname(filePath).slice(1).toLowerCase();
  return SUPPORTED_LANGUAGES.find((language) => language.extension === extension)?.id;
}

export function solutionFileName(value: string | undefined): string {
  return `solution.${languageInfo(value).extension}`;
}
