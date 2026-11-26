# ColorFix — System Manifest

UPDATED: 2026-11-26 10:51:18 PST  
STATUS: Foundational Architecture Contract — Revised for Owner Approval  
AUTHORITY: Owner-approved architectural decisions, with this revision pending owner acceptance  
SCOPE: Entire ColorFix application

## 1. Purpose and governing principle

This manifest is the architectural contract for ColorFix. It defines how the system is intended to work, not merely where files happen to live. Every coding agent must read this file before inspecting, creating, changing, or retiring application code.

**One responsibility. One owning department. One authoritative implementation.**

**Closed door, service window, door sign:** Each department is a closed room. Its `DeptManifest.md` is the sign on its door, stating what the department owns and what other departments may request. Its documented public interfaces are the service window. Callers do not reach behind the counter into another department's internals or implement competing versions of its rules.

Existing code that conflicts with this contract is transitional, not permission to introduce further violations. Preserve active behavior while correcting approved violations through incremental, verified changes.

## 2. Departmental organization

Backend departmental umbrellas live directly under `app/` and use UPPERCASE directory names. A department owns its domain rules, state transitions, authoritative data writes, and relevant lifecycle decisions. It may internally use `Endpoints/`, `Managers/`, `Services/`, `Repos/`, or other suitable structures. Use only the layers needed; do not generate empty or redundant wrappers.

Departments known from the existing architecture include ANA, ARTICLES, ARTWORK, COLORS, DOCUMENTS, ERR, GALLERY, PALETTES, PHOTOS, PLAYLISTS, POD, PROJECTS, PUB, REX, SAS, and SYSTEM. This is a guide, not proof of current deployment: verify a department and its interfaces in the repository before using them.

Every departmental umbrella must have `app/DEPARTMENT/DeptManifest.md`. Do not infer responsibility solely from directory names. Lowercase or mixed-case directories under `app/` may contain shared infrastructure or transitional code; do not add new departmental business logic there.

`app/SYSTEM/` is a department, distinct from this repository-wide `SystemManifest.md`.

## 3. Department ownership and boundaries

Every capability has one authoritative departmental owner. The owner defines domain rules, validations, writes, side effects, and lifecycle policies. Other departments consume the owner's published capabilities instead of duplicating the implementation.

Established ownership examples:

- **ARTICLES:** Article records, sections, tags, draft creation and editing, retrieval, deletion, and editorial state. Article creation happens in the Article Editor, optionally from a playlist. ARTICLES owns working-draft assembly; MARK handles subsequent marketing work; PUB handles final publication/distribution.
- **PHOTOS:** Photo Library records, image identity and lifecycle, metadata, crops, replacement, merging, dependency checks, and safe disposal.
- **PALETTES:** Saved palettes, members, and palette-domain rules.
- **ARTWORK:** Artwork-specific metadata and art studies; image storage and cropping remain PHOTOS-owned.
- **PROJECTS:** Projects and project-specific image relationships.
- **GALLERY:** Gallery eligibility, result composition, filtering, and selection of presentation item types.
- **PUB:** Final publishing/distribution, including established Pinterest/YouTube media production and render recipes; not article drafting. “CHEF” is a nickname for part of PUB, not a department.

These are ownership boundaries, not fabricated method contracts. Consult each current `DeptManifest.md` and verify actual implementations for callable interfaces. Do not create parallel stores or services merely because a feature needs the same information.

A new department or a change in domain ownership requires an explicit owner-approved architectural decision. An agent may identify or propose a better owner, but must not reorganize ownership unilaterally.

## 4. API architecture: dumb doorbells

Public files under `api/` are thin doorbells. They perform minimal bootstrap, SYSTEM authentication/authorization integration, request routing, and delegation to the owning department's Endpoint or public entry point. They do not contain domain SQL, business rules, domain validation, file lifecycle decisions, or multi-step workflows.

A department's Endpoint handles HTTP-specific request/response work and delegates domain operations to department-owned services, managers, and repositories. Public URLs and request/response contracts remain stable unless an explicit migration is authorized.

**An API is a doorbell, not a department.**

## 5. Interdepartmental communication: the service window

Departments cooperate through documented, supported interfaces. For ordinary domain operations, prefer direct internal PHP calls to a published method over HTTP requests to sibling APIs in the same application.

- **Writes and decisions:** A department must never write another department's records directly, bypass its validation, trigger its lifecycle operations independently, or duplicate its authoritative rules. Request the operation at the owning department's service window.
- **Reads:** Use the owning department's published interface when domain-specific interpretation, validation, enrichment, permissions, lifecycle semantics, or a reusable capability is involved.
- **Read-only joins are allowed:** When a SQL join across departmental tables is the logical, efficient solution for reporting, searching, listing, or composing a read result, it may be used. A join does not transfer ownership. It must remain read-only, respect access controls and data semantics, and must not reproduce another department's business rules or side effects. Do not add redundant service hops purely to avoid a sensible join.
- **Missing capability:** If another department must perform an operation or supply a reusable domain capability it does not yet expose, request an addition from the owner, implement it there with approval, and document the resulting public contract. Do not quietly build an unauthorized substitute.
- **Dependencies:** Avoid circular dependencies and speculative generic abstractions.

For cross-department transactions, the coordinator owns the transaction. Participating operations share the supplied database/transaction context and must not commit or roll back a transaction they do not own. Preserve atomicity and failure consistency.

## 6. Frontend architecture

React code may live in the established frontend structure rather than under backend umbrellas. Reuse shared components, existing request contracts, and established composition patterns, including AdminLayout controls. UI presentation belongs to the appropriate frontend feature; backend domain rules must not be separately reimplemented in React.

Example: GALLERY selects a presentation item type; PHOTOS owns image metadata and crops; ARTWORK supplies artwork metadata when required. Avoid parallel pipelines when an authoritative one already exists.

## 7. Data ownership and safe operations

Every persistent data model and authoritative write has an identified owner.

- **Read-only cross-domain SQL:** Permitted when logical and efficient, subject to Section 5.
- **Writes:** Use the owning department's supported operation; never make ad hoc cross-department application writes.
- **Schema:** New tables or columns require a justified purpose, a defined owner, and review of effects on consumers and constraints.
- **Deletion:** Check references before changing or deleting shared records/assets. Never assume an item has no other consumers.

For example, PHOTOS owns `photo_library.crop_x`, `crop_y`, and `crop_size`; `photos_artwork` stores artwork-specific metadata, not gallery cropping. Verify deployed schema, migrations, and code rather than assuming fields exist.

### One-time database maintenance

Distinguish running application SQL from a one-time administrative correction. If a requested correction only requires a one-time SQL statement, do not build a permanent repository method, endpoint, migration wrapper, or maintenance feature merely to execute it.

Instead, provide SQL for owner review and manual execution in Bluehost phpMyAdmin, identify the database, include read-only before/after verification queries and safeguards, and state that the operation is one-time. Never run production SQL or change production data without explicit authorization. Genuine schema changes or repeatable migrations may warrant a versioned migration after review and approval.

## 8. Department manifests: signs on the doors

A `DeptManifest.md` exists **for callers outside the department**. It is a concise, accurate public-facing contract, not a changelog, internal class inventory, implementation diary, audit report, or project backlog.

Each department's sign must tell another coding agent:

1. **What we own:** Purpose, scope, owned data, key invariants, and responsibilities.
2. **What we do not own:** Important exclusions and which department to ask instead.
3. **What you can request:** Implemented, supported public services and operations, with class/method or other entry-point names as applicable.
4. **How to request it:** Required inputs, response shape, meaningful errors, relevant side effects, and any caller constraints sufficient for safe use.
5. **What we rely on:** Material cross-department dependencies or shared infrastructure relevant to callers.
6. **What is not yet available:** Only when necessary to prevent confusion; clearly label unavailable or transitional capabilities as such, never as callable.

Keep the sign short and useful. Link to separate detailed API documentation where appropriate. Do not list private methods or repository internals solely because they exist. Never invent a public interface from a desired design; verify that the advertised contract is implemented.

**When to update the sign:** Update affected `DeptManifest.md` files in the same change whenever a department's ownership, boundary, public capability, signature, input/output contract, significant side effect, or caller obligation changes. Internal refactoring, bug fixes, tests, and other changes that leave the public contract intact do **not** require manifest edits.

Audits, architectural findings, cleanup proposals, implementation plans, and completed-work histories belong in separate issue, planning, or review documents—not in the door sign. Do not keep adding dated narrative sections to departmental manifests.

## 9. Avoid duplication and manage cleanup safely

Before adding a feature, identify the authoritative owner, inspect the existing capability and callers, and choose the smallest coherent extension. Do not introduce competing repositories, duplicate persistence logic, parallel search engines, unnecessary APIs, speculative frameworks, or permanent compatibility wrappers without demonstrated need and approval.

During an audit, investigate stray domain logic, oversized doorbells, duplicate capabilities, misplaced responsibilities, and obsolete compatibility paths. **Report findings separately from DeptManifest files.** Findings are proposals, not permission to refactor.

An approved cleanup proceeds in this order: inventory callers/contracts → confirm owner → establish or extend the authoritative capability → migrate consumers incrementally → verify behavior and compatibility → retire proven-obsolete paths → update affected public contracts if they changed.

Check routes, scripts, scheduled jobs, maintenance users, and external clients before retirement. Destructive data or file actions require separate explicit approval. Moving a file without resolving competing logic is not sufficient consolidation.

## 10. Legacy systems and retirement

Distinguish active, transitional, and retired capabilities. Noncompliant legacy code is not a model for new work.

Retired or retiring systems include legacy masks, Applied Palettes, legacy base-photo/photo-variant rendering, and Palette Sets; do not recreate them. Retirement requires dependency inventory, focused code removal, regression verification, and separate approval for destructive database or physical-file deletion.

Preserve PUB's active Pinterest/YouTube render recipes and media-production workflow. Do not classify code as unused solely because no frontend import appears; verify CLI jobs, external clients, maintenance operations, and schedules where relevant.

## 11. Mandatory coding-agent workflow

### Before implementation

1. Read this root `SystemManifest.md` first.
2. Identify the owning department and affected collaborators.
3. Read the relevant `DeptManifest.md` door signs. If a sign is absent or appears stale, inspect code and report the discrepancy; do not invent a replacement contract.
4. Inspect actual code, callers, data dependencies, and relevant tests before relying on a claimed method or removing an old path.
5. Reuse existing capabilities; identify conflicts with this contract before changing architecture.

### During implementation

1. Keep changes scoped to the authorized task.
2. Honor department ownership and service-window contracts; use allowed read-only joins pragmatically.
3. Keep public API doorbells thin; reuse shared frontend components.
4. Preserve active routes, behavior, user data, and dependent consumers.
5. Add or update focused regression tests where applicable.
6. Escalate proposed ownership changes or foundational exceptions; never silently relax rules for convenience.

### After implementation

1. Run relevant checks; distinguish syntax checks, isolated tests, application integration tests, and production verification.
2. **Update only the DeptManifests whose public signs changed**, and ensure the published contract matches verified code. Do not append a development history.
3. Propose any needed root `SystemManifest.md` changes for owner approval; do not amend it independently.
4. Report changed files, public contract changes, verification, remaining exceptions, and deployment implications in the work report—not in a departmental door sign.

## 12. Manifest timestamps and change control

Every manifest begins with an `UPDATED` timestamp showing its actual modification time in `America/Los_Angeles`, labeled PST or PDT as appropriate. Change the timestamp when the document itself changes; do not fabricate times or update timestamps for unrelated code changes.

The owner approves system-level architectural changes and departmental ownership decisions. Coding agents may recommend amendments but may not independently redefine boundaries, waive rules, or rewrite this contract to suit implementation. Document approved exceptions separately with their scope, reason, migration/dependency plan, and status; an exception never becomes precedent.

## 13. Safe change policy and authority

Maintain working behavior while improving architecture. Prefer incremental, testable changes. Review consumers before altering published contracts. Do not perform destructive production SQL, asset deletion, or filesystem cleanup without explicit approval. Preserve publicly used URLs wherever possible. Distinguish local code changes, deployment, and production verification.

**Authority hierarchy:** `SystemManifest.md` governs system rules; `DeptManifest.md` advertises each department's ownership and public service window; verified implementation establishes what actually exists and is callable. If a sign and code disagree, investigate and reconcile them rather than guessing.
