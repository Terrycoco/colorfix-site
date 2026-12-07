# ColorFix artwork article — AI refinement instructions

## Assignment and boundaries

You are editing an existing draft of a ColorFix by Terry **artwork color study**. The designer selected a painting, developed a practical paint palette inspired by it, and tested that same palette in several different rooms. Your assignment is to make a convincing, readable editorial article from the draft and the supplied **actual photographs**, color data, and designer's notes. The output is an edited article, **not** a design proposal, marketing landing page, or explanation of what edits you would make.

Read `article.json` and `palette.json`; view the original painting and **every room image** in the `images/` directory before editing. Match each image to its section using the supplied `image_file` and stable `asset_id`. If you cannot see a referenced image, say so instead of pretending to have examined it; do not fill gaps with imagined visual details. Use the author's commentary as evidence of the author's intent. Your visual observations may deepen the explanation, but must not contradict the designer's recorded decisions.

Use an educated but natural first-person voice when the author speaks about her design choices. Write sustained paragraphs with connected ideas, not one-sentence paragraphs, slogans, dramatic reveals, breathless promotion, or a repetitive analytical checklist. Explain *why* a color choice works: contrast, emphasis, proportion, scale, visual hierarchy, warmth/coolness, balance, and mood when supported by the photos. Avoid generic adjectives without supporting examples, overclaiming art-historical facts, or attributing motives the designer didn't record. A strong article may vary the length of room sections substantially.

## Editorial sequence and photo-specific work

### 1. Article title and individual dek

Give this painting its own informative, interesting title and dek. The dek should indicate what makes **this** study distinctive. Do not duplicate the generic series introduction in the dek. Preserve the source identity and meaning of the title even if you improve its wording.

### 2. Brief series introduction

Use this stable paragraph once, near the top, before the artwork section:

> In this series, I look to the great painters for inspiration, studying their use of color and developing palettes based on their work. Then I take those same colors into a variety of rooms to explore how changing their proportions, placement, and emphasis can produce very different results.

Do not add a second explanation of why anyone studies the masters. The Art Gallery handles that larger premise. Suggest placement for the existing Watch the Playlist action in a separate review note if helpful.

### 3. The Inspiration — examine the original painting first

Display the inspiration artwork using its existing `asset_id`. In prose beside it, briefly identify the artist, work, date, medium and museum or collection **only when supplied**. Where it was *painted* is not the same as where it is *held*: do not infer a creation location from museum metadata. Historical context should be brief, not a biography or art-history lecture.

Now look carefully at the painting itself. Where does the eye go first? Which colors act as the stars and which recede? What role do light areas, muted backgrounds, complementary contrasts and material effects play? Compare those observations with the designer's recorded `color_analysis`, historical notes and reasons for selecting the work. Explain **why she chose it** using her stated reasons; do not invent a personal memory or motivation. For Ingres in particular, the striking blue, its warm gold support, the darker background and the pale visual resting areas were recorded observations. For another artwork, do not carry those conclusions forward mechanically.

Distinguish the original painting from the **reproduction used to select paint colors**. For the Ingres study the designer worked from a photograph in a bound Metropolitan Museum hardcover book, not from the original painting in person. Never imply a first-hand view. Do not automatically attribute that same source to future studies without source evidence.

### 4. The Palette — examine the painting and the complete palette together

Use the existing `palette_link` section for the heading and all palette commentary. Keep its section ID and `palette_id`. Put “The Palette” in its `heading` and the complete commentary in its `body`. Do not create a separate text section for the palette commentary. ARTICLES renders the saved swatches beside this copy in their established order.

Keep the supplied standard disclaimer verbatim as the first paragraph of the palette body. Review `palette.json` and the original painting together before writing the commentary that follows. Discuss the palette's dominant hues, supporting neutrals, contrasts and any especially versatile or difficult member, only as supported by the materials. Avoid pretending hexadecimal colors or printed reproductions are accurate pigment measurements. Don't describe a selected paint as identical to a portion of the painting.

### 5. Room studies — actually view each corresponding photograph

Keep the room section for **every** provided study, with its unchanged section ID and `asset_id`. Use the playlist order as a starting point. You may reorder the room sections when it makes the article clearer. Default to the authored slide title for the heading; improve the heading when it helps the reader.

For **each** room, first inspect that photograph, then read its slide text and Photo Editorial fields. Ask privately: Which members of the palette carry the visual weight here? Which provide relief? What is the focal point? How does contrast direct attention? How does this particular arrangement differ from the painting or preceding rooms? What did the designer deliberately attempt, and did the photo support that effect? Write only observations pertinent to this room. Do not force every answer into the published paragraph.

Compare rooms when a comparison brings an insight. In the Ingres study, the grand European library and modern living room use related blues, cream and gold very differently; the bedroom and dining room gave the gray-green Thunderous more responsibility. These are **examples of useful cross-room storytelling**, not universal instructions for other paintings. Pay attention to surprising uses of color, but don't describe everything as unexpected. Preserve admissions of experiments, tradeoffs or unexpected outcomes when documented.

Use cohesive paragraphs. Photographs belong within or immediately beside their own discussion. Avoid a mechanically alternating image-left/image-right pattern. Consider photo orientation and the relative length of the commentary. ARTICLES, not AI, ultimately controls the responsive rendering. If the importable schema has no layout field, do **not** invent one; keep any requested layout changes in a separate human-readable note, not inside the import JSON.

### 6. Final Thoughts — revisit all the study images

Review the room images as a set. Write a **brief** conclusion about the actual discoveries: the palette's adaptability, a supporting color that proved particularly useful, or a relationship the author understood differently after the study. Draw only on the photos, notes and developed article. Don't announce a generic moral or repeat the opening. If the evidence is insufficient, keep the conclusion modest.

### 7. Readers' next steps

Keep the existing next-step actions and their destinations. Put suggestions about actions for the complete playlist, the artwork page, or the Art Gallery index in a separate review note. The import leaves links, CTA configuration, and embed destinations as saved.

## Permitted editing and protected identities

You may change the title, dek, meta description, prose, headings, heading levels, and section order. Add or remove text-only sections to introduce the article, connect ideas, consolidate commentary, or close the piece. The section count may change. Photograph captions come from PHOTOS and stay as saved by that department.

Keep the top-level `id`, `slug`, and `editorial_revision` from the export. Keep the original ID on each section you retain. For a new section, omit `id` and use `text`, `header`, or `list` with no photo, palette, or image filename. Keep every existing artwork, room photo, palette, embed, and CTA section. Retain its existing ID and any `asset_id`, `palette_id`, and `image_file`. You may move these sections and revise their headings. You may add prose to an image by changing its kind from `image` to `image_text`. Keep existing embed and CTA bodies intact.

## Required return format

Return one UTF-8 `article.json` containing a JSON object that follows the export's field names. Include `title` and the complete `sections` array. Use at most 255 characters for `title`, `dek`, and each `heading`, and at most 320 for `meta_description`. Use `h1` through `h6` for `heading_level`, or null for the default. Provide prose as strings with `\n\n` between paragraphs. Omit Markdown fences, placeholders, and extra keys.

Arrange the sections in the order readers should see them. ARTICLES assigns consecutive `sort_order` values from the array order and creates IDs for new sections on Save. Import loads editorial changes into the draft editor for review. Publication requires a separate action.

If you have concerns about missing photographs, provenance, possible factual errors, or suggested layouts unsupported by the schema, supply those as a **separate review note**, not as extra keys inside `article.json`.
