# Hot Partition Lab

The cluster can have spare aggregate capacity while one skewed routing key
overloads a single partition and builds an unbounded queue.

Hot Partition Lab is a deterministic interactive simulator that applies one
seeded event stream to four routing contracts:

- **Tenant key** preserves global per-key order but sends the hot tenant to one
  partition.
- **Fixed salt** splits the tenant across a configured number of virtual keys.
- **Adaptive shards** expands virtual shards until the tenant fits available
  per-partition headroom.
- **Random routing** balances load by discarding coherent per-key ordering.

## Run and verify

Requires Node.js 22.13 or newer.

```bash
npm install
npm run dev
npm run check
```

## Telemetry model

The useful evidence is per-partition and keeps the routing decision:

| Field | Why it matters |
| --- | --- |
| `messaging.destination.partition.id` | Locates the overloaded queue |
| `routing.key_hash` | Groups traffic that shared a routing decision |
| `messaging.partition.lag` | Shows work waiting behind the consumer |
| `partition.arrival_rate` | Compares offered work with local capacity |
| `consumer.capacity` | Establishes the partition’s processing ceiling |
| `consumer.utilization` | Exposes idle capacity elsewhere |
| `routing.virtual_shard` | Preserves the explicit salting contract |
| `routing.rebalance_id` | Connects topology changes to lag recovery |

## Model boundaries

This is an explanatory workload model, not a broker benchmark. It uses
one-second discrete arrivals and identical partition capacities. Real systems
may batch, compress, replicate, rebalance, throttle producers, or maintain
different ordering contracts.

Built with TypeScript, React, and the Next.js-compatible App Router from
[vinext](https://github.com/cloudflare/vinext).

## License

MIT
