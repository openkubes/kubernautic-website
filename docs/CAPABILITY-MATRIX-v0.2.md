# Kubernautic Capability Matrix v0.2

As of 4 December 2026. Website claims must remain narrower than this matrix. This is **not** a product qualification report.

| Capability / context | Website status | Evidence / qualification |
|---|---|---|
| Kubernautic marketing site (EN/DE) | **Available** | Astro site and GitHub Pages build in `openkubes/kubernautic-website` |
| Guided synthetic incident walkthrough | **Available (demo only)** | `src/pages/console.astro`, `src/components/IncidentExplorer.astro`; no real Kubernetes calls |
| Public OK Console preview | **Preview** | `demo.kubernautic.com`; separate static fixture-only deployment; verify current runtime before stronger claim |
| Managed Kubernetes as a Service (KaaS) | **Under Development** | Product direction; first intended provider Scaleway. No GA, SLA or universal deployment support |
| BYOI with OpenKubes BYOH | **Under Development** | Existing OpenKubes engineering and lab work; do not imply turn-key commercial onboarding |
| BYOK cluster registration / remote integrations | **Under Development** | Scope, RBAC and supported distributions to be validated |
| Kubernetes distribution independence | **Planned / Roadmap** | Architecture principle, not completed distribution compatibility matrix |
| Lifecycle engine interchangeability | **Planned / Roadmap** | Declarative contract approach, not qualification of every engine |
| Multi-cluster lifecycle management | **Under Development** | OpenKubes / OK Console engineering; maturity varies |
| Commercial Kubernautic Portal | **Planned / Roadmap** | Concept: visibility, costs, security, app launcher, agents |
| Agentic AI intelligence / governed execution | **Under Development** | Architecture principles; distinguish fixture walkthrough from real working agents |
| On-premises / private cloud offering | **Planned / Roadmap** | Deployment target; scoped customer engagement only |
| GPU / industrial edge integrations | **Planned / Roadmap** | Infrastructure categories and future profiles, not available SKU |

## Named integration candidates (NOT qualified)

- **Distributions:** OKR2, RKE2, upstream Kubernetes, kubeadm / Kubespray, OpenShift / OKD.
- **Lifecycle:** Cluster API, BYOH, KubeVirt, other replaceable mechanisms as contracts permit.
- **Infrastructure:** Scaleway (first planned provider); other public and private clouds, bare metal, virtual infrastructure, on-prem, edge and GPU infrastructure are architectural targets.

Do not turn this candidate list into supported-provider badges.

## Claims review before release

Check any copy using: *available, supported, deploy, manage, automatic, compatible, secure, sovereign, compliant, production, SLA, trial, AI agents, lifecycle, all providers*. Require evidence or qualify as a goal.
