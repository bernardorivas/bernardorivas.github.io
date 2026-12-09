import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Home from "@/app/page";
import Research from "@/app/research/page";
import { homeCopy } from "@/data/copy";
import { researchPublicationGroups, researchPublications, recentPublications } from "@/data/publications";
import { talks } from "@/data/talks";

describe("home", () => {
  it("renders the landing intro, itemized interests, and bio", () => {
    const markup = renderToStaticMarkup(createElement(Home));
    expect(markup).toContain(homeCopy.intro);
    expect(markup).toContain('<ul class="interest-list">');
    for (const item of homeCopy.interests) {
      expect(markup).toContain(`<strong>${item.label}:</strong>`);
      expect(markup).toContain(item.description);
    }
    expect(markup).toContain(homeCopy.bio);
  });
});

describe("publications", () => {
  it("has ten research entries", () => {
    expect(researchPublications).toHaveLength(10);
  });
  it("lists every paper exactly once", () => {
    const ids = researchPublications.map(e => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("groups public papers by year and leaves unfinished work undated", () => {
    expect(researchPublicationGroups.map(group => group.title)).toEqual(["2026", "2024", "In preparation"]);
    for (const group of researchPublicationGroups.filter(group => /^\d{4}$/.test(group.title))) {
      for (const entry of group.publications) expect(entry.year).toBe(group.title);
    }
    expect(researchPublicationGroups[0].publications.map(entry => entry.id)).toEqual([
      "submitted-equivariant",
      "prep-attractor",
      "prep-latent",
      "pub-learned",
      "pub-hybrid",
      "pub-boolean",
    ]);
    expect(researchPublicationGroups[1].publications.map(entry => entry.id)).toEqual(["pub-global"]);
    expect(researchPublicationGroups[0].publications[0]).toEqual({
      id: "submitted-equivariant",
      title: "An Equivariant Approach to Topological Dynamics",
      url: "https://arxiv.org/abs/2611.37198",
      authors: "B. Rivas, K. Iwasaki, R. Vasudevan",
      year: "2026",
      arxivId: "2611.37198",
    });
    expect(researchPublicationGroups[2].publications.every(entry => entry.year === undefined)).toBe(true);
  });
  it("renders the Research entries under their configured year or status", () => {
    const markup = renderToStaticMarkup(createElement(Research));
    const articles = [...markup.matchAll(/<article\b[^>]*aria-labelledby="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)];
    const rails = articles.map(([, id, body]) => [id, /<div class="rail">([^<]*)<\/div>/.exec(body)?.[1]]);
    expect(rails).toEqual(researchPublicationGroups.flatMap(group =>
      group.publications.map((entry, index) => [entry.id, index === 0 ? group.title : ""]),
    ));

    const equivariant = articles.find(([, id]) => id === "submitted-equivariant")?.[2];
    expect(equivariant).toContain('<h3 class="title" id="submitted-equivariant"><a href="https://arxiv.org/abs/2611.37198">An Equivariant Approach to Topological Dynamics</a></h3>');
    expect(equivariant).toContain('<span class="author-self">B. Rivas</span>, K. Iwasaki, R. Vasudevan');
    expect(equivariant).toContain('<a href="https://arxiv.org/abs/2611.37198">arXiv:2611.37198</a>');
  });
  it("keeps arXiv ids verbatim (including future-dated ones)", () => {
    const ids = researchPublications.map(e => e.arxivId).filter(Boolean);
    expect(ids.sort()).toEqual(["2412.11078", "2606.14925", "2606.18501", "2609.01509", "2610.15123", "2611.37198"]);
  });
  it("links the published L4DC paper to its PMLR record, not to arXiv", () => {
    const learned = researchPublications.find(e => e.id === "pub-learned")!;
    expect(learned.authors).toBe("B. Rivas, W. Kalies, K. Iwasaki, A. Bloch, M. Ghaffari");
    expect(learned.url).toBe("https://proceedings.mlr.press/v331/rivas26a.html");
    expect(learned.arxivId).toBeUndefined();
    expect(learned.links).toContainEqual({
      label: "paper",
      href: "https://proceedings.mlr.press/v331/rivas26a.html",
    });
  });
  it("promotes the completed latent-space paper to an arXiv preprint", () => {
    const latent = researchPublications.find(e => e.id === "prep-latent")!;
    expect(latent.title).toBe("Characterizing High-dimensional Dynamics by Combinatorial-Topological Methods on a Latent Space");
    expect(latent.authors).toBe("P. Bailon, M. Gameiro, B. Gelb, W. Kalies, M. Kramar, K. Mischaikow, B. Rivas, E. Vieira");
    expect(latent.year).toBe("2026");
    expect(latent.url).toBe("https://arxiv.org/abs/2609.01509");
    expect(latent.arxivId).toBe("2609.01509");
    expect(latent.links).toContainEqual({ label: "code", href: "https://github.com/begelb/latent_dynamics/tree/paper" });
  });
  it("marks in-preparation entries only through their group heading", () => {
    const prep = researchPublicationGroups.find(group => group.title === "In preparation")!.publications;
    expect(prep).toHaveLength(3);
    for (const e of prep) {
      expect(e.venue).toBeUndefined();
      expect(e.year).toBeUndefined();
      expect(e.arxivId).toBeUndefined();
      expect(e.url).toBeUndefined();
    }
  });
  it("shows 3 recent papers on the landing page, each linking to the paper", () => {
    expect(recentPublications.map(e => e.id)).toEqual(["submitted-equivariant", "prep-attractor", "prep-latent"]);
    for (const e of recentPublications) expect(e.url).toBeTruthy();
  });
});

describe("talks", () => {
  it("is a single list of 15, newest first", () => {
    expect(talks).toHaveLength(15);
    const years = talks.map(t => Number(t.year));
    expect(years).toEqual([...years].sort((a, b) => b - a));
    expect(talks.filter(t => t.year === "2025").map(t => t.id)).toEqual([
      "talk-topology-regulation",
      "talk-systems-biology",
      "talk-grn-dynamics",
      "talk-network-dynamics",
    ]);
  });
  it("lists upcoming talks first, so they share one rail label", () => {
    const upcoming = talks.map(t => Boolean(t.upcoming));
    expect(upcoming).toEqual([...upcoming].sort((a, b) => Number(b) - Number(a)));
    expect(talks.filter(t => t.upcoming).map(t => t.id)).toEqual(["talk-hybrid-ds27", "talk-hybrid-global"]);
  });
  it("uses the middle-dot separator in venues", () => {
    for (const t of talks) expect(t.venue).toContain("·");
  });
});
