# Architecture Overview

Cascadia PLM uses a modular architecture where components can run together or separately depending on deployment requirements.

## Design Goals

1. **Single Codebase** - All services built from one repository
2. **Independent Deployment** - Each service has its own container image
3. **Flexible Topology** - Run everything on one server or distribute across many
4. **Cloud Agnostic** - Works with any PostgreSQL provider and any object storage
5. **Stateless Services** - All state lives in the database or object storage

### One exception, and its window

Every process caches the item-type configuration it reads at startup: which
lifecycle governs each item type, and the definitions themselves. That cache
is per process, and a write invalidates only the process that served it — so
when an administrator reassigns a lifecycle, or edits a lifecycle definition,
the replica that handled the request is correct immediately and the others
are not.

They catch up on their own within **30 seconds**
(`ItemTypeRegistry.REFRESH_INTERVAL_MS`), which bounds the window; the same
applies to the jobs worker. `POST /api/v1/admin/reload-config` forces a
reload, but only on whichever instance the load balancer routes it to, so it
is a way to make one process current, not the fleet.

There is no Redis and no cache-invalidation bus. The registry caches exist
because a change-order release asks the same lifecycle question a few hundred
times inside one transaction; a 30-second window is the price of not asking
the database each time.

## Service Boundaries

### Core App (`cascadia-app`)

The main application providing:

- Web UI (React/Vite SPA with TanStack Router)
- REST API endpoints
- Authentication and session management
- Item management (Parts, Documents, Change Orders, etc.)
- Workflow engine
- Reporting engine

**Can run standalone** with direct database connection and local file storage.

### File Vault (embedded in Core App)

File storage and management runs inside the Core App process:

- File upload/download
- Check-in/check-out workflow
- Version management
- Storage abstraction (local filesystem, S3-compatible or Azure Blob)

**Scaling**: file I/O scales with the Core App — point every instance at shared
object storage (S3-compatible or Azure Blob) for multi-server deployments. A
standalone vault service is not currently shipped.

### Jobs Server (`cascadia-jobs`)

Background task processing:

- File format conversions (CAD, Office documents)
- Long-running operations (BOM rollups, impact analysis)
- Scheduled tasks (cleanup, archival)
- Integration sync (ERP, external systems)

**Separation benefit**: Scale workers independently, run on dedicated hardware for conversions, isolate resource-intensive operations.

## Deployment Patterns

### Pattern 1: Monolithic (Development/Small Teams)

```
┌─────────────────────────────────────┐
│           Single Server             │
│  ┌───────────────────────────────┐  │
│  │      Cascadia App             │  │
│  │  (Core + Vault + Jobs)        │  │
│  └───────────────┬───────────────┘  │
│                  │                  │
│  ┌───────────────▼───────────────┐  │
│  │        PostgreSQL             │  │
│  └───────────────────────────────┘  │
└─────────────────────────────────────┘
```

Best for:

- Development environments
- Small teams (< 20 users)
- Proof of concept deployments

### Pattern 2: Separated Database (Small/Medium)

```
┌─────────────────────────────────────┐
│          Application Server         │
│  ┌───────────────────────────────┐  │
│  │      Cascadia App             │  │
│  │  (Core + Vault + Jobs)        │  │
│  └───────────────┬───────────────┘  │
└──────────────────┼──────────────────┘
                   │ Network
┌──────────────────▼──────────────────┐
│          Database Server            │
│  ┌───────────────────────────────┐  │
│  │        PostgreSQL             │  │
│  │   (or AWS RDS, Cloud SQL)     │  │
│  └───────────────────────────────┘  │
└─────────────────────────────────────┘
```

Best for:

- Production environments needing database HA
- Teams wanting managed database services
- Compliance requirements for data isolation

### Pattern 3: Distributed Services (Medium/Large)

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│  App Server A   │    │  App Server B   │    │  Jobs Server    │
│  ┌───────────┐  │    │  ┌───────────┐  │    │  ┌───────────┐  │
│  │ Core App  │  │    │  │ Core App  │  │    │  │   Jobs    │  │
│  └─────┬─────┘  │    │  └─────┬─────┘  │    │  │  Workers  │  │
└────────┼────────┘    └────────┼────────┘    │  └─────┬─────┘  │
         │                      │             └────────┼────────┘
         └──────────┬───────────┘                      │
                    │                                  │
┌───────────────────▼──────────────────────────────────▼───────┐
│                        Shared Services                        │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐           │
│  │ PostgreSQL  │  │  RabbitMQ   │  │ S3/MinIO    │           │
│  │  (Primary)  │  │  (Message   │  │ (File       │           │
│  │             │  │   Broker)   │  │  Storage)   │           │
│  └─────────────┘  └─────────────┘  └─────────────┘           │
└──────────────────────────────────────────────────────────────┘
```

Best for:

- High availability requirements
- Large user base (100+ concurrent)
- Heavy file processing workloads
- Enterprise deployments

### Pattern 4: Kubernetes (Enterprise)

```
┌─────────────────────────────────────────────────────────────────┐
│                      Kubernetes Cluster                         │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │                      Ingress Controller                   │  │
│  └─────────────────────────────┬─────────────────────────────┘  │
│                                │                                │
│       ┌────────────────────────┴────────────────────────┐       │
│       ▼                                                 ▼       │
│  ┌─────────┐                                       ┌─────────┐  │
│  │ Core    │                                       │ Jobs    │  │
│  │ Deploy  │                                       │ Deploy  │  │
│  │ (3 pods)│                                       │ (N pods)│  │
│  └────┬────┘                                       └────┬────┘  │
│       │                                                 │       │
│       └────────────────────────┬────────────────────────┘       │
│                                │                                │
│  ┌─────────────────────────────▼─────────────────────────────┐  │
│  │                    Internal Services                       │  │
│  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐        │  │
│  │  │ PostgreSQL  │  │  RabbitMQ   │  │   Redis     │        │  │
│  │  │ StatefulSet │  │ StatefulSet │  │  (Cache)    │        │  │
│  │  └─────────────┘  └─────────────┘  └─────────────┘        │  │
│  └───────────────────────────────────────────────────────────┘  │
│                                                                 │
│  External:  Cloud SQL / RDS / S3 / etc.                         │
└─────────────────────────────────────────────────────────────────┘
```

Best for:

- Auto-scaling requirements
- Multi-region deployments
- DevOps-mature organizations
- Cloud-native infrastructure

## Shared vs Isolated Components

### Always Shared

- **Database** - Single source of truth for all services
- **Message Broker** - Coordinates async work between services

### Optionally Separated

- **File Storage** - Can be local per-service or shared S3/NFS
- **Cache (Redis)** - Can be per-service or shared cluster

## Network Requirements

### Minimum Ports

| Service    | Port  | Protocol | Purpose              |
| ---------- | ----- | -------- | -------------------- |
| Core App   | 3000  | HTTP     | Web UI and API       |
| PostgreSQL | 5432  | TCP      | Database connections |
| RabbitMQ   | 5672  | AMQP     | Message broker       |
| RabbitMQ   | 15672 | HTTP     | Management UI        |

### Security Recommendations

1. **Public**: Only expose Core App through reverse proxy with TLS
2. **Private**: Keep database and message broker on internal network
3. **Encrypted**: Use TLS for all inter-service communication in production

## Scaling Considerations

### Horizontal Scaling

| Component    | Scale Strategy                                      |
| ------------ | --------------------------------------------------- |
| Core App     | Stateless - add more instances behind load balancer |
| File vault   | Embedded in Core App - use S3 for shared storage    |
| Jobs Workers | Scale based on queue depth                          |
| PostgreSQL   | Vertical first, then read replicas                  |
| RabbitMQ     | Cluster mode for HA                                 |

### Bottleneck Mitigation

1. **Database** - Connection pooling (PgBouncer), read replicas
2. **File I/O** - Object storage (S3), CDN for downloads
3. **CPU** - Dedicated job workers, queue priority
4. **Memory** - Caching layer (Redis) — planned, not shipped; nothing in the
   application reads `REDIS_URL` today
