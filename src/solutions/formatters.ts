import * as prettier from "prettier";
import javaPlugin from "prettier-plugin-java";

export interface BundledFormatOptions {
  tabSize: number;
  insertSpaces: boolean;
}

export async function formatWithBundledFormatter(
  code: string,
  language: string,
  options: BundledFormatOptions,
): Promise<string | undefined> {
  if (language !== "java") {
    return undefined;
  }
  return prettier.format(code, {
    parser: "java",
    plugins: [javaPlugin],
    printWidth: 100,
    tabWidth: options.tabSize,
    useTabs: !options.insertSpaces,
  });
}
