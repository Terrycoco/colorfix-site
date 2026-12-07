# SOC — Department Manifest

**Department:** `SOC`

**Location:** `app/SOC/`

**Namespace:** `App\SOC`

**Status:** Repository layer implemented against the owner-confirmed table definitions. Live database integration not verified. Notebook service and API endpoints implemented; shared bootstrap and live integration unverified.

## 1. Mission and ownership

SOC owns the Symphony of Color working notebook and its topic and content management.

Owned tables:
- `soc_topics`: flexible list of named topics.
- `soc_content`: individual writings associated with topics through `topic_id`.

Topics are not chapters. Content is not committed to a manuscript position. Book assembly and presentation are future work, not implemented capabilities.

## 2. Core invariants

- Topic identity remains stable when renamed.
- Multiple content entries may belong to one topic and have a flexible order.
- No automatic cascade deletion of writings when deleting a topic.
- SOC owns its database access; consumers use departmental interfaces.
- The author controls all written content. No automatic rewriting.
- Administrative operations must use existing administrator authentication and error-handling conventions.
- API doorbells bootstrap, authenticate and delegate; no SQL or business logic in doorbells.

## 3. Directory inventory

| Directory | Responsibility |
| --- | --- |
| `Contracts/` | Departmental contracts |
| `DTO/` | Data transfer objects as needed |
| `Endpoints/` | HTTP request handling and responses |
| `Repos/` | Database access |
| `Services/` | Business logic and orchestration |

Repository contracts and implementations (internal to SOC):

- `SOCTopicRepositoryInterface` / `PdoSOCTopicRepository`: `listAll`, `find`, `create`, `rename`, `delete`.
- `SOCContentRepositoryInterface` / `PdoSOCContentRepository`: `listByTopic`, `find`, `create`, `update`, `setSortOrder`, `delete`.

Repositories accept an injected PDO connection and use prepared statements for parameterized SQL. Topics sort by title and ID; content sorts by sort_order and ID. Topic deletion is restricted by the existing foreign key when writings remain. No automatic deletion or reassignment occurs. Write methods return void except create, which returns the new ID. The service validates IDs and titles, checks ownership of writings, and blocks deletion of nonempty topics. The endpoint uses SYSTEM AdminHttp. ERR integration remains unverified.

## 4. External adapters

`api/v2/admin/soc/topics.php`: GET list; POST create/rename/delete.

`api/v2/admin/soc/content.php`: GET by topic_id; POST create/update/delete.

Both delegate to NotebookEndpoint and use existing admin auth. Bootstrap include paths require verification against the actual doorbells. UI target: `src/pages/AdminSOCPage/index.jsx`, using existing adminLayout components only. UI and route registration pending inspection of existing admin components.

## 5. Future improvements

- Topic selection, creation, renaming and deletion.
- Content reading and editing by topic.
- Draft viewing and flexible manuscript assembly, subject to owner direction.
