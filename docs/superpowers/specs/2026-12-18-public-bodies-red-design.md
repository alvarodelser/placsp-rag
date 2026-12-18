# Public bodies in the Red — design and implementation plan (2026-12-18)

Design agreed in the study artifact «Órganos and hierarchy design»
(https://claude.ai/artifact/W3yVG1ZiPrMLqJUcLrvN6h). This spec records it and splits the build.

## The design

- **One blue dot per public NIF.** An órgano and the empresa it also is (`SAME_ENTITY_AS`) are one blue dot:
  no green twin, no 8. A public body is blue in every role, also when it wins.
- **Green arc on the rim** where its won contracts enter. No arc if it never wins.
- **Sectors round a body, sized by what there is to show**, measured clockwise from its superior: the superior
  up (a cone), the green sector next to it, the rest for what it tenders. Unfolded: own contracts in the
  middle, each dependent in a wedge on either side with its contracts fanned behind it.
- **Lines leave a node in its colour and turn grey** within ~18 px: blue from a buyer, green from a winner or
  from the green arc. One stroke, one width.
- **Labels in the colour of what they name**: public bodies blue, companies green, contracts graphite, lots the
  lot grey.
- **«Depende de»** is a straight blue drop: grows out of the dependent, fades in, ends round and thin.
- **Washes**: pale blue behind one NIF (a body and its unfolded units); pale grey behind a contract opened into
  its lots. Computed once per layout change, cached, drawn as an image.
- **UTE members**: green drops from each member to the UTE (when `MEMBER_OF` is ingested).
- **Encargos** are ordinary contracts (the «propios» channel flags them). From the superior they sit in a row
  across the drop, at its middle, landing on the green arc.
- **The profile's hierarchy plot** is an org chart (tidy tree, right-angled links) that selects what the KPIs
  and the sunburst show, for one órgano or with its dependents.

## Phases

1. **Frontend, with today's data** (this change):
   - merge each `SAME_ENTITY_AS` pair into the authority's dot for drawing (`model.js` `display`): the empresa's
     links move to the authority and keep their role (`win`); the 8 and its code go;
   - expanding such a body also loads its empresa's page, so its wins come with it; the dial puts the
     superior first, then the wins, then the rest, so the sectors size themselves by count;
   - the green arc, drawn over the angles of the won links;
   - links with a coloured start; labels in their kind's colour;
   - `PART_OF` as the fading blue drop in every view (no slate arrow);
   - the grey wash behind a contract opened into its lots;
   - Legend: the new marks.
2. **API** (done): one node per public NIF: `_TWINS` returns every órgano of each public empresa with its DIR3
   depth and contract count; `graph_shape.main_unit` picks the main one (shallowest, then most contracts,
   then id), marked `main`, `nif`, `units`; other units only when already drawn, with `unit_of`. Contract nodes
   carry `channel` («propios»: an encargo, said in the popup). Client: the empresa merges into the main
   órgano; a unit does not pull in the NIF's wins; what a body won from its superior goes in a row across
   the drop's middle, clockwise side; with the superior already drawn the sectors open round it.
3. **Unfold** a body's units into wedges on the blue wash, «+N dependientes» when folded.
4. **Profile**: the org-chart selector driving KPIs and sunburst (tree endpoint with per-unit own and summed
   figures and CPV mix).
5. **UTE members** as green drops, when the ingest lands; then BORME groups and public holdings.

## Open

- A dependent that wins: its wins on the body's arc, or its own arc when unfolded.
- Main órgano when two units of a NIF tie.
- Org chart depth before «+N».
- The «medios propios» filter: switch from «same DIR3 root» to the «propios» channel.
