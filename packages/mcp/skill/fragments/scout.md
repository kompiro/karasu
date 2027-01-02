Read in this order, and stop when you can answer the questions below:

1. the README and the top-level directory listing
2. manifests: `package.json`, `pyproject.toml`, `go.mod`, workspace files
3. deploy files: `docker-compose.yml`, k8s manifests, `wrangler.toml`, `Procfile`
4. entry points and route tables of each deployable unit

Answer:

- Who uses it? People are `user … [human]`, AI agents `user … [ai]`.
- Which units are deployed or run separately? Each is a `service`.
- Which outside systems does it call? Each is a `service … [external]`.
- Which stores does it own? `database`, `queue`, `storage`.
- What are the bounded contexts inside each service? Each is a `domain`.
