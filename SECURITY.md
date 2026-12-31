# Security Policy

Hearth is a self-hosted application that stores household inventory, project,
and personal data. Please avoid opening public issues for security reports.

## Supported versions

Security fixes are made on `main` and included in the next published image or
Helm chart release. There are no long-lived maintenance branches; run the
latest published image or chart version and keep `BETTER_AUTH_SECRET`,
database credentials, and uploaded files private.

## Reporting a vulnerability

Report vulnerabilities privately through
[GitHub Security Advisories](https://github.com/hcflabs/hearth/security/advisories/new).

Please include:

- the affected commit, image tag, or chart version;
- a description of the issue and its impact;
- reproduction steps or a proof of concept;
- any suggested fix or mitigation.

You can expect an initial acknowledgment within three business days and
updates as the report is triaged and fixed. Please allow time for a fix to be
released before public disclosure.
