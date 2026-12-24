# Kubernetes Deployment

Production-grade deployment on Kubernetes with auto-scaling and high availability.

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Kubernetes Cluster                           │
│                                                                     │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │                     Ingress Controller                        │  │
│  │                   (nginx-ingress / traefik)                   │  │
│  └─────────────────────────────┬─────────────────────────────────┘  │
│                                │                                    │
│         ┌──────────────────────┴─────────────────────────────┐      │
│         ▼                                                    ▼      │
│  ┌─────────────┐                                      ┌───────────┐ │
│  │  cascadia   │                                      │ cascadia  │ │
│  │    app      │                                      │   jobs    │ │
│  │ Deployment  │                                      │ Deployment│ │
│  │  (3 pods)   │                                      │  (N pods) │ │
│  └──────┬──────┘                                      └─────┬─────┘ │
│         │                                                   │       │
│  ┌──────┴──────┐                                            │       │
│  │   Service   │                                            │       │
│  │  ClusterIP  │                                            │       │
│  └─────────────┘                                            │       │
│                                                             │       │
│  ┌──────────────────────────────────────────────────────────┘       │
│  │                                                                  │
│  │  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐         │
│  │  │  PostgreSQL  │   │   RabbitMQ   │   │    Redis     │         │
│  │  │ StatefulSet  │   │ StatefulSet  │   │ StatefulSet  │         │
│  │  │   or Cloud   │   │  (optional)  │   │  (optional)  │         │
│  │  └──────────────┘   └──────────────┘   └──────────────┘         │
│  │                                                                  │
│  │  External: Cloud SQL / RDS / S3 / etc.                          │
│  └──────────────────────────────────────────────────────────────────┘
└─────────────────────────────────────────────────────────────────────┘
```

## When to Use

- Auto-scaling requirements
- High availability (99.9%+ uptime)
- Multi-region deployment
- DevOps-mature organization
- Cloud-native infrastructure
- Enterprise deployments

## Prerequisites

- Kubernetes cluster (1.25+)
- kubectl configured
- Helm 3 (optional, for chart installation)
- Ingress controller installed
- cert-manager (for TLS)

## Directory Structure

```
kubernetes/
├── README.md
├── namespace.yaml
├── secrets.yaml.example
├── configmap.yaml
├── migrate-job.yaml
├── app/
│   ├── deployment.yaml
│   ├── service.yaml
│   └── hpa.yaml
├── jobs/
│   ├── deployment.yaml
│   └── hpa.yaml
├── ingress.yaml
└── kustomization.yaml
```

## Quick Start

### 1. Create Namespace

```bash
kubectl apply -f namespace.yaml
```

### 2. Create Secrets

```bash
# Copy and edit secrets
cp secrets.yaml.example secrets.yaml
# Edit secrets.yaml with your values (base64 encoded)
kubectl apply -f secrets.yaml
```

### 3. Create ConfigMap

```bash
kubectl apply -f configmap.yaml
```

### 4. Run the Migration Job

Nothing on Kubernetes migrates the database for you — the Deployment overrides
no command, so its pods run the bare server. Run this before the app, and again
on every upgrade:

```bash
kubectl delete job cascadia-migrate -n cascadia --ignore-not-found
kubectl apply -f migrate-job.yaml
kubectl wait --for=condition=complete job/cascadia-migrate -n cascadia --timeout=300s
kubectl logs job/cascadia-migrate -n cascadia
```

The delete comes first because a Job's pod template is immutable. That
immutability is also why `migrate-job.yaml` is not a `kustomization.yaml`
resource, and why the `images:` tag override there does not reach it — pin the
Job and the Deployment to the same tag.

### 5. Deploy Services

```bash
kubectl apply -f app/
kubectl apply -f jobs/    # Optional: if using job workers
```

### 6. Configure Ingress

```bash
kubectl apply -f ingress.yaml
```

### Or use Kustomize

```bash
kubectl apply -k .
```

Kustomize covers steps 1, 3, 5 and 6 — secrets and the migration Job are both
outside `kustomization.yaml`. Step 4 still has to be run by hand: before this on
an install, and before the new image serves traffic on an upgrade.

## Configuration

### Using External Database

For production, use a managed database (RDS, Cloud SQL):

```yaml
# secrets.yaml
stringData:
  database-url: 'postgresql://cascadia:pass@mydb.rds.amazonaws.com:5432/cascadia?sslmode=require'
```

### Using In-Cluster PostgreSQL

For testing or air-gapped environments:

```bash
# Install PostgreSQL via Helm
helm install postgresql bitnami/postgresql \
  --namespace cascadia \
  --set auth.postgresPassword=secretpassword \
  --set auth.database=cascadia
```

### External S3 Storage

```yaml
# configmap.yaml
data:
  VAULT_TYPE: 's3'
  S3_BUCKET: 'cascadia-vault'
  S3_REGION: 'us-east-1'

# secrets.yaml
stringData:
  s3-access-key: 'AKIA...'
  s3-secret-key: '...'
```

Both deployments read these: the app stores uploads in the bucket, and the jobs
worker converts CAD files out of it and writes the models back.

### External Azure Blob Storage

```yaml
# configmap.yaml
data:
  VAULT_TYPE: 'azure'
  AZURE_STORAGE_CONTAINER: 'cascadia-vault'
  AZURE_STORAGE_ACCOUNT: 'mystorageaccount' # Workload identity; or instead:

# secrets.yaml
stringData:
  azure-storage-connection-string: 'DefaultEndpointsProtocol=https;AccountName=...'
```

With workload identity, both deployments also need a `serviceAccountName` and
the pod label `azure.workload.identity/use: "true"`. See
[Kubernetes](../../../deployment/kubernetes.md#azure-blob-storage).

### CAD Conversion

Uploaded STEP/IGES files are converted by the jobs worker
(`CAD_CONVERTER: 'node'` in `configmap.yaml`, the default), so `jobs/` is not
optional if you want 3D previews of uploads. Two things in `jobs/deployment.yaml`
exist for it:

- **The vault.** The worker is given the same vault settings as the app. With
  `VAULT_TYPE: 's3'` or `'azure'` nothing more is needed. With `VAULT_TYPE: 'local'` the app
  and the worker must mount one `ReadWriteMany` claim at `/app/vault`; the
  `emptyDir` in `app/deployment.yaml` is private to its pod.
- **Memory.** The limit is `5Gi`, because one conversion takes between one and
  three gigabytes. Conversions run one at a time across every replica, so more
  replicas do not convert more at once, and at most one pod is near its limit.

See [CAD Conversion](../../../deployment/cad-converter.md) for the limits and
the other converter modes.

## Scaling

### Horizontal Pod Autoscaler

```yaml
# app/hpa.yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: cascadia-app
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: cascadia-app
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
```

### Manual Scaling

```bash
kubectl scale deployment cascadia-app --replicas=5
kubectl scale deployment cascadia-jobs --replicas=10
```

## Monitoring

### Health Checks

All deployments include liveness and readiness probes:

- Liveness: Restart unhealthy pods
- Readiness: Remove from service during startup/issues

Both probe `/api/v1/health`, which reports process liveness and the app version
without opening a database connection. It cannot tell you the database is
reachable or migrated — a pod pointed at an unmigrated database reads as Ready
and serves 500s. Sequence the migration Job yourself (step 4); readiness will
not do it for you.

### Prometheus Metrics (Future)

```yaml
annotations:
  prometheus.io/scrape: 'true'
  prometheus.io/port: '3000'
  prometheus.io/path: '/metrics'
```

### Logging

Pods log to stdout (JSON format recommended):

```bash
kubectl logs -f deployment/cascadia-app
```

For centralized logging, use:

- ELK Stack (Elasticsearch, Logstash, Kibana)
- Loki + Grafana
- Cloud provider logging (CloudWatch, Stackdriver)

## Security

### Network Policies

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: cascadia-app
spec:
  podSelector:
    matchLabels:
      app: cascadia-app
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              name: ingress-nginx
  egress:
    - to:
        - podSelector:
            matchLabels:
              app: postgresql
```

### Pod Security

```yaml
securityContext:
  runAsNonRoot: true
  runAsUser: 1001
  fsGroup: 1001
  readOnlyRootFilesystem: true
```

## Troubleshooting

### Check Pod Status

```bash
kubectl get pods -n cascadia
kubectl describe pod <pod-name> -n cascadia
```

### Check Logs

```bash
kubectl logs -f deployment/cascadia-app -n cascadia
```

### Check Events

```bash
kubectl get events -n cascadia --sort-by='.lastTimestamp'
```

### Access Pod Shell

```bash
kubectl exec -it deployment/cascadia-app -n cascadia -- sh
```

### Port Forward for Testing

```bash
kubectl port-forward service/cascadia-app 3000:3000 -n cascadia
```
