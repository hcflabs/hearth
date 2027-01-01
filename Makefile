SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c

CHART_DIR ?= charts/hearth
HELM ?= helm

.PHONY: help chart-test chart-test-update chart-test-ct

help:
	@printf '%s\n' \
		'chart-test         Run helm unittest snapshots (fail fast), helm lint, kubeconform and guard checks' \
		'chart-test-update  Regenerate helm unittest golden snapshot files' \
		'chart-test-ct      Run chart-testing lint and kind install smoke (requires ct/kind)'

chart-test:
	HELM_BIN="$(HELM)" node scripts/chart-test.mjs

chart-test-update:
	HELM_BIN="$(HELM)" node scripts/chart-test.mjs --update-golden

chart-test-ct:
	ct lint --config $(CHART_DIR)/tests/ct/config.yaml --all
	@if command -v kind >/dev/null 2>&1 && docker info >/dev/null 2>&1; then \
		kind create cluster --name hearth-chart-ci --wait 120s; \
		trap 'kind delete cluster --name hearth-chart-ci >/dev/null 2>&1 || true' EXIT; \
		ct install --config $(CHART_DIR)/tests/ct/config.yaml --all --namespace hearth-ci \
			--helm-extra-args "--timeout 240s"; \
	else \
		echo "kind cluster unavailable; skipping ct install"; \
	fi
