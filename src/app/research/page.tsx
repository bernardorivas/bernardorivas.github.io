import { buildMetadata } from "@/lib/metadata";
import { researchCopy } from "@/data/copy";
import { researchPublicationGroups } from "@/data/publications";
import PublicationEntry from "@/components/PublicationEntry";

export const metadata = buildMetadata({
  title: "Research — Bernardo Rivas",
  description:
    "Papers, preprints, and work in preparation by Bernardo Rivas on Conley theory, hybrid systems, regulatory networks, and learned dynamics.",
  path: "/research",
});

export default function Research() {
  return (
    <main id="main-content" tabIndex={-1}>
      <div className="wrap page">
        <h1 className="page-title">{researchCopy.h1}</h1>
        <div className="entries">
          {researchPublicationGroups.flatMap((group) =>
            group.publications.map((entry, index) => (
              <PublicationEntry
                key={entry.id}
                entry={entry}
                railLabel={index === 0 ? group.title : null}
              />
            )),
          )}
        </div>
      </div>
    </main>
  );
}
