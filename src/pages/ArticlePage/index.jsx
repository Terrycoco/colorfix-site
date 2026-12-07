import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import CTASection from "@components/CTASection";
import { buildCtaHandlers, getCtaKey } from "@helpers/ctaActions";
import "./ArticleCtas.css";
import { API_FOLDER } from "@helpers/config";
import ArticleContainer from "./ArticleContainer";
import ArticleHero from "./ArticleHero";
import ANATrack from "@ANA/ANATrack";
import ArticleInspiration from "./ArticleInspiration";
import ArticlePalette from "./ArticlePalette";
import ArticleRoomStudy from "./ArticleRoomStudy";
import ArticleFinalThoughts from "./ArticleFinalThoughts";
import ArticleComparison from "./ArticleComparison";
import ArticleImageText from "./ArticleImageText";
import ArticleImage from "./ArticleImage";
import ArticleText from "./ArticleText";

const GET_URL = `${API_FOLDER}/v2/articles/get.php`;
const photoId = (photo) => Number(photo?.photo_library_id ?? photo?.id ?? 0);
const isImage = (section) => section?.kind === "image" || section?.kind === "image_text";
const isArtworkSource = (section) => section?.asset?.source_type === "art";
const isInspirationHeading = (section) => /^(the\s+)?inspiration$/i.test(String(section.heading || "").trim());

/** Loads a saved article for its regular route or saved-draft view. */
export default function ArticlePage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const adminPreview = searchParams.get("admin") === "1";
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError("");
      setItem(null);
      try {
        if (!id) throw new Error("Missing article ID.");
        let resolvedId = String(id);
        if (!/^\d+$/.test(resolvedId)) {
          const aliasResponse = await fetch(`${API_FOLDER}/v2/articles/alias.php?slug=${encodeURIComponent(resolvedId)}`, {
            credentials: "include", signal: controller.signal,
          });
          if (!aliasResponse.ok) throw new Error(`Article alias request failed (HTTP ${aliasResponse.status}).`);
          const aliasResult = await aliasResponse.json();
          if (!aliasResult.ok || !aliasResult.article_id) throw new Error("Article alias not found.");
          resolvedId = String(aliasResult.article_id);
        }
        const qs = new URLSearchParams({ id: resolvedId, _: String(Date.now()) });
        if (adminPreview) qs.set("admin", "1");
        const response = await fetch(`${GET_URL}?${qs}`, {
          credentials: "include",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Article request failed (HTTP ${response.status}).`);
        const result = await response.json();
        if (!result?.ok) throw new Error(result?.error || "Article could not be loaded.");
        if (active) setItem(result.item || null);
      } catch (err) {
        if (active && err?.name !== "AbortError") setError(err?.message || "Article could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => { active = false; controller.abort(); };
  }, [id, adminPreview]);

  useEffect(() => {
    const meta = item?.metadata;
    const previousTitle = document.title;
    document.title = meta?.title || (loading ? "Loading article…" : "Article unavailable");
    const values = {
      description: meta?.description || "",
      robots: !adminPreview && meta ? meta.robots : "noindex,nofollow",
      "og:type": "article", "og:title": meta?.title || "", "og:description": meta?.description || "",
      "og:url": adminPreview ? "" : meta?.canonical || "", "og:image": meta?.image || "",
      "twitter:card": meta?.image ? "summary_large_image" : "summary",
      "twitter:title": meta?.title || "", "twitter:description": meta?.description || "",
      "twitter:image": meta?.image || "", "article:published_time": meta?.published_time || "",
    };
    const nodes = Object.entries(values).map(([key, value]) => {
      const attr = key.startsWith("og:") || key.startsWith("article:") ? "property" : "name";
      let node = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!node) { node = document.createElement("meta"); node.setAttribute(attr, key); document.head.append(node); }
      const previous = node.getAttribute("content");
      node.setAttribute("content", value);
      return [node, previous];
    });
    let canonical = document.head.querySelector('link[rel="canonical"]');
    const previousCanonical = canonical?.getAttribute("href");
    if (!canonical) { canonical = document.createElement("link"); canonical.rel = "canonical"; document.head.append(canonical); }
    if (!adminPreview && meta?.canonical) canonical.href = meta.canonical;
    else canonical.removeAttribute("href");
    return () => {
      document.title = previousTitle;
      nodes.forEach(([node, previous]) => previous === null ? node.remove() : node.setAttribute("content", previous));
      if (previousCanonical) canonical.setAttribute("href", previousCanonical); else canonical.remove();
    };
  }, [item, loading, adminPreview]);

  return loading || error || !item?.article ? (
    <ArticleContainer>
      {loading ? (
        <p className="cf-article-status" role="status">Loading article…</p>
      ) : error ? (
        <p className="cf-article-status" role="alert">{error}</p>
      ) : (
        <p className="cf-article-status">Article not found.</p>
      )}
    </ArticleContainer>
  ) : (
    <ArticleContent item={item} adminPreview={adminPreview} />
  );
}

/** Shared body for the article route and the editor’s working preview. */
export function ArticleContent({ item, adminPreview = false, interactive = true }) {
  const navigate = useNavigate();
  const ctas = useMemo(() => (item?.ctas || []).map((cta) => {
    let params = cta.params || {};
    if (typeof params === "string") {
      try { params = JSON.parse(params); } catch { params = {}; }
    }
    params = params && typeof params === "object" ? params : {};
    return { ...cta, params, label: params.label ?? cta.label, variant: "secondary" };
  }).filter((cta) => cta.enabled !== false), [item]);
  const playlistCtas = ctas.filter((cta) => getCtaKey(cta) === "playlist_link");
  const ctaHandlers = useMemo(() => buildCtaHandlers({ navigate }), [navigate]);
  const handleCta = (cta) => {
    if (interactive) ctaHandlers[getCtaKey(cta)]?.(cta);
  };

  const hero = useMemo(() => {
    const article = item?.article || {};
    const sections = Array.isArray(item?.sections) ? item.sections : [];
    const images = sections.filter((s) => s?.asset?.rel_path);
    const sourcePainting = (images.find(isArtworkSource) || images.find(isInspirationHeading))?.asset || null;
    const firstRoom = images.find((s) => s.asset !== sourcePainting &&
      (s.kind === "image_text" || s.kind === "image"))?.asset || null;

    const findPhoto = (id) => {
      const wanted = Number(id);
      if (!wanted) return null;
      const candidates = [item?.hero, item?.hero_mobile, item?.hero_inset, ...images.map((s) => s.asset)];
      return candidates.find((p) => p?.rel_path && photoId(p) === wanted) || null;
    };

    // Saved article-level selections win. Don't silently substitute an unrelated
    // photograph if the API has not enriched the selected Photo Library ID yet.
    const mainId = Number(article.hero_asset_id || 0);
    const insetId = Number(article.hero_inset_asset_id || 0);
    return {
      room: mainId ? (findPhoto(mainId) || item?.hero || null) : (firstRoom || item?.hero || null),
      painting: insetId ? findPhoto(insetId) : (Object.prototype.hasOwnProperty.call(article, "hero_inset_asset_id") ? null : sourcePainting),
      positions: article.hero_inset_positions,
    };
  }, [item]);

  const sections = useMemo(() => (Array.isArray(item?.sections) ? item.sections : []), [item]);
  const photographs = sections.filter((section) => isImage(section) && Number(section.asset_id) > 0);
  const inspiration = photographs.find(isArtworkSource) || photographs.find(isInspirationHeading);
  const hasArtworkStructure = Boolean(inspiration && sections.some((section) =>
    section?.kind === "palette_link" && Number(section.palette_id) > 0
  ));
  const opening = sections[0];
  // Combine the introduction with the painting only when they are adjacent.
  const introduction = hasArtworkStructure && sections[1] === inspiration &&
    opening?.kind === "text" && !String(opening.heading || "").trim()
    ? String(opening.body || "").trim()
    : "";
  const roomSections = hasArtworkStructure
    ? photographs.filter((section) => section !== inspiration && !isArtworkSource(section))
    : [];
  const finalThoughts = hasArtworkStructure ? sections.find((section) =>
    section?.kind === "text" && /^final\s+thoughts$/i.test(String(section.heading || "").trim())
  ) : null;

  // Default editorial assembly: preserve saved order regardless of legacy article type.
  // A headed image/text section followed by an unheaded one forms a comparison.
  const editorialBlocks = useMemo(() => {
    const blocks = [];
    let roomCount = 0;
    for (let i = 0; i < sections.length; i++) {
      const section = sections[i];
      if (!section) continue;
      const next = sections[i + 1];
      const paired = !hasArtworkStructure && section.kind === "image_text" &&
        String(section.heading ?? "").trim() &&
        Number(section.asset_id) > 0 &&
        next?.kind === "image_text" &&
        !String(next.heading ?? "").trim() &&
        Number(next.asset_id) > 0;
      if (paired) {
        blocks.push({ kind: "comparison", first: section, second: next, key: section.id ?? `unsaved-${i}` });
        i++;
      } else {
        const room = hasArtworkStructure && isImage(section) && Number(section.asset_id) > 0 &&
          section !== inspiration && !isArtworkSource(section);
        blocks.push({ kind: section.kind, section, key: section.id ?? `unsaved-${i}`, roomIndex: room ? roomCount++ : -1 });
      }
    }
    return blocks;
  }, [sections, inspiration, hasArtworkStructure]);

  return (
    <ArticleContainer>
      {item.article.status === "published" && !adminPreview && <ANATrack key={item.article.id} resource={{ resource_type: "article", resource_id: Number(item.article.id) }} />}
      <ArticleHero
        title={item.article.title}
        kicker={item.article.kicker}
        dek={item.article.dek}
        room={hero.room}
        painting={hero.painting}
        insetPositions={hero.positions}
      >
        <CTASection ctas={playlistCtas} onCtaClick={handleCta} layout="inline" className="cf-article-ctas cf-article-ctas--hero" />
      </ArticleHero>
      {editorialBlocks.map(({ kind, key, section, first, second, roomIndex }, index) => {
        if (introduction && index === 0) return null;
        if (hasArtworkStructure && section === inspiration) {
          return <ArticleInspiration key={key} introduction={introduction} section={section}
            publishedAt={introduction || index === 0 ? item.article.published_at : undefined} />;
        }
        if (roomIndex >= 0) {
          return (
            <Fragment key={key}>
              {roomIndex === 0 && (
                <header className="cf-article-room-collection">
                  <h2 className="cf-article-room-collection__heading">
                    One Palette, {roomSections.length === 1 ? "One Interpretation" : `${roomSections.length} Interpretations`}
                  </h2>
                  <p className="cf-article-room-collection__dek">
                    The same colors take on different personalities depending on their proportions, placement, and which one commands attention.
                  </p>
                </header>
              )}
              <ArticleRoomStudy section={section} reverse={roomIndex % 2 === 1} />
            </Fragment>
          );
        }
        if (section && section === finalThoughts) {
          return <ArticleFinalThoughts key={key} section={section} adminPreview={adminPreview} />;
        }
        if (kind === "comparison") return <ArticleComparison key={key} before={first} after={second} />;
        if (kind === "image" || kind === "image_text") {
          const side = editorialBlocks.slice(0, index).filter((previous) => previous.kind === kind).length % 2 === 0 ? "right" : "left";
          return kind === "image"
            ? <ArticleImage key={key} section={section} align={side} />
            : <ArticleImageText key={key} section={section} floatSide={side} />;
        }
        if (kind === "text" || kind === "header" || kind === "list") {
          return <ArticleText key={key} section={section} concluding={index === editorialBlocks.length - 1}
            publishedAt={index === 0 ? item.article.published_at : undefined} />;
        }
        if (kind === "palette_link") return <ArticlePalette key={key} section={section} />;
        // Keep unsupported sections inspectable in the authenticated preview.
        return adminPreview ? <ArticleText key={key}
          section={{ heading: section?.heading || `Unsupported section: ${kind}`, body: section?.body || "" }} /> : null;
      })}
      {ctas.length > 0 ? (
        <footer className="cf-article-closing">
          <CTASection ctas={ctas} onCtaClick={handleCta} layout="inline" className="cf-article-ctas cf-article-ctas--closing" />
        </footer>
      ) : null}
    </ArticleContainer>
  );
}
