# Kubernautic Website Evolution v0.3 — Release notes

Scope: Product discovery pages and provider/distribution independence. **No GA, partnership or SLA claims.**

## Enterprise and investor positioning

- Main-site confidence reflects established **engineering and operations experience**, not already shipped Kubernautic commercial services.
- Eight target infrastructure ecosystems named: STACKIT, Scaleway, Hetzner, OVHcloud, AWS, Google Cloud, Azure and private/on-prem. No unverified partner/support badge.
- Bilingual investor & strategic partner page. No invented customers, revenue, market-size or fundraising status.
- Enterprise track record described by capabilities and sectors only; named customer logos/claims require specific reference authorization.
- Product maturity remains accurate but presented contextually rather than as an every-section warning.

## New

- EN/DE `/providers/`, `/distributions/`, `/investors/` pages. Scaleway explicitly the *first intended provider*, not an already qualified offering.
- Three categories of technology described separately: Kubernetes distributions, lifecycle engines, and infrastructure services.
- Existing hero SVG/CSS visualization relabeled to show infrastructure, distributions, lifecycle and governed AI operations as components of the service platform.
- Cross-links from service models and independence pages.
- PR build-only CI with route verification and artifact upload. No preview URL; no automatic production deployment from PR.

## Release validation

- Local: run `npm ci && npm run build`, then `npm run dev`. Inspect both language variants, route links and responsive layout.
- CI: GitHub Actions `Website PR Build Verification` should pass.
- Merge of this PR into `main` triggers existing production `deploy.yml` workflow. Operator approval required before merge.
- Current GitHub Pages deploy is automatic on `main`; no safety gate is installed.

## Product claims

- Available: publicly delivered website and synthetic website walkthrough only (no real cluster access).
- Preview: separate public static Console demonstration.
- Under development: KaaS, BYOI, BYOK, Scaleway integration, operational integrations.
- Planned/Roadmap: additional infrastructure and distribution candidates, further AI/edge/GPU capabilities.
