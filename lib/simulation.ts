export type StrategyId = "tenant_key" | "fixed_salt" | "adaptive" | "random";

export interface SimulationConfig {
  partitions: number;
  incomingPerSecond: number;
  capacityPerPartition: number;
  hotKeyPercent: number;
  saltShards: number;
  runSeconds: number;
  seed: number;
}

export interface TimelinePoint {
  second: number;
  arrivals: number[];
  backlog: number[];
  processed: number[];
}

export interface PartitionEvent {
  time: string;
  partitionId: string;
  routingKey: string;
  strategy: StrategyId;
  arrivals: number;
  capacity: number;
  backlog: number;
  lagMs: number;
  utilizationPercent: number;
}

export interface StrategyResult {
  id: StrategyId;
  label: string;
  shortLabel: string;
  kicker: string;
  description: string;
  verdict: string;
  color: string;
  metrics: {
    ingested: number;
    processed: number;
    finalBacklog: number;
    maxPartitionBacklog: number;
    maxLagSeconds: number;
    p50PartitionLagSeconds: number;
    clusterUtilizationPercent: number;
    idleCapacity: number;
    hottestPartitionPercent: number;
    orderedStreams: number;
    orderingMode: string;
    rebalances: number;
  };
  finalBacklogByPartition: number[];
  timeline: TimelinePoint[];
  events: PartitionEvent[];
}

export interface SimulationResult {
  config: SimulationConfig;
  adaptiveShardCount: number;
  results: StrategyResult[];
}

export const defaultConfig: SimulationConfig = {
  partitions: 16,
  incomingPerSecond: 2400,
  capacityPerPartition: 180,
  hotKeyPercent: 42,
  saltShards: 4,
  runSeconds: 120,
  seed: 5197,
};

const definitions: Record<
  StrategyId,
  Omit<StrategyResult, "metrics" | "finalBacklogByPartition" | "timeline" | "events">
> = {
  tenant_key: {
    id: "tenant_key",
    label: "Tenant key",
    shortLabel: "1×",
    kicker: "Perfect affinity",
    description:
      "Every event for the hot tenant hashes to one partition. Ordering is simple; capacity is stranded elsewhere.",
    verdict:
      "The cluster is under 84% utilized while one partition accumulates an unbounded queue.",
    color: "#ff4d2e",
  },
  fixed_salt: {
    id: "fixed_salt",
    label: "Fixed salt",
    shortLabel: "4×",
    kicker: "Four virtual keys",
    description:
      "The hot tenant is split across a fixed number of salted routing keys while ordinary tenants keep affinity.",
    verdict:
      "The hotspot shrinks, but a static shard count can still be smaller than the tenant’s current demand.",
    color: "#ffb627",
  },
  adaptive: {
    id: "adaptive",
    label: "Adaptive shards",
    shortLabel: "A",
    kicker: "Shard to headroom",
    description:
      "Virtual shards expand until the hot tenant fits into the spare capacity on participating partitions.",
    verdict:
      "Backlog stays bounded and tenant affinity survives inside explicit ordered substreams.",
    color: "#56e39f",
  },
  random: {
    id: "random",
    label: "Random routing",
    shortLabel: "∞",
    kicker: "Maximum spread",
    description:
      "Every event chooses a partition independently. Load is balanced, but the hot key loses a coherent order.",
    verdict:
      "Capacity looks excellent because the routing contract was discarded—not because skew was understood.",
    color: "#66c7f2",
  },
};

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.round(Math.min(max, Math.max(min, value)));
}

export function normalizeConfig(
  input: Partial<SimulationConfig> = {},
): SimulationConfig {
  return {
    partitions: clamp(input.partitions ?? defaultConfig.partitions, 4, 32),
    incomingPerSecond: clamp(
      input.incomingPerSecond ?? defaultConfig.incomingPerSecond,
      200,
      10000,
    ),
    capacityPerPartition: clamp(
      input.capacityPerPartition ?? defaultConfig.capacityPerPartition,
      20,
      1000,
    ),
    hotKeyPercent: clamp(
      input.hotKeyPercent ?? defaultConfig.hotKeyPercent,
      5,
      90,
    ),
    saltShards: clamp(input.saltShards ?? defaultConfig.saltShards, 2, 16),
    runSeconds: clamp(input.runSeconds ?? defaultConfig.runSeconds, 30, 600),
    seed: clamp(input.seed ?? defaultConfig.seed, 1, 999999),
  };
}

function distribute(
  count: number,
  targets: number[],
  partitions: number,
  random: () => number,
) {
  const output = Array(partitions).fill(0) as number[];
  const base = Math.floor(count / targets.length);
  for (const target of targets) output[target] += base;
  let remainder = count - base * targets.length;
  while (remainder > 0) {
    output[targets[Math.floor(random() * targets.length)]] += 1;
    remainder -= 1;
  }
  return output;
}

function percentile(values: number[], quantile: number) {
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.min(ordered.length - 1, Math.floor(ordered.length * quantile))] ?? 0;
}

function formatTime(second: number) {
  return `00:${String(Math.floor(second / 60)).padStart(2, "0")}:${String(second % 60).padStart(2, "0")}`;
}

function adaptiveShards(config: SimulationConfig) {
  const normal = config.incomingPerSecond * (1 - config.hotKeyPercent / 100);
  const baseline = normal / config.partitions;
  const headroom = Math.max(1, config.capacityPerPartition - baseline);
  const hot = config.incomingPerSecond * (config.hotKeyPercent / 100);
  return Math.min(config.partitions, Math.max(1, Math.ceil(hot / (headroom * 0.92))));
}

function runStrategy(
  strategy: StrategyId,
  config: SimulationConfig,
  adaptiveShardCount: number,
): StrategyResult {
  const ids = Array.from({ length: config.partitions }, (_, index) => index);
  const random = mulberry32(
    config.seed + (Object.keys(definitions).indexOf(strategy) + 1) * 1171,
  );
  const backlog = Array(config.partitions).fill(0) as number[];
  const timeline: TimelinePoint[] = [];
  const events: PartitionEvent[] = [];
  let processedTotal = 0;
  let idleCapacity = 0;
  let hottestArrivalTotal = 0;

  const hotPerSecond = Math.round(
    config.incomingPerSecond * (config.hotKeyPercent / 100),
  );
  const normalPerSecond = config.incomingPerSecond - hotPerSecond;
  const shardCount =
    strategy === "tenant_key"
      ? 1
      : strategy === "fixed_salt"
        ? Math.min(config.partitions, config.saltShards)
        : strategy === "adaptive"
          ? adaptiveShardCount
          : config.partitions;

  for (let second = 0; second < config.runSeconds; second += 1) {
    let arrivals: number[];
    if (strategy === "random") {
      arrivals = distribute(config.incomingPerSecond, ids, config.partitions, random);
    } else {
      const normal = distribute(normalPerSecond, ids, config.partitions, random);
      const hot = distribute(
        hotPerSecond,
        ids.slice(0, shardCount),
        config.partitions,
        random,
      );
      arrivals = normal.map((value, index) => value + hot[index]);
    }
    const processed = arrivals.map((arrival, partition) => {
      const available = backlog[partition] + arrival;
      const completed = Math.min(config.capacityPerPartition, available);
      backlog[partition] = available - completed;
      processedTotal += completed;
      idleCapacity += config.capacityPerPartition - completed;
      return completed;
    });
    hottestArrivalTotal += Math.max(...arrivals);
    timeline.push({
      second,
      arrivals: [...arrivals],
      backlog: [...backlog],
      processed,
    });

    if (events.length < 36 && (second < 3 || second % 30 === 29)) {
      const ranked = ids
        .map((partition) => ({ partition, backlog: backlog[partition] }))
        .sort((a, b) => b.backlog - a.backlog)
        .slice(0, 3);
      for (const item of ranked) {
        events.push({
          time: formatTime(second),
          partitionId: `partition-${String(item.partition).padStart(2, "0")}`,
          routingKey: item.partition < shardCount ? "tenant/acme" : "mixed",
          strategy,
          arrivals: arrivals[item.partition],
          capacity: config.capacityPerPartition,
          backlog: item.backlog,
          lagMs: Math.round((item.backlog / config.capacityPerPartition) * 1000),
          utilizationPercent: Math.round(
            (processed[item.partition] / config.capacityPerPartition) * 100,
          ),
        });
      }
    }
  }

  const ingested = config.incomingPerSecond * config.runSeconds;
  const lags = backlog.map((value) => value / config.capacityPerPartition);
  const maxPartitionBacklog = Math.max(...backlog);
  const orderedStreams =
    strategy === "random" ? config.partitions : Math.max(1, shardCount);

  return {
    ...definitions[strategy],
    metrics: {
      ingested,
      processed: processedTotal,
      finalBacklog: backlog.reduce((sum, value) => sum + value, 0),
      maxPartitionBacklog,
      maxLagSeconds: Number((maxPartitionBacklog / config.capacityPerPartition).toFixed(1)),
      p50PartitionLagSeconds: Number(percentile(lags, 0.5).toFixed(1)),
      clusterUtilizationPercent: Number(
        (
          (processedTotal /
            (config.partitions * config.capacityPerPartition * config.runSeconds)) *
          100
        ).toFixed(1),
      ),
      idleCapacity,
      hottestPartitionPercent: Number(
        (
          (hottestArrivalTotal / config.runSeconds / config.incomingPerSecond) *
          100
        ).toFixed(1),
      ),
      orderedStreams,
      orderingMode:
        strategy === "tenant_key"
          ? "global key order"
          : strategy === "random"
            ? "no key order"
            : `${orderedStreams} ordered substreams`,
      rebalances: strategy === "adaptive" ? 2 : 0,
    },
    finalBacklogByPartition: [...backlog],
    timeline,
    events,
  };
}

export function simulate(input: Partial<SimulationConfig> = {}): SimulationResult {
  const config = normalizeConfig(input);
  const adaptiveShardCount = adaptiveShards(config);
  return {
    config,
    adaptiveShardCount,
    results: (Object.keys(definitions) as StrategyId[]).map((strategy) =>
      runStrategy(strategy, config, adaptiveShardCount),
    ),
  };
}
