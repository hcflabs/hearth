# Chart release automation

`charts/hearth` is versioned and released automatically by
`.github/workflows/release.yaml` and `scripts/chart-release.mjs`.

## Approach: commit-back bump on merge + explicit production approval

We use an in-repository Node script instead of `semantic-release`,
`release-please`, or another third-party release action.

1. When commits reach `main` (a merged PR), the release job computes the next
   semver from Conventional Commits since the last `chart-hearth-vX.Y.Z` tag,
   rewrites `charts/hearth/Chart.yaml` (`version` and `appVersion`), pushes the
   bump to the long-lived `chart-release/bump` branch, opens or updates the
   bump pull request titled `chore(release): chart-hearth-vX.Y.Z`, and enables
   auto-merge so the PR squash-merges only after the required checks pass. The
   bump is prepared but **not** tagged yet.
2. A maintainer approves the production release by dispatching the workflow
   on `main` with `dry_run=false`:
   ```bash
   gh workflow run release.yaml --ref main -f dry_run=false
   ```
   If the bump PR is still open, the release job waits for its required checks
   and auto-merge (up to 30 minutes) and then checks out the merged `main`
   before tagging. The release job then creates the annotated tag
   `chart-hearth-vX.Y.Z` and the
   GitHub Release titled `hearth vX.Y.Z (production)`, marked **latest**,
   containing generated release notes grouped into Breaking Changes /
   Features / Bug Fixes / Other Changes. The packaged `hearth-X.Y.Z.tgz` and
   `hearth-X.Y.Z.tgz.sha256` are attached **at release creation**, because
   GitHub releases in this repository are immutable and reject asset uploads
   after publication.
3. After the release job succeeds, the `publish` job (same approved
   `production` environment, `workflow_dispatch` with `dry_run=false` on
   `main`) packages the chart, publishes it to
   `oci://ghcr.io/hcflabs/charts/hearth`, verifies the published artifact, and
   runs the OCI / repository smoke checks including downloading and verifying
   the GitHub Release assets.
4. Re-running is idempotent: an existing bump in `Chart.yaml` is detected
   (`already_bumped=true`), existing remote tags/releases are skipped, a
   tagged `HEAD` without a Release is backfilled with `--generate-notes` plus
   the packaged chart assets, and an already-published identical chart version
   is skipped without error.

Branch-protection compatibility: `main` requires the `quality`,
`chart lint + template + kubeconform` and `chart-ci` checks. A bump commit
pushed directly to `main` with `GITHUB_TOKEN` has no checks yet and is rejected
(`GH006: Protected branch update failed ... required status checks are
expected`), and a PR opened with `GITHUB_TOKEN` does not trigger the check
workflows. The bump therefore goes to the long-lived `chart-release/bump`
branch and through a PR created with the `CHART_RELEASE_TOKEN` secret; the PR
auto-merges only after the required checks pass, so the bump commit is gated by
the same checks as every other change to `main` and branch protection is not
weakened. The bump step is idempotent if extra runs occur, so the bump commit
avoids any skip-CI marker: a skip-CI token quoted in a squash-merged PR body
would suppress the push-to-main release run for that merge. The script imports
only Node built-ins and needs no `npm install` in the release job, so there is
no third-party release action to pin or trust beyond `actions/checkout` and
`azure/setup-helm`.

The explicit `dry_run=false` approval dispatch remains the human production
gate, and the `production` GitHub Environment (main-only deployment branch
policy) is referenced by the release and publish jobs so required reviewers can
be added without workflow changes.

Version rules (Conventional Commits):

| Commit | Bump |
| --- | --- |
| `BREAKING CHANGE:` footer or `type!:` | major |
| `feat:` | minor |
| `fix:`, `perf:` | patch |
| any other commit touching `charts/hearth/**` | patch (minimum) |
| `chore:`, `docs:`, `ci:`, `test:`, `style:`, `build:`, `refactor:`, `revert:` elsewhere | no release |
| non-conventional commits elsewhere | no release |

Only the highest bump across commits since the last tag is applied. If no
releasable commit exists, the release job exits cleanly without bumping or
tagging. `chore(release): chart-hearth-vX.Y.Z` commits are ignored for version
calculation so a re-run does not double-bump. If a breaking commit arrives
while a bump commit is already on `main` awaiting approval, the next run
recomputes and overwrites the pending `Chart.yaml` version with the higher
next version. If `Chart.yaml` is ahead of the computed next version the script
fails loudly.

## Workflow triggers and jobs

`.github/workflows/release.yaml`:

- `pull_request` to `main` -> **validate** job only (read-only):
  `helm lint --strict` (default + `values-prod.yaml`), `helm template`
  (default, ingress+HPA, prod) piped into
  `kubeconform -strict -kubernetes-version 1.38.0`, a dry-run print of the
  next chart version computed from `origin/main..HEAD`, and a packaged-chart
  smoke test (`helm package` -> `helm repo index` -> loopback HTTP repository
  -> `helm repo add` / `helm search repo` / `helm pull` / `helm template`).
  Nothing is published. The job is skipped (terminal `skipped` check) when the
  PR only changes documentation or other unrelated files.
- `push` to `main` -> **validate**, then **release**: prepare
  the `Chart.yaml` bump on `chart-release/bump`, open or update the bump PR,
  enable auto-merge once required checks pass, and report that production
  approval is required. Documentation-only pushes (`docs/**`, `*.md`, `LICENSE`,
  etc.) run only the `changes` detection job and report `skipped` for the
  validation/release jobs.
- `workflow_dispatch` -> defaults to `dry_run=true`, which runs **validate**
  including the version preview on the selected branch/tag and skips
  **release** and **publish**. With `dry_run=false` on `main`, **release**
  runs the approved tag/Release publication (including packaged chart assets),
  then **publish** runs because the release job succeeded, the release tag
  exists at `HEAD` with release assets, and the `production` environment gate
  passed.

The **validate** job runs on every PR and every push to `main` through a
diff-classification `changes` job (`scripts/ci-changes.mjs`) instead of a
workflow-level `paths` filter, so the required `chart lint + template +
kubeconform` check always reports a terminal `success` or `skipped` state
(never pending) even for docs-only PRs. It is paired with the **chart-ci** job
from `.github/workflows/chart-ci.yaml` as required status checks in branch
protection.

`.github/workflows/chart-ci.yaml` (PR check, read-only `contents: read`):

- Restores a cache keyed by tool versions for Helm, kubeconform, chart-testing
  (`ct`), kind, yamllint/yamale, and the `helm-unittest` plugin.
- Runs `scripts/install-chart-ci-tools.sh` (version- and SHA-256-pinned
  downloads; skips work on cache hits).
- Runs `make chart-test`: `helm unittest --strict` first (golden snapshots for
  default, ingress, HPA, ingress+HPA and production overlay; required
  labels/annotations; guard tests), then `helm lint --strict` (default +
  production values), `helm template` + `kubeconform -strict -kubernetes-version
  1.38.0` for default/ingress+HPA/production scenarios, and negative render
  checks proving missing required values, schema violations and invalid image
  references fail. Running the unittest suite first makes stale golden
  snapshots fail fast with an actionable `--update-golden` instruction.
- Runs `ct lint --config charts/hearth/tests/ct/config.yaml --all`.
- Creates a kind cluster when Docker/kind are available and runs
  `ct install --all` with `charts/hearth/ci/kind-values.yaml`; if kind or
  Docker is unavailable the step reports the skip without failing.
- Runs on `pull_request` to `main` (all PRs), `push` to `main` (all pushes),
  and `workflow_dispatch`; the `changes` job gates the `chart-ci` job so it is
  skipped (terminal) for docs-only/unrelated diffs. It has no write permissions
  or secrets.

Golden snapshots (`charts/hearth/tests/__snapshot__/*.snap`) are regenerated
with `node scripts/chart-test.mjs --update-golden` (also
`npm run chart:update-golden` or `make chart-test-update`, which runs
`helm unittest --update-snapshot`). Any PR that edits `charts/**` values or
templates must regenerate and commit the snapshots; `node scripts/chart-test.mjs`
fails fast with an actionable hint (including the exact command) until they are
updated. The validator logic in `scripts/chart-test.mjs` has unit coverage in
`tests/unit/chart-test.test.ts`, and workflow trigger invariants are covered by
`tests/unit/workflows.test.ts`.

## Branch protection

Required checks on `main`:

- `quality` (`.github/workflows/ci.yml`)
- `chart lint + template + kubeconform` (`.github/workflows/release.yaml`)
- `chart-ci` (`.github/workflows/chart-ci.yaml`)

Apply/verify with:

```bash
gh api --method PUT repos/hcflabs/hearth/branches/main/protection --input - <<'JSON'
{
  "required_status_checks": {
    "strict": false,
    "contexts": [
      "quality",
      "chart lint + template + kubeconform",
      "chart-ci"
    ]
  },
  "enforce_admins": false,
  "required_pull_request_reviews": null,
  "restrictions": null
}
JSON
```

Required status checks therefore apply to the bump commit too: the release
workflow never pushes directly to `main`, it squash-merges the
`chart-release/bump` PR after all three checks pass. See
[`CHART_RELEASE_TOKEN`](#chart_release_token) for the automation token that
opens the bump PR so its check workflows run.

### PR squash-merge gate

Local validation is the authoritative gate for ordinary change cards, and the
expected merge condition is:

1. The card's full local validation passes: `npm run lint`, `npm run typecheck`,
   `npm run db:migrate`, `npm test`, `npm run build`, plus
   `node scripts/chart-test.mjs` when `charts/**` changed (after regenerating
   golden snapshots).
2. The PR is opened against `main` and the branch is up to date.
3. Squash-merge immediately. If the required checks are still queued/in progress
   (`mergeStateStatus: BLOCKED` solely because `quality`/`chart-ci` are running),
   the explicitly allowed command is:
   ```bash
   gh pr merge <number> --repo hcflabs/hearth --squash --delete-branch --admin
   ```
   `--admin` is legitimate here because branch protection has
   `enforce_admins: false` and local validation has already passed; wait for or
   fix any failing check instead of bypassing it. Automated bump PRs still use
   normal auto-merge and wait for the required checks.

### Workflow triggers and diff classification

No workflow uses workflow-level `paths`/`paths-ignore` filters. If a required
workflow were skipped by a path filter, GitHub would leave its status check
pending and block the merge. Instead, every workflow triggers on all pull
requests to `main`, all pushes to `main` (plus tags for **Hearth Image**), and
`workflow_dispatch`, then runs a `changes` job (`scripts/ci-changes.mjs`) that
classifies the diff. Heavy jobs are gated with
`if: needs.changes.outputs.<key> == 'true'`; when skipped they report a terminal
`skipped` check that counts as passing for branch protection. This applies
uniformly to CI (`quality`), Chart CI (`chart-ci`), Chart Release (`validate`),
Hearth Image, and Deploy Pages, so docs-only PRs/pushes produce terminal
skipped checks instead of stalled or inconsistent statuses. Manual
`workflow_dispatch` runs enable all jobs for explicit validation or release
approval.

## Production environment and approval gate

The `release` job declares `environment: production`. The environment is
configured with:

- **Deployment branch policy: `main` only**, so only the default branch can
  deploy to `production` (a `workflow_dispatch` from any other branch fails
  the environment gate).
- **Required reviewers: pending plan support.** `csubj` is to be configured as
  a required reviewer once the repository is public or on GitHub Enterprise;
  the GitHub API currently returns HTTP 422 on this private Team-plan repo
  ("Failed to create the environment protection rule. Please ensure the
  billing plan supports the required reviewers protection rule."). Until then
  the `dry_run=false` dispatch is the approval gate.

Configuration applied to the environment:

```bash
# Deployment branch policy: only main can deploy to production
gh api --method PUT repos/hcflabs/hearth/environments/production \
  --input - <<'JSON'
{
  "deployment_branch_policy": {
    "protected_branches": false,
    "custom_branch_policies": true
  }
}
JSON

gh api --method POST \
  repos/hcflabs/hearth/environments/production/deployment-branch-policies \
  -f name=main -f type=branch
```

Add required reviewers once the plan supports it (HTTP 422 on the current
Team plan; works on GitHub Enterprise or public repositories):

```bash
REVIEWER_ID="$(gh api users/csubj --jq .id)"
gh api --method PUT repos/hcflabs/hearth/environments/production \
  --input - <<JSON
{
  "prevent_self_review": false,
  "reviewers": [{ "type": "User", "id": ${REVIEWER_ID} }],
  "deployment_branch_policy": {
    "protected_branches": false,
    "custom_branch_policies": true
  }
}
JSON
```

## Chart distribution channel: GHCR OCI + GitHub Release assets

The chosen channel is an OCI registry, because the organization already stores
container packages under `ghcr.io/hcflabs/charts/*` and OCI needs no
`gh-pages` branch or hosted `index.yaml`. `Chart.yaml` also sets `home` and
`sources` to the repository.

- Registry ref: `oci://ghcr.io/hcflabs/charts/hearth`
- GitHub Environment: `production` (same approval/branch policy as `release`)
- Trigger gate: `workflow_dispatch` with `dry_run=false` on `main`, after the
  `release` job succeeds, with `chart-hearth-vX.Y.Z` existing on `origin` and
  pointing at `HEAD`, and the GitHub Release existing for that tag.
- `scripts/chart-publish.mjs` packages `charts/hearth` and pushes it. If the
  tag is absent it pushes, pulls the artifact back, and compares Chart content
  digests (file contents, independent of tar/gzip mtimes).
  - Identical existing version: exits 0 with `status=already-published`
    (idempotent workflow re-runs, no overwrite).
  - Same version with different content: fails loudly and leaves the published
    artifact untouched; bump `charts/hearth/Chart.yaml` version before
    publishing. Every publish never silently overwrites a version.
- Release assets: the **release** job attaches `hearth-X.Y.Z.tgz` and
  `hearth-X.Y.Z.tgz.sha256` in the same `gh release create` call (GitHub
  releases here are immutable, so assets cannot be uploaded afterwards). The
  **publish** job verifies and downloads them from the Release and checks the
  checksum.
- Smoke checks in CI:
  - `scripts/chart-smoke.mjs repo` runs `helm package` -> `helm repo index` ->
    loopback HTTP chart repository -> `helm repo add` -> `helm search repo` ->
    `helm pull` -> `helm template`, verifying the pulled tarball digest. It runs
    in **validate** on every PR and again in **publish** against the artifact
    downloaded from the GitHub Release.
  - `scripts/chart-smoke.mjs oci` runs `helm pull oci://...`, `helm show chart
    oci://...`, and `helm template` against the published OCI artifact.
- Consumer usage is documented in `charts/hearth/README.md`
  (`helm registry login ghcr.io`, `helm pull oci://...`, exact
  `helm upgrade --install ... --version X.Y.Z`). This private repository's GHCR
  package is private, so consumers need a GitHub token with `read:packages`;
  making the package public removes the login requirement.

## Token permissions (least privilege)

| Scope | Permissions |
| --- | --- |
| workflow default | `contents: read` |
| `validate` job | `contents: read` |
| `release` job | `contents: write` (tag and GitHub Release with packaged chart assets), plus `CHART_RELEASE_TOKEN` for the bump branch push, bump PR, and auto-merge |
| `publish` job | `contents: read` (verify/download release assets), `packages: write` (GHCR OCI push) |

### CHART_RELEASE_TOKEN

Repository secrets do not require personal tokens for every job, but one
automation token is required for the bump PR: events created with the ephemeral
`GITHUB_TOKEN` do not trigger other workflow runs (so a `GITHUB_TOKEN`-created
PR would never get its required checks), and `GITHUB_TOKEN` cannot push a new
commit to protected `main` because that commit has no status checks yet.

Configure a repository secret named `CHART_RELEASE_TOKEN` containing a token
with contents and pull requests write access:

- a classic PAT with `repo` scope (and `workflow` if it will push workflow
  changes), or
- a fine-grained PAT scoped to `hcflabs/hearth` with **Contents: read/write**
  and **Pull requests: read/write**, or
- a GitHub App installation token with the same permissions (rotate via the
  App's token endpoint).

```bash
# Reuse the authenticated gh CLI token (classic PAT) as the release secret
gh auth token | gh secret set CHART_RELEASE_TOKEN --repo hcflabs/hearth
```

The release job uses this token only for: checking out `main`, pushing the
bump branch and the release tag, opening/updating the bump PR, enabling
auto-merge, and waiting for the bump PR. `GH_TOKEN` for GitHub Release API
calls remains the ephemeral `GITHUB_TOKEN`. Because the tag push now uses the
automation token, tag-triggered workflows such as Hearth Image (`v*` and
`chart-hearth-v*` tags) run as configured.

`actions/checkout` and `azure/setup-helm` remain pinned to full commit SHAs:

- `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1)
- `azure/setup-helm@2f5e7bc67f1f9972ab16657bb795f36d8f04de0e` (v5.1.0)

`kubeconform` is downloaded from its pinned GitHub release (`v0.8.0`) and
verified against a hard-coded SHA-256 checksum instead of pulling an
unpinned action or `latest` binary.

## Pinned CI tool and runtime versions

- GitHub Actions are pinned to full commit SHAs (`actions/checkout` v7.0.1,
  `actions/setup-node` v7.2.0, `actions/cache` v6.1.0, `azure/setup-helm`
  v5.1.0, Docker and Trivy actions as pinned in the workflows).
- Chart tooling: Helm v4.3.3, kubeconform v0.8.0, chart-testing v3.15.0,
  kind v0.33.0, helm-unittest v1.3.0, yamllint 1.38.0, yamale 6.1.0.
- Kubernetes manifest validation targets `1.38.0`.
- Trivy CLI and `aquasecurity/trivy-action` are pinned to v0.77.0 / v0.36.0.
- Node.js is pinned to `22.24.0` in CI and `node:22.24-alpine` in the
  Dockerfile stages. Node 22 remains supported until 2027-04-30; the Node 26
  LTS major upgrade is deliberately held for a separate migration because it
  requires the `@types/node` major bump and native dependency rebuilds.
- PostgreSQL stays on `postgres:16-alpine` (supported until 2028-11-09).
  PostgreSQL 19 is a major upgrade deliberately held for a separate change.
- The Dockerfile frontend syntax is pinned to `docker/dockerfile:1.29.0`.

## Fork PR safety

- PR runs use the `pull_request` event (not `pull_request_target`), so fork
  PRs get a read-only `GITHUB_TOKEN` and no repository secrets.
- Only the `validate` job runs on `pull_request`, and it has `contents: read`
  and no publish/tag/release steps.
- The `release` job only runs for `push` to `refs/heads/main` or an approved
  `workflow_dispatch` (`dry_run=false`); it is additionally bound to the
  `production` environment whose deployment branch policy allows only `main`.
- Tags and GitHub Releases are only created inside the `release` job, so a
  fork PR cannot publish without a maintainer-approved `dry_run=false`
  dispatch (or environment approval once required reviewers are enabled).

## Dry run and local verification

Local version preview (no writes):

```bash
node scripts/chart-release.mjs --dry-run --json
node scripts/chart-release.mjs --dry-run --base origin/main
```

Workflow-level dry run on any branch/tag:

```bash
gh workflow run release.yaml --ref <branch-or-tag> -f dry_run=true
```

Unit/integration coverage for the bump logic lives in
`tests/unit/chart-release.test.ts` (feat/fix/perf/breaking/chore, chart-touching
chore, first release, rerun idempotency, pending-bump superseding, `--base`
preview, drift failure). Publish-policy coverage lives in
`tests/unit/chart-publish.test.ts` (content digest across mtime/gzip/PAX,
tag mismatch/missing/behind-HEAD rejection, push + pull-back verification,
idempotent identical republish, loud failure on conflicting content, auth
errors, post-push digest mismatch). Run them with
`npx vitest run tests/unit/chart-release.test.ts tests/unit/chart-publish.test.ts`.

Local packaging/publish checks:

```bash
# Classic repo smoke (helm package + helm repo index + repo add/search/pull)
helm package charts/hearth --destination dist/chart
node scripts/chart-smoke.mjs repo --tgz dist/chart/hearth-0.3.2.tgz

# Publish to a local OCI registry (e.g. distribution registry on localhost)
helm registry login ghcr.io --username <user> --password-stdin <<< "$GH_TOKEN"
node scripts/chart-publish.mjs --registry oci://ghcr.io/hcflabs/charts --tag chart-hearth-v0.3.2
node scripts/chart-smoke.mjs oci --registry oci://ghcr.io/hcflabs/charts --version 0.3.2
```

Lint the workflow with `actionlint .github/workflows/release.yaml`.

## Release conventions

- Tag format: `chart-hearth-vX.Y.Z` (annotated tag at the approved commit).
- GitHub Release title: `hearth vX.Y.Z (production)`, marked **latest**
  (`--latest`), body contains the generated production release notes grouped
  into Breaking Changes / Features / Bug Fixes / Other Changes.
- Bump commits land on `main` as
  `chore(release): chart-hearth-vX.Y.Z`.
- GitHub Releases in this repository are **immutable**: attachments must be
  passed to `gh release create` (the `release` job does this) and published
  assets/notes cannot be edited afterwards. The org tag rules also reject
  re-creating a deleted production tag (`GH013: Cannot create ref due to
  creations being restricted`), so if a published tag must be rolled back, cut
  a new patch version instead of deleting and reusing the same tag name.
- Pre-release tags such as `chart-hearth-vX.Y.Z-rcN` participate in the bump
  calculation using their `X.Y.Z` base version; use them only deliberately.

## Related follow-up work

- Optionally make the `hcflabs/charts/hearth` GHCR package public to drop the
  consumer `helm registry login` step.
- Add required reviewers to the `production` environment once the plan
  supports it (see above).
