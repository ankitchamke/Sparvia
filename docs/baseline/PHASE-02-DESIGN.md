# SPARVIA — PHASE 02 — BRANDING & UI/UX

Find the part. Restart the line.

Source: “Plan PartBeacon Phases 02 and 03” project chat, 12 December 2026, Phase 02–03 specification V1.0. The following is a text extraction of the design specification. Formatting is adapted for Markdown; reference images are omitted. Decisions are the original planning decisions, not a new design revision. Final logo artwork and high-fidelity validation were pending.

## Project information

| Property | Value |
|---|---|
| Product | Sparvia |
| Team | CodeSync |
| Members | Ankit & Gurusha |
| Competition | Junction 2027 |
| Internal deadline | 18 December 2026 |
| Submission deadline | 19 December 2026, 5 PM IST |
| Development agent | Google Antigravity |

## 02.1 — Design research

The original specification identified these references (links preserved as reference pointers, not reverified for this extraction):

| Reference | Primary influence | Adopt | Avoid |
|---|---|---|---|
| [Linear](https://linear.app/now/behind-the-latest-design-refresh) | Visual refinement and information hierarchy | Compact navigation, thoughtful typography, restrained borders, consistent action placement and information-dense layouts | Resembling a software-development issue tracker |
| [incident.io](https://incident.io/changelog/tell-the-full-story-with-your-incident-timeline) | Incident Workspace and activity timeline | Incident-centred navigation, chronological activity, visible next actions and clear resolution states | Recreating software on-call management or generic incident-management features |
| [MaintainX](https://www.getmaintainx.com/media-kit) | Industrial usability and supplier experience | Practical industrial terminology, structured records, clear priorities and task-oriented mobile interfaces | Extensive maintenance and inventory-management modules |
| [Grafana IRM](https://grafana.com/docs/grafana-cloud/observe-and-act/respond-to-incidents/) | Escalation and operational states | Structured escalation, acknowledgement, incident coordination and resolution workflows | Unnecessary complexity |

Borrow design principles, not any product's interface or branding.

## 02.2 — Three proposed visual directions

### Direction A — Industrial Control Room

A dark industrial command centre inspired by manufacturing control systems.

| Element | Direction |
|---|---|
| Background | Deep graphite |
| Primary accent | Industrial orange |
| Secondary accent | Steel blue |
| Typography | Technical, compact |
| Visual structure | Operational grids and status indicators |
| Personality | Urgent, powerful, technical |

An entirely dark interface risks feeling like a cybersecurity dashboard and could reduce usability in bright industrial environments.

### Direction B — Precision Operations

A light operational workspace with a deep petroleum-green navigation rail, restrained typography and highly structured incident information.

| Element | Direction |
|---|---|
| Background | Warm off-white |
| Primary accent | Deep industrial teal |
| Secondary accent | Signal amber |
| Typography | Modern, precise and readable |
| Visual structure | Structured tables, workspaces and timelines |
| Personality | Reliable, calm and purposeful |

Reserve urgency indicators for situations requiring attention. The interface should look like a purpose-built enterprise product rather than a futuristic concept.

### Direction C — Industrial Field Journal

An editorial interface inspired by engineering documentation, technical manuals and industrial service reports.

| Element | Direction |
|---|---|
| Background | Paper-like cream |
| Primary accent | Graphite |
| Secondary accent | Burnt orange |
| Typography | Editorial headings and technical metadata |
| Visual structure | Document-style sections |
| Personality | Thoughtful, distinctive and authentic |

Distinctive, but its document-oriented layout may make live coordination and rapid comparison less efficient.

## 02.3 — Visual direction evaluation

Internal design assessments, not official hackathon judging scores.

| Criterion | Weight | Control Room | Precision Operations | Field Journal |
|---|---:|---:|---:|---:|
| Industrial relevance | 20 | 19 | 19 | 18 |
| Professional appearance | 20 | 17 | 20 | 19 |
| Operational usability | 20 | 15 | 19 | 15 |
| Distinctiveness | 15 | 12 | 13 | 15 |
| Mobile experience | 10 | 6 | 10 | 8 |
| Implementation simplicity | 10 | 7 | 9 | 7 |
| Presentation potential | 5 | 5 | 5 | 4 |
| Total | 100 | 81 | 95 | 86 |

**Selected direction: Precision Operations.**

Linear's refinement × incident.io's operational structure × MaintainX's industrial practicality, expressed through Sparvia's own identity.

## 02.4 — Final design system

### Core colours

| Token | Hex | Usage |
|---|---|---|
| Petroleum | `#102B2B` | Sidebar, brand surfaces |
| Signal Teal | `#166B60` | Primary actions |
| Teal Hover | `#10574E` | Button interaction |
| Canvas | `#F5F6F3` | Application background |
| Surface | `#FFFFFF` | Workspace surfaces |
| Surface Muted | `#EDF1EE` | Secondary sections |
| Text Primary | `#182522` | Main typography |
| Text Secondary | `#52635E` | Supporting information |
| Border | `#DCE3DF` | Dividers |
| Signal Amber | `#F2B544` | Brand signal and attention accents |

### Semantic colours

| Status | Foreground | Background |
|---|---|---|
| Critical / rejected | `#B42318` | `#FEECE9` |
| Waiting / attention | `#855400` | `#FFF3D6` |
| Confirmed / resolved | `#17633C` | `#E5F4E9` |
| Information | `#24599B` | `#EAF1FC` |
| Unknown / inactive | `#52635E` | `#EDF1EE` |

Green must not indicate that an uncontacted supplier has available stock. An alternative component must not receive an approval indicator merely because a supplier confirms possession.

### Theme strategy

| Theme | Decision |
|---|---|
| Light workspace | Mandatory |
| Dark petroleum navigation | Mandatory |
| Light supplier interface | Mandatory |
| Full dark-mode toggle | Deferred |
| Gradient backgrounds | Excluded |
| Glassmorphism | Excluded |

### Typography

Use **Geist Sans** and **Geist Mono**. Geist Sans for the primary interface; Geist Mono for technical identifiers, timers, quantities and selected financial information.

| Usage | Size | Weight |
|---|---:|---:|
| Page title | 26–28 px | 600 |
| Incident title | 24 px | 600 |
| Important metric | 26–30 px | 600 |
| Section heading | 16–18 px | 600 |
| Body | 14 px | 400 |
| Table content | 13–14 px | 400–500 |
| Form label | 13 px | 500 |
| Metadata | 12 px | 400 |
| Technical identifiers | 13 px | 500 |

Avoid oversized headings that consume half the screen before displaying useful information.

### Layout and spacing

| Design property | Specification |
|---|---|
| Spacing scale | 4, 8, 12, 16, 20, 24, 32, 48 px |
| Desktop sidebar | 216 px |
| Collapsed navigation | 64 px |
| Top navigation | 60 px |
| Main content padding | 24–32 px |
| Standard input height | 40 px |
| Mobile input height | 48 px |
| Table row height | 48–52 px |
| Button radius | 8 px |
| Surface radius | 10–12 px |
| Border | 1 px |
| Shadows | Minimal, primarily on overlays |
| Transitions | 120–180 ms |

Use icons from Lucide. No emoji icons in the actual application.

## 02.5 — Brand identity

| Attribute | Definition |
|---|---|
| Name | Sparvia |
| Tagline | Find the part. Restart the line. |
| Category | Emergency industrial sourcing coordination |
| Brand personality | Precise, dependable, responsive |
| Brand promise | Coordinate a faster, better-informed sourcing decision |
| Tone | Calm, clear and professional |

Do not promise guaranteed stock availability, delivery or downtime reduction.

### Logo concept — The Continuity Link

A broken operational connection being restored. Two geometric industrial links arranged to create an abstract letter S in their combined silhouette. A small negative-space break represents a missing component; the connecting geometry represents the sourcing network that restores continuity.

| Logo property | Specification |
|---|---|
| Construction grid | 24 × 24 units |
| Form | Two interlocking angular paths |
| Corner treatment | Slightly softened |
| Visual weight | Medium-bold |
| Primary version | Teal symbol on light background |
| Inverse version | Off-white symbol on petroleum |
| Accent version | Amber signal detail, optional |
| Minimum display size | 16 px |
| Style | Flat vector |
| Wordmark | Sparvia, medium-semibold |
| Tagline placement | Brand lockup only |

Rejected: gear icon, shopping cart, lightning bolt, factory silhouette, complex mechanical component.

| Asset | Intended file |
|---|---|
| Primary symbol | `sparvia-mark.svg` |
| Horizontal wordmark | `sparvia-wordmark.svg` |
| Inverse wordmark | `sparvia-wordmark-inverse.svg` |
| Favicon | `favicon.ico` |
| Browser SVG icon | `icon.svg` |
| Social preview | Optional |

Logo concept defined; actual artwork was not yet rendered or approved in the specification.

## 02.6 — Information architecture

```text
SPARVIA
WORKSPACE
  Operations
  Incidents
  Business Network
INTELLIGENCE
  Evidence Memory
  Demo Controls
  Aster Engineering
  Account
```

| Navigation | Purpose |
|---|---|
| Operations | Current operational situation |
| Incidents | Active and historical emergency requests |
| Business Network | Participating businesses and capabilities |
| Evidence Memory | Historical sourcing evidence |
| Demo Controls | Isolated synthetic demonstration |
| Account | Authentication and business identity |

No catalogue, cart, orders marketplace, messaging centre, analytics suite or separate inventory module.

### Application routes

| Route | Screen |
|---|---|
| `/` | Redirect to operations or sign-in |
| `/sign-in` | Clerk authentication |
| `/operations` | Operations Dashboard |
| `/incidents` | Incident directory |
| `/incidents/new` | Create emergency request |
| `/incidents/[id]` | Incident Workspace |
| `/network` | Business directory |
| `/network/[id]` | Business details |
| `/evidence` | Historical Evidence Memory |
| `/guest/[token]` | Supplier response or reservation action |
| `/demo` | Authorised demo controls |

Guest supplier page must not render the authenticated application sidebar. Separate marketing landing page is P1 only.

## 02.7 — Operations Dashboard

The dashboard must answer: What is affecting production? Which requests require attention? What are suppliers doing? What action should the operator take next?

```text
┌─────────────────┬───────────────────────────────────────────────┐
│ SPARVIA         │ Operations                     + New incident│
│                 ├───────────────────────────────────────────────┤
│ Operations      │ Aster Engineering            DEMO WORKSPACE   │
│ Incidents       │                                               │
│ Business Network│ Active       Waiting      Review     Reserved │
│ Evidence Memory │    3             2           1          1     │
│                 ├───────────────────────────────────────────────┤
│                 │ ACTION REQUIRED                               │
│                 │ SP-104  VFD replacement   Review 2 offers →   │
│                 │ SP-103  Motor contactor    Supplier waiting → │
│                 ├───────────────────────────────────────────────┤
│                 │ ACTIVE INCIDENTS                              │
│                 │ ID     Component    Status    Elapsed   Action│
│                 │ ...                                           │
│                 ├───────────────────────────────────────────────┤
│ Demo Controls   │ Recent activity                               │
│ Account         │                                               │
└─────────────────┴───────────────────────────────────────────────┘
```

| Section | Purpose |
|---|---|
| Operational summary | Compact counts derived from the database |
| Action Required | Incidents needing operator intervention |
| Active Incidents | Prioritised operational table |
| Recent Activity | Important supplier and incident events |
| New Incident | Primary action |

No decorative pie charts, fabricated performance percentages or meaningless metrics. If downtime rate is missing, show cost as unavailable, not zero.

## 02.8 — Create Emergency Request

Single well-structured page rather than lengthy wizard.

| Section | Fields |
|---|---|
| Incident information | Machine, production line, problem description |
| Component identification | Part number, manufacturer, category, specifications |
| Requirement | Quantity, urgency, required-by time |
| Operational impact | Estimated downtime cost per hour |
| Additional details | Technical notes and substitute restrictions |

Only necessary information mandatory. Unknown manufacturer or part number explicitly represented as unknown.

Primary action: **Create incident & discover suppliers**. Operator reviews discovery results before dispatching Wave 1.

## 02.9 — Incident Workspace

Sparvia's signature interface. Greatest design and implementation attention. Communicate the entire emergency sourcing operation within one coherent workspace.

```text
┌──────────────────────────────────────────────────────────────────┐
│ Incidents / SP-104                                   CRITICAL    │
│ VFD replacement required                        00:32:18 elapsed │
│ Production Line 02                              ₹12,000 / hour  │
│ OPEN → SOURCING → REVIEW → RESERVATION → FULFILMENT → RESOLVED    │
├─────────────────────────────────────────────┬────────────────────┤
│ PROGRESSIVE CONFIRMATION CASCADE             │ INCIDENT DETAILS   │
│ Wave 01          Wave 02                    │ Part: SP-VFD-075   │
│ Supplier A       Supplier C                │ Qty: 1             │
│ Unavailable      Confirmed                 │ Brand: SP Industrial│
│ Supplier B       Supplier D                │ Required by        │
│ Confirmed        Alternative               │ Today, 4:00 PM     │
│ 4 contacted · 3 offers · 1 unavailable      │ NEXT ACTION        │
├─────────────────────────────────────────────┤ Review offers      │
│ OFFERS                                      │                    │
│ Supplier      Price    ETA    Review        │ Downtime estimate  │
│ Axiswell      ₹800     90m    Approved      │ ₹6,400 so far      │
│ TorqueBridge  ₹1,200   25m    Approved      │                    │
│ Mechora       ₹600     20m    Rejected      │                    │
│ [ Compare approved offers ]                 │                    │
├─────────────────────────────────────────────┴────────────────────┤
│ ACTIVITY TIMELINE                                                │
│ 14:20  Incident created                                          │
│ 14:21  Wave 1 initiated                                          │
│ 14:26  Wave 2 initiated                                          │
└──────────────────────────────────────────────────────────────────┘
```

Wireframe values are illustrative. All counts, elapsed times and costs must derive from stored data. Incident details remain visible; right panel presents the next action, central workspace communicates confirmations, offers and decisions. Right panel can be sticky on desktop; on mobile compact summary above content. Progress indicator derived from backend state, not decorative independently advancing stepper.

## 02.10 — Progressive Confirmation Cascade

Visual metaphor: controlled expansion of the sourcing network.

```text
                    EMERGENCY REQUEST
                           │
                      WAVE 01
                    Priority group
                     /         \
             Supplier A       Supplier B
             Unavailable      Awaiting review
                     \         /
                   No approved offer
                   Response window ends
                           │
                      WAVE 02
                    Expanded group
                     /         \
             Supplier C       Supplier D
             Exact match      Alternative
```

| Information | Display |
|---|---|
| Wave number | Wave 01 / Wave 02 |
| Reason | Priority discovery / Expanded discovery |
| Initiation time | Server timestamp |
| Response deadline | Visible countdown |
| Supplier | Business name |
| Routing reason | Category match, previous evidence, location |
| Enquiry status | Prepared, awaiting response, responded, expired |
| Stock confirmation | Exact, alternative, unavailable or unknown |
| Technical review | Pending, approved, rejected |
| Guest link action | Generate/reissue and copy |

Distinguish enquiry preparation from actual delivery. Automated messaging optional; link generation does not mean the supplier received it.

| Situation | Result |
|---|---|
| Wave 1 initiated | Display first supplier group |
| Wave 1 awaiting responses | Show countdown |
| All Wave 1 suppliers unavailable | Expand immediately |
| Response window ends without an approved offer | Expand to Wave 2 |
| Suitable offer approved | Stop further expansion |
| Reservation requested | Pause expansion |
| Reservation accepted | Stop expansion |
| Reservation fails | Resume eligible sourcing |
| All candidates exhausted | Show unresolved sourcing state |

No graph rendering library. CSS Grid, simple connectors, status badges and subtle transitions on actual state changes. Horizontal desktop waves, stacked vertical mobile waves. No simulated pulsing nodes or fake real-time activity.

## 02.11 — Technical Review

Stock availability and compatibility are separate decisions. Possession does not establish suitability.

| Requested specification | Supplier specification | Review |
|---|---|---|
| Manufacturer | Submitted manufacturer | Compare |
| Part number | Submitted part number | Compare |
| Rated power | Submitted rated power | Compare |
| Voltage | Submitted voltage | Compare |
| Quantity | Confirmed quantity | Compare |
| Condition | New / used / refurbished | Review |

Operator explicitly selects **Approve compatibility** or **Reject compatibility**. Review note required, particularly when approving an alternative. May flag structured differences; must not automatically approve a component or recommend a substitute as technically safe.

## 02.12 — Downtime-aware offer comparison

Illustrative comparison, assumed downtime rate ₹12,000/hour:

| | Axiswell | TorqueBridge | Mechora |
|---|---:|---:|---:|
| Component price | ₹800 | ₹1,200 | ₹600 |
| Estimated arrival | 90 min | 25 min | 20 min |
| Additional downtime cost | ₹18,000 | ₹5,000 | ₹4,000 |
| Estimated combined cost | ₹18,800 | ₹6,200 | ₹4,600 |
| Technical compatibility | Approved | Approved | Rejected |
| Reservation eligibility | Yes | Yes | No |

TorqueBridge costs ₹400 more for the component, but has a projected combined sourcing cost ₹12,600 lower than Axiswell. Mechora excluded because alternative rejected.

**Estimated combined cost = Component price × quantity + transport cost + estimated additional downtime cost.**

Downtime estimate uses supplier-stated time until arrival or availability at factory, with consistent ETA semantics. Clearly label estimates based on operator-entered rates and supplier-provided ETAs; not measured savings. Deterministic calculation, no AI recommendation model.

## 02.13 — Reservation and fulfilment

```text
Approved offer
  → Request reservation
  → Supplier receives reservation link manually
  → Supplier accepts / declines
  → Accepted reservation
  → Dispatch or collection recorded
  → Component received
  → Operator confirms production restored
  → Incident resolved
```

Operator cannot reserve merely by selecting an offer. Confirmation interface displays requested quantity, agreed price, expected arrival, reservation reference and relevant conditions. Before acceptance, show **Pending supplier acceptance**. Receipt and production restoration separate actions.

## 02.14 — Mobile-first guest supplier experience

No installation, Clerk account or inventory upload.

### Screen 1 — Enquiry

```text
SPARVIA
Emergency component enquiry
Requested by Aster Engineering
VFD · SP-VFD-075
Quantity required: 1
Required by: Today, 4 PM
Can you provide this component?
[ I have the exact component ]
[ I have an alternative ]
[ Not available ]
Secure enquiry link — No account required
```

### Screen 2 — Availability details

Displayed only for exact or alternative selection.

| Input | Requirement |
|---|---|
| Actual component identification | Required |
| Available quantity | Required |
| Unit price | Required |
| ETA at requesting factory | Required |
| Component condition | Required |
| Offer validity | Required |
| Technical specifications | Required where applicable |
| Additional notes | Optional |
| Fresh physical-stock confirmation | Required |

### Screen 3 — Submission result

```text
✓ Response submitted
Your availability response has been shared with Aster Engineering.
This is not a confirmed reservation.
Reference: ENQ-1042
```

### Screen 4 — Reservation acceptance

Separately scoped secure link shows agreed offer details, accepts or declines reservation.

| State | Behaviour |
|---|---|
| Invalid link | Explain that the enquiry cannot be accessed |
| Expired link | Ask supplier to contact requesting business |
| Already submitted | Read-only submission confirmation |
| Revoked link | Deny access |
| Closed incident | Explain request no longer active |
| Network error | Preserve entered information and enable retry |
| Reservation already accepted | Show accepted result without permitting duplicates |

Never expose competing supplier prices, internal downtime costs or unrelated incidents.

## 02.15 — Historical Evidence Memory

| Business | Component | Last confirmation | Outcome | Current availability |
|---|---|---|---|---|
| Axiswell | SP-VFD-075 | 12 days ago | Previously supplied | Unknown |
| TorqueBridge | Motor drives | 18 days ago | Confirmed | Unknown |
| Mechora | Motor drives | 37 days ago | Alternative offered | Unknown |

Every record includes date and context. **Historical evidence is not live inventory. Fresh confirmation is required.** Do not fabricate reliability percentages from a tiny demo sample.

## 02.16 — Reusable components

| Component | Purpose |
|---|---|
| AppShell | Shared application layout |
| Sidebar | Navigation and organisation context |
| PageHeader | Title, metadata and primary action |
| StatusBadge | Consistent operational states |
| MetricStrip | Compact operational metrics |
| IncidentTable | Incident directory |
| IncidentProgress | Derived workflow progression |
| CascadeWave | Supplier wave container |
| SupplierStatusRow | Enquiry and stock states |
| Countdown | Server-based deadlines |
| TechnicalReviewPanel | Compatibility assessment |
| OfferComparisonTable | Financial and ETA comparison |
| ReservationPanel | Reservation and fulfilment |
| ActivityTimeline | Domain event history |
| GuestLayout | Minimal supplier experience |
| EmptyState | Meaningful unavailable-data states |
| ErrorState | Recoverable errors |
| ConfirmDialog | Destructive or important actions |
| Toast | Short action feedback |
| DemoBadge | Synthetic environment disclosure |

Use native HTML controls where appropriate and a small selection of accessible shadcn/ui components for dialogs, inputs, tabs, dropdowns and notifications. Do not install entire component library merely for a few components.

## 02.17 — Responsive design and accessibility

| Screen width | Behaviour |
|---|---|
| 1440 px and above | Full workspace with right details panel |
| 1024–1439 px | Compact desktop workspace |
| 768–1023 px | Collapsible sidebar and stacked panels |
| Below 768 px | Mobile navigation and single-column workspace |
| 320–430 px | Fully usable supplier forms |

Target WCAG 2.2 AA; actual conformance must be tested. Visible keyboard focus, labelled controls, appropriate contrast, 44–48 px mobile interaction targets, screen-reader-friendly statuses, reduced-motion support, accessible dialogs, no information exclusively through colour. Countdown should not repeatedly announce every elapsed second to screen readers.

## Original completion status

Estimated Phase 02 completion: 90%. Research, directions, design tokens, navigation, screen specifications, responsive behaviour and reusable components were specified. Final brand artwork and high-fidelity visual validation remained pending. No application implementation was performed in this planning phase.
