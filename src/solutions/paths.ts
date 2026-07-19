import * as os from "node:os";
import * as path from "node:path";

export function solutionRootPath(configured: string | undefined, home = os.homedir()): string {
  const value = configured?.trim() || "~/leetcode";
  if (value === "~") {
    return home;
  }
  if (value.startsWith("~/")) {
    return path.resolve(home, value.slice(2));
  }
  if (path.isAbsolute(value)) {
    return path.normalize(value);
  }
  return path.resolve(home, value);
}
