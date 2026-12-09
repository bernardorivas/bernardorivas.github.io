// Page prose. Every page opens with its content, not with a mission statement:
// one short paragraph at most, then the list of things that link straight out.

// ---------------------------------------------------------------------------
// Landing
// ---------------------------------------------------------------------------

export const homeCopy = {
  // The name lives in the sidebar on every page, so the landing heading names
  // the section instead of repeating it.
  h1: "About",
  intro:
    "My research develops theoretical and computational frameworks for the global analysis of nonlinear dynamical systems, centered on Conley theory and homological dynamics. My interests include:",
  interests: [
    {
      label: "Hybrid and discontinuous systems",
      description:
        "Conley index theory, attractor lattices, and topological data analysis for systems combining continuous flows with discrete switches, impacts, or resets, with applications to robotics and control.",
    },
    {
      label: "Data-driven and learned dynamics",
      description:
        "Reconstructing and certifying global dynamics from trajectory data through learned latent spaces, equivariant models, switched-system identification, and delay reconstruction.",
    },
    {
      label: "Gene regulatory networks",
      description:
        "Global parameter-space analysis, parameter inference, and phenotype control using combinatorial models (DSGRN) rigorously linked to continuous ODEs.",
    },
    {
      label: "Computer-assisted proofs and formalization",
      description:
        "Combining homological dynamics, rigorous numerics (such as radii-polynomial methods), Lean formalization, and AI-assisted proof workflows to turn finite computations into verified theorems.",
    },
  ],
  bio: "Since 2025, I have been a postdoctoral fellow at the University of Toledo, working with William Kalies on an AFOSR MURI in collaboration with the University of Michigan. Before that, I completed my PhD with Konstantin Mischaikow at Rutgers University, and my BS and MS at the Universidade de São Paulo.",
  recentHeading: "Recent work",
};

// ---------------------------------------------------------------------------
// Research
// ---------------------------------------------------------------------------

export const researchCopy = {
  h1: "Research",
};

// ---------------------------------------------------------------------------
// Software
// ---------------------------------------------------------------------------

export const softwareCopy = {
  h1: "Software",
  intro:
    "Topological tools provide a way to describe the global behavior of a dynamical system without tracking every trajectory in detail. The goal is to identify attractors and recurrent structure, understand how they are connected, and determine which conclusions persist under perturbation or model uncertainty.",
  projectsHeading: "Projects",
  // Grid cells carried by the time-1.3 map of the Van der Pol flow, the outer
  // approximation from padded samples as a graph on all cells, its Morse sets
  // and Morse graph (src/lib/morse-figure.ts). The earlier Lorenz + persistence
  // figure is in archive/lorenz-persistence.
  oaFigure: {
    aria:
      "Animated grid over the phase plane of the Van der Pol oscillator. A few cells move along the flow to their images under the time-1.3 map, and the grid cells covering each image are shaded. Then every cell is joined to the cells covering its image. Two groups of cells remain, one around the equilibrium and one around the periodic orbit, and they move aside as the two vertices of a Morse graph. The cells between the two groups and a copy of the second join the first; together they straighten into a disk whose boundary closes up into a sphere, while the second group shrinks to a circle, with an arrow from the sphere to the circle.",
    caption:
      "Outer approximation and Conley–Morse graph of the time-1.3 map of the Van der Pol oscillator.",
  },
};

// ---------------------------------------------------------------------------
// Talks
// ---------------------------------------------------------------------------

export const talksCopy = {
  h1: "Talks",
};

// ---------------------------------------------------------------------------
// Lean
// ---------------------------------------------------------------------------

export const leanCopy = {
  h1: "Lean",
  intro:
    "Formalization projects and course-design experiments in Lean, connecting computational dynamics and rigorous numerics with machine-verified proofs.",
  projectsHeading: "Projects",
};

// ---------------------------------------------------------------------------
// Teaching
// ---------------------------------------------------------------------------

export const teachingCopy = {
  h1: "Teaching",
};

// ---------------------------------------------------------------------------
// 404
// ---------------------------------------------------------------------------

export const notFoundCopy = {
  h1: "This page is outside the map.",
  lede: "The address may have changed, or the page may no longer exist.",
  backLabel: "Return home",
};
