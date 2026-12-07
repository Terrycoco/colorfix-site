import headingTag from "./headingTag";
import "./ArticleFinalThoughts.css";

/** Human-authored conclusion stored as a standard article text section. */
export default function ArticleFinalThoughts({ section, adminPreview = false }) {
  const body = String(section?.body ?? "").trim();
  if (!body && !section?.heading && !adminPreview) return null;

  const paragraphs = body.split(/\n\s*\n/).map((text) => text.trim()).filter(Boolean);
  const Heading = headingTag(section);
  return (
    <section className="cf-article-final" aria-labelledby="cf-article-final-heading">
      <div className="cf-article-final__inner">
        <Heading id="cf-article-final-heading" className="cf-article-final__heading">
          {section?.heading || "Final Thoughts"}
        </Heading>
        {paragraphs.length ? (
          paragraphs.map((paragraph, index) => (
            <p className="cf-article-final__paragraph" key={index}>{paragraph}</p>
          ))
        ) : adminPreview ? (
          <p className="cf-article-final__placeholder">Final Thoughts needs your commentary.</p>
        ) : null}
      </div>
    </section>
  );
}
