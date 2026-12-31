# Hearth Helm chart

Deploys the Hearth Next.js web application and its supporting Kubernetes
resources.

## Requirements

- Kubernetes 1.25+ (uses `networking.k8s.io/v1` Ingress and `autoscaling/v2` HPA)
- Helm 3

## Install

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

## Values

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `nameOverride` | string | `""` | Override the chart name portion of resource names. |
| `fullnameOverride` | string | `""` | Override the full generated resource name. |
| `component` | string | `web` | Value for the `app.kubernetes.io/component` label. |
| `image.repository` | string | `ghcr.io/hcflabs/hearth` | Container image repository. |
| `image.tag` | string | `""` (defaults to `.Chart.AppVersion`) | Container image tag. Never hardcoded in templates; defaults to `appVersion`. |
| `image.pullPolicy` | string | `IfNotPresent` | Image pull policy. |
| `imagePullSecrets` | list | `[]` | Image pull secrets (`[{name: ...}]`). |
| `replicaCount` | int | `1` | Deployment replica count. Ignored when `hpa.enabled` is true. |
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
| `nodeSelector` | object | `{}` | Pod node selector. |
| `tolerations` | list | `[]` | Pod tolerations. |
| `affinity` | object | `{}` | Pod affinity/anti-affinity rules. |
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
- `_helpers.tpl` — Name, fullname, labels, selector, ServiceAccount and ConfigMap helpers.

## Rendering and validation

```bash
helm lint charts/hearth
helm template test charts/hearth
helm template test charts/hearth \
  --set ingress.enabled=true \
  --set 'ingress.hosts[0].host=hearth.example.com' \
  --set hpa.enabled=true
```

No secrets are stored in `values.yaml`; provide them through `envFrom.secretRef`.
