import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";

import {
  API_FOLDER,
} from "@helpers/config";

import {
  fetchRex,
} from "@helpers/rexHelpers";

import MarketingWorkspace
  from "@components/Marketing/MarketingWorkspace";

import {
  AdminButton,
  AdminDataGrid,
  AdminDialog,
  AdminEmptyState,
  AdminFullScreenOverlay,
  AdminMediaPreview,
  AdminNotice,
  AdminSectionHeader,
  AdminStack,
  AdminTableTextarea,
  AdminToolbar,
  AdminWorkbenchDrawer,
  useAdminDialog,
} from "@components/AdminLayout";

import PubStageErrors
  from "./PubStageErrors";

import usePubStageErrors
  from "./hooks/usePubStageErrors";


const PLAYLISTS_URL =
  `${API_FOLDER}/v2/admin/playlists/list.php`;

const ANALYZE_URL =
  `${API_FOLDER}/v2/admin/pub/analyze.php`;

const CREATE_URL =
  `${API_FOLDER}/v2/admin/pub/create.php`;


export default function PubAnalyzeStage({
  contracts,
  contractError = "",
  createMessage = "",
  onCreateMessage,
  onCreateComplete,
  receivePubCom,
  cancelAnalysisToken = 0,
}) {
  const dialog =
    useAdminDialog();
  const navigate = useNavigate();
  const [markChoice, setMarkChoice] = useState(null);
  const [markIndex, setMarkIndex] = useState(0);
  const [publicationNotice, setPublicationNotice] = useState("");
  const [publishingSource, setPublishingSource] = useState(false);
  const markChoiceResolve = useRef(null);
  useEffect(() => () => markChoiceResolve.current?.(null), []);

  function finishMarkChoice(action) {
    markChoiceResolve.current?.(action ? { action, identity: markChoice[markIndex] } : null);
    markChoiceResolve.current = null;
    setMarkChoice(null);
  }

  async function publishMarkSource(type) {
    const identity = analysis?.mark_identity;
    if (!identity || publishingSource) return;
    const article = type === "article";
    const accepted = await dialog.confirm({
      title: article ? "Publish this article?" : "Make this playlist public?",
      message: "This updates the ColorFix site only.",
      confirmLabel: article ? "Publish article" : "Make playlist public",
    });
    if (!accepted) return;
    setPublishingSource(true);
    setPublicationNotice("");
    try {
      const response = await fetch(`${API_FOLDER}/v2/admin/${article ? "articles/publication.php" : "playlists/set-public.php"}`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(article ? { article_id: identity.article_id, action: "publish" } : { playlist_id: identity.playlist_id }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Could not change visibility.");
      setPublicationNotice(article ? "Article published on ColorFix."
        : Number(data.item?.is_active) === 0 ? "Playlist visibility is public. Activate it in the Playlist Editor to enable playback."
        : "Playlist is public on ColorFix.");
    } catch (failure) {
      setPublicationNotice(failure.message);
    } finally {
      setPublishingSource(false);
    }
  }

  const {
    errors:
      pubStageErrors,
    setErrors:
      setPubStageErrors,
    clearErrors:
      clearPubStageErrors,
  } = usePubStageErrors();


  const analyzeStageContract =
    contracts
      ?.analyze ||
    null;


  /*
   * OUTPUT IS NOW A VIEW FILTER ONLY.
   *
   * Analyze always runs every registered specialist against the same
   * Market delivery. Changing this dropdown never causes a new run and
   * never discards the workbench.
   */
  const [
    outputFilter,
    setOutputFilter,
  ] = useState(
    "all"
  );


  const analyzeOutputTypes =
    useMemo(
      () => [
        {
          value:
            "all",
          label:
            "All",
        },
        ...Object.entries(
          analyzeStageContract
            ?.assetTypes ||
          {}
        )
          .filter(
            ([
              ,
              contract,
            ]) =>
              Boolean(
                contract
                  ?.analyzer
              )
          )
          .map(
            ([
              value,
              contract,
            ]) => ({
              value,
              label:
                contract
                  ?.label ||
                humanize(
                  value
                ),
              contract,
            })
          ),
      ],
      [
        analyzeStageContract,
      ]
    );


  const analyzeOutputContract =
    outputFilter ===
      "all"
      ? null
      : analyzeStageContract
          ?.assetTypes
          ?.[outputFilter] ||
        null;


  const contractByCreatedAssetType =
    useMemo(
      () => {
        const map =
          new Map();


        for (
          const [
            outputType,
            contract,
          ]
          of Object.entries(
            analyzeStageContract
              ?.assetTypes ||
            {}
          )
        ) {
          if (
            !contract
              ?.analyzer
          ) {
            continue;
          }


          const createdAssetType =
            String(
              contract
                ?.createsAssetType ||
              ""
            )
              .trim()
              .toLowerCase();


          if (!createdAssetType) {
            continue;
          }


          map.set(
            createdAssetType,
            {
              outputType,
              contract,
            }
          );
        }


        return map;
      },
      [
        analyzeStageContract,
      ]
    );


  const analyzeSourceColumns =
    useMemo(
      () =>
        Array.isArray(
          analyzeOutputContract
            ?.workbench
            ?.sourceColumns
        )
          ? analyzeOutputContract
              .workbench
              .sourceColumns
          : [],
      [
        analyzeOutputContract,
      ]
    );


  const [
    playlists,
    setPlaylists,
  ] = useState(
    []
  );

  const [
    playlistId,
    setPlaylistId,
  ] = useState(
    () =>
      new URLSearchParams(
        window.location.search
      ).get(
        "playlist_id"
      ) ||
      ""
  );

  // Sort by title rather than playlist ID. The datalist allows typing
  // part of a title to locate a playlist without scrolling the full list.
  const alphabetizedPlaylists = useMemo(
    () => [...playlists].sort((a, b) =>
      String(a?.title || "").localeCompare(String(b?.title || ""), undefined, {
        sensitivity: "base",
        numeric: true,
      }) || Number(a?.playlist_id || 0) - Number(b?.playlist_id || 0)
    ),
    [playlists]
  );

  const playlistOptionLabel = (playlist) =>
    `${playlist.title || "Untitled"} (#${playlist.playlist_id})`;

  const [playlistSearch, setPlaylistSearch] = useState("");

  useEffect(() => {
    const current = playlists.find((row) => String(row.playlist_id) === String(playlistId));
    if (current) setPlaylistSearch(playlistOptionLabel(current));
  }, [playlists, playlistId]);

  const [
    loadingPlaylists,
    setLoadingPlaylists,
  ] = useState(
    false
  );

  const [
    analysis,
    setAnalysis,
  ] = useState(
    null
  );

  const [
    proposals,
    setProposals,
  ] = useState(
    []
  );

  const [
    analyzing,
    setAnalyzing,
  ] = useState(
    false
  );

  const [
    error,
    setError,
  ] = useState(
    ""
  );

  const [
    analyzeExistingPolicy,
    setAnalyzeExistingPolicy,
  ] = useState({
    unshipped:
      "check",
    shipped:
      "check",
  });

  const [
    analyzeHandoffValues,
    setAnalyzeHandoffValues,
  ] = useState(
    {}
  );

  /*
   * Canonical public REX URL for the selected source playlist.
   *
   * Every playlist-sourced asset gets this pingback automatically,
   * EXCEPT Pinterest YouTube teaser assets, whose pingback must stay
   * blank until the related YouTube video has shipped.
   */
  const [
    sourcePingback,
    setSourcePingback,
  ] = useState(
    ""
  );

  const [
    marketingOpen,
    setMarketingOpen,
  ] = useState(
    false
  );

  const [
    handoffOpen,
    setHandoffOpen,
  ] = useState(
    false
  );

  const [
    sendingToCreate,
    setSendingToCreate,
  ] = useState(
    false
  );


  useEffect(() => {
    if (
      !cancelAnalysisToken
    ) {
      return;
    }


    /*
     * Parent-level PubCom Cancel Analysis.
     *
     * Keep the selected playlist so Terry can immediately click
     * Edit Playlist, but discard this Analyze result/workbench and
     * close any Analyze-owned overlays.
     */
    setAnalysis(
      null
    );

    setProposals(
      []
    );

    setAnalyzeHandoffValues(
      {}
    );

    setSourcePingback(
      ""
    );

    setAnalyzeExistingPolicy({
      unshipped:
        "check",
      shipped:
        "check",
    });

    setMarketingOpen(
      false
    );

    setHandoffOpen(
      false
    );

    setError(
      ""
    );

    clearPubStageErrors();

    onCreateMessage?.(
      ""
    );
  }, [
    cancelAnalysisToken,
  ]);


  useEffect(() => {
    let active =
      true;


    async function loadPlaylists() {
      setLoadingPlaylists(
        true
      );

      setError(
        ""
      );


      try {
        const res =
          await fetch(
            `${PLAYLISTS_URL}?_=${Date.now()}`,
            {
              credentials:
                "include",
            }
          );

        const data =
          await res.json();


        if (
          !res.ok ||
          !data?.ok
        ) {
          throw new Error(
            data?.error ||
            "Failed to load playlists"
          );
        }


        if (!active) {
          return;
        }


        setPlaylists(
          Array.isArray(
            data.items
          )
            ? data.items
            : []
        );

      } catch (err) {
        if (!active) {
          return;
        }


        setError(
          err?.message ||
          "Failed to load playlists"
        );

      } finally {
        if (active) {
          setLoadingPlaylists(
            false
          );
        }
      }
    }


    loadPlaylists();


    return () => {
      active =
        false;
    };
  }, []);


  function changePlaylist(
    value
  ) {
    setPlaylistId(
      value
    );

    setAnalysis(
      null
    );

    setProposals(
      []
    );

    setAnalyzeHandoffValues(
      {}
    );

    setSourcePingback(
      ""
    );

    setAnalyzeExistingPolicy({
      unshipped:
        "check",
      shipped:
        "check",
    });

    clearPubStageErrors();

    setError(
      ""
    );
  }


  function changeOutputFilter(
    value
  ) {
    setOutputFilter(
      value ||
      "all"
    );

    clearPubStageErrors();

    setError(
      ""
    );
  }


  const visibleProposals =
    useMemo(
      () => {
        if (
          outputFilter ===
          "all"
        ) {
          return proposals;
        }


        return proposals.filter(
          (proposal) => {
            const product =
              contractByCreatedAssetType.get(
                String(
                  proposal
                    ?.asset_type ||
                  ""
                )
                  .trim()
                  .toLowerCase()
              );


            return (
              product
                ?.outputType ===
              outputFilter
            );
          }
        );
      },
      [
        proposals,
        outputFilter,
        contractByCreatedAssetType,
      ]
    );


  async function analyzeSource() {
    const id =
      Number(
        playlistId ||
        0
      );


    if (!id) {
      setError(
        "Pick a playlist first."
      );

      return;
    }


    // Check MARK before clearing the current workbench or starting a run.
    setAnalyzing(true);
    setPublicationNotice("");
    let analysisMode = "regular";
    let markIdentity = null;
    try {
      const availabilityResponse = await fetch(ANALYZE_URL, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mark_availability",
          source_type: "playlist",
          source_id: id,
        }),
      });
      const availability = await availabilityResponse.json();
      if (!availabilityResponse.ok || !availability?.ok) {
        throw new Error(availability?.error || "Could not check MARK analysis availability.");
      }
      if (availability.has_mark_analysis) {
        const choice = await new Promise(resolve => {
          markChoiceResolve.current = resolve;
          setMarkIndex(0);
          setMarkChoice(availability.mark_analyses);
        });
        if (!choice || choice.action === "view") {
          setAnalyzing(false);
          if (choice) navigate("/admin/mark", { state: { section: "analysis", markSelection: choice.identity } });
          return;
        }
        analysisMode = choice.action;
        markIdentity = choice.identity;
      }
    } catch (err) {
      setError(err?.message || "Could not check MARK analysis availability.");
      setAnalyzing(false);
      return;
    }

    onCreateMessage?.(
      ""
    );

    setError(
      ""
    );

    clearPubStageErrors();

    setAnalysis(
      null
    );

    setProposals(
      []
    );

    setAnalyzeHandoffValues(
      {}
    );

    setSourcePingback(
      ""
    );

    setAnalyzeExistingPolicy({
      unshipped:
        "check",
      shipped:
        "check",
    });


    try {
      /*
       * THE DOORBELL NOW CARRIES SOURCE IDENTITY ONLY.
       *
       * AnalyzeManager starts one run, orders one Market delivery, and
       * dispatches that same delivery to every registered Analyzer.
       */
      const res =
        await fetch(
          ANALYZE_URL,
          {
            method:
              "POST",
            credentials:
              "include",
            headers: {
              "Content-Type":
                "application/json",
            },
            body:
              JSON.stringify({
                source_type:
                  "playlist",
                source_id:
                  id,
                analysis_mode:
                  analysisMode,
                ...(analysisMode === "mark" ? { mark_identity: markIdentity } : {}),
              }),
          }
        );

      const data =
        await res.json();


      if (
        !res.ok ||
        !data?.ok
      ) {
        throw new Error(
          data?.error ||
          "Failed to analyze playlist"
        );
      }


      // ANALYZE is read-only. Existing-asset decisions belong to CREATE,
      // where only the checked, visible output boxes are submitted.
      // Keep the policy at "check" so CREATE warns before any replacement.
      setAnalyzeExistingPolicy({
        unshipped: "check",
        shipped: "check",
      });

      /*
       * Resolve the source playlist REX automatically.
       *
       * This is the canonical pingback for every normal playlist-sourced
       * asset. If it cannot be resolved, ANALYZE must not produce a CREATE
       * handoff that could later publish assets with no source pingback.
       */
      let resolvedSourcePingback =
        "";

      if (analysisMode !== "mark") {
        try {
          resolvedSourcePingback = await fetchRex(id, "pinterest");
        } catch (rexError) {
          throw new Error(
            `Could not resolve source playlist pingback: ${rexError?.message || rexError}`
          );
        }
        if (isEmptyValue(resolvedSourcePingback)) {
          throw new Error("Source playlist REX returned no pingback URL.");
        }
      }

      setSourcePingback(
        resolvedSourcePingback
      );


      receivePubCom?.(
        data
      );


      const selectedPlaylist =
        playlists.find(
          (playlist) =>
            Number(
              playlist
                ?.playlist_id ||
              0
            ) ===
            id
        );

      const nextAnalysis = {
        ...data,
        source: {
          source_type:
            data.source_type ||
            "playlist",
          source_id:
            Number(
              data.source_id ||
              id
            ),
          title:
            selectedPlaylist
              ?.title ||
            "",
        },
      };


      const nextProposals =
        Array.isArray(
          data.boxes
        )
          ? data.boxes.map(
              (
                proposal,
                index
              ) => {
                const normalized =
                  normalizeProposal(
                    proposal,
                    index
                  );

                return {
                  ...normalized,

                  pingback:
                    analysisMode === "mark" ? normalized.pingback : isDeferredYoutubeTeaser(
                      normalized
                    )
                      ? ""
                      : resolvedSourcePingback,
                };
              }
            )
          : [];


      const failed =
        Array.isArray(
          data.failed
        )
          ? data.failed
          : [];

      const unexpectedFailures =
        failed.filter(
          (failure) =>
            !hasOperationalPubCom(
              failure
            )
        );


      if (
        unexpectedFailures.length
      ) {
        setPubStageErrors({
          stage:
            "analyze",
          code:
            "analyzer_failures",
          message:
            `${unexpectedFailures.length} specialist failure${
              unexpectedFailures.length === 1
                ? ""
                : "s"
            } occurred in ANALYZE.`,
          details:
            unexpectedFailures,
        });
      }


      setAnalysis(
        nextAnalysis
      );

      setProposals(
        nextProposals
      );


      if (
        analysisMode !== "mark" &&
        nextProposals.length ===
          0 &&
        unexpectedFailures.length >
          0
      ) {
        setError(
          unexpectedFailures[0]
            ?.error ||
          "ANALYZE failed."
        );
      }

    } catch (err) {
      setError(
        err?.message ||
        "Failed to analyze playlist"
      );

    } finally {
      setAnalyzing(
        false
      );
    }
  }


  function updateProposal(
    proposalKey,
    changes
  ) {
    setProposals(
      (current) =>
        current.map(
          (proposal) =>
            proposal
              .proposal_key ===
            proposalKey
              ? {
                  ...proposal,
                  ...changes,
                }
              : proposal
        )
    );

    clearPubStageErrors();
  }


  function removeProposal(
    proposalKey
  ) {
    setProposals(
      (current) =>
        current.filter(
          (proposal) =>
            proposal
              .proposal_key !==
            proposalKey
        )
    );

    clearPubStageErrors();
  }


  function addProposal() {
    if (
      outputFilter ===
        "all" ||
      !analyzeOutputContract ||
      !analysis
    ) {
      return;
    }


    const key =
      `manual-${Date.now()}`;

    const createdAssetType =
      String(
        analyzeOutputContract
          ?.createsAssetType ||
        ""
      ).trim();


    if (!createdAssetType) {
      return;
    }


    const sameTypeOrders =
      proposals
        .filter(
          (proposal) =>
            String(
              proposal
                ?.asset_type ||
              ""
            ) ===
            createdAssetType
        )
        .map(
          (proposal) =>
            Number(
              proposal
                ?.sort_order
            )
        )
        .filter(
          Number.isFinite
        );

    const sortOrder =
      sameTypeOrders.length
        ? Math.max(
            ...sameTypeOrders
          ) + 1
        : 0;


    setProposals(
      (current) => [
        ...current,
        {
          proposal_key:
            key,
          pub_run_id:
            Number(
              analysis
                ?.pub_run_id ||
              0
            ),
          channel:
            String(
              analyzeOutputContract
                ?.channel ||
              ""
            ),
          asset_type:
            createdAssetType,
          source_type:
            String(
              analysis
                ?.source_type ||
              "playlist"
            ),
          source_id:
            Number(
              analysis
                ?.source_id ||
              playlistId ||
              0
            ),
          sort_order:
            sortOrder,
          display_order:
            sortOrder,
          include:
            true,
          search_title:
            "",
          description:
            "",
          pingback:
            isDeferredYoutubeTeaser({
              channel:
                String(
                  analyzeOutputContract
                    ?.channel ||
                  ""
                ),
              asset_type:
                createdAssetType,
            })
              ? ""
              : sourcePingback,
          ingredients:
            {},
          is_manual:
            true,
        },
      ]
    );


    setAnalyzeExistingPolicy({
      unshipped:
        "check",
      shipped:
        "check",
    });

    clearPubStageErrors();
  }


  function handleMarkReturn(
    result
  ) {
    const searchTitles =
      Array.isArray(
        result
          ?.search_title
      )
        ? result
            .search_title
        : [];

    const descriptions =
      Array.isArray(
        result
          ?.description
      )
        ? result
            .description
        : [];

    const visibleKeys =
      visibleProposals.map(
        (proposal) =>
          proposal.proposal_key
      );

    const indexByKey =
      new Map(
        visibleKeys.map(
          (
            key,
            index
          ) => [
            key,
            index,
          ]
        )
      );


    setProposals(
      (current) =>
        current.map(
          (proposal) => {
            const index =
              indexByKey.get(
                proposal
                  .proposal_key
              );


            if (
              index ===
              undefined
            ) {
              return proposal;
            }


            return {
              ...proposal,
              search_title:
                searchTitles[
                  index
                ] ??
                proposal
                  .search_title,
              description:
                descriptions[
                  index
                ] ??
                proposal
                  .description,
            };
          }
        )
    );


    setMarketingOpen(
      false
    );

    clearPubStageErrors();
  }


  function updateAnalyzeHandoffValue(
    key,
    value
  ) {
    setAnalyzeHandoffValues(
      (current) => ({
        ...current,
        [key]:
          value,
      })
    );

    clearPubStageErrors();
  }


  // CREATE operates on the current workbench view only. Hidden output
  // types retain their Use choices for All, but cannot be sent accidentally
  // while a specific output (such as Article) is selected.
  const selectedProposals =
    useMemo(
      () =>
        visibleProposals.filter(
          (proposal) => proposal.include && !isAcceptedCreate(proposal)
        ),
      [visibleProposals]
    );

  const selectedCount =
    selectedProposals.length;


  const analyzeManagerOutputFields =
    useMemo(
      () =>
        Array.isArray(
          analyzeStageContract
            ?.manager
            ?.output
        )
          ? analyzeStageContract
              .manager
              .output
          : [],
      [
        analyzeStageContract,
      ]
    );


  const createHandoffBoxes =
    useMemo(
      () =>
        selectedProposals.map(
          (proposal) => {
            if (proposal.ingredients?.mark_order) {
              return Object.fromEntries(analyzeManagerOutputFields.map(({ key }) => [key, proposal[key]]));
            }
            const box =
              {};


            for (
              const field
              of analyzeManagerOutputFields
            ) {
              const key =
                String(
                  field?.key ||
                  ""
                ).trim();


              if (!key) {
                continue;
              }


              /*
               * Pingback is source identity, not a generic handoff override.
               *
               * Normal playlist-sourced assets always get the canonical
               * source playlist REX. Pinterest YouTube teasers are the only
               * exception and must remain blank until YouTube ships.
               */
              if (
                key ===
                "pingback"
              ) {
                box[key] =
                  isDeferredYoutubeTeaser(
                    proposal
                  )
                    ? ""
                    : sourcePingback ||
                      proposal[
                        key
                      ];

                continue;
              }


              const override =
                analyzeHandoffValues[
                  key
                ];


              box[key] =
                !isEmptyValue(
                  override
                )
                  ? override
                  : proposal[
                      key
                    ];
            }


            /*
             * BINDINGS ARE NOW RESOLVED PER BOX.
             * A mixed run can contain Idea, Palette, YouTube and Teaser
             * boxes at the same time, each with its own product contract.
             */
            const product =
              contractByCreatedAssetType.get(
                String(
                  proposal
                    ?.asset_type ||
                  ""
                )
                  .trim()
                  .toLowerCase()
              );

            const bindings =
              Array.isArray(
                product
                  ?.contract
                  ?.ingredientBindings
              )
                ? product
                    .contract
                    .ingredientBindings
                : [];


            for (
              const binding
              of bindings
            ) {
              const boxField =
                String(
                  binding
                    ?.boxField ||
                  ""
                ).trim();

              const ingredientPath =
                String(
                  binding
                    ?.ingredientPath ||
                  ""
                ).trim();


              if (
                !boxField ||
                !ingredientPath
              ) {
                continue;
              }


              box.ingredients =
                setNestedValue(
                  isPlainObject(
                    box.ingredients
                  )
                    ? box.ingredients
                    : {},
                  ingredientPath,
                  box[
                    boxField
                  ]
                );
            }


            return box;
          }
        ),
      [
        selectedProposals,
        analyzeManagerOutputFields,
        analyzeHandoffValues,
        sourcePingback,
        contractByCreatedAssetType,
      ]
    );


  const handoffFieldNames =
    useMemo(
      () =>
        analyzeManagerOutputFields
          .map(
            (field) =>
              String(
                field?.key ||
                ""
              ).trim()
          )
          .filter(
            Boolean
          ),
      [
        analyzeManagerOutputFields,
      ]
    );


  const requiredHandoffFieldNames =
    useMemo(
      () => {
        const sharedBoxFields =
          Array.isArray(
            contracts
              ?.shared
              ?.boxFields
          )
            ? contracts
                .shared
                .boxFields
            : [];

        const requiredSharedFields =
          sharedBoxFields
            .filter(
              (field) =>
                field
                  ?.requiredAtHandoff ===
                true
            )
            .map(
              (field) =>
                String(
                  field?.key ||
                  ""
                ).trim()
            )
            .filter(
              Boolean
            );


        return [
          ...new Set([
            ...requiredSharedFields,
            "ingredients",
          ]),
        ];
      },
      [
        contracts,
      ]
    );


  const pingbackInvariantSatisfied =
    createHandoffBoxes.every(
      (box) => {
        const sourceType =
          String(
            box
              ?.source_type ||
            ""
          )
            .trim()
            .toLowerCase();

        if (
          sourceType !==
          "playlist"
        ) {
          return true;
        }

        if (
          isDeferredYoutubeTeaser(
            box
          )
        ) {
          return isEmptyValue(
            box
              ?.pingback
          );
        }

        return !isEmptyValue(
          box
            ?.pingback
        );
      }
    );


  const canSendToCreate =
    createHandoffBoxes.length >
      0 &&
    requiredHandoffFieldNames.length >
      0 &&
    pingbackInvariantSatisfied &&
    createHandoffBoxes.every(
      (box) =>
        requiredHandoffFieldNames.every(
          (key) =>
            !isEmptyValue(
              box[
                key
              ]
            )
        )
    );


  const handoffJobId =
    Number(
      createHandoffBoxes[0]
        ?.pub_run_id ||
      analysis
        ?.pub_run_id ||
      0
    );


  async function requestCreate(
    sealedBoxes,
    existingPolicy = {
      unshipped:
        "check",
      shipped:
        "check",
    }
  ) {
    const response =
      await fetch(
        CREATE_URL,
        {
          method:
            "POST",
          credentials:
            "include",
          headers: {
            "Content-Type":
              "application/json",
          },
          body:
            JSON.stringify({
              orders:
                sealedBoxes.map(
                  (box) => ({
                    box,
                  })
                ),
              existing_policy:
                existingPolicy,
            }),
        }
      );

    const data =
      await response.json();


    return {
      response,
      data,
    };
  }


  function acceptCreateResult(
    data,
    sealedBoxes
  ) {
    receivePubCom?.(
      data
    );


    const legacyExistingCount = (data.created || []).filter(entry => entry.asset?.idempotent).length;
    const existingCount = Number(data.existing_count || 0) + legacyExistingCount;
    const createdCount =
      Number(
        data.created_count ||
        0
      ) - legacyExistingCount;

    const queuedCount =
      Number(
        data.queued_count ||
        0
      );

    const failedCount =
      Number(
        data.failed_count ||
        0
      );

    const replacedCount =
      Number(
        data.replaced_count ||
        0
      );

    const newVersionCount =
      Number(
        data.new_version_count ||
        0
      );

    const createSummaryParts =
      [];
    if (existingCount > 0) createSummaryParts.push(`${existingCount} already created`);
    const outcomeByKey = new Map();
    for (const [entries, label] of [[data.created, "Created"], [data.queued, "Queued"], [data.existing, "Already Exists"], [data.failed, "Failed"]]) {
      for (const result of entries || []) {
        const box = sealedBoxes[result.index];
        if (!box) continue;
        outcomeByKey.set(createBoxKey(box), {
          label: label === "Created" && result.asset?.idempotent ? "Already Exists" : label,
          error: result.error || result.message || "",
        });
      }
    }
    setProposals(current => current.map(proposal => {
      const outcome = outcomeByKey.get(createBoxKey(proposal));
      return outcome ? { ...proposal, createOutcome: outcome, include: outcome.label === "Failed" } : proposal;
    }));


    if (createdCount > 0) {
      createSummaryParts.push(
        `${createdCount} asset${
          createdCount === 1
            ? ""
            : "s"
        } created`
      );
    }


    if (queuedCount > 0) {
      createSummaryParts.push(
        `${queuedCount} asset${
          queuedCount === 1
            ? ""
            : "s"
        } queued`
      );
    }


    if (replacedCount > 0) {
      createSummaryParts.push(
        `${replacedCount} existing asset${
          replacedCount === 1
            ? ""
            : "s"
        } replaced`
      );
    }


    if (newVersionCount > 0) {
      createSummaryParts.push(
        `${newVersionCount} new version${
          newVersionCount === 1
            ? ""
            : "s"
        }`
      );
    }


    if (failedCount > 0) {
      createSummaryParts.push(
        `${failedCount} failed`
      );
    }


    const removedCount = data.removed_pub_asset_ids?.length || 0;
    if (removedCount) createSummaryParts.push(`${removedCount} superseded asset${removedCount === 1 ? "" : "s"} removed`);
    createSummaryParts.push(...(data.cleanup_warnings || []));

    const createSummary =
      createSummaryParts.length
        ? createSummaryParts.join(
            " · "
          )
        : "No assets accepted by CREATE.";


    onCreateMessage?.(
      createSummary
    );


    const createFailures =
      Array.isArray(
        data.failed
      )
        ? data.failed
        : [];



    /*
     * CREATE failures are returned by batch index. Preserve enough of the
     * original sealed Box here so the error panel can identify the exact
     * failed asset even after the successful siblings have already moved on.
     */
    const detailedCreateFailures =
      createFailures.map(
        (failure) => {
          const batchIndex =
            Number(
              failure?.index
            );

          const hasBatchIndex =
            Number.isInteger(
              batchIndex
            ) &&
            batchIndex >= 0;

          const box =
            hasBatchIndex &&
            Array.isArray(
              sealedBoxes
            )
              ? sealedBoxes[
                  batchIndex
                ] || null
              : null;

          const assetType =
            String(
              failure?.asset_type ||
              box?.asset_type ||
              ""
            )
              .trim()
              .toLowerCase();

          const product =
            contractByCreatedAssetType.get(
              assetType
            );


          return {
            ...failure,

            batch_index:
              hasBatchIndex
                ? batchIndex
                : null,

            asset_type:
              assetType,

            output_label:
              product
                ?.contract
                ?.label ||
              humanize(
                assetType
              ),

            search_title:
              String(
                box
                  ?.search_title ||
                failure
                  ?.search_title ||
                ""
              ).trim(),

            sort_order:
              box
                ?.sort_order ??
              failure
                ?.sort_order ??
              null,

            source_type:
              String(
                failure
                  ?.source_type ||
                box
                  ?.source_type ||
                ""
              ).trim(),

            source_id:
              Number(
                failure
                  ?.source_id ||
                box
                  ?.source_id ||
                0
              ) || null,

            error:
              failure?.error ||
              failure?.message ||
              "CREATE failed.",
          };
        }
      );


    if (
      detailedCreateFailures.length
    ) {
      setPubStageErrors({
        stage:
          "create",
        code:
          "creator_failures",
        message:
          `${detailedCreateFailures.length} asset${
            detailedCreateFailures.length === 1
              ? ""
              : "s"
          } failed in CREATE.`,
        details:
          detailedCreateFailures,
      });
    }


    setHandoffOpen(
      false
    );


    const acceptedCount =
      createdCount +
      queuedCount + existingCount;

    const fullCreateSuccess =
      failedCount ===
        0 &&
      acceptedCount >
        0 &&
      acceptedCount ===
        sealedBoxes.length &&
      (analysis?.analysis_mode !== "mark" || proposals.every(proposal =>
        isAcceptedCreate(proposal) || outcomeByKey.has(createBoxKey(proposal))));


    if (fullCreateSuccess) {
      setAnalysis(
        null
      );

      setProposals(
        []
      );

      setAnalyzeHandoffValues(
        {}
      );

      setSourcePingback(
        ""
      );

      setAnalyzeExistingPolicy({
        unshipped:
          "check",
        shipped:
          "check",
      });

      setError(
        ""
      );

      clearPubStageErrors();

      onCreateComplete?.(
        createSummary
      );
    }
  }


  async function submitCreate(
    sealedBoxes,
    existingPolicy = {
      unshipped:
        "check",
      shipped:
        "check",
    }
  ) {
    setSendingToCreate(
      true
    );


    try {
      const {
        response,
        data,
      } =
        await requestCreate(
          sealedBoxes,
          existingPolicy
        );


      // An ARTICLES draft is a separate, permanent playlist product.
      // Only an explicit confirmation may authorize regeneration.
      if (data?.code === "article_already_published") {
        const article = Array.isArray(data?.matches) ? data.matches[0] : null;
        await dialog.confirm({
          title: "Article Already Published",
          message: `This playlist already has an article${article?.title ? `: ${article.title}` : ""}. Published articles can only be changed in ARTICLES.`,
          confirmLabel: "OK",
          cancelLabel: "Close",
        });
        return;
      }

      if (data?.code === "existing_article_warning") {
        const matches = Array.isArray(data?.matches) ? data.matches : [];
        const list = matches.map((m) => `${m.title || "Untitled article"} (draft #${m.article_id})`).join("\n");
        const overwrite = await dialog.confirm({
          title: matches.length === 1 ? "Article Draft Exists" : "Article Drafts Exist",
          message: `An article draft already exists for this playlist. Overwrite it?\n\n${list}\n\nYour edits to the existing draft will be replaced.`,
          confirmLabel: matches.length === 1 ? "Overwrite Draft" : "Overwrite Drafts",
          cancelLabel: "Cancel",
        });
        if (!overwrite) return;
        await submitCreate(sealedBoxes, {
          ...existingPolicy,
          article: "overwrite",
        });
        return;
      }

      if (
        response.status ===
          409 &&
        data?.code ===
          "existing_asset_warning"
      ) {
        const matches =
          Array.isArray(
            data?.matches
          )
            ? data.matches
            : [];

        const nextPolicy = {
          unshipped:
            data
              ?.existing_policy
              ?.unshipped ||
            existingPolicy
              ?.unshipped ||
            "check",
          shipped:
            data
              ?.existing_policy
              ?.shipped ||
            existingPolicy
              ?.shipped ||
            "check",
          article: existingPolicy?.article || "check",
        };


        const unshippedMatches =
          matches.filter(
            (match) =>
              String(
                match
                  ?.existing_state ||
                ""
              ).toLowerCase() ===
              "unshipped"
          );


        if (
          unshippedMatches.length >
            0 &&
          nextPolicy.unshipped ===
            "check"
        ) {
          const count =
            unshippedMatches.length;

          const replace =
            await dialog.confirm({
              title:
                count === 1
                  ? "Asset Already Created"
                  : "Assets Already Created",
              message:
                count === 1
                  ? "Rebuild this asset in place and send it back for approval?"
                  : `Rebuild these ${count} assets in place and send them back for approval?`,
              confirmLabel:
                count === 1
                  ? "Replace"
                  : "Replace All",
              cancelLabel:
                "Cancel",
            });


          if (!replace) {
            return;
          }


          nextPolicy.unshipped =
            "replace";
        }


        const shippedMatches =
          matches.filter(
            (match) =>
              String(
                match
                  ?.existing_state ||
                ""
              ).toLowerCase() ===
              "shipped"
          );


        if (
          shippedMatches.length >
            0 &&
          nextPolicy.shipped ===
            "check"
        ) {
          const count =
            shippedMatches.length;

          const createNewVersion =
            await dialog.confirm({
              title:
                count === 1
                  ? "Asset Already Shipped"
                  : "Assets Already Shipped",
              message:
                count === 1
                  ? "This asset combo has already been shipped. Create a new version?"
                  : `${count} asset combos have already been shipped. Create new versions?`,
              confirmLabel:
                count === 1
                  ? "Create New Version"
                  : "Create New Versions",
              cancelLabel:
                "Cancel",
            });


          if (!createNewVersion) {
            return;
          }


          nextPolicy.shipped =
            "new_version";
        }


        await submitCreate(
          sealedBoxes,
          nextPolicy
        );

        return;
      }


      if (
        !response.ok ||
        !data?.ok
      ) {
        throw new Error(
          data?.error ||
          "CREATE failed."
        );
      }


      acceptCreateResult(
        data,
        sealedBoxes
      );

    } catch (err) {
      setPubStageErrors({
        stage:
          "analyze",
        code:
          "handoff_failed",
        message:
          err?.message ||
          "Analyze handoff failed.",
      });

    } finally {
      setSendingToCreate(
        false
      );
    }
  }


  async function sendToCreate() {
    clearPubStageErrors();

    onCreateMessage?.(
      ""
    );


    if (!canSendToCreate) {
      setPubStageErrors({
        stage:
          "analyze",
        code:
          "incomplete_analyze_box",
        message:
          "One or more Analyze Manager output fields are incomplete.",
      });

      return;
    }

console.log(
  "CREATE BOXES",
  JSON.parse(JSON.stringify(createHandoffBoxes))
);

await submitCreate(
  createHandoffBoxes,
  analyzeExistingPolicy
);
  }


  const filterLabel =
    outputFilter ===
      "all"
      ? "All"
      : analyzeOutputContract
          ?.label ||
        humanize(
          outputFilter
        );

  const canEditSingleProduct =
    analysis?.analysis_mode !== "mark" &&
    outputFilter !==
      "all" &&
    Boolean(
      analyzeOutputContract
    );


  return (
    <>
      <AdminDialog open={Boolean(markChoice)} title="Saved MARK analysis"
        onCancel={() => finishMarkChoice(null)}
        actions={[
          { label: "Use MARK Analysis", onClick: () => finishMarkChoice("mark"), autoFocus: true },
          { label: "Create New Analysis", variant: "secondary", onClick: () => finishMarkChoice("regular") },
          { label: "View MARK Analysis", variant: "secondary", onClick: () => finishMarkChoice("view") },
          { label: "Cancel", variant: "secondary", onClick: () => finishMarkChoice(null) },
        ]}>
        {markChoice?.length > 1 && <label>Saved analysis
          <select value={markIndex} onChange={event => setMarkIndex(Number(event.target.value))}>
            {markChoice.map((item, index) => <option key={index} value={index}>
              {item.analysis_type} · {item.article_id ? `Article #${item.article_id} + ` : ""}Playlist #{item.playlist_id}
            </option>)}
          </select>
        </label>}
      </AdminDialog>
      <div className="admin-detail-workarea">
        <AdminToolbar>
          <label className="admin-field admin-field--compact">
            <span className="admin-field__label">
              Output
            </span>

            <select
              className="admin-field__control"
              value={outputFilter}
              onChange={(event) =>
                changeOutputFilter(event.target.value)
              }
            >
              {analyzeOutputTypes.map((type) => (
                <option
                  key={type.value}
                  value={type.value}
                >
                  {type.label}
                </option>
              ))}
            </select>
          </label>

          <label className="admin-field admin-field--grow">
            <span className="admin-field__label">
              Source Playlist
            </span>

            <input
              className="admin-field__control admin-field__control--full"
              type="text"
              list="pub-analyze-playlist-options"
              placeholder="Type a playlist title…"
              aria-label="Search source playlist by title"
              autoComplete="off"
              value={playlistSearch}
              disabled={loadingPlaylists || analyzing}
              onChange={(event) => {
                const value = event.target.value;
                setPlaylistSearch(value);
                const match = alphabetizedPlaylists.find((row) =>
                  playlistOptionLabel(row).toLowerCase() === value.trim().toLowerCase()
                );
                if (match) {
                  changePlaylist(String(match.playlist_id));
                } else if (playlistId) {
                  // Never analyze the previous playlist while a new title is being typed.
                  changePlaylist("");
                }
              }}
            />
            <datalist id="pub-analyze-playlist-options">
              {alphabetizedPlaylists.map((playlist) => (
                <option
                  key={playlist.playlist_id}
                  value={playlistOptionLabel(playlist)}
                />
              ))}
            </datalist>
          </label>

          {playlistId ? (
            <>
              <AdminButton
                type="button"
                variant="secondary"
                onClick={() => {
                  window.location.href =
                    `/admin/playlists/${playlistId}`;
                }}
              >
                Edit Playlist
              </AdminButton>

              <AdminButton
                type="button"
                variant="secondary"
                onClick={() => {
                  window.location.href =
                    "/admin/palette-viewers";
                }}
              >
                Edit PV Copy
              </AdminButton>
            </>
          ) : null}

          <AdminButton
            type="button"
            onClick={analyzeSource}
            disabled={analyzing || !playlistId}
          >
            {analyzing ? "Analyzing..." : "Analyze"}
          </AdminButton>
        </AdminToolbar>

        {contractError ? (
          <AdminEmptyState
            title="PUB contract failed"
            message={contractError}
          />
        ) : error ? (
          <AdminEmptyState
            title="Analyze failed"
            message={error}
          />
        ) : !analysis ? (
          <AdminEmptyState
            title="Analyze Source"
            message="Choose a source playlist. PUB will analyze it for all applicable outputs. Output is only a workbench filter."
          />
        ) : (
          <AdminStack gap="md" fill>
            {analysis?.article_seo && <AdminNotice>
              SEO {analysis.article_seo.changed ? "updated" : "already current"} for Article #{analysis.article_seo.article_id}.
            </AdminNotice>}
            {analysis?.analysis_mode === "mark" && analysis.skipped?.length > 0 && <AdminNotice>
              <ul>{analysis.skipped.map(item => <li key={item.mark_asset_index}>
                Already Exists · #{item.pub_asset_id}. {item.reason}
              </li>)}</ul>
            </AdminNotice>}
            {analysis?.analysis_mode === "mark" && <AdminToolbar>
              {analysis.mark_identity?.article_id > 0 && <AdminButton type="button" variant="secondary"
                disabled={publishingSource} onClick={() => publishMarkSource("article")}>Publish article</AdminButton>}
              <AdminButton type="button" variant="secondary" disabled={publishingSource}
                onClick={() => publishMarkSource("playlist")}>Make playlist public</AdminButton>
            </AdminToolbar>}
            {publicationNotice && <AdminNotice>{publicationNotice}</AdminNotice>}
            <AdminSectionHeader
              title={analysis?.source?.title || "Playlist"}
              meta={
                <>
                  {outputFilter === "all"
                    ? `${proposals.length} possible assets`
                    : `${visibleProposals.length} ${filterLabel} asset${
                        visibleProposals.length === 1 ? "" : "s"
                      } shown · ${proposals.length} total`}
                  {analysis?.pub_run_id
                    ? ` · Run #${analysis.pub_run_id}`
                    : ""}
                </>
              }
              actions={
                <>
                  <AdminButton
                    type="button"
                    variant="secondary"
                    onClick={addProposal}
                    disabled={!canEditSingleProduct}
                    title={
                      canEditSingleProduct
                        ? ""
                        : "Choose one Output filter before adding a manual row."
                    }
                  >
                    Add Row
                  </AdminButton>

                  <AdminButton
                    type="button"
                    variant="secondary"
                    onClick={() => setMarketingOpen(true)}
                    disabled={
                      !canEditSingleProduct ||
                      visibleProposals.length === 0
                    }
                    title={
                      canEditSingleProduct
                        ? ""
                        : "Choose one Output filter before calling MARK."
                    }
                  >
                    Call Mark
                  </AdminButton>

                  {analysis?.analysis_mode === "mark" && proposals.filter(proposal =>
                    proposal.ingredients?.mark_order?.replacement_asset_id && !isAcceptedCreate(proposal)).length > 1 && (
                    <AdminButton type="button" variant="secondary" onClick={() => {
                      changeOutputFilter("all");
                      setProposals(current => current.map(proposal => ({
                        ...proposal, include: Boolean(proposal.ingredients?.mark_order?.replacement_asset_id)
                          && !isAcceptedCreate(proposal),
                      })));
                      setHandoffOpen(true);
                    }}>Replace All</AdminButton>
                  )}

                  <AdminButton
                    type="button"
                    disabled={selectedCount === 0}
                    onClick={() => {
                      clearPubStageErrors();
                      setHandoffOpen(true);
                    }}
                  >
                    {selectedProposals.some(proposal => proposal.createOutcome?.label === "Failed")
                      ? `Retry outstanding (${selectedCount})` : `Send to CREATE (${selectedCount})`}
                  </AdminButton>
                </>
              }
            />

            {createMessage ? (
              <AdminNotice variant="success">
                {createMessage}
              </AdminNotice>
            ) : null}

            <PubStageErrors errors={pubStageErrors} />

            <AdminDataGrid
              ariaLabel="Analyze proposals"
              bordered
              minWidth={1050}
              verticalAlign="top"
            >
              <thead>
                <tr>
                  <th>
                    {analysis?.analysis_mode === "mark" && visibleProposals.some(proposal => !isAcceptedCreate(proposal)) ? (
                      <input type="checkbox" aria-label="Select all visible proposals"
                        checked={visibleProposals.every(proposal => isAcceptedCreate(proposal) || proposal.include)}
                        onChange={event => {
                          const include = event.target.checked;
                          const visibleKeys = new Set(visibleProposals.map(proposal => proposal.proposal_key));
                          setProposals(current => current.map(proposal =>
                            visibleKeys.has(proposal.proposal_key) && !isAcceptedCreate(proposal) ? { ...proposal, include } : proposal));
                        }} />
                    ) : "Use"}
                  </th>
                  <th>Order</th>
                  <th>Output</th>

                  {outputFilter === "all" ? (
                    <th>Sources</th>
                  ) : (
                    analyzeSourceColumns.map((column, index) => (
                      <th
                        key={`${
                          column?.ingredientPath || "source"
                        }-${index}`}
                      >
                        {column?.label || "Source"}
                      </th>
                    ))
                  )}

                  <th>Search Title</th>
                  <th>Description</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {visibleProposals.map((proposal) => {
                  const product =
                    productForProposal(
                      proposal,
                      contractByCreatedAssetType
                    );

                  const rowSourceColumns =
                    Array.isArray(
                      product?.contract?.workbench?.sourceColumns
                    )
                      ? product.contract.workbench.sourceColumns
                      : [];

                  return (
                    <tr key={proposal.proposal_key}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={proposal.ingredients?.mark_order?.replacement_asset_id
                            ? `Select replacement for asset #${proposal.ingredients.mark_order.replacement_asset_id}`
                            : `Select order ${proposal.display_order}`}
                          checked={proposal.include}
                          disabled={isAcceptedCreate(proposal)}
                          onChange={(event) =>
                            updateProposal(
                              proposal.proposal_key,
                              {
                                include: event.target.checked,
                              }
                            )
                          }
                        />
                      </td>

                      <td>{proposal.display_order}</td>

                      <td>
                        <div>
                          {product?.contract?.label ||
                            humanize(proposal.asset_type)}
                        </div>
                        {proposal.ingredients?.mark_order?.replacement_asset_id && !isAcceptedCreate(proposal) && (
                          <div className="admin-grid-cell__secondary">
                            Already Exists · #{proposal.ingredients.mark_order.replacement_asset_id}
                          </div>
                        )}
                        {proposal.createOutcome && <div className="admin-grid-cell__secondary">
                          {proposal.createOutcome.label}{proposal.createOutcome.error ? ` · ${proposal.createOutcome.error}` : ""}
                        </div>}

                        {String(proposal?.asset_type || "")
                          .trim()
                          .toLowerCase() === "youtube_video" &&
                        Number(
                          proposal?.estimated_duration_ms || 0
                        ) > 0 ? (
                          <div className="admin-grid-cell__secondary">
                            Est. runtime:{" "}
                            {formatEstimatedRuntime(
                              proposal.estimated_duration_ms
                            )}
                          </div>
                        ) : null}
                      </td>

                      {outputFilter === "all" ? (
                        <td>
                          <ProposalSources
                            proposal={proposal}
                            sourceColumns={rowSourceColumns}
                          />
                        </td>
                      ) : (
                        analyzeSourceColumns.map((column, index) => {
                          const previewItem =
                            proposalIngredientPreviewItem(
                              proposal,
                              column?.ingredientPath
                            );

                          return (
                            <td
                              key={`${
                                column?.ingredientPath || "source"
                              }-${index}`}
                            >
                              {previewItem ? (
                                <SourcePreview item={previewItem} />
                              ) : (
                                "—"
                              )}
                            </td>
                          );
                        })
                      )}

                      <td>
                        <AdminTableTextarea
                          width={200}
                          rows={3}
                          value={proposal.search_title}
                          readOnly={isAcceptedCreate(proposal)}
                          onChange={(event) =>
                            updateProposal(
                              proposal.proposal_key,
                              {
                                search_title: event.target.value,
                              }
                            )
                          }
                        />
                      </td>

                      <td>
                        <AdminTableTextarea
                          width={330}
                          rows={5}
                          value={proposal.description}
                          readOnly={isAcceptedCreate(proposal)}
                          onChange={(event) =>
                            updateProposal(
                              proposal.proposal_key,
                              {
                                description: event.target.value,
                              }
                            )
                          }
                        />
                      </td>

                      <td>
                        {proposal.ingredients?.mark_order?.replacement_asset_id && !isAcceptedCreate(proposal) && (
                          <AdminButton type="button" variant="secondary" onClick={() => {
                            setProposals(current => current.map(row => ({
                              ...row, include: row.proposal_key === proposal.proposal_key,
                            })));
                            setHandoffOpen(true);
                          }}>Replace</AdminButton>
                        )}
                        <AdminButton
                          type="button"
                          variant="secondary"
                          onClick={() =>
                            removeProposal(proposal.proposal_key)
                          }
                        >
                          Remove
                        </AdminButton>
                      </td>
                    </tr>
                  );
                })}

                {visibleProposals.length === 0 ? (
                  <tr>
                    <td
                      className="admin-grid-empty"
                      colSpan={
                        6 +
                        (outputFilter === "all"
                          ? 1
                          : analyzeSourceColumns.length)
                      }
                    >
                      No {filterLabel} proposals found.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </AdminDataGrid>
          </AdminStack>
        )}
      </div>

      <AdminFullScreenOverlay
        open={marketingOpen}
        ariaLabel="Marketing"
      >
        <MarketingWorkspace
          mode="call"
          title="Marketing"
          request={{
            tags: [
              analyzeOutputContract?.channel || "pinterest",
            ],
            deliverables: [
              {
                key: "search_title",
                label: "Search Titles",
                count: visibleProposals.length || 1,
                allowDuplicates: true,
              },
              {
                key: "description",
                label: "Descriptions",
                count: visibleProposals.length || 1,
                allowDuplicates: true,
              },
            ],
          }}
          onReturn={handleMarkReturn}
          onClose={() => setMarketingOpen(false)}
        />
      </AdminFullScreenOverlay>

      <AdminWorkbenchDrawer
        open={handoffOpen}
        portal
        padded
        width={440}
        title="Analyze Handoff"
        onClose={() => setHandoffOpen(false)}
        footer={
          <AdminButton
            type="button"
            fullWidth
            disabled={!canSendToCreate || sendingToCreate}
            onClick={sendToCreate}
          >
            {sendingToCreate
              ? "Sending..."
              : `Send ${createHandoffBoxes.length} Box${
                  createHandoffBoxes.length === 1 ? "" : "es"
                } to CREATE`}
          </AdminButton>
        }
      >
        <AdminStack gap="md">
          <PubStageErrors errors={pubStageErrors} />

          <AnalyzeHandoffSummary
            jobId={handoffJobId}
            boxes={createHandoffBoxes}
            fieldNames={handoffFieldNames}
            pingback={sourcePingback}
            showPingback={
              handoffFieldNames.includes("pingback")
            }
          />
        </AdminStack>
      </AdminWorkbenchDrawer>
    </>
  );
}

function formatEstimatedRuntime(
  durationMs
) {
  const milliseconds =
    Number(
      durationMs ||
      0
    );


  if (
    !Number.isFinite(
      milliseconds
    ) ||
    milliseconds <=
      0
  ) {
    return "—";
  }


  const totalSeconds =
    Math.round(
      milliseconds /
      1000
    );

  const minutes =
    Math.floor(
      totalSeconds /
      60
    );

  const seconds =
    totalSeconds %
    60;


  return `${minutes}:${String(
    seconds
  ).padStart(
    2,
    "0"
  )}`;
}


function productForProposal(
  proposal,
  contractByCreatedAssetType
) {
  return contractByCreatedAssetType.get(
    String(
      proposal
        ?.asset_type ||
      ""
    )
      .trim()
      .toLowerCase()
  ) ||
  null;
}


function createBoxKey(box) {
  return JSON.stringify([box.pub_run_id, box.source_type, box.source_id, box.asset_type, box.sort_order]);
}

function isAcceptedCreate(proposal) {
  return ["Created", "Queued", "Already Exists"].includes(proposal.createOutcome?.label);
}

function normalizeProposal(
  proposal,
  index
) {
  return {
    ...proposal,

    proposal_key:
      proposal
        .proposal_key ||
      `analyze-row-${index + 1}`,

    /*
     * Keep Manager sort_order untouched. It is part of logical asset
     * identity. display_order exists only for the workbench.
     */
    sort_order:
      proposal
        .sort_order ??
      null,

    display_order:
      proposal
        .sort_order ??
      index + 1,

    include:
      proposal.include ?? !proposal.ingredients?.mark_order?.replacement_asset_id,

    search_title:
      proposal
        .search_title ||
      "",

    description:
      proposal
        .description ||
      "",

    pingback:
      proposal
        .pingback ||
      "",

    ingredients:
      isPlainObject(
        proposal
          .ingredients
      )
        ? proposal.ingredients
        : {},
  };
}


function ProposalSources({
  proposal,
  sourceColumns,
}) {
  if (
    !Array.isArray(sourceColumns) ||
    sourceColumns.length === 0
  ) {
    return "—";
  }

  const rows =
    sourceColumns
      .map((column, index) => ({
        key: `${column?.ingredientPath || "source"}-${index}`,
        label: column?.label || "Source",
        item: proposalIngredientPreviewItem(
          proposal,
          column?.ingredientPath
        ),
      }))
      .filter((row) => row.item);

  if (rows.length === 0) {
    return "—";
  }

  return (
    <div className="admin-source-list">
      {rows.map((row) => (
        <div key={row.key}>
          <div className="admin-source-list__label">
            {row.label}
          </div>

          <SourcePreview item={row.item} />
        </div>
      ))}
    </div>
  );
}

function proposalIngredientPreviewItem(
  proposal,
  ingredientPath
) {
  const value =
    getNestedValue(
      proposal
        ?.ingredients,
      ingredientPath
    );


  if (
    value ===
      undefined ||
    value ===
      null ||
    String(
      value
    ).trim() ===
      ""
  ) {
    return null;
  }


  return {
    file_path:
      value,
  };
}


function getNestedValue(
  source,
  path
) {
  const parts =
    String(
      path ||
      ""
    )
      .split(
        "."
      )
      .map(
        (part) =>
          part.trim()
      )
      .filter(
        Boolean
      );

  let cursor =
    source;


  for (
    const part
    of parts
  ) {
    if (
      cursor ===
        null ||
      cursor ===
        undefined ||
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


function SourcePreview({
  item,
}) {
  const imageUrl =
    browserImageUrl(
      item?.image_url ||
      item?.file_path
    );

  const label =
    item?.photo_library_id
      ? `Photo #${item.photo_library_id}`
      : "";

  const detail =
    item?.title ||
    (item?.file_path
      ? sourceFileName(item.file_path)
      : "");

  return (
    <AdminMediaPreview
      imageUrl={imageUrl}
      label={label}
      detail={detail}
      detailTitle={
        !item?.title && item?.file_path
          ? item.file_path
          : ""
      }
    />
  );
}

function browserImageUrl(
  value
) {
  let raw =
    String(
      value ||
      ""
    ).trim();


  if (!raw) {
    return "";
  }


  const pipeIndex =
    raw.indexOf(
      "|"
    );


  if (
    pipeIndex >=
    0
  ) {
    raw =
      raw
        .slice(
          pipeIndex +
          1
        )
        .trim();
  }


  if (
    /^https?:\/\//i.test(
      raw
    )
  ) {
    return raw;
  }


  const projectMarker =
    "/colorfix/";

  const markerIndex =
    raw.lastIndexOf(
      projectMarker
    );


  if (
    markerIndex >=
    0
  ) {
    raw =
      raw.slice(
        markerIndex +
        projectMarker.length
      );
  }


  if (
    /^\/(?:home\d*|var|srv|opt)\//i.test(
      raw
    )
  ) {
    return "";
  }


  return (
    "/" +
    raw.replace(
      /^\/+/, 
      ""
    )
  );
}


function sourceFileName(
  value
) {
  const raw =
    String(
      value ||
      ""
    ).trim();


  if (!raw) {
    return "";
  }


  const parts =
    raw.split(
      "/"
    );


  return parts[
    parts.length - 1
  ] ||
  raw;
}


function collectPubComDispositions(
  payload
) {
  if (
    !payload ||
    typeof payload !==
      "object"
  ) {
    return [];
  }


  const collected =
    [];

  const append = (
    value
  ) => {
    if (
      !Array.isArray(
        value
      )
    ) {
      return;
    }


    for (
      const disposition
      of value
    ) {
      if (
        disposition &&
        typeof disposition ===
          "object"
      ) {
        collected.push(
          disposition
        );
      }
    }
  };


  append(
    payload.pubcom
  );


  for (
    const key
    of [
      "created",
      "queued",
      "failed",
    ]
  ) {
    const entries =
      Array.isArray(
        payload[key]
      )
        ? payload[key]
        : [];


    for (
      const entry
      of entries
    ) {
      append(
        entry
          ?.pubcom
      );
    }
  }


  append(
    payload
      ?.result
      ?.pubcom
  );


  return collected;
}


function hasOperationalPubCom(
  payload
) {
  return collectPubComDispositions(
    payload
  ).some(
    (disposition) => {
      const display =
        String(
          disposition
            ?.display ||
          ""
        ).toLowerCase();

      const signalType =
        String(
          disposition
            ?.signal
            ?.type ||
          ""
        ).toLowerCase();


      return (
        display ===
          "toast" ||
        display ===
          "popup" ||
        signalType ===
          "notice" ||
        signalType ===
          "ineligible" ||
        signalType ===
          "unavailable"
      );
    }
  );
}


function isDeferredYoutubeTeaser(
  value
) {
  const channel =
    String(
      value
        ?.channel ||
      ""
    )
      .trim()
      .toLowerCase();

  const assetType =
    String(
      value
        ?.asset_type ||
      ""
    )
      .trim()
      .toLowerCase();

  const pinterestChannel =
    channel ===
      "pinterest" ||
    channel ===
      "pin";

  return (
    pinterestChannel &&
    assetType.includes(
      "teaser"
    )
  );
}


function isPlainObject(
  value
) {
  return Boolean(
    value &&
    typeof value ===
      "object" &&
    !Array.isArray(
      value
    )
  );
}


function setNestedValue(
  source,
  path,
  value
) {
  const next = {
    ...source,
  };

  const parts =
    String(
      path ||
      ""
    )
      .split(
        "."
      )
      .map(
        (part) =>
          part.trim()
      )
      .filter(
        Boolean
      );


  if (!parts.length) {
    return next;
  }


  let cursor =
    next;


  for (
    let index = 0;
    index <
      parts.length - 1;
    index++
  ) {
    const key =
      parts[
        index
      ];

    const child =
      isPlainObject(
        cursor[
          key
        ]
      )
        ? cursor[
            key
          ]
        : {};


    cursor[
      key
    ] = {
      ...child,
    };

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


  return next;
}


function isEmptyValue(
  value
) {
  if (
    value ===
      null ||
    value ===
      undefined
  ) {
    return true;
  }


  if (
    typeof value ===
    "string"
  ) {
    return (
      value.trim() ===
      ""
    );
  }


  if (
    Array.isArray(
      value
    )
  ) {
    return (
      value.length ===
      0
    );
  }


  if (
    typeof value ===
      "object"
  ) {
    return (
      Object.keys(
        value
      ).length ===
      0
    );
  }


  return false;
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
      (character) =>
        character
          .toUpperCase()
    );
}


function AnalyzeHandoffSummary({
  jobId,
  boxes,
  fieldNames,
  pingback,
  showPingback,
}) {
  const boxCount =
    Array.isArray(boxes)
      ? boxes.length
      : 0;

  return (
    <AdminStack gap="lg">
      <div>
        <div className="admin-eyebrow">
          Handing to CREATE
        </div>

        <div className="admin-summary-title">
          Run #{jobId || "—"}
        </div>

        <div className="admin-summary-meta">
          {boxCount} Box{boxCount === 1 ? "" : "es"}
        </div>
      </div>

      {showPingback ? (
        <label className="admin-field">
          <span className="admin-field__label">
            Source Playlist Pingback
          </span>

          <input
            className="admin-field__control admin-field__control--full"
            type="text"
            value={pingback}
            readOnly
          />
        </label>
      ) : null}

      <div>
        <div className="admin-eyebrow">
          Each Box Contains
        </div>

        <div className="admin-key-list">
          {fieldNames.map((fieldName) => (
            <div
              key={fieldName}
              className="admin-key-list__item"
            >
              <code>
                {fieldName}
                {fieldName === "ingredients" ? " {}" : ""}
              </code>
            </div>
          ))}
        </div>
      </div>
    </AdminStack>
  );
}
