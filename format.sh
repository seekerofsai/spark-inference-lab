#!/usr/bin/env bash
set -eu
book=$1
python3 links.py "$book"
if [[ -n "${SKILL:-}" ]]; then
    opts=(--middle --print-output Summary --print-output Policies --print-output Economics --print-input Inputs --print-input Evidence)
    # The formatter normalizes the order of new print area and title names on pass two.
    python3 "$SKILL/container_tools/set_default_font.py" "$book" "${opts[@]}"
    python3 "$SKILL/container_tools/set_default_font.py" "$book" "${opts[@]}"
    python3 "$SKILL/container_tools/check_style.py" "$book" "${opts[@]}" \
      --title Summary!B2:E2 --title Inputs!B2:H2 --title Economics!B2:E2 --title Policies!B2:J2 --title Evidence!B2:H2 \
      --gutter Summary!A --gutter Inputs!A --gutter Economics!A --gutter Policies!A --gutter Evidence!A \
      --neutral-header Summary!B5:E5 --neutral-header Inputs!B18:F18 --neutral-header Inputs!B22:E22 \
      --neutral-header Economics!B5:E5 --neutral-header Policies!B7:J7 --neutral-header Evidence!B5:H5 \
      --result-body Summary!C13:E18 --result-body Summary!C22:E27 --result-body Policies!D8:J19 \
      --result-body Economics!C45:E52 --result-body Economics!C56:E63
    python3 "$SKILL/container_tools/check_formulas.py" "$book" \
      --direct-link Summary!C6:E10 --direct-link Summary!C13:E18 --direct-link Summary!C22:E27 \
      --direct-link Summary!C34:C36 --direct-link Economics!C6:E13 --direct-link Economics!C16:E23 \
      --business-rule Economics!C33:E33 'Peak, window and reserve requirements must be valid before reporting service capacity' \
      --business-rule Economics!C46:E46 'An incomplete tariff or traffic mix cannot be priced' \
      --business-rule Economics!C57:E57 'An incomplete tariff or traffic mix cannot be priced'
    python3 "$SKILL/container_tools/check_worksheet_order.py" "$book"
fi
