# Chart release automation

`charts/hearth` is versioned and released automatically by
`.github/workflows/release.yaml` and `scripts/chart-release.mjs`.

## Approach: commit-back bump on merge + explicit production approval

We use an in-repository Node script instead of `semantic-release`,
`release-please`, or another third-party release action.

1. When commits reach `main` (a merged PR), the release job computes the next
   semver from Conventional Commits since the last `chart-hearth-vX.Y.Z` tag,
   rewrites `charts/hearth/Chart.yaml` (`version` and `appVersion`), and
   commits the bump back to `main` with
   `chore(release): chart-hearth-vX.Y.Z`. The bump is prepared but
   **not** tagged yet.
2. A maintainer approves the production release by dispatching the workflow
   on `main` with `dry_run=false`:
   ```bash
   gh workflow run release.yaml --ref main -f dry_run=false
   ```
   The release job then creates the annotated tag `chart-hearth-vX.Y.Z` and the
   GitHub Release titled `hearth vX.Y.Z (production)`, marked **latest**,
   containing generated release notes grouped into Breaking Changes /
   Features / Bug Fixes / Other Changes.
3. Re-running is idempotent: an existing bump in `Chart.yaml` is detected
   (`already_bumped=true`), existing remote tags/releases are skipped, and a
   tagged `HEAD` without a Release is backfilled with `--generate-notes`.

Why this approach instead of a release PR: Hearth is a private repository on
the GitHub Team plan, where the GitHub API rejects environment protection
rules (`required_reviewers`, `wait_timer`) with HTTP 422 ("ensure the billing
plan supports the required reviewers protection rule"); those rules on private
repositories require GitHub Enterprise (or a public repository). The GitHub
organization also disallows Actions from creating pull requests with
`GITHUB_TOKEN`. The explicit approval dispatch therefore provides the human
production gate on this plan, while the `production` GitHub Environment is
still configured and referenced by the release job (main-only deployment
branch policy) so adding required reviewers later needs no workflow change.

Pushes made with `GITHUB_TOKEN` do not create workflow runs, and the bump
step is idempotent if a run does occur, so the bump commit deliberately avoids
any skip-CI marker: a skip-CI token quoted in a squash-merged PR body would
suppress the push-to-main release run for that merge. The script
imports only Node built-ins and needs no `npm install` in the release job, so
there is no third-party release action to pin or trust beyond
`actions/checkout` and `azure/setup-helm`.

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
  `kubeconform -strict -kubernetes-version 1.30.0`, and a dry-run print of the
  next chart version computed from `origin/main..HEAD`. Nothing is published.
- `push` to `main` -> **validate**, then **release**: prepare the `Chart.yaml`
  bump commit and report that production approval is required.
- `workflow_dispatch` -> defaults to `dry_run=true`, which runs **validate**
  including the version preview on the selected branch/tag and skips
  **release**. With `dry_run=false` on `main`, **release** runs the approved
  tag/Release publication (the production approval action).

The **validate** job is the PR check to mark as required in branch protection
(`chart lint + template + kubeconform`).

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

## Token permissions (least privilege)

| Scope | Permissions |
| --- | --- |
| workflow default | `contents: read` |
| `validate` job | `contents: read` |
| `release` job | `contents: write` (push bump commit, create tag and GitHub Release) |
| publish job (follow-up) | `contents: read`, `packages: write` (GHCR OCI push only) |

All authentication uses the ephemeral `GITHUB_TOKEN` (`secrets.GITHUB_TOKEN`);
no personal access tokens or repository secrets are required. No job requests
`actions: write`, `pull-requests: write`, or `id-token: write`.

Third-party actions are pinned to full commit SHAs with the release tag in a
trailing comment:

- `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1)
- `azure/setup-helm@2f5e7bc67f1f9972ab16657bb795f36d8f04de0e` (v5.1.0)

`kubeconform` is downloaded from its pinned GitHub release (`v0.8.0`) and
verified against a hard-coded SHA-256 checksum instead of pulling an
unpinned action or `latest` binary.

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
preview, drift failure). Run it with
`npx vitest run tests/unit/chart-release.test.ts`.

Lint the workflow with `actionlint .github/workflows/release.yaml`.

## Release conventions

- Tag format: `chart-hearth-vX.Y.Z` (annotated tag at the approved commit).
- GitHub Release title: `hearth vX.Y.Z (production)`, marked **latest**
  (`--latest`), body contains the generated production release notes grouped
  into Breaking Changes / Features / Bug Fixes / Other Changes.
- Bump commits land on `main` as
  `chore(release): chart-hearth-vX.Y.Z`.

## Related follow-up work

- Chart validation hardening (`helm unittest` golden files, `ct`, caching):
  `.github/workflows/chart-ci.yaml`.
- Chart publication to a `helm repo add`-consumable registry (GHCR OCI):
  adds the `publish` job with `packages: write`, gated on the same
  `production` environment and release tag.
- Branch protection: require the `chart lint + template + kubeconform` check
  on `main`, and add required reviewers to the `production` environment once
  the plan supports it.
