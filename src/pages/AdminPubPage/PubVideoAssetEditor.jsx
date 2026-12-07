import { useEffect, useMemo, useState } from "react";

import {
  AdminButton,
  AdminDialog,
  AdminEditorBody,
  AdminEditorFooter,
  AdminEditorForm,
  AdminEditorImage,
  AdminEditorPane,
  AdminField,
  AdminMetaText,
  AdminNotice,
  AdminPanel,
  AdminToolbar,
} from "@components/AdminLayout";
import PubVideoPlayer from "./PubVideoPlayer";
import PubMusicEditor from "./PubMusicEditor";
import FuzzySearchColorSelect from "@components/FuzzySearchColorSelect";
import { API_FOLDER } from "@helpers/config";
import { photoThumbUrl } from "@helpers/imageThumb";


const REX_PLAYLIST_EXPERIENCES_URL =
  `${API_FOLDER}/v2/admin/rex/playlist-experiences.php`;

const COLORFIX_PUBLIC_ORIGIN =
  "https://colorfix.terrymarr.com";

const COLORFIX_HOME_URL =
  `${COLORFIX_PUBLIC_ORIGIN}/`;

const DEFAULT_YOUTUBE_THUMBNAIL_TEXT_COLOR =
  "#FFFFFF";


const VIDEO_INGREDIENT_FIELDS = {
  pin_before_after_video: [
    {
      key: "end_slide_text",
      label: "End Slide Text",
      type: "textarea",
      rows: 1,
    },
  ],

  youtube_video: [],
};


export default function PubVideoAssetEditor({
  asset,
  production,
  ingredientValues = {},
  ingredientBindings = null,
  saving = false,
  recreating = false,
  sendingToPackaging = false,
  approvalSaving = false,
  onSetApproval,
  onSave,
  onRecreate,
  onSendToPackaging,
  onPackagingComplete,
  onRefreshAssets,
  onClose,
}) {
  const [
    title,
    setTitle,
  ] = useState("");

  const [
    description,
    setDescription,
  ] = useState("");

  const [
    originalTitle,
    setOriginalTitle,
  ] = useState("");

  const [
    originalDescription,
    setOriginalDescription,
  ] = useState("");

  const [
    insideValues,
    setInsideValues,
  ] = useState({});

  const [
    originalInsideValues,
    setOriginalInsideValues,
  ] = useState({});

  const [
    successMessage,
    setSuccessMessage,
  ] = useState("");

  const [
    actionError,
    setActionError,
  ] = useState("");

  const [
    musicOpen,
    setMusicOpen,
  ] = useState(false);

  const [
    redoWarningOpen,
    setRedoWarningOpen,
  ] = useState(false);

  const [redoError, setRedoError] = useState("");

  const [
    rexLinks,
    setRexLinks,
  ] = useState({
    colorsUsedUrl: "",
    playlistUrl: "",
  });

  const [
    rexLinksLoading,
    setRexLinksLoading,
  ] = useState(false);

  const [
    rexLinksError,
    setRexLinksError,
  ] = useState("");

  /*
   * Preview cache-buster.
   *
   * PUB deliberately reuses the same durable MP4/JPEG URLs across REDO.
   * Do not depend on updated_at/checksum being present in the admin payload.
   * A fresh editor mount gets a fresh token, forcing the browser to fetch
   * the current bytes for both video and thumbnail.
   */
  const [
    previewVersion,
  ] = useState(
    () => Date.now()
  );
  const [thumbnailPhoto, setThumbnailPhoto] = useState("");
  const [thumbnailHeadline, setThumbnailHeadline] = useState("");
  const [thumbnailReceipt, setThumbnailReceipt] = useState(null);
  const [thumbnailNote, setThumbnailNote] = useState("");
  useEffect(() => {
    setThumbnailPhoto(String(production?.thumbnail?.photo_library_id || ""));
    setThumbnailHeadline(production?.thumbnail?.headline || production?.cover_headline || "");
    setThumbnailReceipt(null);
    setThumbnailNote("");
  }, [production]);

  async function saveThumbnail() {
    setThumbnailNote("");
    const result = await onSave?.({ thumbnail_override: {
      photo_library_id: Number(thumbnailPhoto) || null, headline: thumbnailHeadline,
      ...(thumbnailColorDraft !== thumbnailTextColor ? { text_color: normalizeThumbnailTextColor(thumbnailColorDraft) } : {}),
    } });
    if (!result?.thumbnail_url) {
      setThumbnailNote("The thumbnail could not be saved.");
      return;
    }
    setThumbnailReceipt(result);
    setThumbnailNote("Thumbnail rendered and ready for review.");
  }


  const assetType =
    useMemo(
      () =>
        String(
          asset?.asset_type ||
          ""
        )
          .trim()
          .toLowerCase(),
      [
        asset?.asset_type,
      ]
    );


  const ingredientFields =
    useMemo(
      () =>
        VIDEO_INGREDIENT_FIELDS[
          assetType
        ] || [],
      [
        assetType,
      ]
    );


  const isYouTubeVideo =
    assetType ===
      "youtube_video";


  const sourcePlaylistId =
    useMemo(
      () => {
        const sourceType =
          String(
            asset?.source_type ||
            ""
          )
            .trim()
            .toLowerCase();

        if (
          sourceType === "playlist"
          &&
          Number(
            asset?.source_id ||
            0
          ) > 0
        ) {
          return Number(
            asset.source_id
          );
        }

        const candidates = [
          asset?.playlist_id,
          asset?.source_playlist_id,
          ingredientValues?.playlist_id,
          ingredientValues?.source_playlist_id,
          ingredientValues?.playlist?.playlist_id,
        ];

        for (
          const candidate
          of candidates
        ) {
          const id =
            Number(
              candidate ||
              0
            );

          if (id > 0) {
            return id;
          }
        }

        return 0;
      },
      [
        asset?.source_type,
        asset?.source_id,
        asset?.playlist_id,
        asset?.source_playlist_id,
        ingredientValues,
      ]
    );


  const thumbnailTextColor =
    normalizeThumbnailTextColor(
      production?.thumbnail?.text_color || insideValues?.cover?.text_color
    );

  const [thumbnailColorDraft, setThumbnailColorDraft] = useState("#FFFFFF");

  const thumbnailTextColorPickerValue =
    useMemo(
      () =>
        thumbnailPickerValueFromHex(
          thumbnailTextColor
        ),
      [
        thumbnailTextColor,
      ]
    );


  /*
   * A field may look like outside metadata in the editor and still
   * be baked into the physical asset.
   *
   * Prefer explicit contract bindings supplied by the parent/backend.
   * Also fall back to a same-name ingredient binding when that field
   * already exists in the loaded ingredient box. This protects older
   * asset types while their contract plumbing catches up.
   */
  const effectiveIngredientBindings =
    useMemo(
      () =>
        resolveIngredientBindings(
          ingredientBindings ??
          asset?.ingredient_bindings ??
          [],
          ingredientValues
        ),
      [
        ingredientBindings,
        asset?.ingredient_bindings,
        ingredientValues,
      ]
    );


  useEffect(() => {
    const nextTitle =
      asset?.search_title ||
      "";

    const nextDescription =
      asset?.description ||
      "";


    setTitle(
      nextTitle
    );

    setDescription(
      nextDescription
    );

    setOriginalTitle(
      nextTitle
    );

    setOriginalDescription(
      nextDescription
    );


    const editable =
      buildEditableIngredientValues(
        assetType,
        ingredientFields,
        ingredientValues
      );


    setInsideValues(
      editable
    );

    setThumbnailColorDraft(normalizeThumbnailTextColor(production?.thumbnail?.text_color || editable?.cover?.text_color));

    setOriginalInsideValues(
      cloneValue(
        editable
      )
    );

    setSuccessMessage(
      ""
    );

    setActionError(
      ""
    );

    setMusicOpen(
      false
    );

    setRedoWarningOpen(
      false
    );

    setRexLinks({
      colorsUsedUrl: "",
      playlistUrl: "",
    });

    setRexLinksError(
      ""
    );
  }, [
    asset?.pub_asset_id,
    asset?.search_title,
    asset?.description,
    assetType,
    ingredientFields,
    ingredientValues,
  ]);


  useEffect(() => {
    if (
      !isYouTubeVideo
      ||
      sourcePlaylistId <= 0
    ) {
      setRexLinks({
        colorsUsedUrl: "",
        playlistUrl: "",
      });

      setRexLinksError(
        ""
      );

      return;
    }

    let cancelled =
      false;

    async function loadRexLinks() {
      setRexLinksLoading(
        true
      );

      setRexLinksError(
        ""
      );

      try {
        const params =
          new URLSearchParams({
            playlist_id:
              String(
                sourcePlaylistId
              ),

            _:
              String(
                Date.now()
              ),
          });

        const response =
          await fetch(
            `${REX_PLAYLIST_EXPERIENCES_URL}?${params.toString()}`,
            {
              credentials:
                "include",
            }
          );

        const payload =
          await response.json();

        if (
          !response.ok
          ||
          !payload?.ok
        ) {
          throw new Error(
            payload?.error ||
            "Could not load REX links."
          );
        }

        const publicExperience =
          payload?.data
            ?.experiences
            ?.public ||
          null;

        const resolved =
          resolveYouTubeDescriptionRexLinks(
            publicExperience
          );

        if (!cancelled) {
          setRexLinks(
            resolved
          );

          if (
            !resolved.colorsUsedUrl
            &&
            Number(
              publicExperience
                ?.primary_viewer_count ||
              0
            ) > 0
          ) {
            setRexLinksError(
              "Colors Used REX is not ready. Reconcile the Playlist REX graph."
            );
          }
        }
      } catch (
        error
      ) {
        if (!cancelled) {
          setRexLinks({
            colorsUsedUrl: "",
            playlistUrl: "",
          });

          setRexLinksError(
            error?.message ||
            "Could not load REX links."
          );
        }
      } finally {
        if (!cancelled) {
          setRexLinksLoading(
            false
          );
        }
      }
    }

    loadRexLinks();

    return () => {
      cancelled =
        true;
    };
  }, [
    isYouTubeVideo,
    sourcePlaylistId,
    asset?.pub_asset_id,
  ]);


  if (!asset) {
    return null;
  }


  const busy =
    saving ||
    recreating ||
    sendingToPackaging;


  /*
   * SHIPPED is terminal historical state.
   *
   * Once Dispatch succeeds, the production order is archived/deleted.
   * This editor may still display the finished asset, but it must not
   * imply that the historical record can be edited, REDO, or re-packaged.
   */
  const pipelineStage =
    String(
      asset?.pipeline_stage ||
      ""
    )
      .trim()
      .toLowerCase();

  const isShipping =
    pipelineStage ===
      "shipping";

  const isShipped =
    pipelineStage ===
      "shipped";

  const isDispatchLocked =
    isShipping ||
    isShipped;

  const editorLocked =
    busy ||
    isDispatchLocked;


  const isApproved =
    Number(
      thumbnailReceipt?.approved ?? asset?.approved ??
      0
    ) === 1;


  const approvalEditable =
    pipelineStage ===
      "created" &&
    !isDispatchLocked;


  const directIngredientChanges =
    diffTopLevel(
      originalInsideValues,
      insideValues
    );


  const metadataValues = {
    search_title:
      title,

    description:
      description,
  };


  const originalMetadataValues = {
    search_title:
      originalTitle,

    description:
      originalDescription,
  };


  const boundIngredientChanges =
    buildBoundIngredientChanges(
      effectiveIngredientBindings,
      ingredientValues,
      originalMetadataValues,
      metadataValues
    );


  const ingredientChanges =
    mergeDeep(
      directIngredientChanges,
      boundIngredientChanges
    );


  const hasIngredientChanges =
    Object.keys(
      ingredientChanges
    ).length > 0;


  const redoReasons =
    describeAllIngredientChanges(
      directIngredientChanges,
      boundIngredientChanges,
      originalInsideValues,
      insideValues,
      ingredientFields,
      effectiveIngredientBindings
    );


  function currentChanges(
    includeIngredients
  ) {
    return {
      search_title:
        title,

      description:
        description,

      /*
       * Metadata is always sent as metadata.
       *
       * If a metadata field is also bound into the Creator ingredients,
       * buildBoundIngredientChanges() mirrors its edited value into the
       * ingredient patch. That makes REDO depend on the actual dish
       * contract, not on where a control happens to appear in the UI.
       *
       * ingredient_changes is included only when the caller is
       * deliberately committing baked-in production changes.
       */
      ingredient_changes:
        includeIngredients
          ? ingredientChanges
          : {},
    };
  }

function addYouTubeSource(
  url
) {
  const value =
    String(
      url ||
      ""
    )
      .trim();

  if (!value) {
    return "";
  }

  try {
    const parsed =
      new URL(
        value,
        COLORFIX_PUBLIC_ORIGIN
      );

    parsed.searchParams.set(
      "src",
      "yt"
    );

    return parsed.toString();
  } catch {
    return value;
  }
}




function appendDescriptionLink(
  label,
  url
) {
  const cleanUrl =
    addYouTubeSource(
      url
    );

  if (
    !cleanUrl
    ||
    editorLocked
  ) {
    return;
  }

  setDescription(
    (
      current
    ) =>
      appendDescriptionLine(
        current,
        `${label}: ${cleanUrl}`
      )
  );

  setSuccessMessage(
    ""
  );

  setActionError(
    ""
  );
}


  async function handleSave(
    event
  ) {
    event.preventDefault();

    if (isDispatchLocked) {
      return;
    }

    setSuccessMessage(
      ""
    );

    setActionError(
      ""
    );


    /*
     * Any actual ingredient diff means the current physical asset
     * would become stale. Do not save yet. Ask first.
     */
    if (
      hasIngredientChanges
    ) {
      setRedoWarningOpen(
        true
      );

      return;
    }


    const result =
      await onSave?.(
        currentChanges(
          false
        )
      );


    if (
      result !== false
    ) {
      setSuccessMessage(
        "Changes saved."
      );
    }
  }


  /**
   * Commit the current order first, then REDO from durable storage.
   *
   * This method is used by:
   *   - confirmed Save & Redo after ingredient edits
   *   - the explicit Redo Video button for recipe-only testing
   */
  async function commitAndRedo() {
    if (isDispatchLocked) {
      return;
    }

    setRedoWarningOpen(
      false
    );

    setRedoError("");

    setSuccessMessage(
      ""
    );

    setActionError(
      ""
    );


    /*
     * 1. Persist the current metadata + any baked-in ingredient changes.
     *
     * REDO must always cook from the durable current order, never from
     * transient editor state.
     */
    const saved =
      await onSave?.(
        currentChanges(
          true
        )
      );


    if (
      saved === false
    ) {
      return;
    }


    /*
     * 2. Queue REDO.
     *
     * onRecreate should resolve as soon as CREATE has accepted/queued the
     * replacement asset. We do NOT wait for the physical video render.
     */
    const recreated =
      await onRecreate?.(
        asset.pub_asset_id
      );


    if (
      recreated === false || recreated?.ok === false
    ) {
      const message = recreated?.error || "The video could not be recreated.";
      setActionError(`Changes saved. Video re-creation was not queued. ${message}`);
      setRedoError(message);

      return;
    }


    /*
     * 3. The editor's work is done.
     *
     * Close immediately and refresh the asset table so the user returns
     * to the durable pipeline view and sees pipeline_stage = creating.
     *
     * Refresh is deliberately a parent responsibility because the table
     * owns the asset-list query.
     */
    onClose?.();

    await onRefreshAssets?.();
  }


  async function handleApproveAndClose() {
    if (
      isDispatchLocked ||
      !approvalEditable
    ) {
      return;
    }


    setSuccessMessage(
      ""
    );

    setActionError(
      ""
    );


    /*
     * A video with baked-in edits must be rendered again and reviewed
     * again before it can be approved. Do not approve the stale physical
     * video merely because its replacement has been queued.
     */
    if (hasIngredientChanges) {
      setActionError(
        "This video has baked-in changes. Save & Redo it, then review the new render before approving."
      );

      return;
    }


    /*
     * Final review action:
     *
     *   save current metadata
     *   approve the finished video
     *   close the editor
     */
    const saved =
      await onSave?.(
        currentChanges(
          false
        )
      );


    if (saved === false) {
      setActionError(
        "Could not save this video before approval."
      );

      return;
    }


    const result =
      await onSetApproval?.(
        asset,
        true
      );


    if (
      result === false
      ||
      result?.ok === false
    ) {
      setActionError(
        result?.error ||
        "Could not approve this video."
      );

      return;
    }


    onClose?.();

    await onRefreshAssets?.();
  }


  async function handleSendToPackaging() {
    if (isDispatchLocked) {
      return;
    }


    if (!isApproved) {
      setActionError(
        "Approve this asset before sending it to Packaging."
      );

      return;
    }

    setSuccessMessage(
      ""
    );

    setActionError(
      ""
    );


    /*
     * Do not hand a stale physical video to Package.
     *
     * If any current editor value belongs inside the Creator ingredients,
     * the existing video no longer matches the order and must be REDO first.
     */
    if (hasIngredientChanges) {
      setRedoWarningOpen(
        true
      );

      return;
    }


    /*
     * Metadata-only edits are safe to save immediately before handoff.
     */
    const saved =
      await onSave?.(
        currentChanges(
          false
        )
      );


    if (saved === false) {
      setActionError(
        "Could not save this video before Packaging."
      );

      return;
    }


    const result =
      await onSendToPackaging?.(
        asset.pub_asset_id
      );


    if (
      result === false
      ||
      result?.ok === false
    ) {
      setActionError(
        result?.error ||
        "Could not send this video to Packaging."
      );

      return;
    }

    onClose?.();
    onPackagingComplete?.(result);
  }


  return (
    <AdminEditorForm onSubmit={handleSave}>
      <AdminEditorBody layout="split">
        <AdminEditorPane kind="preview">
          <PubVideoPlayer
            src={versionedPreviewUrl(asset.url, previewVersion)}
            title={asset.search_title || "Video preview"}
          />

          {isYouTubeVideo ? (
            <AdminPanel title="Thumbnail">
              <AdminEditorImage
                src={
                  (thumbnailReceipt?.thumbnail_url || asset.thumbnail_url)
                    ? versionedPreviewUrl(thumbnailReceipt?.thumbnail_url || asset.thumbnail_url, previewVersion)
                    : ""
                }
                alt="Video thumbnail"
                placeholder="No thumbnail yet"
                variant="thumbnail"
              />
            </AdminPanel>
          ) : null}
        </AdminEditorPane>

        <AdminEditorPane kind="fields">
          <AdminField label="Title">
            <input
              className="admin-field__control admin-field__control--full"
              type="text"
              value={title}
              disabled={editorLocked}
              onChange={(event) => {
                setTitle(event.target.value);
                setSuccessMessage("");
                setActionError("");
              }}
            />
          </AdminField>

          <AdminField label="Description">
            <textarea
              className="admin-field__control admin-field__textarea"
              rows={9}
              value={description}
              disabled={editorLocked}
              onChange={(event) => {
                setDescription(event.target.value);
                setSuccessMessage("");
                setActionError("");
              }}
            />
          </AdminField>

          {isYouTubeVideo && (
            <AdminPanel title="YouTube Thumbnail">
              <AdminField label="Thumbnail photograph">
                <select className="admin-field__control" value={thumbnailPhoto} disabled={editorLocked}
                  onChange={event => setThumbnailPhoto(event.target.value)}>
                  <option value="">Use playlist cover</option>
                  {production?.thumbnail_photos?.map(photo => (
                    <option key={photo.photo_library_id} value={photo.photo_library_id}>
                      {photo.title} · #{photo.photo_library_id}
                    </option>
                  ))}
                </select>
              </AdminField>
              {thumbnailPhoto && <AdminEditorImage
                src={photoThumbUrl(thumbnailPhoto, 320, 80, "", "original")}
                alt="Selected thumbnail photograph" variant="thumbnail" />}
              <AdminField label="Thumbnail headline">
                <input className="admin-field__control" value={thumbnailHeadline} maxLength={120}
                  disabled={editorLocked} onChange={event => setThumbnailHeadline(event.target.value)} />
              </AdminField>
              <AdminField label="Thumbnail text color">
                <FuzzySearchColorSelect value={thumbnailTextColorPickerValue} compact autoFocus={false}
                  preventAutoFocus showLabel={false} mobileBreakpoint={0}
                  onSelect={color => setThumbnailColorDraft(normalizeThumbnailTextColor(
                    color ? colorObjectToHex(color) : DEFAULT_YOUTUBE_THUMBNAIL_TEXT_COLOR
                  ))} />
              </AdminField>
              <AdminField label="Thumbnail text color hex">
                <input className="admin-field__control" type="text" aria-label="Thumbnail text color hex"
                  value={thumbnailColorDraft} maxLength={7} disabled={editorLocked}
                  onChange={event => setThumbnailColorDraft(event.target.value.toUpperCase())} />
              </AdminField>
              <AdminButton type="button" variant="secondary" disabled={editorLocked || !asset.thumbnail_url
                || !/^#?[0-9A-F]{6}$/.test(thumbnailColorDraft)
                || (thumbnailPhoto && !thumbnailHeadline.trim())} onClick={saveThumbnail}>Render Thumbnail</AdminButton>
              {thumbnailNote && <AdminNotice>{thumbnailNote}</AdminNotice>}
            </AdminPanel>
          )}
          {isYouTubeVideo ? (
            <AdminToolbar compact>
              <AdminButton
                type="button"
                size="sm"
                variant={
                  rexLinks.colorsUsedUrl &&
                  descriptionHasUrl(description, rexLinks.colorsUsedUrl)
                    ? "success"
                    : "secondary"
                }
                disabled={
                  editorLocked ||
                  rexLinksLoading ||
                  !rexLinks.colorsUsedUrl ||
                  descriptionHasUrl(description, rexLinks.colorsUsedUrl)
                }
                title={
                  rexLinks.colorsUsedUrl
                    ? "Append the current Public Colors Used REX URL."
                    : rexLinksLoading
                      ? "Loading Colors Used REX..."
                      : "No ready Colors Used REX for this Playlist."
                }
                onClick={() =>
                  appendDescriptionLink("Colors Used", rexLinks.colorsUsedUrl)
                }
              >
                {
                  rexLinks.colorsUsedUrl &&
                  descriptionHasUrl(description, rexLinks.colorsUsedUrl)
                    ? "✓ Colors Used"
                    : "+ Colors Used"
                }
              </AdminButton>

              <AdminButton
                type="button"
                size="sm"
                variant={
                  rexLinks.playlistUrl &&
                  descriptionHasUrl(description, rexLinks.playlistUrl)
                    ? "success"
                    : "secondary"
                }
                disabled={
                  editorLocked ||
                  rexLinksLoading ||
                  !rexLinks.playlistUrl ||
                  descriptionHasUrl(description, rexLinks.playlistUrl)
                }
                title={
                  rexLinks.playlistUrl
                    ? "Append this Playlist's permanent Public REX URL."
                    : rexLinksLoading
                      ? "Loading Playlist REX..."
                      : "No Public Playlist REX is ready."
                }
                onClick={() =>
                  appendDescriptionLink("View the Playlist", rexLinks.playlistUrl)
                }
              >
                {
                  rexLinks.playlistUrl &&
                  descriptionHasUrl(description, rexLinks.playlistUrl)
                    ? "✓ Playlist Link"
                    : "+ Playlist Link"
                }
              </AdminButton>

              <AdminButton
                type="button"
                size="sm"
                variant={
                  descriptionHasUrl(description, COLORFIX_HOME_URL)
                    ? "success"
                    : "secondary"
                }
                disabled={
                  editorLocked ||
                  descriptionHasUrl(description, COLORFIX_HOME_URL)
                }
                title="Append the ColorFix home page."
                onClick={() =>
                  appendDescriptionLink("More from ColorFix", COLORFIX_HOME_URL)
                }
              >
                {
                  descriptionHasUrl(description, COLORFIX_HOME_URL)
                    ? "✓ ColorFix Home"
                    : "+ ColorFix Home"
                }
              </AdminButton>

              {rexLinksLoading ? (
                <AdminMetaText>Loading REX links…</AdminMetaText>
              ) : rexLinksError ? (
                <AdminMetaText tone="danger">
                  {rexLinksError}
                </AdminMetaText>
              ) : sourcePlaylistId > 0 ? (
                <AdminMetaText>Playlist #{sourcePlaylistId}</AdminMetaText>
              ) : null}
            </AdminToolbar>
          ) : null}

          {ingredientFields.map((field) => (
            <AdminField key={field.key} label={field.label}>
              {field.type === "textarea" ? (
                <textarea
                  className={[
                    "admin-field__control",
                    "admin-field__textarea",
                    field.rows === 1 ? "admin-field__textarea--fixed" : "",
                  ].filter(Boolean).join(" ")}
                  rows={field.rows || 3}
                  value={insideValues[field.key] ?? ""}
                  disabled={editorLocked}
                  onChange={(event) => {
                    setInsideValues((current) => ({
                      ...current,
                      [field.key]: event.target.value,
                    }));
                    setSuccessMessage("");
                  }}
                />
              ) : (
                <input
                  className="admin-field__control admin-field__control--full"
                  type="text"
                  value={insideValues[field.key] ?? ""}
                  disabled={editorLocked}
                  onChange={(event) => {
                    setInsideValues((current) => ({
                      ...current,
                      [field.key]: event.target.value,
                    }));
                    setSuccessMessage("");
                  }}
                />
              )}
            </AdminField>
          ))}

          {isYouTubeVideo ? (
            <AdminPanel
              title="Music"
              meta={
                isShipping
                  ? "Dispatch in progress"
                  : isShipped
                    ? "Production order archived after shipment"
                    : Number(insideValues?.music?.asset_library_id || 0) > 0
                      ? `Asset #${insideValues.music.asset_library_id} · volume ${formatVolume(insideValues.music.volume)}`
                      : "No music selected"
              }
              actions={
                <AdminButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={editorLocked}
                  onClick={() => {
                    setMusicOpen(true);
                    setSuccessMessage("");
                  }}
                >
                  ♪ Music
                </AdminButton>
              }
            />
          ) : null}

          {!isDispatchLocked && hasIngredientChanges ? (
            <AdminNotice variant="warning">
              A baked-in value has changed. Saving will require a new render.
            </AdminNotice>
          ) : null}

          {successMessage ? (
            <AdminNotice variant="success">
              {successMessage}
            </AdminNotice>
          ) : null}

          {actionError ? (
            <AdminNotice variant="danger">
              {actionError}
            </AdminNotice>
          ) : null}
        </AdminEditorPane>
      </AdminEditorBody>

      <AdminEditorFooter
        leading={
          !isDispatchLocked ? (
            <AdminButton
              type="button"
              disabled={!approvalEditable || approvalSaving || busy}
              title={
                approvalEditable
                  ? "Save, approve, and close this video."
                  : "Approval is locked after the asset leaves CREATED."
              }
              onClick={handleApproveAndClose}
            >
              {
                approvalSaving
                  ? "Approving..."
                  : saving
                    ? "Saving..."
                    : "Approve & Close"
              }
            </AdminButton>
          ) : null
        }
      >
        <AdminButton
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={onClose}
        >
          Close
        </AdminButton>

        <AdminButton
          type="submit"
          variant="secondary"
          disabled={editorLocked}
        >
          {
            saving
              ? "Saving..."
              : hasIngredientChanges
                ? "Save & Redo"
                : "Save"
          }
        </AdminButton>

        <AdminButton
          type="button"
          disabled={editorLocked}
          onClick={commitAndRedo}
        >
          {recreating ? "Recreating..." : "Redo Video"}
        </AdminButton>

        <AdminButton
          type="button"
          disabled={editorLocked || approvalSaving || !isApproved}
          title={
            isApproved
              ? "Send this approved asset to Packaging."
              : "Approve this asset before sending it to Packaging."
          }
          onClick={handleSendToPackaging}
        >
          {sendingToPackaging ? "Sending..." : "Send to Packaging"}
        </AdminButton>
      </AdminEditorFooter>

      {musicOpen ? (
        <PubMusicEditor
          value={insideValues?.music || null}
          disabled={editorLocked}
          onApply={(music) => {
            setInsideValues((current) => ({
              ...current,
              music,
            }));
            setMusicOpen(false);
            setSuccessMessage("");
          }}
          onClose={() => setMusicOpen(false)}
        />
      ) : null}

      <AdminDialog
        open={Boolean(redoError)}
        mode="danger"
        title="Video re-creation failed"
        message={`Your metadata and any ingredient changes were saved, but video re-creation was not queued.\n\n${redoError}`}
        dismissOnBackdrop={false}
        onClose={() => setRedoError("")}
        actions={[
          {
            key: "dismiss-redo-error",
            label: "OK",
            autoFocus: true,
            onClick: () => setRedoError(""),
          },
        ]}
      />

      <AdminDialog
        open={redoWarningOpen}
        title="This change requires a new render"
        message={[
          "One or more edited values are part of the Creator ingredient box. Saving them will queue a REDO. This editor will close immediately; the asset table will show the video as creating while the render runs.",
          redoReasons.length ? `Changed: ${redoReasons.join(", ")}` : "",
          "Choose Keep Editing if you want to make more changes before starting the render.",
        ].filter(Boolean).join("\n\n")}
        actions={[
          {
            key: "keep-editing",
            label: "Keep Editing",
            variant: "secondary",
            disabled: busy,
            onClick: () => setRedoWarningOpen(false),
          },
          {
            key: "save-redo",
            label: saving
              ? "Saving..."
              : recreating
                ? "Queueing..."
                : "Save & Redo",
            disabled: busy,
            autoFocus: true,
            onClick: commitAndRedo,
          },
        ]}
        dismissOnBackdrop={!busy}
        onClose={() => setRedoWarningOpen(false)}
      />
    </AdminEditorForm>
  );
}


/**
 * Append a client-local version token to a durable preview URL.
 *
 * This guarantees a fresh browser request even when the backend payload
 * does not expose updated_at/checksum and REDO keeps the same asset URL.
 */
function resolveYouTubeDescriptionRexLinks(
  publicExperience
) {
  if (
    !publicExperience
    ||
    typeof publicExperience !==
      "object"
  ) {
    return {
      colorsUsedUrl: "",
      playlistUrl: "",
    };
  }

  const playlistRex =
    publicExperience
      ?.playlist_rex ||
    null;

  const playlistUrl =
    String(
      playlistRex?.status ||
      ""
    )
      .trim()
      .toLowerCase() === "active"
      ? absolutePublicRexUrl(
          playlistRex?.url
        )
      : "";

  const children =
    Array.isArray(
      publicExperience
        ?.children
    )
      ? publicExperience.children
      : [];

  const primaryViewerCount =
    Number(
      publicExperience
        ?.primary_viewer_count ||
      0
    );

  let colorsUsedUrl =
    "";

  if (
    primaryViewerCount ===
    1
  ) {
    const viewer =
      children.find(
        (
          child
        ) =>
          child?.type ===
            "viewer"
          &&
          child?.is_primary ===
            true
          &&
          child?.status ===
            "ready"
          &&
          child?.rex?.url
      );

    colorsUsedUrl =
      absolutePublicRexUrl(
        viewer?.rex?.url
      );
  } else if (
    primaryViewerCount > 1
  ) {
    const thumbs =
      children.find(
        (
          child
        ) =>
          child?.type ===
            "thumbs"
          &&
          child?.required !==
            false
          &&
          child?.status ===
            "ready"
          &&
          child?.rex?.url
      );

    colorsUsedUrl =
      absolutePublicRexUrl(
        thumbs?.rex?.url
      );
  }

  return {
    colorsUsedUrl:
      colorsUsedUrl,

    playlistUrl:
      playlistUrl,
  };
}


function absolutePublicRexUrl(
  url
) {
  const value =
    String(
      url ||
      ""
    )
      .trim();

  if (!value) {
    return "";
  }

  try {
    return new URL(
      value,
      COLORFIX_PUBLIC_ORIGIN
    ).toString();
  } catch {
    return value;
  }
}


function descriptionHasUrl(
  description,
  url
) {
  const target =
    String(
      url ||
      ""
    )
      .trim();

  if (!target) {
    return false;
  }

  return String(
    description ||
    ""
  )
    .split(
      /\s+/
    )
    .some(
      (token) =>
        token
          .replace(
            /[),.;!?]+$/g,
            ""
          ) === target
    );
}


function appendDescriptionLine(
  description,
  line
) {
  const current =
    String(
      description ||
      ""
    )
      .replace(
        /\s+$/g,
        ""
      );

  const nextLine =
    String(
      line ||
      ""
    )
      .trim();

  if (!nextLine) {
    return current;
  }

  if (
    current.includes(
      nextLine
    )
  ) {
    return current;
  }

  return current
    ? `${current}\n\n${nextLine}`
    : nextLine;
}


function versionedPreviewUrl(
  url,
  version
) {
  const value =
    String(
      url ||
      ""
    )
      .trim();


  if (!value) {
    return "";
  }


  const separator =
    value.includes(
      "?"
    )
      ? "&"
      : "?";


  return `${value}${separator}v=${encodeURIComponent(
    String(
      version
    )
  )}`;
}


function buildEditableIngredientValues(
  assetType,
  ingredientFields,
  ingredientValues
) {
  const next = {};


  for (
    const field
    of ingredientFields
  ) {
    next[
      field.key
    ] =
      cloneValue(
        ingredientValues?.[
          field.key
        ] ??
        ""
      );
  }


  if (
    assetType ===
    "youtube_video"
  ) {
    next.music =
      normalizeMusicIngredient(
        ingredientValues
          ?.music
      );

    /*
     * Keep only the editable thumbnail override in local Creator state.
     *
     * The durable cover ingredient contains the source file/title too,
     * but this editor must not resend those untouched values. A deep
     * ingredient patch of cover.text_color is enough.
     *
     * Old orders without text_color inherit the Recipe's white default.
     */
    next.cover = {
      text_color:
        normalizeThumbnailTextColor(
          ingredientValues
            ?.cover
            ?.text_color
        ),
    };
  }


  return next;
}


function normalizeThumbnailTextColor(
  value
) {
  const raw =
    String(
      value ||
      ""
    )
      .trim()
      .toUpperCase();

  if (
    /^#[0-9A-F]{6}$/.test(
      raw
    )
  ) {
    return raw;
  }

  if (
    /^[0-9A-F]{6}$/.test(
      raw
    )
  ) {
    return `#${raw}`;
  }

  return DEFAULT_YOUTUBE_THUMBNAIL_TEXT_COLOR;
}


function thumbnailPickerValueFromHex(
  value
) {
  const hex =
    normalizeThumbnailTextColor(
      value
    );

  return {
    id:
      `thumbnail-text-${hex}`,

    name:
      hex,

    code:
      hex,

    hex6:
      hex.replace(
        "#",
        ""
      ),
  };
}


function colorObjectToHex(
  color
) {
  const hex6 =
    String(
      color
        ?.hex6 ||
      ""
    )
      .trim()
      .replace(
        /^#/,
        ""
      );

  if (
    /^[0-9A-F]{6}$/i.test(
      hex6
    )
  ) {
    return `#${hex6.toUpperCase()}`;
  }

  const hex =
    String(
      color
        ?.hex ||
      ""
    )
      .trim();

  if (
    /^#?[0-9A-F]{6}$/i.test(
      hex
    )
  ) {
    return `#${hex.replace(
      "#",
      ""
    ).toUpperCase()}`;
  }

  return DEFAULT_YOUTUBE_THUMBNAIL_TEXT_COLOR;
}


function normalizeMusicIngredient(
  value
) {
  if (
    !value
    ||
    typeof value !==
      "object"
    ||
    Array.isArray(
      value
    )
  ) {
    return null;
  }


  const id =
    Number(
      value
        .asset_library_id ||
      0
    );


  if (!id) {
    return null;
  }


  const volume =
    Number(
      value.volume
    );


  return {
    asset_library_id:
      id,

    volume:
      Number.isFinite(
        volume
      )
        ? Math.max(
            0,
            Math.min(
              1,
              Math.round(
                volume * 100
              ) / 100
            )
          )
        : 0.35,
  };
}


function diffTopLevel(
  original,
  current
) {
  const changes = {};

  const keys =
    new Set([
      ...Object.keys(
        original ||
        {}
      ),

      ...Object.keys(
        current ||
        {}
      ),
    ]);


  for (
    const key
    of keys
  ) {
    const before =
      original?.[
        key
      ];

    const after =
      current?.[
        key
      ];


    if (
      stableSerialize(
        before
      ) !==
      stableSerialize(
        after
      )
    ) {
      changes[
        key
      ] =
        cloneValue(
          after
        );
    }
  }


  return changes;
}


function describeAllIngredientChanges(
  directChanges,
  boundChanges,
  originalInside,
  currentInside,
  ingredientFields,
  bindings
) {
  const labels = [];


  labels.push(
    ...describeDirectIngredientChanges(
      directChanges,
      originalInside,
      currentInside,
      ingredientFields
    )
  );


  for (
    const binding
    of bindings
  ) {
    const path =
      String(
        binding
          ?.ingredientPath ||
        ""
      )
        .trim();


    if (
      !path
      ||
      !hasPath(
        boundChanges,
        path
      )
    ) {
      continue;
    }


    labels.push(
      binding.label ||
      humanize(
        binding.boxField
      )
    );
  }


  return [
    ...new Set(
      labels
    ),
  ];
}


function describeDirectIngredientChanges(
  changes,
  original,
  current,
  ingredientFields
) {
  const labels = [];

  const fieldsByKey =
    new Map(
      ingredientFields.map(
        (
          field
        ) => [
          field.key,
          field,
        ]
      )
    );


  for (
    const key
    of Object.keys(
      changes
    )
  ) {
    if (
      key === "cover"
    ) {
      const beforeColor =
        normalizeThumbnailTextColor(
          original
            ?.cover
            ?.text_color
        );

      const afterColor =
        normalizeThumbnailTextColor(
          current
            ?.cover
            ?.text_color
        );

      if (
        beforeColor !==
        afterColor
      ) {
        labels.push(
          "Thumbnail text color"
        );
      } else {
        labels.push(
          "Thumbnail"
        );
      }

      continue;
    }


    if (
      key === "music"
    ) {
      const before =
        original?.music ||
        null;

      const after =
        current?.music ||
        null;


      if (
        Number(
          before?.asset_library_id ||
          0
        ) !==
        Number(
          after?.asset_library_id ||
          0
        )
      ) {
        labels.push(
          "Music track"
        );
      }


      if (
        normalizeComparableVolume(
          before?.volume
        ) !==
        normalizeComparableVolume(
          after?.volume
        )
      ) {
        labels.push(
          "Music volume"
        );
      }


      if (
        !labels.includes(
          "Music track"
        )
        &&
        !labels.includes(
          "Music volume"
        )
      ) {
        labels.push(
          "Music"
        );
      }


      continue;
    }


    labels.push(
      fieldsByKey
        .get(
          key
        )
        ?.label ||
      humanize(
        key
      )
    );
  }


  return labels;
}


/**
 * Resolve the Chef's metadata -> ingredient bindings.
 *
 * Explicit PubContract bindings win.
 *
 * Compatibility fallback:
 * if the loaded ingredient box already contains search_title or
 * description at the top level, treat that metadata field as baked-in
 * even when the parent has not yet supplied its contract bindings.
 */
function resolveIngredientBindings(
  suppliedBindings,
  ingredientValues
) {
  const normalized = [];

  const raw =
    Array.isArray(
      suppliedBindings
    )
      ? suppliedBindings
      : [];


  for (
    const binding
    of raw
  ) {
    const boxField =
      String(
        binding
          ?.boxField ??
        binding
          ?.box_field ??
        ""
      )
        .trim();

    const ingredientPath =
      String(
        binding
          ?.ingredientPath ??
        binding
          ?.ingredient_path ??
        ""
      )
        .trim();


    if (
      !boxField
      ||
      !ingredientPath
    ) {
      continue;
    }


    normalized.push({
      boxField:
        boxField,

      ingredientPath:
        ingredientPath,

      label:
        binding?.label ||
        humanize(
          boxField
        ),
    });
  }


  for (
    const field
    of [
      "search_title",
      "description",
    ]
  ) {
    if (
      !Object.prototype
        .hasOwnProperty
        .call(
          ingredientValues ||
          {},
          field
        )
    ) {
      continue;
    }


    const alreadyBound =
      normalized.some(
        (
          binding
        ) =>
          binding.boxField ===
            field
      );


    if (
      !alreadyBound
    ) {
      normalized.push({
        boxField:
          field,

        ingredientPath:
          field,

        label:
          humanize(
            field
          ),
      });
    }
  }


  return normalized;
}


/**
 * Mirror edited metadata into the ingredient patch only when:
 *   1. the metadata field actually changed, and
 *   2. the mapped ingredient value would actually change.
 */
function buildBoundIngredientChanges(
  bindings,
  ingredientValues,
  originalMetadata,
  currentMetadata
) {
  const changes = {};


  for (
    const binding
    of bindings
  ) {
    const boxField =
      binding.boxField;

    const ingredientPath =
      binding.ingredientPath;


    if (
      stableSerialize(
        originalMetadata?.[
          boxField
        ]
      ) ===
      stableSerialize(
        currentMetadata?.[
          boxField
        ]
      )
    ) {
      continue;
    }


    const nextValue =
      currentMetadata?.[
        boxField
      ];


    const currentIngredientValue =
      getPath(
        ingredientValues,
        ingredientPath
      );


    if (
      stableSerialize(
        currentIngredientValue
      ) ===
      stableSerialize(
        nextValue
      )
    ) {
      continue;
    }


    setPath(
      changes,
      ingredientPath,
      cloneValue(
        nextValue
      )
    );
  }


  return changes;
}


function mergeDeep(
  left,
  right
) {
  const result =
    cloneValue(
      left ||
      {}
    ) || {};


  for (
    const [
      key,
      value,
    ]
    of Object.entries(
      right ||
      {}
    )
  ) {
    if (
      value
      &&
      typeof value ===
        "object"
      &&
      !Array.isArray(
        value
      )
      &&
      result[
        key
      ]
      &&
      typeof result[
        key
      ] ===
        "object"
      &&
      !Array.isArray(
        result[
          key
        ]
      )
    ) {
      result[
        key
      ] =
        mergeDeep(
          result[
            key
          ],
          value
        );

      continue;
    }


    result[
      key
    ] =
      cloneValue(
        value
      );
  }


  return result;
}


function getPath(
  object,
  path
) {
  const parts =
    String(
      path ||
      ""
    )
      .split(".")
      .filter(Boolean);


  let cursor =
    object;


  for (
    const part
    of parts
  ) {
    if (
      cursor === null
      ||
      cursor === undefined
      ||
      typeof cursor !==
        "object"
    ) {
      return undefined;
    }


    cursor =
      cursor[
        part
      ];
  }


  return cursor;
}


function setPath(
  object,
  path,
  value
) {
  const parts =
    String(
      path ||
      ""
    )
      .split(".")
      .filter(Boolean);


  if (!parts.length) {
    return;
  }


  let cursor =
    object;


  for (
    let index = 0;
    index < parts.length - 1;
    index += 1
  ) {
    const key =
      parts[
        index
      ];


    if (
      !cursor[
        key
      ]
      ||
      typeof cursor[
        key
      ] !==
        "object"
      ||
      Array.isArray(
        cursor[
          key
        ]
      )
    ) {
      cursor[
        key
      ] = {};
    }


    cursor =
      cursor[
        key
      ];
  }


  cursor[
    parts[
      parts.length - 1
    ]
  ] =
    value;
}


function hasPath(
  object,
  path
) {
  const sentinel = {};

  return (
    getPathWithFallback(
      object,
      path,
      sentinel
    ) !== sentinel
  );
}


function getPathWithFallback(
  object,
  path,
  fallback
) {
  const value =
    getPath(
      object,
      path
    );


  return value ===
    undefined
      ? fallback
      : value;
}


function normalizeComparableVolume(
  value
) {
  const number =
    Number(
      value
    );


  return Number.isFinite(
    number
  )
    ? Math.round(
        number * 100
      ) / 100
    : null;
}


function stableSerialize(
  value
) {
  return JSON.stringify(
    normalizeForCompare(
      value
    )
  );
}


function normalizeForCompare(
  value
) {
  if (
    Array.isArray(
      value
    )
  ) {
    return value.map(
      normalizeForCompare
    );
  }


  if (
    value
    &&
    typeof value ===
      "object"
  ) {
    const result = {};

    for (
      const key
      of Object.keys(
        value
      ).sort()
    ) {
      result[
        key
      ] =
        normalizeForCompare(
          value[
            key
          ]
        );
    }

    return result;
  }


  return value;
}


function cloneValue(
  value
) {
  if (
    value === undefined
  ) {
    return undefined;
  }


  return JSON.parse(
    JSON.stringify(
      value
    )
  );
}


function formatDurationMs(
  value
) {
  const milliseconds =
    Number(
      value
    );


  if (
    !Number.isFinite(
      milliseconds
    )
    ||
    milliseconds <= 0
  ) {
    return "—";
  }


  const totalSeconds =
    Math.round(
      milliseconds / 1000
    );

  const minutes =
    Math.floor(
      totalSeconds / 60
    );

  const seconds =
    totalSeconds % 60;


  return `${minutes}:${String(
    seconds
  ).padStart(
    2,
    "0"
  )}`;
}


function formatVolume(
  value
) {
  const number =
    Number(
      value
    );


  if (
    !Number.isFinite(
      number
    )
  ) {
    return "—";
  }


  return number
    .toFixed(
      2
    );
}


function humanize(
  value
) {
  return String(
    value ||
    ""
  )
    .replace(
      /[_-]+/g,
      " "
    )
    .replace(
      /\b\w/g,
      (
        character
      ) =>
        character
          .toUpperCase()
    );
}
