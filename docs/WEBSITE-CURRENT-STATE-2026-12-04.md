# Website current-state inventory — 4 December 2026

Repository: `openkubes/kubernautic-website`, branch `main`. Source inspection via GitHub. Not a live browser audit.

## Architecture

- Astro static website (`astro.config.mjs`, `package.json`) with sitemap integration.
- GitHub Actions `.github/workflows/deploy.yml`: push to `main` or manual dispatch builds and **deploys production GitHub Pages**. No separate preview environment/workflow exists in this website repository at discovery time.
- EN routes at `/`, `/platform/`, `/agentic-ai/`, `/architecture/`, `/open-source/`, `/enterprise/`, `/console/`, `/contact/`, `/imprint/`, `/privacy/`; German counterparts under `/de/`, with translated legal slugs `/de/impressum/`, `/de/datenschutz/`.
- Shared navigation, footer, canonical and hreflang in `src/layouts/Base.astro`. Nonidentical legal slugs have explicit mapping. Locale support must be extended consistently for new routes.
- Design system in `src/styles/global.css` and graphic `src/components/Network.astro`.
- Console page is **static simulated incident UI**, not the separately deployed public OK Console Preview.

## Positioning gaps

- Homepage and site title lead with Agentic AI; independent Kubernetes service offering is absent.
- Existing Platform page describes operations intelligence rather than KaaS/BYOI/BYOK.
- No separate provider/distribution or service-model sections.
- Agentic AI lacks explicitly horizontal relation to all three service models.
- Some existing copy still calls the separate registered read-only preview 'planned' and does not clearly distinguish website walkthrough vs. externally hosted public demo.
- `README.md` incorrectly says Console is not deployed; should distinguish synthetic website demo and separately hosted demo, without promising connected production capabilities.

## Release blocker

`deploy.yml` deploys **directly upon merge into main**. A controlled, combined release therefore requires **changing deployment trigger or staging in advance**, *before merging any website-content PR into main*. Avoid treating a preview URL as approved for publication without an actual verified preview workflow.
