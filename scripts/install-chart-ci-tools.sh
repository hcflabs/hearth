#!/usr/bin/env bash
# Installs pinned chart CI tooling into a cacheable directory.
# Used by .github/workflows/chart-ci.yaml. All downloads are verified against
# hard-coded SHA-256 checksums. Existing binaries are reused on cache hits.
set -euo pipefail

HELM_VERSION="${HELM_VERSION:-v4.3.3}"
HELM_SHA256="${HELM_SHA256:-6cdf79e68da335e67f615c89c9ff090ff4733dbfef5ee8fd5f93ffbdd7460656}"
KUBECONFORM_VERSION="${KUBECONFORM_VERSION:-v0.8.0}"
KUBECONFORM_SHA256="${KUBECONFORM_SHA256:-9bc2bffbf71f261128533edaf912153948b7ff238f9a531ae6d34466ec287883}"
CT_VERSION="${CT_VERSION:-v3.15.0}"
CT_SHA256="${CT_SHA256:-467561730f25fe09d5e6cd09a3e1f6aa759871c657a57602947c716d9be2c583}"
KIND_VERSION="${KIND_VERSION:-v0.33.0}"
KIND_SHA256="${KIND_SHA256:-aee6151561422756b764a4ae28e7f44cda5af5a9eead3cc9985112b1de8d8e0d}"
HELM_UNITTEST_VERSION="${HELM_UNITTEST_VERSION:-v1.3.0}"
HELM_UNITTEST_REPO="${HELM_UNITTEST_REPO:-https://github.com/helm-unittest/helm-unittest}"
YAMLLINT_VERSION="${YAMLLINT_VERSION:-1.38.0}"
YAMALE_VERSION="${YAMALE_VERSION:-6.1.0}"

TOOLS_DIR="${TOOLS_DIR:-$HOME/.cache/chart-ci}"
BIN_DIR="${TOOLS_DIR}/bin"
VENV_DIR="${TOOLS_DIR}/venv"
mkdir -p "${BIN_DIR}"

download_verified() {
  local url="$1" expected="$2" dest="$3"
  local tmp
  tmp="$(mktemp -d)"
  curl -fsSL --retry 3 --retry-delay 2 -o "${tmp}/download" "${url}"
  echo "${expected}  ${tmp}/download" | sha256sum -c - >/dev/null
  mv "${tmp}/download" "${dest}"
  rm -rf "${tmp}"
  chmod 0755 "${dest}"
}

if ! "${BIN_DIR}/helm" version --short 2>/dev/null | grep -q "${HELM_VERSION#v}"; then
  tmp="$(mktemp -d)"
  curl -fsSL --retry 3 --retry-delay 2 -o "${tmp}/helm.tgz" \
    "https://get.helm.sh/helm-${HELM_VERSION}-linux-amd64.tar.gz"
  echo "${HELM_SHA256}  ${tmp}/helm.tgz" | sha256sum -c - >/dev/null
  tar -xzf "${tmp}/helm.tgz" -C "${tmp}" --strip-components=1 linux-amd64/helm
  mv "${tmp}/helm" "${BIN_DIR}/helm"
  rm -rf "${tmp}"
  chmod 0755 "${BIN_DIR}/helm"
fi

if ! "${BIN_DIR}/kubeconform" -v 2>/dev/null | grep -q "${KUBECONFORM_VERSION#v}"; then
  tmp="$(mktemp -d)"
  curl -fsSL --retry 3 --retry-delay 2 -o "${tmp}/kubeconform.tgz" \
    "https://github.com/yannh/kubeconform/releases/download/${KUBECONFORM_VERSION}/kubeconform-linux-amd64.tar.gz"
  echo "${KUBECONFORM_SHA256}  ${tmp}/kubeconform.tgz" | sha256sum -c - >/dev/null
  tar -xzf "${tmp}/kubeconform.tgz" -C "${tmp}" kubeconform
  mv "${tmp}/kubeconform" "${BIN_DIR}/kubeconform"
  rm -rf "${tmp}"
  chmod 0755 "${BIN_DIR}/kubeconform"
fi

if ! "${BIN_DIR}/ct" version 2>/dev/null | grep -q "${CT_VERSION#v}"; then
  tmp="$(mktemp -d)"
  curl -fsSL --retry 3 --retry-delay 2 -o "${tmp}/ct.tgz" \
    "https://github.com/helm/chart-testing/releases/download/${CT_VERSION}/chart-testing_${CT_VERSION#v}_linux_amd64.tar.gz"
  echo "${CT_SHA256}  ${tmp}/ct.tgz" | sha256sum -c - >/dev/null
  tar -xzf "${tmp}/ct.tgz" -C "${tmp}" ct
  mv "${tmp}/ct" "${BIN_DIR}/ct"
  rm -rf "${tmp}"
  chmod 0755 "${BIN_DIR}/ct"
fi

if [ ! -x "${BIN_DIR}/kind" ]; then
  tmp="$(mktemp -d)"
  curl -fsSL --retry 3 --retry-delay 2 -o "${tmp}/kind" \
    "https://github.com/kubernetes-sigs/kind/releases/download/${KIND_VERSION}/kind-linux-amd64"
  echo "${KIND_SHA256}  ${tmp}/kind" | sha256sum -c - >/dev/null
  mv "${tmp}/kind" "${BIN_DIR}/kind"
  rm -rf "${tmp}"
  chmod 0755 "${BIN_DIR}/kind"
fi

# yamllint and yamale are required by `ct lint`.
if [ ! -x "${VENV_DIR}/bin/yamllint" ] || [ ! -x "${VENV_DIR}/bin/yamale" ]; then
  python3 -m venv "${VENV_DIR}"
  "${VENV_DIR}/bin/pip" install --quiet --disable-pip-version-check \
    "yamllint==${YAMLLINT_VERSION}" "yamale==${YAMALE_VERSION}"
fi

if ! "${BIN_DIR}/helm" plugin list 2>/dev/null | awk -v name="unittest" '$1 == name {print $2}' | grep -qx "${HELM_UNITTEST_VERSION#v}"; then
  "${BIN_DIR}/helm" plugin uninstall unittest >/dev/null 2>&1 || true
  # Helm 4 verifies plugin signatures by default; the upstream helm-unittest
  # source has no signature metadata, so opt out explicitly (the plugin
  # tarball checksum is still validated by Helm).
  "${BIN_DIR}/helm" plugin install "${HELM_UNITTEST_REPO}" --version "${HELM_UNITTEST_VERSION}" --verify=false
fi

export PATH="${BIN_DIR}:${VENV_DIR}/bin:${PATH}"
echo "Installed chart CI tools:"
"${BIN_DIR}/helm" version --short
"${BIN_DIR}/kubeconform" -v
"${BIN_DIR}/ct" version | head -n 2
"${BIN_DIR}/kind" version
"${BIN_DIR}/helm" plugin list

if [ -n "${GITHUB_PATH:-}" ]; then
  {
    echo "${BIN_DIR}"
    echo "${VENV_DIR}/bin"
  } >> "${GITHUB_PATH}"
fi
