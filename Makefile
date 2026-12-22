PYTHON ?= python3
NODE ?= node
RUN ?= evidence/20261222T020257Z
DEST ?= runs/report

.PHONY: test bench report workbook
test:
	$(PYTHON) -m unittest -v

bench:
	$(PYTHON) fetch.py
	bash run.sh

report:
	mkdir -p "$(DEST)"
	$(PYTHON) analyze.py "$(RUN)" > "$(DEST)/metrics.tmp"
	mv "$(DEST)/metrics.tmp" "$(DEST)/metrics.json"
	$(PYTHON) economics.py "$(DEST)/metrics.json" > "$(DEST)/costs.json"

workbook: report
	$(NODE) workbook.mjs "$(DEST)/metrics.json" "$(DEST)/inference-economics.xlsx"
	bash format.sh "$(DEST)/inference-economics.xlsx"
	$(NODE) verify.mjs "$(DEST)/inference-economics.xlsx" "$(DEST)/metrics.json"
