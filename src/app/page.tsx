import { buildMetadata } from "@/lib/metadata";
import { profile } from "@/data/profile";
import { homeCopy } from "@/data/copy";
import { recentPublications } from "@/data/publications";
import PublicationEntry from "@/components/PublicationEntry";

export const metadata = buildMetadata({
  title: "Bernardo Rivas",
  description:
    "Bernardo Rivas is a postdoctoral fellow in mathematics at the University of Toledo, working on nonlinear dynamics, Conley theory, hybrid and data-driven systems, and computer-assisted proofs.",
  path: "/",
  ogType: "profile",
});

export default function Home() {
  return (
    <main id="main-content" tabIndex={-1}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(profile.jsonLd) }}
      />
      <div className="wrap page home-page">
        {/* The portrait and contact row live in the persistent sidebar. */}
        <h1 className="page-title">{homeCopy.h1}</h1>
        <p className="page-intro">{homeCopy.intro}</p>
        <ul className="interest-list">
          {homeCopy.interests.map((item) => (
            <li key={item.label}>
              <strong>{item.label}:</strong> {item.description}
            </li>
          ))}
        </ul>
        <p className="page-intro">{homeCopy.bio}</p>

        <section aria-labelledby="recent-title">
          <h2 className="group-head" id="recent-title">{homeCopy.recentHeading}</h2>
          <div className="entries">
            {recentPublications.map((e, index) => (
              <PublicationEntry
                key={e.id}
                entry={e}
                railLabel={
                  index === 0 || e.year !== recentPublications[index - 1]?.year
                    ? e.year
                    : null
                }
              />
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
