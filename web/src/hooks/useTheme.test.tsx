import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTheme } from "./useTheme.js";

const STORAGE_KEY = "zentrixpay-theme";
const originalMatchMedia = window.matchMedia;

function mockSystemPrefersDark(dark: boolean) {
  const matchMedia = vi.fn((query: string) => ({
    matches: dark && query === "(prefers-color-scheme: dark)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  window.matchMedia = matchMedia;
  return matchMedia;
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

describe("useTheme", () => {
  describe("initial theme", () => {
    it("defaults to light when nothing is stored and the system prefers light", () => {
      mockSystemPrefersDark(false);
      const { result } = renderHook(() => useTheme());
      expect(result.current.theme).toBe("light");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
    });

    it("follows the system dark preference when nothing is stored", () => {
      const matchMedia = mockSystemPrefersDark(true);
      const { result } = renderHook(() => useTheme());
      expect(result.current.theme).toBe("dark");
      expect(matchMedia).toHaveBeenCalledWith("(prefers-color-scheme: dark)");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    it("prefers a stored choice over the system preference", () => {
      mockSystemPrefersDark(true);
      localStorage.setItem(STORAGE_KEY, "light");
      const { result } = renderHook(() => useTheme());
      expect(result.current.theme).toBe("light");
    });

    it("restores a stored dark theme", () => {
      mockSystemPrefersDark(false);
      localStorage.setItem(STORAGE_KEY, "dark");
      const { result } = renderHook(() => useTheme());
      expect(result.current.theme).toBe("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    it("ignores an invalid stored value and falls back to the system preference", () => {
      mockSystemPrefersDark(true);
      localStorage.setItem(STORAGE_KEY, "purple");
      const { result } = renderHook(() => useTheme());
      expect(result.current.theme).toBe("dark");
      expect(localStorage.getItem(STORAGE_KEY)).toBe("dark");
    });

    it("falls back to light when matchMedia is unavailable", () => {
      // @ts-expect-error simulate an environment without matchMedia
      window.matchMedia = undefined;
      const { result } = renderHook(() => useTheme());
      expect(result.current.theme).toBe("light");
    });
  });

  describe("toggling", () => {
    it("switches light -> dark -> light and updates the document root", () => {
      mockSystemPrefersDark(false);
      const { result } = renderHook(() => useTheme());

      act(() => result.current.toggleTheme());
      expect(result.current.theme).toBe("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);

      act(() => result.current.toggleTheme());
      expect(result.current.theme).toBe("light");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
    });

    it("applies consecutive toggles in the same update against the latest state", () => {
      mockSystemPrefersDark(false);
      const { result } = renderHook(() => useTheme());

      act(() => {
        result.current.toggleTheme();
        result.current.toggleTheme();
      });
      expect(result.current.theme).toBe("light");
    });
  });

  describe("persistence", () => {
    it("writes the initial theme to localStorage on mount", () => {
      mockSystemPrefersDark(false);
      renderHook(() => useTheme());
      expect(localStorage.getItem(STORAGE_KEY)).toBe("light");
    });

    it("persists each toggle to localStorage", () => {
      mockSystemPrefersDark(false);
      const { result } = renderHook(() => useTheme());

      act(() => result.current.toggleTheme());
      expect(localStorage.getItem(STORAGE_KEY)).toBe("dark");

      act(() => result.current.toggleTheme());
      expect(localStorage.getItem(STORAGE_KEY)).toBe("light");
    });

    it("survives a remount (reload) with the last chosen theme", () => {
      mockSystemPrefersDark(false);
      const first = renderHook(() => useTheme());
      act(() => first.result.current.toggleTheme());
      first.unmount();

      const second = renderHook(() => useTheme());
      expect(second.result.current.theme).toBe("dark");
    });
  });
});
