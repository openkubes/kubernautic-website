# Kubernautic Website Evolution — v0.7 Enterprise Proof + v0.8 Technology Evidence

**Release unit:** One feature branch, one PR, one merge. No incremental production merges.

## 1. Footer cleanup

- Replace the obsolete “Console Preview” / “Console-Vorschau” footer label with “Interactive Incident Demo” / “Interaktive Incident-Demo”.
- Keep `/console/` and `/de/console/` unchanged: they host the guided synthetic incident walkthrough.
- Provide discoverable footer links to both new localized evidence pages.
- Keep Clouds Sky's existing 30-minute Calendly booking URL untouched.

## 2. v0.7 — Enterprise Experience & Proof

- `/experience/` and `/de/experience/` describe anonymized **experience areas**, not signed-off customer case studies.
- Grounded areas: industrial / automotive integration, financial-services engineering, hybrid and customer-owned infrastructure, operations and lifecycle.
- Experience is attributed to the contributing Clouds Sky and Kubernauts teams; **not** to Kubernautic product adoption.
- No names/logos without permission, no performance numbers, revenue, operational outcome metrics or certification claims.

## 3. v0.8 — Technology & Product Evidence

Source-backed cards:

| Asset | Primary public source | Scope / caution |
| --- | --- | --- |
| Contracts, not components | `architecture/decisions/ADR-Platform-001-contracts-not-components.md` | Accepted architectural decision; not proof all integrations exist |
| Capability maturity | `architecture/contracts-inventory.md` | Mixed: reference implementations, scaffolds, planned items |
| Provider profiles | `architecture/decisions/ADR-Platform-023-capi-infrastructure-providers-as-implementation-profiles.md` | Accepted ADR with static-validation results, not provider production certification |
| Cluster lifecycle source | `openkubes/ok-cluster` | Public implementation repository, not a Kubernautic SLA |
| BYOH lifecycle safeguards | `architecture/decisions/ADR-Platform-047-no-replacement-and-inplace-upgrade-exceptions.md` | Proposed only; complete execution path not claimed |
| Console engineering source | `openkubes/ok-console` | Public code; synthetic website demo is not a live-cluster preview |

## Acceptance checks

1. `npm run build` succeeds with Node 22 in the local repository.
2. `git diff --check` reports no trailing whitespace.
3. All four new routes render: `/experience/`, `/de/experience/`, `/evidence/`, `/de/evidence/`.
4. Footer links and Enterprise / Investor references work on both locales and narrow screens.
5. Source links are reachable and ADR status / capability language remains correct.
6. Existing `/contact/`, `/de/contact/`, and Clouds Sky Calendly booking remain intact.
7. Merge only after successful PR Build Verification and human visual review.
