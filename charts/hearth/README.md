# Hearth Helm chart

Deploys the Hearth Next.js web application and its supporting Kubernetes
resources.

## Requirements

- Kubernetes 1.25+ (uses `networking.k8s.io/v1` Ingress and `autoscaling/v2` HPA)
- Helm 4 (chart format `apiVersion: v2`)

## Install from the published OCI registry (GHCR)

Released charts are published to GitHub Container Registry as OCI artifacts at
`oci://ghcr.io/hcflabs/charts/hearth`. Each GitHub Release also carries the
packaged `hearth-<version>.tgz` chart archive and its `.sha256` checksum.

The package is private to the `hcflabs` organization, so authenticate first
with a GitHub token that has `read:packages`:

```bash
echo "$GH_TOKEN" | helm registry login ghcr.io --username <github-user> --password-stdin
```

(If the package visibility is changed to public, anonymous pulls work without
`helm registry login`.)

Show metadata or pull the exact released version:

```bash
helm show chart oci://ghcr.io/hcflabs/charts/hearth --version 0.3.2
helm pull oci://ghcr.io/hcflabs/charts/hearth --version 0.3.2
```

Install or upgrade the exact released version. `helm repo add` does not support
OCI registries, so reference the chart directly with its `oci://` URL:

```bash
helm upgrade --install hearth oci://ghcr.io/hcflabs/charts/hearth \
  --version 0.3.2 \
  --namespace hearth \
  --create-namespace \
  -f charts/hearth/values-prod.yaml
```

Without the production overlay:

```bash
helm upgrade --install hearth oci://ghcr.io/hcflabs/charts/hearth \
  --version 0.3.2 \
  --namespace hearth \
  --create-namespace
```

Download the GitHub Release artifact instead of pulling from OCI (`gh`
supplies authentication for this private repository):

```bash
gh release download chart-hearth-v0.3.2 --repo hcflabs/hearth \
  --pattern 'hearth-0.3.2.tgz' \
  --pattern 'hearth-0.3.2.tgz.sha256'
sha256sum -c hearth-0.3.2.tgz.sha256
helm upgrade --install hearth ./hearth-0.3.2.tgz \
  --namespace hearth --create-namespace -f charts/hearth/values-prod.yaml
```

Replace `0.3.2` with the desired published version. A classic `helm repo add`
repository is not used for releases; the packaged chart can be indexed with
`helm repo index` and self-hosted if an HTTP repository is required (see the CI
smoke test in `scripts/chart-smoke.mjs`).

## Install from a local checkout

```bash
helm upgrade --install hearth charts/hearth \
  --namespace hearth \
  --create-namespace
```

Secrets are not committed to this chart. Create a Secret containing the
required runtime variables and reference it with `envFrom`, for example:

```bash
kubectl -n hearth create secret generic hearth-secrets \
  --from-literal=DATABASE_URL='postgresql://user:pass@postgres:5432/hearth' \
  --from-literal=BETTER_AUTH_SECRET="$(openssl rand -hex 32)" \
  --from-literal=INITIAL_ADMIN_EMAIL='admin@example.com' \
  --from-literal=INITIAL_ADMIN_PASSWORD='change-me'
```

```yaml
# values.local.yaml
config:
  APP_URL: https://hearth.example.com
  BETTER_AUTH_URL: https://hearth.example.com
envFrom:
  - secretRef:
      name: hearth-secrets
```

```bash
helm upgrade --install hearth charts/hearth -n hearth -f values.local.yaml
```

The application and its ConfigMap/templates are chart defaults; every
deployment should override the URLs and supply the Secret above.

## Production deployment

A production overlay lives at `charts/hearth/values-prod.yaml`. It enables:

- 3 replicas minimum (HPA `minReplicas: 3`, `maxReplicas: 10`, CPU target 70%,
  scale-up/scale-down behavior)
- resource requests (`250m`/`512Mi`) and limits (`1`/`1Gi`)
- `PodDisruptionBudget` (`minAvailable: 2`)
- `topologySpreadConstraints` across nodes (selector labels injected by the chart)
- hardened `securityContext` / `podSecurityContext`: `runAsNonRoot`,
  `readOnlyRootFilesystem`, `allowPrivilegeEscalation: false`, all capabilities
  dropped, `seccompProfile: RuntimeDefault`
- a `/tmp` `emptyDir` and a PVC for `/data/uploads` so the app runs with a
  read-only root filesystem
- `NetworkPolicy` restricting ingress to the ingress controller and allowing
  egress only to DNS, PostgreSQL and outbound HTTPS/SMTP
- `terminationGracePeriodSeconds: 60`
- a pinned image tag (`0.5.0`; swap `image.digest` for a `sha256:...` digest for
  content-addressed pinning)
- Ingress with TLS for `hearth.example.com` (override host/secret/class for
  the target cluster)

Deploy with:

```bash
helm upgrade --install hearth charts/hearth \
  -f charts/hearth/values-prod.yaml \
  --namespace hearth \
  --create-namespace
```

`values-prod.yaml` contains no plaintext secrets. Before deploying, create the
`hearth-secrets` Secret in the target namespace (see the `kubectl create
secret` command above); the Deployment loads it via `envFrom.secretRef`.
Override `APP_URL`, `BETTER_AUTH_URL`, `ingress.hosts`, `ingress.tls`,
`image.tag`/`image.digest`, `persistence.storageClassName` and the NetworkPolicy
namespace/peer selectors for the target environment.

Production prerequisites:

- an ingress controller (the overlay assumes `ingress-nginx` and cert-manager
  annotations; adjust `ingress.className`, `ingress.annotations` or set
  `ingress.enabled=false`)
- metrics-server for the HPA
- a default StorageClass or explicit `persistence.storageClassName` /
  `persistence.existingClaim`
- a CNI that enforces NetworkPolicy (otherwise setting `networkPolicy.enabled`
  is a harmless no-op)

## Values

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nameOverride` | string | `""` | Override the chart name portion of resource names. |
| `fullnameOverride` | string | `""` | Override the full generated resource name. |
| `component` | string | `web` | Value for the `app.kubernetes.io/component` label. |
| `image.repository` | string | `ghcr.io/hcflabs/hearth` | Container image repository. |
| `image.tag` | string | `""` (defaults to `.Chart.AppVersion`) | Container image tag. Never hardcoded in templates; defaults to `appVersion`. Rendering fails if `latest` is used without a digest. |
| `image.digest` | string | `""` | Optional image digest (`sha256:...`). Overrides `image.tag` when set; must start with `sha256:`. |
| `image.pullPolicy` | string | `IfNotPresent` | Image pull policy. |
| `imagePullSecrets` | list | `[]` | Image pull secrets (`[{name: ...}]`). |
| `replicaCount` | int | `1` | Deployment replica count. Ignored when `hpa.enabled` is true. |
| `terminationGracePeriodSeconds` | int | `30` | Pod termination grace period. |
| `serviceAccount.create` | bool | `true` | Create a dedicated ServiceAccount. |
| `serviceAccount.name` | string | `""` | ServiceAccount name override. Defaults to the release fullname, or `default` when `create` is false. |
| `serviceAccount.automountServiceAccountToken` | bool | `false` | Automount the ServiceAccount API token. |
| `serviceAccount.annotations` | object | `{}` | Annotations for the ServiceAccount. |
| `podAnnotations` | object | `{}` | Additional Pod template annotations. |
| `podLabels` | object | `{}` | Additional Pod template labels. |
| `podSecurityContext` | object | `{fsGroup: 1000}` | Pod-level security context. |
| `securityContext` | object | non-root, drop ALL capabilities, no privilege escalation | Container-level security context. |
| `service.type` | string | `ClusterIP` | Service type. |
| `service.port` | int | `80` | Service port. |
| `service.targetPort` | string/int | `http` | Pod port name or number targeted by the Service. |
| `service.annotations` | object | `{}` | Annotations for the Service. |
| `containerPort` | int | `3000` | Port the application listens on inside the container. |
| `resources` | object | requests `100m`/`256Mi`, limits `500m`/`512Mi` | CPU/memory requests and limits. Required for CPU-based HPA. |
| `livenessProbe` | object | HTTP GET `/api/health` on `http` | Liveness probe. Set to `{}` to disable. |
| `readinessProbe` | object | HTTP GET `/api/health` on `http` | Readiness probe. Set to `{}` to disable. |
| `startupProbe` | object | HTTP GET `/api/health` on `http` | Startup probe. Set to `{}` to disable. |
| `env` | list | `[]` | Extra environment variables (`name`/`value` or `valueFrom`). Do not store secrets here. |
| `envFrom` | list | `[]` | Additional env sources, typically `secretRef` pointing at a Secret holding `DATABASE_URL`, `BETTER_AUTH_SECRET`, admin bootstrap and OAuth/SMTP secrets. |
| `config` | object | production non-secret app config | Non-sensitive settings rendered into a ConfigMap and injected via `envFrom`. Override `APP_URL`/`BETTER_AUTH_URL` per environment. |
| `config.NODE_ENV` | string | `production` | Node environment. |
| `config.NEXT_PUBLIC_APP_NAME` | string | `Hearth` | Public application name. |
| `config.PORT` | string | `"3000"` | Port passed to the Next.js server. |
| `config.APP_URL` | string | `http://localhost:3000` | Public application URL. |
| `config.BETTER_AUTH_URL` | string | `http://localhost:3000` | Public auth base URL (required by the app). |
| `config.ALLOW_SIGNUP` | string | `"false"` | Whether open self-signup is allowed. |
| `config.DEFAULT_CURRENCY` | string | `USD` | Three-letter ISO currency code. |
| `config.UPLOAD_DIR` | string | `/data/uploads` | Upload directory inside the container. |
| `config.MAX_UPLOAD_MB` | string | `"25"` | Maximum single upload size in MB. |
| `config.IMPORT_MAX_ROWS` | string | `"10000"` | Maximum rows accepted by an import. |
| `config.MAINTENANCE_UPCOMING_DAYS` | string | `"30"` | Maintenance look-ahead window. |
| `config.WARRANTY_ALERT_DAYS` | string | `"90"` | Warranty alert window. |
| `config.EXPIRY_ALERT_DAYS` | string | `"30"` | Expiry alert window. |
| `config.VACCINATION_ALERT_DAYS` | string | `"30"` | Pet vaccination reminder window. |
| `persistence.enabled` | bool | `false` | Provision/mount a PVC for uploaded attachments. |
| `persistence.name` | string | `uploads` | Suffix of the chart-managed PVC name (`<fullname>-uploads`). |
| `persistence.existingClaim` | string | `""` | Use a pre-existing PVC instead of creating one. |
| `persistence.storageClassName` | string | `""` | StorageClass for the chart-managed PVC. |
| `persistence.accessModes` | list | `[ReadWriteOnce]` | PVC access modes. |
| `persistence.size` | string | `10Gi` | PVC storage request. |
| `persistence.mountPath` | string | `/data/uploads` | Container path where uploads are mounted (keep in sync with `config.UPLOAD_DIR`). |
| `persistence.annotations` | object | `{}` | Annotations for the chart-managed PVC. |
| `extraVolumes` | list | `[]` | Additional Pod volumes. |
| `extraVolumeMounts` | list | `[]` | Additional container volume mounts. |
| `nodeSelector` | object | `{}` | Pod node selector. |
| `tolerations` | list | `[]` | Pod tolerations. |
| `affinity` | object | `{}` | Pod affinity/anti-affinity rules. |
| `topologySpreadConstraints` | list | `[]` | Pod topology spread constraints. Constraints without a `labelSelector` get the chart's selector labels injected automatically. |
| `podDisruptionBudget.enabled` | bool | `false` | Render a PodDisruptionBudget. |
| `podDisruptionBudget.minAvailable` | int/string | `1` | Minimum available pods. Set to `null` to use `maxUnavailable` instead. |
| `podDisruptionBudget.maxUnavailable` | int/string | `null` | Maximum unavailable pods when `minAvailable` is `null`. |
| `networkPolicy.enabled` | bool | `false` | Render a NetworkPolicy targeting the Pods. |
| `networkPolicy.policyTypes` | list | `[Ingress, Egress]` | Policy types enforced. |
| `networkPolicy.ingress` | list | `[]` | Ingress rules. |
| `networkPolicy.egress` | list | `[]` | Egress rules. |
| `ingress.enabled` | bool | `false` | Render the Ingress resource. |
| `ingress.className` | string | `""` | IngressClass name. |
| `ingress.annotations` | object | `{}` | Ingress annotations, e.g. cert-manager or proxy settings. |
| `ingress.hosts` | list | `hearth.example.com` with path `/` (`Prefix`) | Ingress rules (`host` plus `paths` with `path` and `pathType`). |
| `ingress.tls` | list | `[]` | Ingress TLS blocks (`secretName`, `hosts`). |
| `hpa.enabled` | bool | `false` | Render the HorizontalPodAutoscaler and omit the static replica count. |
| `hpa.minReplicas` | int | `1` | Minimum replicas. |
| `hpa.maxReplicas` | int | `5` | Maximum replicas. |
| `hpa.targetCPUUtilizationPercentage` | int | `80` | Target average CPU utilization for the HPA. |
| `hpa.behavior` | object | `{}` | Optional HPA scaling behavior. |

## Labels

Every resource carries:

- `helm.sh/chart` — chart name and version (`hearth-<version>`)
- `app.kubernetes.io/name` — chart name
- `app.kubernetes.io/instance` — release name
- `app.kubernetes.io/version` — chart `appVersion`
- `app.kubernetes.io/component` — `.Values.component` (default `web`)
- `app.kubernetes.io/part-of` — chart name
- `app.kubernetes.io/managed-by` — release service (Helm)

Selectors use `app.kubernetes.io/name` and `app.kubernetes.io/instance` only,
so version bumps do not mutate immutable Deployment selectors.

## Templates

- `deployment.yaml` — Deployment with probes, security contexts, env/ConfigMap injection.
- `service.yaml` — ClusterIP/NodePort/LoadBalancer Service.
- `serviceaccount.yaml` — Optional ServiceAccount (gated by `serviceAccount.create`).
- `configmap.yaml` — Non-secret application configuration.
- `ingress.yaml` — Optional Ingress (gated by `ingress.enabled`).
- `hpa.yaml` — Optional HPA (gated by `hpa.enabled`).
- `pdb.yaml` — Optional PodDisruptionBudget (gated by `podDisruptionBudget.enabled`).
- `networkpolicy.yaml` — Optional NetworkPolicy (gated by `networkPolicy.enabled`).
- `pvc.yaml` — Optional uploads PersistentVolumeClaim (gated by `persistence.enabled` and no `existingClaim`).
- `NOTES.txt` / `_notes.tpl` — Post-install access instructions (release, namespace, URLs, rollout status).
- `_helpers.tpl` — Name, fullname, labels, selector, ServiceAccount, ConfigMap and PVC helpers.

## Releases and versioning

Chart versions are derived automatically from Conventional Commits on `main`.
Merging a `feat:`/`fix:`/breaking commit bumps `Chart.yaml` (`version` and
`appVersion`) and prepares `chart-hearth-vX.Y.Z`; a maintainer approves the
production release with
`gh workflow run release.yaml --ref main -f dry_run=false`, which tags the
release, creates the GitHub Release, publishes the chart to
`oci://ghcr.io/hcflabs/charts/hearth`, attaches `hearth-X.Y.Z.tgz` plus
`.sha256` to the Release, and runs OCI/repository smoke checks. See
`docs/release-automation.md` for the version policy, workflow jobs, token
permissions, and dry-run commands.

## Rendering and validation

The chart has a `helm unittest` suite (golden snapshots plus required
label/annotation and guard assertions) and a values schema
(`values.schema.json`) so missing required values or schema violations fail
lint, template, and rendering in CI. On every pull request,
`.github/workflows/chart-ci.yaml` runs `helm lint --strict` (default and
production), `helm unittest`, `helm template | kubeconform -strict` at the
target Kubernetes version, negative guard checks, and `ct lint` (plus
`ct install` when a kind cluster is available).

The validation runner checks `helm unittest --strict` first, so stale golden
snapshots fail fast with an explicit instruction to run
`node scripts/chart-test.mjs --update-golden` (also available as
`npm run chart:update-golden` or `make chart-test-update`). Any pull request
that changes `charts/**` values or templates must regenerate the snapshots and
commit the updated `charts/hearth/tests/__snapshot__/*.snap` files.

From the repository root:

```bash
make chart-test               # unittest snapshots (fail fast), lint, kubeconform, guard checks
make chart-test-update        # regenerate charts/hearth/tests/__snapshot__/*.snap
npm run chart:test            # same as make chart-test
npm run chart:update-golden   # same as make chart-test-update
make chart-test-ct            # ct lint + ct install on kind when Docker/kind are available
```

Manual commands:

```bash
helm lint --strict charts/hearth
helm lint --strict charts/hearth -f charts/hearth/values-prod.yaml

helm unittest charts/hearth

helm template test charts/hearth
helm template test charts/hearth \
  --set ingress.enabled=true \
  --set 'ingress.hosts[0].host=hearth.example.com' \
  --set hpa.enabled=true

helm template prod charts/hearth -f charts/hearth/values-prod.yaml \
  --namespace hearth > rendered-prod.yaml
kubeconform -strict -summary -kubernetes-version 1.38.0 rendered-prod.yaml
```

Golden snapshots live in `charts/hearth/tests/__snapshot__/`; regenerate them
with `make chart-test-update` after an intentional manifest change and review
the snapshot diff before committing. See `charts/hearth/tests/README.md` for
the suite layout.

`helm template` does not print `NOTES.txt`; inspect it with
`helm install --dry-run` or `helm upgrade --install ... --dry-run`.

No secrets are stored in `values.yaml` or `values-prod.yaml`; provide them
through `envFrom.secretRef`.
