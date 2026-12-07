import PhotoPreviewImage from "@components/PhotoPreview/PhotoPreviewImage";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { API_FOLDER } from "@helpers/config";
import { buildImageUrl } from "@helpers/assetImage";
import PhotoPickerModal from "@components/PhotoPickerModal";
import PhotoEditorialDialog from "@components/PhotoEditorialDialog";
import PlaylistDropdown from "@components/PlaylistDropdown";
import {
  AdminMasterDetail, AdminListPane, AdminObjectList, AdminObjectListItem,
  AdminDetailPane, AdminPanel, AdminButton, AdminNotice, AdminDialog, AdminFullScreenOverlay,
} from "@components/AdminLayout";
import "./admin-articles.css";

const DRAFT_FROM_PLAYLIST_URL = `${API_FOLDER}/v2/admin/articles/draft-from-playlist.php`;
const LIST_URL = `${API_FOLDER}/v2/admin/articles/list.php`;
const GET_URL = `${API_FOLDER}/v2/admin/articles/get.php`;
const AI_IMPORT_URL = `${API_FOLDER}/v2/admin/articles/ai-import.php`;
const AI_EXPORT_URL = `${API_FOLDER}/v2/admin/articles/ai-export.php`;
const PREVIEW_URL = `${API_FOLDER}/v2/admin/articles/preview.php`;
const SOURCE_PLAYLIST_URL = `${API_FOLDER}/v2/admin/articles/source-playlist.php`;
const SAVE_URL = `${API_FOLDER}/v2/admin/articles/save.php`;
const DELETE_URL = `${API_FOLDER}/v2/admin/articles/delete.php`;
const CTA_PAGES_LIST_URL = `${API_FOLDER}/v2/admin/cta-groups/list.php`;
const ArticleContent = lazy(() => import("@pages/ArticlePage").then(({ ArticleContent }) => ({ default: ArticleContent })));

const emptyArticle = {
  id: null,
  type: "colorfix",
  status: "draft",
  title: "",
  handle: "",
  dek: "",
  kicker: "",
  hero_inset_asset_id: "",
  hero_inset_positions: { desktop: "bottom-right", tablet: "bottom-right", phone: "bottom-right" },
  slug: "",
  meta_description: "",
  hero_asset_id: "",
  hero_mobile_asset_id: "",
  cta_overrides: "",
  featured: false,
  published_at: "",
  tags: [],
  sections: [],
};

async function requestAiImport(action, articleId, document, revision) {
  const response = await fetch(AI_IMPORT_URL, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, article_id: articleId, document, revision }),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "AI import failed.");
  return result;
}

const sectionKindOptions = [
  { value: "text", label: "Text", help: "Text only" },
  { value: "image", label: "Image", help: "Image only" },
  { value: "image_text", label: "Image + Text", help: "Image and text" },
  { value: "header", label: "Header", help: "Heading only" },
  { value: "list", label: "List", help: "Bullet list from body lines" },
  { value: "embed", label: "Embed", help: "Raw embed HTML" },
  { value: "cta", label: "CTA", help: "Callout text" },
  { value: "palette_link", label: "Palette Link", help: "Palette reference" },
];
const articleTypes = ["colorfix", "theme", "guide"];

function normalizeSectionForEditor(section = {}) {
  const hasImage = Number(section.asset_id) > 0;
  const hasBody = String(section.body || "").trim() !== "";
  const rawKind = String(section.kind || "text");
  const kind = rawKind === "image" && hasImage && hasBody ? "image_text" : rawKind;
  return {
    ...section,
    editor_key: section.editor_key || `section-${section.id ?? "new"}-${Math.random().toString(36).slice(2, 10)}`,
    kind,
    asset_id: section.asset_id || "",
    palette_id: section.palette_id || "",
    caption: section.caption || "",
    body: section.body || "",
    heading: section.heading || "",
    heading_level: section.heading_level || "h2",
  };
}

const insetCornerOptions = ["top-left", "top-right", "bottom-left", "bottom-right"];
function normalizeInsetPositions(value) {
  let parsed = value;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed); } catch { parsed = {}; }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) parsed = {};
  return Object.fromEntries(["desktop", "tablet", "phone"].map((device) => [
    device, insetCornerOptions.includes(parsed[device]) ? parsed[device] : "bottom-right"
  ]));
}

function kindUsesImage(kind) {
  return kind === "image" || kind === "image_text";
}

function kindUsesBody(kind) {
  return kind === "text" || kind === "image_text" || kind === "embed" || kind === "cta" || kind === "list" || kind === "palette_link";
}

function slugify(value = "") {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || `article-${Date.now()}`
  );
}

export default function AdminArticlesPage() {
  const navigate = useNavigate();
  const [articles, setArticles] = useState([]);
  const [searchText, setSearchText] = useState("");
  const [form, setForm] = useState(emptyArticle);
  const [ctaPages, setCtaPages] = useState([]);
  const [ctaPagesError, setCtaPagesError] = useState("");
  const [photoPickerTarget, setPhotoPickerTarget] = useState(null);
  const [editorialPhoto, setEditorialPhoto] = useState(null);
  const [showEditor, setShowEditor] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [markExportMode, setMarkExportMode] = useState("full");
  const [editorialExportMode, setEditorialExportMode] = useState("full");
  const [deleting, setDeleting] = useState(false);
  const [playlistDialogOpen, setPlaylistDialogOpen] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState("");
  const [draftLoading, setDraftLoading] = useState(false);
  const [existingDraft, setExistingDraft] = useState(null);
  const [sourcePlaylistId, setSourcePlaylistId] = useState(null);
  const savedSnapshotRef = useRef(JSON.stringify(emptyArticle));
  const savedSourceRef = useRef(null);
  const aiImportFileRef = useRef(null);
  const [aiImport, setAiImport] = useState(null);
  const [preview, setPreview] = useState(null);
  const previewRequest = useRef(null);
  const activeEditorRef = useRef(null);
  activeEditorRef.current = { form, sourcePlaylistId };

  function confirmDiscard() {
    return (JSON.stringify(form) === savedSnapshotRef.current && sourcePlaylistId === savedSourceRef.current)
      || window.confirm("Discard unsaved article changes?");
  }

  const visibleArticles = useMemo(() => {
    const normalize = (value) => String(value || "").normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
    const query = normalize(searchText);
    return query ? articles.filter((item) =>
      normalize(`${item.handle || ""} ${item.title || ""} ${item.slug || ""}`).includes(query)
    ) : articles;
  }, [articles, searchText]);

  useEffect(() => {
    loadArticles();
    loadCtaPages();
    return () => previewRequest.current?.abort();
  }, []);

  async function loadArticles() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      params.set("_", Date.now().toString());

      const res = await fetch(`${LIST_URL}?${params.toString()}`, { credentials: "include" });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      const data = JSON.parse(text);
      if (!data?.ok) throw new Error(data?.error || "Failed to load articles");
      setArticles(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setError(err?.message || "Failed to load articles");
    } finally {
      setLoading(false);
    }
  }

  async function loadCtaPages() {
    try {
      const res = await fetch(`${CTA_PAGES_LIST_URL}?_=${Date.now()}`, { credentials: "include" });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(data?.error || "Failed to load CTA pages");
      const items = Array.isArray(data.items) ? data.items : Object.values(data.items || {});
      items.sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
      setCtaPages(items);
      setCtaPagesError("");
    } catch (err) {
      setCtaPagesError(err.message || "Failed to load CTA pages");
    }
  }

  async function loadArticle(id, skipGuard = false) {
    if (!skipGuard && !confirmDiscard()) return;
    setError("");
    try {
      const res = await fetch(`${GET_URL}?id=${id}&_=${Date.now()}`, { credentials: "include" });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      const data = JSON.parse(text);
      if (!data?.ok) throw new Error(data?.error || "Failed to load article");
      const item = data.item || {};
      setShowEditor(true);
      const nextForm = {
        id: item.id || null,
        type: item.type || "colorfix",
        status: item.status || "draft",
        title: item.title || "",
        handle: item.handle || "",
        dek: item.dek || "",
        kicker: item.kicker || "",
        hero_inset_asset_id: item.hero_inset_asset_id || "",
        hero_inset_positions: normalizeInsetPositions(item.hero_inset_positions),
        slug: item.slug || "",
        meta_description: item.meta_description || "",
        hero_asset_id: item.hero_asset_id || "",
        hero_mobile_asset_id: item.hero_mobile_asset_id || "",
        cta_overrides: item.cta_overrides || "",
        featured: !!item.featured,
        published_at: item.published_at || "",
        tags: Array.isArray(item.tags) ? item.tags : [],
        tagsText: Array.isArray(item.tags)
          ? item.tags.map((tag) => tag.slug || tag.name).filter(Boolean).join(", ")
          : "",
        sections: Array.isArray(item.sections) ? item.sections.map(normalizeSectionForEditor) : [],
      };
      const association = await fetch(`${SOURCE_PLAYLIST_URL}?article_id=${encodeURIComponent(item.id)}&_=${Date.now()}`, { credentials: "include" });
      const associationResult = await association.json();
      if (!association.ok || !associationResult?.ok) {
        throw new Error(associationResult?.error || "Could not load source playlist association.");
      }
      const playlistId = associationResult.playlist_id ? String(associationResult.playlist_id) : "";
      setAiImport(null);
      savedSnapshotRef.current = JSON.stringify(nextForm);
      savedSourceRef.current = playlistId;
      setForm(nextForm);
      setSourcePlaylistId(playlistId);
    } catch (err) {
      setError(err?.message || "Failed to load article");
    }
  }

  function handleNewArticle() {
    if (!confirmDiscard()) return;
    const nextForm = { ...emptyArticle, tagsText: "" };
    setAiImport(null);
    savedSnapshotRef.current = JSON.stringify(nextForm);
    setForm(nextForm);
    savedSourceRef.current = "";
    setSourcePlaylistId("");
    setShowEditor(true);
  }

  function openPlaylistDialog() {
    if (!confirmDiscard()) return;
    setError("");
    setSelectedPlaylistId("");
    setExistingDraft(null);
    setPlaylistDialogOpen(true);
  }

  async function requestPlaylistDraft(confirmedOverwrite = false) {
    const res = await fetch(DRAFT_FROM_PLAYLIST_URL, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playlist_id: Number(selectedPlaylistId),
        overwrite_confirmed: confirmedOverwrite,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `Draft request failed (HTTP ${res.status}).`);
    }
    return data;
  }

  async function createFromPlaylist(confirmedOverwrite = false) {
    if (!selectedPlaylistId || draftLoading) return;
    setDraftLoading(true);
    setError("");
    setStatus("");
    try {
      const data = await requestPlaylistDraft(confirmedOverwrite);
      if (data.existing_article && !confirmedOverwrite) {
        setExistingDraft(data.existing_article);
        setPlaylistDialogOpen(false);
        return;
      }
      if (!data.draft || !Array.isArray(data.draft.sections)) {
        throw new Error("The server did not return an article draft.");
      }
      const draft = data.draft;
      let next;
      if (confirmedOverwrite) {
        if (!existingDraft?.id || Number(data.existing_article?.id) !== Number(existingDraft.id)) {
          throw new Error("The article association changed. Select the playlist again.");
        }
        // Fetch the saved article to preserve its ID, REX-linked slug, tags,
        // status, hero insets and other metadata. Regenerate editorial fields only.
        const res = await fetch(`${GET_URL}?id=${existingDraft.id}&_=${Date.now()}`, { credentials: "include" });
        const original = await res.json();
        if (!res.ok || !original?.ok || !original.item) {
          throw new Error(original?.error || "Could not load the existing article.");
        }
        const item = original.item;
        const previous = {
          id: item.id, type: item.type || "colorfix", status: item.status || "draft",
          title: item.title || "", handle: item.handle || "", dek: item.dek || "",
          kicker: item.kicker || "", slug: item.slug || "",
          meta_description: item.meta_description || "",
          hero_asset_id: item.hero_asset_id || "",
          hero_inset_asset_id: item.hero_inset_asset_id || "",
          hero_inset_positions: normalizeInsetPositions(item.hero_inset_positions),
          hero_mobile_asset_id: item.hero_mobile_asset_id || "",
          cta_overrides: item.cta_overrides || "", featured: !!item.featured,
          published_at: item.published_at || "",
          tags: Array.isArray(item.tags) ? item.tags : [],
          tagsText: Array.isArray(item.tags) ? item.tags.map(tag => tag.slug || tag.name).filter(Boolean).join(", ") : "",
          sections: Array.isArray(item.sections) ? item.sections.map(normalizeSectionForEditor) : [],
        };
        // Saved version stays the discard baseline. No database write occurs until Save.
        savedSnapshotRef.current = JSON.stringify(previous);
        savedSourceRef.current = String(selectedPlaylistId);
        next = {
          ...previous,
          title: draft.title || previous.title,
          dek: draft.dek ?? previous.dek,
          kicker: draft.kicker ?? previous.kicker,
          hero_asset_id: draft.hero_asset_id || previous.hero_asset_id,
          sections: draft.sections.map(normalizeSectionForEditor),
        };
      } else {
        next = {
          ...emptyArticle,
          type: draft.type || "colorfix",
          title: draft.title || "",
          handle: draft.handle || "",
          dek: draft.dek || "",
          kicker: draft.kicker || "",
          hero_asset_id: draft.hero_asset_id || "",
          slug: draft.slug || slugify(draft.title || ""),
          meta_description: draft.meta_description || "",
          tagsText: "",
          sections: draft.sections.map(normalizeSectionForEditor),
        };
        savedSnapshotRef.current = JSON.stringify({ ...emptyArticle, tagsText: "" });
        savedSourceRef.current = "";
      }
      setAiImport(null);
      setForm(next);
      setSourcePlaylistId(String(selectedPlaylistId));
      setShowEditor(true);
      setPlaylistDialogOpen(false);
      setExistingDraft(null);
      setStatus(confirmedOverwrite
        ? "Fresh draft loaded over the existing article. Changes are NOT saved until you click Save."
        : "Working draft assembled. Review the sections and Save when ready.");
    } catch (err) {
      setError(err?.message || "Draft generation failed.");
    } finally {
      setDraftLoading(false);
    }
  }

  function parseCtaOverrides(raw) {
    try {
      const value = typeof raw === "string" ? JSON.parse(raw || "{}") : raw;
      return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  }

  const ctaSettings = parseCtaOverrides(form.cta_overrides);
  const ctaPageValue = Object.hasOwn(ctaSettings, "_cta_group_id")
    ? String(ctaSettings._cta_group_id || 0)
    : Object.hasOwn(ctaSettings, "_cta_ids") ? "legacy" : "auto";

  function selectCtaPage(value) {
    setForm((prev) => {
      const settings = { ...parseCtaOverrides(prev.cta_overrides) };
      delete settings._cta_ids;
      delete settings._cta_group_id;
      if (value !== "auto") settings._cta_group_id = Number(value);
      return { ...prev, cta_overrides: JSON.stringify(settings) };
    });
  }

  async function handleAiImport(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setStatus("");
    if (!form.id || form.status !== "draft") {
      setError("AI import is available only for a saved draft.");
      return;
    }
    if ((!aiImport && JSON.stringify(form) !== savedSnapshotRef.current) || sourcePlaylistId !== savedSourceRef.current) {
      setError("Save or discard your current edits before importing AI copy.");
      return;
    }
    setSaving(true);
    try {
      if (file.size > 1024 * 1024) throw new Error("article.json is unexpectedly large (over 1 MB).");
      const imported = JSON.parse(await file.text());
      if (editorialExportMode === "gaps_only" && imported?.export_mode !== "gaps_only") {
        throw new Error("The response is missing its Gaps Only mode. Use the article.json returned from the Gaps Only package.");
      }
      const { preview } = await requestAiImport("preview", form.id, imported);
      if (activeEditorRef.current.form !== form || activeEditorRef.current.sourcePlaylistId !== sourcePlaylistId) return;
      const { fields, sections, changes, revision } = preview;
      if (!aiImport && !Object.values(changes).some(Boolean)) {
        setStatus("The imported article contains no editorial changes.");
        return;
      }
      const sectionSummary = `${changes.added} added, ${changes.removed} removed, ${changes.edited} edited, ${changes.moved} reordered`;
      if (!window.confirm(
        `Load AI edits for article #${form.id}?\n\nArticle fields edited: ${changes.fields}\nSections: ${sectionSummary}\n\n` +
        (aiImport ? "This replaces the unsaved editorial copy in your editor. " : "") +
        "You can review and refine the edits in this editor. Click Save to update the draft."
      )) return;
      setAiImport({
        revision,
        exportMode: preview.export_mode,
        sourceRevision: preview.source_revision,
        headingLevels: Object.fromEntries(sections.filter((section) => section.id).map((section) => [section.id, section.heading_level ?? null])),
      });
      const existing = new Map(form.sections.map((section) => [Number(section.id), section]));
      setForm({
        ...form,
        title: fields.title,
        dek: fields.dek ?? "",
        meta_description: fields.meta_description ?? "",
        ...(Object.hasOwn(fields, "kicker") ? { kicker: fields.kicker ?? "" } : {}),
        sections: sections.map((section) => {
          const prior = existing.get(section.id);
          return {
            ...normalizeSectionForEditor({ ...prior, ...section, caption: prior?.caption ?? section.caption }),
            kind: section.kind,
          };
        }),
      });
      setStatus(`AI edits loaded. Sections: ${sectionSummary}. Review and Save to update the draft.`);
    } catch (err) {
      setError(err instanceof SyntaxError ? "Invalid JSON. Select the revised article.json file." : (err?.message || "Import failed."));
    } finally {
      setSaving(false);
    }
  }

  function closePreview() {
    previewRequest.current?.abort();
    setPreview(null);
  }

  async function openPreview() {
    previewRequest.current?.abort();
    const controller = new AbortController();
    previewRequest.current = controller;
    setPreview({ loading: true });
    try {
      const sections = orderedSections(form);
      const draft = buildPayload(form, sections);
      const savedSections = new Map(JSON.parse(savedSnapshotRef.current).sections.map((section) => [
        section.editor_key, section,
      ]));
      draft.sections.forEach((section, index) => {
        const current = sections[index];
        const savedCaption = savedSections.get(current.editor_key)?.caption || "";
        if (kindUsesImage(section.kind) && (current.caption || "") !== savedCaption) {
          section.caption = current.caption || "";
        } else {
          delete section.caption;
        }
      });
      draft.source_playlist_id = sourcePlaylistId ? Number(sourcePlaylistId) : null;
      const response = await fetch(PREVIEW_URL, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok || !data?.ok || !data.item) {
        throw new Error(data?.error || "Unable to build the article preview.");
      }
      if (!controller.signal.aborted) setPreview({ item: data.item });
    } catch (error) {
      if (!controller.signal.aborted) setPreview({ error: error.message || "Unable to build the article preview." });
    }
  }

  async function handlePublication() {
    if (!form.id || saving || aiImport) return;
    setSaving(true);
    setError("");
    try {
      const action = form.status === "published" ? "unpublish" : "publish";
      const response = await fetch(`${API_FOLDER}/v2/admin/articles/publication.php`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ article_id: form.id, action }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "Publication failed.");
      // Keep unsaved editorial fields intact; publication applies to the saved version.
      setForm(prev => ({ ...prev, status: result.item.status, published_at: result.item.published_at || "" }));
      const saved = JSON.parse(savedSnapshotRef.current || "{}");
      savedSnapshotRef.current = JSON.stringify({ ...saved, status: result.item.status, published_at: result.item.published_at || "" });
      await loadArticles();
      setStatus(action === "publish" ? "Saved article published." : "Article unpublished.");
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  async function handleSave(toMark = false) {
    if (saving) return;
    setStatus("");
    setError("");
    if (!form.title.trim()) {
      setError("Title is required.");
      return;
    }
    if (!form.slug.trim()) {
      setError("Slug is required.");
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload(form);
      let savedId;
      if (aiImport) {
        const saved = JSON.parse(savedSnapshotRef.current);
        const allowed = new Set(["title", "dek", "meta_description", "sections"]);
        const gaps = aiImport.exportMode === "gaps_only";
        if (gaps) allowed.add("kicker");
        if (sourcePlaylistId !== savedSourceRef.current ||
            Object.keys(saved).some((key) => !allowed.has(key) && JSON.stringify(form[key]) !== JSON.stringify(saved[key]))) {
          throw new Error("Restore the article settings you changed, then save the imported editorial edits first.");
        }
        const sections = orderedSections(form).map((section) => ({
          ...(section.id && Number.isSafeInteger(Number(section.id)) ? { id: Number(section.id) } : {}),
          kind: section.kind,
          heading: section.heading || null,
          heading_level: gaps && section.id && section.heading_level === "h2" && aiImport.headingLevels[section.id] === null
            ? null : section.heading_level || null,
          body: section.body || null,
          asset_id: section.asset_id || null,
          palette_id: section.palette_id || null,
        }));
        const result = await requestAiImport("save", form.id, {
          id: form.id, title: form.title, dek: form.dek, meta_description: form.meta_description, sections,
          ...(gaps ? {
            export_mode: aiImport.exportMode, editorial_revision: aiImport.revision,
            source_revision: aiImport.sourceRevision, kicker: form.kicker || null,
          } : {}),
        }, aiImport.revision);
        savedId = result.article_id || form.id;
        setStatus("Editorial changes saved to the draft.");
      } else {
        payload.source_playlist_id = sourcePlaylistId ? Number(sourcePlaylistId) : null;
        const res = await fetch(SAVE_URL, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) throw new Error(data?.error || "Save failed.");
        savedId = data.article_id || form.id;
        setStatus("Article saved.");
      }
      if (!savedId) throw new Error("The save did not return an article ID.");
      if (toMark) {
        navigate("/admin/mark", { state: { articleHandoff: { articleId: savedId, exportMode: markExportMode } } });
        return;
      }
      await loadArticles();
      await loadArticle(savedId, true);
    } catch (err) {
      setError(err?.message || "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!form.id) return;
    if (form.status === "published") {
      setError("Unpublish before deleting.");
      return;
    }
    if (!window.confirm("Delete this article?")) return;
    setStatus("");
    setError("");
    setDeleting(true);
    try {
      const res = await fetch(DELETE_URL, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: form.id }),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      const data = JSON.parse(text);
      if (!data?.ok) throw new Error(data?.error || "Delete failed");
      setStatus("Article deleted.");
      const nextForm = { ...emptyArticle, tagsText: "" };
      setAiImport(null);
      savedSnapshotRef.current = JSON.stringify(nextForm);
      savedSourceRef.current = "";
      setSourcePlaylistId("");
      setForm(nextForm);
      setShowEditor(false);
      await loadArticles();
    } catch (err) {
      setError(err?.message || "Delete failed");
    } finally {
      setDeleting(false);
    }
  }

  async function handleDuplicateById(articleId) {
    if (!confirmDiscard()) return;
    setStatus("");
    setError("");
    try {
      const res = await fetch(`${GET_URL}?id=${articleId}&_=${Date.now()}`, {
        credentials: "include",
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      const data = JSON.parse(text);
      if (!data?.ok) throw new Error(data?.error || "Failed to load article");
      const item = data.item || {};
      const copySlug = `${item.slug || "article"}-copy-${Date.now()}`;
      const payload = buildPayload({
        ...item,
        id: null,
        status: "draft",
        slug: copySlug,
        published_at: null,
      });
      const saveRes = await fetch(SAVE_URL, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const saveText = await saveRes.text();
      if (!saveRes.ok) throw new Error(`HTTP ${saveRes.status}: ${saveText.slice(0, 200)}`);
      const saveData = JSON.parse(saveText);
      if (!saveData?.ok) throw new Error(saveData?.error || "Duplicate failed");
      const newId = saveData.article_id;
      setStatus("Article duplicated.");
      await loadArticles();
      if (newId) await loadArticle(newId, true);
    } catch (err) {
      setError(err?.message || "Duplicate failed");
    }
  }

  function handleDuplicateCurrent() {
    if (!form.id && !confirmDiscard()) return;
    if (form.id) {
      handleDuplicateById(form.id);
    } else {
      const copySlug = `${form.slug || "article"}-copy-${Date.now()}`;
      setForm((prev) => ({
        ...prev,
        id: null,
        status: "draft",
        slug: copySlug,
        published_at: "",
      }));
      setShowEditor(true);
      setStatus("Duplicate ready. Review and save.");
    }
  }

  function handleAddSection() {
    const nextSort =
      form.sections.length > 0
        ? Math.max(...form.sections.map((section) => Number(section.sort_order) || 0)) + 1
        : 0;
    const newSection = {
      id: `tmp-${Date.now()}`,
      editor_key: `section-tmp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      sort_order: `${nextSort}.0`,
      kind: "text",
      heading: "",
      heading_level: "h2",
      body: "",
      caption: "",
      asset_id: "",
      palette_id: "",
    };
    setForm((prev) => ({ ...prev, sections: [...prev.sections, newSection] }));
  }

  function handleRemoveSection(editorKey) {
    setForm((prev) => ({
      ...prev,
      sections: prev.sections.filter((section) => section.editor_key !== editorKey),
    }));
  }

  function handleSectionChange(editorKey, changes) {
    setForm((prev) => ({
      ...prev,
      sections: prev.sections.map((section) =>
        section.editor_key === editorKey ? normalizeSectionForEditor({ ...section, ...changes }) : section
      ),
    }));
  }

  function openPhotoEditorial(photoId, imageUrl = "") {
    const id = Number(photoId);
    if (!Number.isInteger(id) || id <= 0) return;
    setEditorialPhoto({ photoLibraryId: id, imageUrl });
  }

  function openHeroPhotoPicker() {
    setPhotoPickerTarget({ type: "hero" });
  }

  function openHeroInsetPhotoPicker() {
    setPhotoPickerTarget({ type: "hero_inset" });
  }

  function openHeroMobilePhotoPicker() {
    setPhotoPickerTarget({ type: "hero_mobile" });
  }

  function openSectionPhotoPicker(editorKey) {
    setPhotoPickerTarget({ type: "section", sectionId: editorKey });
  }

  function handlePickPhoto(picked) {
    if (!picked?.photo_library_id) return;
    const nextId = String(picked.photo_library_id);
    if (photoPickerTarget?.type === "hero") {
      setForm((prev) => ({ ...prev, hero_asset_id: nextId }));
    } else if (photoPickerTarget?.type === "hero_inset") {
      setForm((prev) => ({ ...prev, hero_inset_asset_id: nextId }));
    } else if (photoPickerTarget?.type === "hero_mobile") {
      setForm((prev) => ({ ...prev, hero_mobile_asset_id: nextId }));
    } else if (photoPickerTarget?.type === "section" && photoPickerTarget?.sectionId != null) {
      handleSectionChange(photoPickerTarget.sectionId, { asset_id: nextId });
    }
    setPhotoPickerTarget(null);
  }

  function orderedSections(article) {
    const sections = Array.isArray(article.sections) ? article.sections : [];
    return sections.map((section, index) => ({ section, index, sort: Number(section.sort_order) }))
      .sort((a, b) => {
        if (Number.isNaN(a.sort)) return Number.isNaN(b.sort) ? a.index - b.index : 1;
        if (Number.isNaN(b.sort)) return -1;
        return a.sort - b.sort || a.index - b.index;
      })
      .map(({ section }) => section);
  }

  function buildPayload(article, sections = orderedSections(article)) {
    const tagsText = article.tagsText || "";
    const tagSlugs = tagsText
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    const tags = tagSlugs.map((slug) => ({
      slug: slugify(slug),
      name: slug
        .split(/[-\s]+/)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" "),
    }));

    return {
      id: article.id || null,
      type: article.type || "colorfix",
      title: article.title || "",
      handle: (article.handle || "").trim(),
      dek: article.dek || "",
      kicker: article.kicker || "",
      hero_inset_asset_id: article.hero_inset_asset_id ? Number(article.hero_inset_asset_id) : null,
      hero_inset_positions: normalizeInsetPositions(article.hero_inset_positions),
      slug: article.slug || "",
      meta_description: article.meta_description || "",
      hero_asset_id: article.hero_asset_id ? Number(article.hero_asset_id) : null,
      hero_mobile_asset_id: article.hero_mobile_asset_id ? Number(article.hero_mobile_asset_id) : null,
      cta_overrides: article.cta_overrides || "",
      featured: !!article.featured,
      tags,
      sections: sections.map((section, idx) => {
        const kind = section.kind || "text";
        const sectionPayload = {
          sort_order: idx,
          kind,
          heading: section.heading || null,
          heading_level: section.heading_level || null,
          body: kindUsesBody(kind) ? section.body || null : null,
          caption: kindUsesImage(kind) ? section.caption || null : null,
          asset_id: kindUsesImage(kind) && section.asset_id ? Number(section.asset_id) : null,
          palette_id: kind === "palette_link" && section.palette_id ? Number(section.palette_id) : null,
        };
        if (typeof section.id === "number") {
          sectionPayload.id = section.id;
        }
        return sectionPayload;
      }),
    };
  }

  return (
    <div className="admin-articles">
      {error && <AdminNotice variant="danger">{error}</AdminNotice>}
      {status && <AdminNotice variant="success">{status}</AdminNotice>}
      <input type="file" accept=".json,application/json" ref={aiImportFileRef} onChange={handleAiImport}
        style={{ display: "none" }} aria-label="Select revised article.json" />
      {preview && (
        <AdminFullScreenOverlay modal className="admin-articles__preview" ariaLabel="Draft preview" onClose={closePreview}>
          <div className="admin-articles__preview-toolbar">
            <AdminButton type="button" variant="secondary" onClick={closePreview}>Back to editor</AdminButton>
            <span>Draft preview</span>
          </div>
          <div className="admin-articles__preview-body">
            {preview.error ? <p className="admin-articles__preview-status" role="alert">{preview.error}</p> : (
              <Suspense fallback={<p className="admin-articles__preview-status" role="status">Loading preview…</p>}>
                {preview.item
                  ? <ArticleContent item={preview.item} adminPreview interactive={false} />
                  : <p className="admin-articles__preview-status" role="status">Loading preview…</p>}
              </Suspense>
            )}
          </div>
        </AdminFullScreenOverlay>
      )}

      <AdminDialog
        open={playlistDialogOpen}
        title="Create From Playlist"
        onClose={() => { if (!draftLoading) setPlaylistDialogOpen(false); }}
        dismissOnBackdrop={!draftLoading}
        actions={[
          {
            key: "cancel",
            label: "Cancel",
            variant: "secondary",
            disabled: draftLoading,
            onClick: () => setPlaylistDialogOpen(false),
          },
          {
            key: "go",
            label: draftLoading ? "Assembling…" : "Go",
            disabled: !selectedPlaylistId || draftLoading,
            onClick: () => createFromPlaylist(false),
          },
        ]}
      >
        <PlaylistDropdown
          label="Playlist"
          placeholder="Search by playlist handle…"
          selectedId={selectedPlaylistId}
          onSelect={(id) => setSelectedPlaylistId(id)}
          disabled={draftLoading}
        />
      </AdminDialog>

      <AdminDialog
        open={!!existingDraft}
        title="Article Already Exists"
        onClose={() => { if (!draftLoading) setExistingDraft(null); }}
        dismissOnBackdrop={!draftLoading}
        actions={[
          {
            key: "cancel", label: "Cancel", variant: "secondary",
            disabled: draftLoading, onClick: () => setExistingDraft(null),
          },
          {
            key: "open", label: "Open Existing", variant: "secondary",
            disabled: draftLoading,
            onClick: async () => {
              const id = existingDraft?.id;
              setExistingDraft(null);
              if (id) await loadArticle(id, true);
            },
          },
          {
            key: "overwrite", label: draftLoading ? "Assembling…" : "Overwrite Draft",
            variant: "danger", disabled: draftLoading,
            onClick: () => createFromPlaylist(true),
          },
        ]}
      >
        <p><strong>This article already exists.</strong> Overwrite with a fresh draft?</p>
        <p>Existing editorial copy and sections will be replaced in the editor. The article ID and permanent link will be preserved. Nothing changes in the database until you click Save.</p>
        {existingDraft?.status === "published" && <AdminNotice variant="warning">This article is already published. Saving a replacement will change its live content.</AdminNotice>}
      </AdminDialog>

      <AdminMasterDetail
        storageKey="admin-articles-list-width"
        selectedId={showEditor ? form.id : null}
        list={
          <AdminListPane
            title="Articles"
            searchValue={searchText}
            onSearchChange={setSearchText}
            searchPlaceholder="Search articles"
          >
            {loading ? <div className="admin-articles__loading">Loading…</div> : (
              <AdminObjectList>
                {visibleArticles.map((item) => (
                  <AdminObjectListItem
                    key={item.id}
                    id={item.id}
                    title={item.handle || item.title || "Untitled article"}
                    meta={[...(item.handle ? [item.title || "Untitled article"] : []), `${item.type || "—"} · ${item.status === "published" ? "Published" : "Draft"}`]}
                    selected={showEditor && String(form.id) === String(item.id)}
                    onSelect={() => loadArticle(item.id)}
                  />
                ))}
                {!visibleArticles.length && <div className="admin-articles__empty">No articles found.</div>}
              </AdminObjectList>
            )}
          </AdminListPane>
        }
        detail={
          <AdminDetailPane
            ariaLabel="Article editor"
            title={showEditor ? (form.id ? `Edit Article #${form.id}` : "New Article") : "Article Editor"}
            actions={<div className="admin-articles__editor-actions">
              <AdminButton type="button" onClick={handleNewArticle}>New</AdminButton>
              <AdminButton type="button" variant="secondary" onClick={openPlaylistDialog}>Create From Playlist</AdminButton>
              {showEditor && <>
                 {/* <AdminButton type="button" variant="secondary" onClick={handleDuplicateCurrent}>Duplicate</AdminButton>
            form.id &&*/} <AdminButton type="button" variant="secondary" onClick={openPreview}>Preview</AdminButton>
                {form.id && form.status === "draft" && <>
                  <select className="admin-field__control" aria-label="ARTICLES AI export mode" value={editorialExportMode}
                    onChange={(event) => setEditorialExportMode(event.target.value)} disabled={saving}>
                    <option value="full">Full</option>
                    <option value="gaps_only">Gaps Only</option>
                  </select>
                  <AdminButton type="button" variant="secondary" disabled={saving}
                    onClick={() => { window.location.href = `${AI_EXPORT_URL}?${new URLSearchParams({ id: form.id, mode: editorialExportMode })}`; }}>
                    Export for AI
                  </AdminButton>
                </>}
                {form.id && form.status === "draft" && (
                  <AdminButton type="button" variant="secondary" disabled={saving} onClick={() => aiImportFileRef.current?.click()}>Import AI Copy</AdminButton>
                )}
                <AdminButton type="button" onClick={() => handleSave()} disabled={saving}>{saving ? "Saving…" : "Save"}</AdminButton>
                <select className="admin-field__control" aria-label="MARK export mode" value={markExportMode}
                  onChange={(event) => setMarkExportMode(event.target.value)} disabled={saving}>
                  <option value="full">Full</option>
                  <option value="gaps_only">Gaps Only</option>
                </select>
                <AdminButton type="button" variant="secondary" onClick={() => handleSave(true)} disabled={saving}>To MARK</AdminButton>
                <AdminButton type="button" disabled={!form.id || saving || !!aiImport} onClick={handlePublication} title="Applies to the saved article. Save editorial changes first.">{form.status === "published" ? "Unpublish" : "Publish saved article"}</AdminButton>
                <AdminButton type="button" variant="danger" onClick={handleDelete}
                  disabled={!form.id || form.status === "published" || deleting}>
                  {deleting ? "Deleting…" : "Delete"}
                </AdminButton>
              </>}
            </div>}
          >
            {!showEditor ? (
              <div className="admin-articles__empty">Select an article to edit, or create a new one.</div>
            ) : (
              <div className="admin-articles__editor-content">
                <AdminPanel title="Article details">
                  <div className="admin-articles__details">
                    <div className="admin-articles__details-group">
                      <div className="admin-articles__details-group-title">Article identity</div>
                      <div className="admin-articles__source-playlist">
                        <div className="admin-articles__source-control">
                          <PlaylistDropdown
                            label="Source Playlist (optional)"
                            placeholder="Find a playlist by handle…"
                            selectedId={sourcePlaylistId || ""}
                            onSelect={(id) => setSourcePlaylistId(id || "")}
                            disabled={saving}
                          />
                          <AdminButton type="button" variant="secondary" disabled={saving || !sourcePlaylistId}
                            onClick={() => setSourcePlaylistId("")}>Clear link</AdminButton>
                        </div>
                        <div className="admin-articles__source-help">Leave blank for an independent article. Changing this link does not regenerate the article.</div>
                      </div>
                      <div className="admin-articles__details-grid admin-articles__details-grid--identity">
                        <label>Handle (internal)
                          <input type="text" maxLength={100} value={form.handle || ""}
                            onChange={(e) => setForm((prev) => ({ ...prev, handle: e.target.value }))}
                            placeholder="e.g. Holbein — Hermann von Wedigh" />
                        </label>
                        <label>Title
                          <input type="text" value={form.title}
                            onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))} />
                        </label>
                        <label className="admin-articles__details-wide">Slug
                          <div className="admin-articles__slug">
                            <input type="text" value={form.slug}
                              onChange={(e) => setForm((prev) => ({ ...prev, slug: e.target.value }))} />
                            <button type="button"
                              onClick={() => setForm((prev) => ({ ...prev, slug: slugify(prev.title) }))}>Generate</button>
                          </div>
                        </label>
                      </div>
                    </div>

                    <div className="admin-articles__details-group">
                      <div className="admin-articles__details-group-title">Editorial</div>
                      <div className="admin-articles__details-grid admin-articles__details-grid--editorial">
                        <label className="admin-articles__details-wide">Dek
                          <input type="text" value={form.dek || ""}
                            onChange={(e) => setForm((prev) => ({ ...prev, dek: e.target.value }))}
                            placeholder="Short subtitle" />
                        </label>
                        <label>Kicker
                          <input type="text" value={form.kicker || ""}
                            onChange={(e) => setForm((prev) => ({ ...prev, kicker: e.target.value }))}
                            placeholder="Editorial series label" />
                        </label>
                        <label>Type
                          <select value={form.type}
                            onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value }))}>
                            {[...new Set([form.type, ...articleTypes].filter(Boolean))].map((type) => (
                              <option key={type} value={type}>{type}</option>
                            ))}
                          </select>
                        </label>
                        <label className="admin-articles__details-full">Meta Description
                          <textarea rows={3} value={form.meta_description || ""}
                            onChange={(e) => setForm((prev) => ({ ...prev, meta_description: e.target.value }))} />
                        </label>
                      </div>
                    </div>

                    <div className="admin-articles__details-group">
                      <div className="admin-articles__details-group-title">Images</div>
                      <div className="admin-articles__details-grid admin-articles__details-grid--images">
                        <label>Hero Image ID
                          <div className="admin-articles__asset-row">
                            <input type="number" value={form.hero_asset_id || ""}
                              onChange={(e) => setForm((prev) => ({ ...prev, hero_asset_id: e.target.value }))} />
                            <button type="button" onClick={openHeroPhotoPicker}>Find</button>
                            {Number(form.hero_asset_id) > 0 && (
                              <button type="button" onClick={() => openPhotoEditorial(form.hero_asset_id)}>Edit Editorial</button>
                            )}
                          </div>
                        </label>
                        <label>Inset Photo ID (optional)
                          <div className="admin-articles__asset-row">
                            <input type="number" value={form.hero_inset_asset_id || ""}
                              onChange={(e) => setForm((prev) => ({ ...prev, hero_inset_asset_id: e.target.value }))} />
                            <button type="button" onClick={openHeroInsetPhotoPicker}>Find</button>
                            {Number(form.hero_inset_asset_id) > 0 && (
                              <button type="button" onClick={() => openPhotoEditorial(form.hero_inset_asset_id)}>Edit Editorial</button>
                            )}
                            {form.hero_inset_asset_id && (
                              <button type="button" onClick={() => setForm((prev) => ({ ...prev, hero_inset_asset_id: "" }))}>Clear</button>
                            )}
                          </div>
                        </label>
                        <label>Mobile Hero Image ID
                          <div className="admin-articles__asset-row">
                            <input type="number" value={form.hero_mobile_asset_id || ""}
                              onChange={(e) => setForm((prev) => ({ ...prev, hero_mobile_asset_id: e.target.value }))} />
                            <button type="button" onClick={openHeroMobilePhotoPicker}>Find</button>
                            {Number(form.hero_mobile_asset_id) > 0 && (
                              <button type="button" onClick={() => openPhotoEditorial(form.hero_mobile_asset_id)}>Edit Editorial</button>
                            )}
                          </div>
                        </label>
                      </div>
                      {form.hero_inset_asset_id && (
                        <div className="admin-articles__inset-settings">
                          <div className="admin-articles__details-group-title">Inset positioning</div>
                          <div className="admin-articles__details-grid admin-articles__details-grid--positions">
                            {["desktop", "tablet", "phone"].map((device) => (
                              <label key={device}>
                                {device.charAt(0).toUpperCase() + device.slice(1)} Inset Corner
                                <select value={normalizeInsetPositions(form.hero_inset_positions)[device]}
                                  onChange={(e) => setForm((prev) => ({ ...prev, hero_inset_positions: {
                                    ...normalizeInsetPositions(prev.hero_inset_positions), [device]: e.target.value
                                  } }))}>
                                  {insetCornerOptions.map((corner) => (
                                    <option key={corner} value={corner}>{corner.replace("-", " ")}</option>
                                  ))}
                                </select>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="admin-articles__details-group admin-articles__details-group--publication">
                      <div className="admin-articles__details-group-title">Publication</div>
                      <div className="admin-articles__publication-row">
                        <div className="admin-articles__publication-item">
                          <span className="admin-articles__publication-label">Status</span>
                          <span>{form.status === "published" ? "Published" : "Draft"}</span>
                        </div>
                        {form.published_at && (
                          <div className="admin-articles__publication-item">
                            <span className="admin-articles__publication-label">First published</span>
                            <span>{form.published_at}</span>
                          </div>
                        )}
                        <label className="admin-articles__checkbox admin-articles__featured-toggle">
                          <input type="checkbox" checked={!!form.featured}
                            onChange={(e) => setForm((prev) => ({ ...prev, featured: e.target.checked }))} />
                          Featured article
                        </label>
                      </div>
                    </div>
                  </div>
                </AdminPanel>
                <AdminPanel title="Calls to action">
                  <label className="admin-articles__field">
                    CTA Page
                    <select aria-label="CTA Page" value={ctaPageValue} onChange={(event) => selectCtaPage(event.target.value)}>
                      <option value="auto">Automatic (article default)</option>
                      <option value="0">None</option>
                      {ctaPageValue === "legacy" && <option value="legacy" disabled>Existing individual selection — choose a CTA Page to replace</option>}
                      {Number(ctaPageValue) > 0 && !ctaPages.some((page) => Number(page.id) === Number(ctaPageValue)) && (
                        <option value={ctaPageValue}>CTA Page #{ctaPageValue} (unavailable)</option>
                      )}
                      {ctaPages.map((page) => (
                        <option key={page.id} value={String(page.id)}>{page.label} — #{page.id}</option>
                      ))}
                    </select>
                  </label>
                  {ctaPagesError && <AdminNotice variant="danger">{ctaPagesError}</AdminNotice>}
                  <p>The selected page supplies its current group of CTAs. Save the article to apply changes.</p>

                </AdminPanel>
                <AdminPanel title="Classification">
          <label className="admin-articles__field">
            Tags (comma separated)
            <input
              type="text"
              value={form.tagsText || ""}
            onChange={(e) => setForm((prev) => ({ ...prev, tagsText: e.target.value }))}
            placeholder="door, exterior, adobe"
          />
        </label>

                </AdminPanel>
                <AdminPanel title="Sections">
          <div className="admin-articles__sections">
            <div className="admin-articles__sections-header">
              <h3>Sections</h3>
              <button type="button" onClick={handleAddSection}>
                Add Section
              </button>
            </div>

            {form.sections.map((section) => (
              <div key={section.editor_key} className="admin-articles__section-card">
                {(() => {
                  const usesImage = kindUsesImage(section.kind);
                  const usesBody = kindUsesBody(section.kind);
                  const usesPalette = section.kind === "palette_link";
                  return (
                    <>
                <div className="admin-articles__section-row">
                  <label>
                    Sort
                    <input
                      type="number"
                      step="0.1"
                      value={section.sort_order ?? 0}
                      onChange={(e) =>
                        handleSectionChange(section.editor_key, { sort_order: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Kind
                    <select
                      value={section.kind || "text"}
                      onChange={(e) =>
                        handleSectionChange(section.editor_key, { kind: e.target.value })
                      }
                    >
                      {sectionKindOptions.map((kind) => (
                        <option key={kind.value} value={kind.value}>
                          {kind.label} ({kind.help})
                        </option>
                      ))}
                    </select>
                  </label>
                  {usesImage && (
                    <label>
                      Photo Library ID
                      <div className="admin-articles__asset-row">
                        <input
                          type="number"
                          value={section.asset_id || ""}
                          onChange={(e) =>
                            handleSectionChange(section.editor_key, { asset_id: e.target.value })
                          }
                        />
                        <button type="button" onClick={() => openSectionPhotoPicker(section.editor_key)}>
                          Find
                        </button>
                      </div>
                    </label>
                  )}
                  {usesPalette && (
                    <label>
                      Palette ID
                      <input
                        type="number"
                        value={section.palette_id || ""}
                        onChange={(e) =>
                          handleSectionChange(section.editor_key, { palette_id: e.target.value })
                        }
                      />
                    </label>
                  )}
                </div>
                <div className="admin-articles__heading-row">
                  <label className="admin-articles__heading-field">
                    Heading
                    <input
                      type="text"
                      value={section.heading || ""}
                      onChange={(e) =>
                        handleSectionChange(section.editor_key, { heading: e.target.value })
                      }
                    />
                  </label>
                  <label className="admin-articles__heading-level">
                    Heading Level
                    <select
                      value={section.heading_level || "h2"}
                      onChange={(e) =>
                        handleSectionChange(section.editor_key, { heading_level: e.target.value })
                      }
                    >
                      {["h1", "h2", "h3", "h4", "h5", "h6"].map((level) => (
                        <option key={level} value={level}>
                          {level.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {usesBody && (
                  <label>
                    {section.kind === "list" ? "List Items" : "Body"}
                    <textarea
                      rows={6}
                      value={section.body || ""}
                      onChange={(e) =>
                        handleSectionChange(section.editor_key, { body: e.target.value })
                      }
                    />
                  </label>
                )}
                {usesImage && Number(section.asset_id) > 0 && (
                  <div className="admin-articles__cta-item">
                    <div className="admin-articles__cta-title">Current image</div>
                    <div className="admin-articles__cta-meta">
                      {section.asset?.photo_library_id || section.asset_id}
                    </div>
                    <div className="admin-articles__photo-editorial-row">
                      {section.asset?.rel_path ? (
                        <PhotoPreviewImage
                          src={buildImageUrl(section.asset.rel_path, section.asset.updated_at || null)}
                          alt={section.asset.alt_text || section.heading || ""}
                          style={{ maxWidth: "220px", borderRadius: "12px" }}
                        />
                      ) : (
                        <span className="admin-articles__photo-pending">Image preview not loaded</span>
                      )}
                      <button type="button" onClick={() => openPhotoEditorial(
                        section.asset_id,
                        section.asset?.rel_path
                          ? buildImageUrl(section.asset.rel_path, section.asset.updated_at || null)
                          : ""
                      )}>Edit Editorial</button>
                    </div>
                  </div>
                )}
                {usesImage && (
                  <label>
                    Caption
                    <input
                      type="text"
                      value={section.caption || ""}
                      onChange={(e) =>
                        handleSectionChange(section.editor_key, { caption: e.target.value })
                      }
                    />
                  </label>
                )}
                <div className="admin-articles__section-actions">
                  <button
                    type="button"
                    className="admin-articles__danger"
                    onClick={() => handleRemoveSection(section.editor_key)}
                  >
                    Remove
                  </button>
                  <button type="button" className="admin-articles__save-inline" onClick={() => handleSave()}>
                    Save
                  </button>
                </div>
                    </>
                  );
                })()}
              </div>
            ))}

            {!form.sections.length && (
              <div className="admin-articles__empty">No sections yet.</div>
            )}
            <div className="admin-articles__sections-footer">
              <button type="button" onClick={handleAddSection}>
                Add Section
              </button>
            </div>
          </div>
                </AdminPanel>
              </div>
            )}
          </AdminDetailPane>
        }
      />

      <PhotoEditorialDialog
        open={editorialPhoto != null}
        photoLibraryId={editorialPhoto?.photoLibraryId || null}
        imageUrl={editorialPhoto?.imageUrl || ""}
        onClose={() => setEditorialPhoto(null)}
        onSaved={() => setStatus(`Photo #${editorialPhoto?.photoLibraryId} editorial saved in PHOTOS.`)}
      />

      <PhotoPickerModal
        open={photoPickerTarget != null}
        title="Pick Article Photo"
        onClose={() => setPhotoPickerTarget(null)}
        onPick={handlePickPhoto}
      />
    </div>
  );
}
