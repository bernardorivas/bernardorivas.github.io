import { profile } from "@/data/profile";
import ProfileLinks from "@/components/ProfileLinks";

// Persistent identity column, present on every route. It carries the portrait
// and contact details so interior pages are reachable-from too, and it does the
// measure control that a max-width cap used to do: the prose column is narrow
// because the sidebar takes the space, not because the page is capped.
export default function Sidebar() {
  return (
    <aside className="sidebar" aria-label="Profile">
      {/* 544px wide for the 272px desktop column at 2x; 280px for the 120 to
          140px portrait of the stacked layout on tablets and phones. */}
      <img
        className="portrait"
        src="/assets/profile.jpg"
        srcSet="/assets/profile-280.jpg 280w, /assets/profile.jpg 544w"
        sizes="(max-width: 430px) 120px, (max-width: 860px) 140px, 272px"
        alt="Portrait of Bernardo Rivas"
        width={220}
        height={275}
      />
      <div className="side-id">
        <span className="side-name">{profile.name}</span>
        <span>Postdoc in Mathematics</span>
        <span>{profile.affiliation}</span>
      </div>
      <a className="side-email" href={`mailto:${profile.email}`}>{profile.email}</a>
      <ProfileLinks />
    </aside>
  );
}
