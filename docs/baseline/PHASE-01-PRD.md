# Sparvia — Phase 01 Final Product Requirements Document

**Version 1.1 — Approved product baseline, 12 December 2026**

This specification supersedes the original PartBeacon PRD and incorporates your final decisions from the **Define Project Name** chat.

## 1. Project identity

| Property | Final decision |
|---|---|
| Product name | **Sparvia** |
| Tagline | **Find the part. Restart the line.** |
| Team | CodeSync |
| Members | Ankit and Gurusha |
| Competition | Junction 2027 |
| Product category | Industrial emergency spare-parts sourcing coordination |
| Signature innovation | Progressive Confirmation Cascade |
| Supporting mechanism | Historical Evidence Memory |
| Internal deadline | 18 December 2026 |
| Submission deadline | 19 December 2026, 5 PM IST |
| Repository | [ankitchamke/Sparvia](https://github.com/ankitchamke/Sparvia) |

## 2. Product vision

Sparvia helps manufacturers discover, confirm and secure urgently required industrial spare parts through a coordinated network of relevant businesses, without requiring those businesses to digitise their inventories.

Sparvia is **not a traditional marketplace**. It is an emergency sourcing coordination platform focused on reducing uncertainty and improving operational recovery decisions.

## 3. Problem definition

| Problem | Sparvia's approach |
|---|---|
| Unknown component availability | Targeted supplier discovery |
| Outdated inventory records | Fresh human stock confirmations |
| Repeated telephone calls | Structured emergency enquiries |
| Supplier registration barriers | Secure guest response links |
| Incorrect replacement components | Human technical review |
| Expensive production downtime | Downtime-aware offer comparison |
| Uncertain supplier commitments | Supplier-accepted reservations |
| Lack of sourcing history | Historical Evidence Memory |

## 4. Core user workflow

```text
Machine breakdown
        ↓
Create emergency request
        ↓
Identify relevant businesses
        ↓
Wave 1: Priority enquiries
        ↓
No suitable approved offer?
        ↓
Wave 2: Expand enquiries
        ↓
Receive fresh stock confirmations
        ↓
Human technical review
        ↓
Compare approved offers
        ↓
Request reservation
        ↓
Supplier accepts reservation
        ↓
Collection and receipt
        ↓
Resolve emergency
        ↓
Retain historical response evidence
```

## 5. Mandatory MVP — P0

| ID | Requirement |
|---|---|
| F01 | Secure requester and administrator authentication |
| F02 | Participating business directory |
| F03 | Structured emergency request creation |
| F04 | Deterministic supplier discovery |
| F05 | Two-wave Progressive Confirmation Cascade |
| F06 | Secure, expiring guest supplier links |
| F07 | Fresh stock confirmation |
| F08 | Offer validity and expiration |
| F09 | Human technical review |
| F10 | Downtime-aware offer comparison |
| F11 | Supplier-accepted reservations |
| F12 | Collection, receipt and fulfilment tracking |
| F13 | Persistent emergency timeline |
| F14 | Historical Evidence Memory |
| F15 | Emergency operations dashboard |
| F16 | Five-business fictional demonstration environment |
| F17 | Premium, responsive and accessible UI/UX |

## 6. Optional features — P1

These features may be implemented only after the complete P0 workflow is stable.

| Feature | Priority |
|---|---|
| Automated email notifications | High |
| Component image attachments | Medium |
| Supplier snooze preferences | Medium |
| Additional operational analytics | Medium |
| CSV business import | Low |
| Hindi and Marathi support | Low |
| Geographic map | Low |
| Public marketing landing page | Low |

## 7. Excluded features — P2

| Excluded feature | Reason |
|---|---|
| Complete inventory management | Excessive scope |
| Marketplace and product catalogue | Weakens product positioning |
| Shopping cart and payments | Unnecessary transaction complexity |
| AI chatbot | No essential operational value |
| AI component identification | Technical reliability concerns |
| OCR inventory digitisation | Unnecessary onboarding complexity |
| Machine learning recommendations | Insufficient data |
| ERP integrations | Outside MVP |
| GPS delivery tracking | Outside core functionality |
| Predictive maintenance | Different problem |
| Blockchain | Unnecessary |
| Native mobile applications | Responsive web application is sufficient |
| Industrial lending contracts | Commercial and legal complexity |
| Internal messaging system | Existing communication channels suffice |

**The core application must not depend on an AI API.**

## 8. User roles and permissions

| Permission | Business Operator | Supplier Guest | Administrator |
|---|:---:|:---:|:---:|
| Create emergency requests | ✓ | — | — |
| View own business requests | ✓ | — | — |
| View assigned enquiry | ✓ | ✓ | ✓ |
| Submit supplier response | — | ✓ | — |
| View competing offers | Own requests | — | — |
| View private downtime estimates | Own requests | — | — |
| Perform technical review | ✓ | — | — |
| Request reservation | ✓ | — | — |
| Accept or decline reservation | — | ✓ | — |
| Confirm receipt | ✓ | — | — |
| Resolve emergency | ✓ | — | — |
| Manage business directory | — | — | ✓ |
| Manage network participation | — | — | ✓ |
| View network metrics | — | — | ✓ |

Business Operators and Administrators require authentication. Supplier Guests participate through secure links without accounts.

All permissions must be enforced server-side.

## 9. Business profile requirements

| Field | Requirement |
|---|---|
| Business name | Required |
| Business type | Manufacturer, dealer or workshop |
| Industrial area | Required |
| Component categories | Required |
| Contact information | Required |
| Participation status | Active or inactive |
| Historical responses | Automatically recorded |

Businesses are not required to upload or maintain inventory quantities.

## 10. Emergency request requirements

| Field | Requirement |
|---|---|
| Component name | Required |
| Manufacturer | Required |
| Manufacturer part number | Required |
| Component category | Required |
| Quantity | Required |
| Technical specifications | Where necessary |
| Machine or production line | Optional |
| Breakdown description | Optional |
| Required arrival time | Required |
| Urgency | Critical or urgent |
| Estimated hourly downtime cost | Optional |
| Requesting business | Automatically determined |
| Collection or delivery preference | Required |
| Accept alternatives for review | Yes or no |
| Creation timestamp | Automatically recorded |

Each request supports one distinct component identifier with a specified quantity.

## 11. Progressive Confirmation Cascade

### Supplier discovery rules

The system applies deterministic prioritisation:

1. Exclude the requesting business.
2. Exclude inactive or opted-out businesses.
3. Require relevant component categories.
4. Prioritise businesses with positive confirmation evidence for the same manufacturer and part number within 90 days.
5. Prioritise businesses in the same industrial cluster.
6. Consider recent relevant response activity.
7. Apply a stable tie-breaking order.

Every supplier selection should have an understandable explanation. No fabricated stock-probability scores are permitted.

### Dispatch configuration

| Configuration | Normal mode | Demo mode |
|---|---:|---:|
| Wave 1 size | Up to 2 businesses | Up to 2 businesses |
| Wave 2 size | Remaining eligible businesses | Remaining eligible businesses |
| Urgent Wave 1 window | 15 minutes | 20 seconds |
| Critical Wave 1 window | 5 minutes | 20 seconds |
| Maximum waves | 2 | 2 |
| Overall enquiry window | 60 minutes | 3 minutes |
| Pending reservation timeout | 10 minutes | 30 seconds |
| Historical priority window | 90 days | 90 days |

Demo timing must be clearly labelled.

### Escalation behaviour

| Condition | Behaviour |
|---|---|
| All initial suppliers report unavailable | Immediately expand |
| Initial response window expires | Expand if no suitable approved offer |
| Alternative requires review | Continue searching |
| Insufficient quantity | Continue searching |
| Arrival exceeds requirement | Continue searching |
| Suitable offer approved | Pause automatic expansion |
| Approved offer expires | Resume eligible search |
| Requester manually expands search | Open remaining wave |
| Reservation pending | Pause expansion |
| Reservation accepted | Stop dispatch |
| Reservation declined or expires | Resume eligible sourcing |
| No eligible businesses | Display coverage limitation |
| All enquiries unsuccessful | Display no suitable match |
| Repeated refresh or concurrent requests | Prevent duplicate dispatch |

P0 may use active-workspace polling to trigger server-side escalation. Guaranteed background escalation is not required under the original PRD.

## 12. Supplier guest responses

Suppliers receive a secure browser link and select one of three responses:

- I have the exact part.
- I may have an alternative.
- I do not have this part.

| Response field | Exact | Alternative | Unavailable |
|---|:---:|:---:|:---:|
| Manufacturer | ✓ | ✓ | — |
| Part number | ✓ | ✓ | — |
| Quantity | ✓ | ✓ | — |
| Condition | ✓ | ✓ | — |
| Price | ✓ | ✓ | — |
| Estimated arrival | ✓ | ✓ | — |
| Delivery charges | ✓ | ✓ | — |
| Offer validity | ✓ | ✓ | — |
| Fresh stock confirmation | ✓ | ✓ | — |
| Alternative specification notes | — | ✓ | — |
| Comments | Optional | Optional | Optional |

### Guest link security

| Requirement | Mandatory |
|---|:---:|
| Unguessable token | ✓ |
| Supplier-specific scope | ✓ |
| Enquiry-specific scope | ✓ |
| Server-enforced expiration | ✓ |
| Revocation support | ✓ |
| Replay-safe submissions | ✓ |
| Server-side input validation | ✓ |
| Restricted reservation actions | ✓ |
| Confidentiality of competing offers | ✓ |

Possession of a guest link does not constitute independent identity verification.

## 13. Notification mechanism

Manual sharing is sufficient for P0. Sparvia generates supplier-specific enquiry links that can be shared using existing communication channels.

| Status | Meaning |
|---|---|
| Generated | Enquiry created |
| Marked shared | Requester reports sharing |
| Opened | Guest opened the link |
| Responded | Valid response submitted |
| Expired | Response deadline passed |

The system must not falsely claim that a notification was delivered.

## 14. Technical review

Sparvia distinguishes between supplier-reported availability, identifier matching and technical approval.

| Status | Meaning |
|---|---|
| Exact identifier | Manufacturer and part number match |
| Possible alternative | Different component identifier |
| Approved | Human technical review completed |
| Rejected | Component considered unsuitable |
| Expired | Offer validity ended |
| Withdrawn | Supplier reports unavailable |
| Reserved | Supplier accepted reservation |

All offers require explicit technical approval before reservation. Alternatives must never be automatically certified as compatible.

## 15. Downtime-aware comparison

**Estimated downtime exposure:**

\[
D = H \times \frac{T}{60}
\]

Where:

- \(H\) = requester-provided hourly downtime cost.
- \(T\) = estimated remaining arrival time in minutes.

**Combined estimated cost:**

\[
C = (P \times Q) + L + D
\]

Where \(P\) is unit price, \(Q\) is required quantity, and \(L\) is delivery cost.

### Fictional comparison

| Metric | Supplier A | Supplier B |
|---|---:|---:|
| Component price | ₹800 | ₹1,200 |
| Delivery charge | ₹0 | ₹0 |
| Remaining arrival time | 90 min | 25 min |
| Hourly downtime impact | ₹12,000 | ₹12,000 |
| Estimated downtime exposure | ₹18,000 | ₹5,000 |
| **Combined estimated cost** | **₹18,800** | **₹6,200** |

Estimated difference: **₹12,600**.

Only approved, unexpired and sufficiently stocked offers qualify for decision labels. All comparisons must use a common time reference.

These are projected sourcing-related costs, not verified financial savings.

## 16. Reservation and fulfilment

### Reservation lifecycle

```text
Reservation requested
        ↓
Pending supplier acceptance
        ↓
Accepted / Declined / Expired
        ↓
Collected
        ↓
Received
        ↓
Resolved
```

The system must support cancellation or release before collection and prevent conflicting active reservations against the same offer using atomic database operations.

The supplier must explicitly accept the requested hold and agree to a collection window.

Sparvia cannot guarantee physical stock availability outside its own system.

### Request resolution outcomes

| Outcome | Meaning |
|---|---|
| Resolved through network | Component received through Sparvia |
| Sourced externally | Component obtained elsewhere |
| Unresolved | No successful sourcing outcome |
| Cancelled | Component no longer required |

Component receipt does not automatically prove production has restarted.

## 17. Historical Evidence Memory

Historical responses are used to improve future enquiry prioritisation, not to calculate current inventory.

| Recorded information | Purpose |
|---|---|
| Business identifier | Supplier prioritisation |
| Manufacturer and part number | Future request matching |
| Response type | Historical evidence |
| Confirmation timestamp | Evidence recency |
| Response duration | Performance measurement |
| Fulfilment outcome | Sourcing history |

Positive confirmation evidence receives priority for 90 days. More recent negative responses supersede older positive evidence for routing.

Example:

```text
Previously confirmed this component
Last confirmation: 37 days ago

Current availability: UNKNOWN
Fresh confirmation required.
```

## 18. Five-business demonstration network

All businesses and operational data are fictional.

| Business | Type | Inventory method |
|---|---|---|
| Aster Engineering | Engineering manufacturer | Excel |
| Rivetline Packaging | Packaging factory | Paper records |
| Axiswell Manufacturing | Manufacturing unit | Basic digital inventory |
| TorqueBridge Controls | Component dealer | Local stock records |
| Mechora Works | Repair workshop | Manual stock checks |

### Primary scenario

| Property | Value |
|---|---|
| Requester | Aster Engineering |
| Machine | Production conveyor |
| Component | Variable Frequency Drive |
| Manufacturer | PB Industrial — fictional |
| Part number | PB-VFD-075 |
| Quantity | 1 |
| Urgency | Critical |
| Required arrival | Within 2 hours |
| Hourly downtime impact | ₹12,000 |

### Expected demonstration

| Stage | Outcome |
|---|---|
| Wave 1 | Rivetline and Axiswell selected |
| Rivetline response | No stock |
| Axiswell response | Delayed exact offer |
| Escalation | Wave 2 opens |
| TorqueBridge response | Faster exact offer |
| Mechora response | Possible alternative |
| Technical review | Exact offers approved |
| Comparison | TorqueBridge has lower estimated combined cost |
| Reservation | TorqueBridge accepts |
| Fulfilment | Component collected and received |
| Resolution | Request successfully closed |

Additional scenarios must demonstrate historical evidence influencing future routing and an unsuccessful search ending honestly.

## 19. Required application screens

| Screen | Priority |
|---|---|
| Authentication | P0 |
| Operations dashboard | P0 |
| Emergency request creation | P0 |
| Incident Workspace | P0 |
| Business network | P0 |
| Request history | P0 |
| Guest supplier response | P0 |
| Guest reservation response | P0 |
| Marketing landing page | P1 |

The **Incident Workspace** and its **Progressive Confirmation Cascade** are Sparvia's signature interfaces.

## 20. UI/UX requirements

| Property | Requirement |
|---|---|
| Design direction | Premium industrial enterprise software |
| Information density | Compact and readable |
| Visual hierarchy | Certainty, urgency and next action |
| Animation | Meaningful state transitions |
| Supplier interface | Mobile-first |
| Dashboard metrics | Actual database-derived values |
| Accessibility | Keyboard navigation, visible focus, sufficient contrast |
| Loading states | Clear operation feedback |
| Empty states | Meaningful explanations |
| Error states | Clear recovery actions |
| Responsive layout | Desktop and mobile support |

Avoid generic AI dashboards, excessive gradients, glassmorphism, unnecessary charts, decorative maps and oversized cards.

Final colours, typography, logo, favicon and component specifications belong to Phase 02.

## 21. Product acceptance criteria

| Test | Target |
|---|---|
| Complete end-to-end sourcing workflow | Pass |
| Fictional participating businesses | 5 |
| Initial wave recipients | Maximum 2 |
| Duplicate enquiries | 0 |
| Automatic escalation with active workspace | Pass |
| Manual escalation | Pass |
| Supplier account requirement | None |
| Guest response completion | Under 60 seconds |
| Request creation | Under 2 minutes |
| Expired offer reservations | 0 |
| Unapproved offer reservations | 0 |
| Conflicting active reservations | 0 |
| Unauthorised cross-business access | 0 in defined tests |
| Downtime calculations | Correct |
| Historical evidence shown as current stock | 0 |
| Unsuccessful sourcing workflow | Pass |
| Persistence after refresh | Pass |
| Production deployment | Working |
| Desktop and mobile testing | Pass |

These are acceptance targets, not achieved testing results.

## 22. Technical constraints

| Property | Decision |
|---|---|
| Database | Neon PostgreSQL |
| Supabase | Excluded |
| Authentication | Clerk preferred |
| Implementation | Google Antigravity |
| AI dependency | None required |
| Git operations | Manual only |
| GSD | Selective use |
| Ralph Loop | Bounded testing and debugging only |
| Infrastructure | Minimal dependencies and paid services |
| Architecture | To be finalised in Phase 03 |

## 23. Antigravity quota allocation

| Activity | Planned allocation |
|---|---:|
| Foundation, authentication and deployment setup | 10% |
| Emergency requests and business network | 12% |
| Dispatch and guest responses | 20% |
| Comparison, reservation and fulfilment | 15% |
| UI/UX implementation and refinement | 15% |
| Testing, documentation and deployment fixes | 13% |
| **Protected emergency reserve** | **15%** |
| **Total** | **100%** |

The project must not depend on another quota reset before submission. The reported five-hour usage limit must be monitored separately.

## 24. Development methodology

- Antigravity performs implementation using consolidated, phase-specific prompts.
- All Git operations are performed manually, with exact commands provided at checkpoints.
- Every implementation phase concludes with verification, testing, a completion report and a handover.
- No separate tasks are assigned to Gurusha while she is on vacation.
- Manual actions appear under a dedicated **Your Manual Tasks** section.
- Previously shared competition rules remain applicable.
- Trademark registration and domain acquisition are deferred.
- Confidential partner material must not be included in public repositories or external implementation prompts.

## 25. Current setup at Phase 01 closure

| Item | Status |
|---|---|
| Product name | ✅ Sparvia |
| Product direction | ✅ Approved |
| Phase 00 research | ✅ Complete |
| Phase 01 PRD | ✅ Complete |
| GitHub repository | ✅ Created |
| Antigravity project | ✅ Created |
| Neon account | ✅ Available |
| Neon database project | ⏳ Pending |
| Final design system | ⏳ Phase 02 |
| Final architecture | ⏳ Phase 03 |
| Application implementation | ⏳ Not started at Phase 01 closure |
| Primary field validation | ⚠️ Not conducted |

## 26. Known limitations

| Limitation | Position |
|---|---|
| Primary industrial research | No interviews conducted |
| Real business participation | None confirmed |
| Actual downtime reduction | Unvalidated |
| Historical routing effectiveness | Unvalidated |
| Physical stock verification | Supplier-reported |
| Engineering compatibility | Human responsibility |
| Global originality | Not claimed |
| Trademark clearance | Deferred |
| Antigravity quota sufficiency | Not guaranteed |
| Production-grade readiness | Outside hackathon scope |

The competition's build-during-the-round and confidentiality requirements must remain applicable when moving from planning to implementation.

---

## Final Phase 01 status

| Phase | Status |
|---|---|
| Research and innovation | ✅ Complete |
| Product identity | ✅ Frozen |
| Product requirements | ✅ Frozen |
| MVP scope | ✅ Frozen |
| Workflow and permissions | ✅ Defined |
| Demonstration requirements | ✅ Defined |
| Design and architecture | Transferred to Phases 02–03 |

**Document status:** Final Phase 01 baseline, v1.1.

**Change control:** Subsequent phases may refine technical implementation details. Any change to the mandatory product scope should be explicitly documented.
