{{- define "hearth.notes" -}}
Hearth {{ .Chart.AppVersion }} has been deployed.

Release:   {{ .Release.Name }}
Namespace: {{ .Release.Namespace }}
Fullname:  {{ include "hearth.fullname" . }}

Access:
{{- if .Values.ingress.enabled }}
{{- range .Values.ingress.hosts }}
{{- $host := .host }}
{{- range .paths }}
  - https://{{ $host }}{{ .path }}
{{- end }}
{{- end }}
{{- else }}
  Port-forward the Service:
    kubectl -n {{ .Release.Namespace }} port-forward svc/{{ include "hearth.fullname" . }} 8080:{{ .Values.service.port }}
  Then open: http://localhost:8080
{{- end }}

Health check:
  kubectl -n {{ .Release.Namespace }} exec deploy/{{ include "hearth.fullname" . }} -- \
    node -e "fetch('http://localhost:{{ .Values.containerPort }}/api/health').then(r => r.text()).then(console.log)"

{{- $hasSecret := false }}
{{- range .Values.envFrom }}
{{- if .secretRef }}
{{- $hasSecret = true }}
{{- end }}
{{- end }}
{{- if not $hasSecret }}

WARNING: no envFrom secretRef is configured. Create a Secret with the
required runtime variables (DATABASE_URL, BETTER_AUTH_SECRET, admin
bootstrap, OAuth/SMTP secrets) and reference it through envFrom.secretRef.
{{- end }}

Check rollout status:
  kubectl -n {{ .Release.Namespace }} rollout status deployment/{{ include "hearth.fullname" . }}
{{- end -}}
