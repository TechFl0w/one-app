import { describe, expect, it } from "vitest";
import { isDark, themeModeScript } from "./mode";

describe("theme mode", () => {
  it("follows the system only in system mode", () => {
    expect(isDark("system", true)).toBe(true);
    expect(isDark("system", false)).toBe(false);
    expect(isDark("light", true)).toBe(false);
    expect(isDark("dark", false)).toBe(true);
  });
  it("keeps public pages light", () => {
    expect(themeModeScript).toContain('"/book/"');
    expect(() => new Function(themeModeScript)).not.toThrow();
  });
});
