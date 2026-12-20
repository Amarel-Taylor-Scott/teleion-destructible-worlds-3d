# Security Policy

## Supported Versions

The latest commit on the `main` branch receives active security updates.

| Version | Supported |
| --- | --- |
| `main` (latest) | Yes |
| Older snapshots | Best-effort |

## Reporting a Vulnerability

Please **do not** disclose security vulnerabilities in public GitHub issues before maintainers have reviewed and patched them.

To report a vulnerability privately:

1. Navigate to the repository on GitHub and open the **Security** tab.
2. Select **Advisories** -> **Report a vulnerability** (GitHub Private Vulnerability Reporting).
3. Include a concise description, reproduction steps, affected file paths, and any proof-of-concept payload or shader/JSON input.

## Scope & Security Posture

- All 3D worlds execute entirely client-side inside standard browser sandboxes (`WebGL2` + `Canvas2D` + `WebAudio`) with zero external CDN requests, zero analytics beacons, and zero server-side credentials.
- Relevant vulnerability classes include DOM/XSS injection via URL query parameters or JSON cartridge parsing, shader DoS / GPU context exhaustion via malformed configuration grids, and path traversal in local tooling scripts.

Maintainers aim to acknowledge valid reports within 72 hours and publish coordinated fixes promptly.
