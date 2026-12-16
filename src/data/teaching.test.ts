import { describe, it, expect } from "vitest";
import { courseGroups } from "@/data/courses";
import { projects } from "@/data/projects";

describe("teaching landing", () => {
  it("has 5 groups with 1/1/3/9/1 courses", () => {
    expect(courseGroups.map(g => g.courses.length)).toEqual([1, 1, 3, 9, 1]);
  });
  it("uses en dash in ICMC–USP group title", () => {
    expect(courseGroups[4].title).toContain("ICMC–USP");
  });
});

describe("projects", () => {
  it("keeps the five external projects and links to Studio on this site", () => {
    const external = projects.filter(p => p.id !== "project-dsgrn-studio");
    expect(external).toHaveLength(5);
    expect(projects.filter(p => p.id === "project-dsgrn-studio").map(p => p.link.href))
      .toEqual(["/dsgrn/"]);
    for (const p of external) {
      expect(p).not.toHaveProperty("role");
      expect(p.link.href).toMatch(/^https:\/\//);
    }
  });
});
