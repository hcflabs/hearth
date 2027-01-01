# Chart test suites

`charts/hearth/tests/*_test.yaml` are `helm-unittest` suites.

| Area | Suite |
| --- | --- |
| Golden snapshots: default, ingress enabled, HPA enabled, ingress+HPA, production overlay | `render_test.yaml` |
| Required labels/annotations (`helm.sh/chart`, `app.kubernetes.io/*`, pod config checksum) and default hardening | `labels_annotations_test.yaml` |
| Production overlay (HPA, PDB, NetworkPolicy, PVC, ingress/TLS, security contexts, config) | `prod_overlay_test.yaml` |
| Rendering guards (`image.tag=latest`, digest pinning) | `validation_test.yaml` |

Snapshots are generated and stored in `__snapshot__/` by `helm-unittest`. The
suites pin `chart.version`/`chart.appVersion` for snapshot tests so release
version bumps do not churn golden files. Whenever `charts/**` values or
templates change, regenerate and commit the snapshots in the same pull request.

## Commands

From the repository root:

```bash
# Full chart validation: helm unittest snapshots first (fail fast with an
# actionable --update-golden hint), helm lint (default + production),
# helm template + kubeconform -strict, and negative guard cases.
make chart-test        # or: npm run chart:test

# Regenerate golden snapshot files after an intentional values/template change.
make chart-test-update # or: npm run chart:update-golden

# chart-testing lint and kind install smoke (skips install when kind/Docker
# is unavailable).
make chart-test-ct
```

`make chart-test-update` runs `helm unittest --update-snapshot`, which rewrites
`charts/hearth/tests/__snapshot__/render_test.yaml.snap`. Review the diff
before committing.

## chart-testing (`ct`) configuration

- `tests/ct/config.yaml` — chart-testing config (Chart.yaml schema, values
  lint, maintainer/version increment checks disabled).
- `tests/ct/chart_schema.yaml`, `tests/ct/lintconf.yaml` — yamale/yamllint
  configuration used by `ct`.
- `ci/kind-values.yaml` — CI-only values installing nginx-unprivileged so
  `ct install` can become Ready on a kind cluster without the private Hearth
  image or a database.

`tests/` and `ci/` are excluded from the packaged chart via `.helmignore`.
