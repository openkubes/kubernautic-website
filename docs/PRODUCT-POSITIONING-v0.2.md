# Kubernautic Product Positioning v0.2 — Website Evolution

Status: **Strategic draft**, 4 December 2026. **Not a capability or availability certification.**

## Product thesis

**KUBERNAUTIC — Your Kubernetes. Any Infrastructure. One Platform.**

- **Kubernetes as a Service. Anywhere.**
- **Powered by OpenKubes. Not limited to OpenKubes.**
- Independent by design. Sovereign by architecture. AI-native by evolution.

Kubernautic aims to become an independent, sovereign and AI-native Kubernetes service platform. Independence spans **infrastructure**, **Kubernetes distribution**, **lifecycle and management technology**, and **operational integration**. These are architecture principles and future product ambitions, not blanket support promises.

## OpenKubes relationship

OpenKubes is an open Kubernetes meta-framework, **not a single mandatory Kubernetes distribution**. It provides common declarative contracts and optional implementations/adapters. Kubernautic can use OpenKubes but should also integrate clusters and tools deployed outside OpenKubes.

**Own the contracts, not the components.**

## Three service models

| Model | Intended offering | Website posture |
|---|---|---|
| KaaS — Kubernetes as a Service | Provision new Kubernetes clusters on qualified providers with managed lifecycle | Under development; Scaleway is the intended first provider, **not** publicly GA |
| BYOI — Bring Your Own Infrastructure | Provision and manage Kubernetes on customers' physical or virtual infrastructure | Under development; OpenKubes BYOH is a technology foundation |
| BYOK — Bring Your Own Kubernetes | Connect existing clusters, whatever their origin, for scoped operations | Under development; compatibility depends on validated integration |

## Four dimensions of independence

1. **Infrastructure:** public / private / sovereign cloud, bare metal, virtualization, on-prem, industrial edge, GPU / AI.
2. **Distribution:** no mandated engine; candidates include OKR2, RKE2, upstream Kubernetes, kubeadm/Kubespray, OpenShift/OKD.
3. **Lifecycle and management:** API / contract-driven integration of appropriate lifecycle engines including Cluster API and BYOH; no one engine is universal.
4. **Operations:** connect and operate existing Kubernetes environments without requiring them to be provisioned by OpenKubes.

## Intelligence as a horizontal capability

Across KaaS, BYOI, BYOK: context engineering, Central MCP, operational intelligence, observability and SRE, governed execution, human approval and evidence contracts. **AI Thinks. OpenKubes Executes. Evidence Proves.** applies to an OpenKubes execution path; integrations without OpenKubes need a separately qualified governed executor and evidence contract.

## Product surfaces

- **Kubernautic Portal:** envisioned commercial operations, visibility, intelligence, costs, security and app access; *planned*.
- **OpenKubes Console:** separate engineering workspace for registered/provisioned clusters; a public static demonstration exists; maturity of real deployment must be verified per function.
- **Public website:** marketing and truthful description, not a proof of GA.

## Language / claims guardrails

- **Available**: independently verifiable live public functionality, with a precise scope.
- **Preview**: demonstration or explicitly limited evaluation; distinguish synthetic fixture from live data.
- **Under Development**: active engineering direction, no product availability commitment.
- **Planned / Roadmap**: intent only; no delivery date.
- Never imply universal provider compatibility, all-distribution lifecycle support, operational SLA, certifications or GA without evidence.
- Provider logos/brands are contextual, not partnership badges.
- Do not imply running AI agents, automated remediation or actual billing data where they are only product concepts.

## Launch messaging

Primary hero:
> Your Kubernetes. Any Infrastructure. One Platform.

Secondary:
> Kubernetes as a Service. Anywhere.

Evidence qualifier:
> Independent by design. Powered by OpenKubes. Not limited to OpenKubes.

CTA:
> Explore service models | View console demo

Make `Scaleway` explicitly a *first intended provider*, not a supported provider. OpenKubes is a *foundation*, not a mandatory prerequisite.

## Release governance

1. Current-state discovery and claims matrix.
2. Positioning and bilingual UX.
3. Service-model and independence pages.
4. Navigation, SEO and preview workflow.
5. Verify build, routes, status labels and UI at mobile/desktop.
6. Merge stacks only after reviews; **no production release without explicit approval**. Existing GitHub Pages deploy workflow runs automatically on each `main` push, so merging itself is a release operation unless gated first.
