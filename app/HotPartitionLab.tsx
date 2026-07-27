"use client";

import { useMemo, useState } from "react";
import {
  defaultConfig,
  simulate,
  type SimulationConfig,
  type StrategyId,
} from "@/lib/simulation";

const presets = [
  { label: "One hot tenant", config: defaultConfig },
  {
    label: "Flash sale",
    config: {
      ...defaultConfig,
      incomingPerSecond: 5200,
      capacityPerPartition: 380,
      hotKeyPercent: 58,
      runSeconds: 180,
      seed: 8801,
    },
  },
  {
    label: "Even traffic",
    config: {
      ...defaultConfig,
      hotKeyPercent: 8,
      incomingPerSecond: 1800,
      runSeconds: 90,
      seed: 2240,
    },
  },
];

const sliders: Array<{
  key: keyof SimulationConfig;
  label: string;
  min: number;
  max: number;
  step: number;
  suffix: string;
}> = [
  { key: "partitions", label: "Partitions", min: 4, max: 32, step: 2, suffix: "" },
  {
    key: "incomingPerSecond",
    label: "Incoming events",
    min: 400,
    max: 8000,
    step: 100,
    suffix: "/s",
  },
  {
    key: "capacityPerPartition",
    label: "Partition capacity",
    min: 40,
    max: 800,
    step: 10,
    suffix: "/s",
  },
  { key: "hotKeyPercent", label: "Hot-key share", min: 5, max: 85, step: 1, suffix: "%" },
  { key: "saltShards", label: "Fixed salt shards", min: 2, max: 16, step: 1, suffix: "" },
  { key: "runSeconds", label: "Observation", min: 30, max: 300, step: 15, suffix: "s" },
];

const query = `from spans
| where messaging.system == "kafka"
| summarize
    ingress = sum(messaging.batch.message_count),
    max_lag = max(messaging.partition.lag),
    p50_lag = percentile(messaging.partition.lag, 50),
    utilization = avg(consumer.utilization)
  by bin(timestamp, 1s),
     messaging.destination.partition.id,
     routing.key_hash
| order by max_lag desc`;

function number(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

export default function HotPartitionLab() {
  const [config, setConfig] = useState(defaultConfig);
  const [selected, setSelected] = useState<StrategyId>("tenant_key");
  const [preset, setPreset] = useState("One hot tenant");
  const [copied, setCopied] = useState(false);
  const simulation = useMemo(() => simulate(config), [config]);
  const result =
    simulation.results.find((candidate) => candidate.id === selected) ??
    simulation.results[0];
  const tenant = simulation.results[0];
  const adaptive = simulation.results[2];
  const maxHeat = Math.max(...result.finalBacklogByPartition, 1);

  function update(key: keyof SimulationConfig, value: number) {
    setConfig((current) => ({ ...current, [key]: value }));
    setPreset("");
  }

  async function copyQuery() {
    await navigator.clipboard.writeText(query);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }

  return (
    <main>
      <nav className="nav">
        <a href="#top" className="logo">
          <span>HP</span> HOT PARTITION LAB
        </a>
        <div>
          <span>THERMAL MAP / LIVE MODEL</span>
          <a href="https://telemetry.sh" target="_blank" rel="noreferrer">
            telemetry.sh ↗
          </a>
        </div>
      </nav>

      <section className="hero" id="top">
        <div className="hero-copy">
          <p className="tag">A routing-key skew experiment</p>
          <h1>
            THE CLUSTER
            <span>HAS CAPACITY.</span>
            THE KEY
            <em>DOESN&apos;T.</em>
          </h1>
          <p className="lede">
            Aggregate headroom says{" "}
            <strong>
              {number(config.partitions * config.capacityPerPartition - config.incomingPerSecond)}
              /s spare
            </strong>
            . One tenant still sends {config.hotKeyPercent}% of traffic to the same
            routing decision.
          </p>
        </div>
        <div className="thermal">
          <div className="thermal-head">
            <span>PARTITION TEMPERATURE</span>
            <span>● CLUSTER HEALTHY</span>
          </div>
          <div className="thermal-grid">
            {tenant.finalBacklogByPartition.map((backlog, index) => (
              <div
                key={index}
                className={backlog > 0 ? "cell hot" : "cell"}
                style={{
                  "--heat": Math.max(0.06, backlog / Math.max(...tenant.finalBacklogByPartition)),
                } as React.CSSProperties}
              >
                <span>P{String(index).padStart(2, "0")}</span>
                <strong>{backlog > 0 ? `${Math.round(backlog / 1000)}k` : "0"}</strong>
              </div>
            ))}
          </div>
          <div className="thermal-foot">
            <span>CLUSTER UTIL.</span>
            <strong>{tenant.metrics.clusterUtilizationPercent}%</strong>
            <span>MAX LAG</span>
            <strong>{tenant.metrics.maxLagSeconds}s</strong>
          </div>
        </div>
      </section>

      <section className="workbench">
        <aside className="controls">
          <p className="tag">01 / ROUTING CONDITIONS</p>
          <h2>Make one key louder.</h2>
          <div className="presets">
            {presets.map((item) => (
              <button
                type="button"
                key={item.label}
                className={preset === item.label ? "active" : ""}
                onClick={() => {
                  setConfig(item.config);
                  setPreset(item.label);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="sliders">
            {sliders.map((slider) => (
              <label key={slider.key}>
                <span>
                  {slider.label}
                  <output>
                    {config[slider.key]}
                    {slider.suffix}
                  </output>
                </span>
                <input
                  type="range"
                  min={slider.min}
                  max={slider.max}
                  step={slider.step}
                  value={config[slider.key]}
                  onChange={(event) => update(slider.key, Number(event.target.value))}
                />
              </label>
            ))}
          </div>
          <div className="capacity-note">
            <span>CLUSTER CAPACITY</span>
            <strong>
              {number(config.partitions)} × {number(config.capacityPerPartition)} ={" "}
              {number(config.partitions * config.capacityPerPartition)}/s
            </strong>
            <small>{number(config.incomingPerSecond)}/s offered globally</small>
          </div>
        </aside>

        <div className="results">
          <p className="tag">02 / COMPARE ROUTING CONTRACTS</p>
          <div className="strategies">
            {simulation.results.map((strategy) => (
              <button
                type="button"
                key={strategy.id}
                className={selected === strategy.id ? "selected" : ""}
                style={{ "--accent": strategy.color } as React.CSSProperties}
                onClick={() => setSelected(strategy.id)}
              >
                <span>{strategy.shortLabel}</span>
                <div>
                  <small>{strategy.kicker}</small>
                  <strong>{strategy.label}</strong>
                </div>
                <em>{strategy.metrics.maxLagSeconds}s</em>
              </button>
            ))}
          </div>

          <article
            className="result-card"
            style={{ "--accent": result.color } as React.CSSProperties}
          >
            <header>
              <div>
                <span>{result.kicker}</span>
                <h2>{result.label}</h2>
                <p>{result.description}</p>
              </div>
              <blockquote>{result.verdict}</blockquote>
            </header>
            <div className="metrics">
              <div>
                <span>MAX LAG</span>
                <strong>{result.metrics.maxLagSeconds}<sup>s</sup></strong>
                <small>P50: {result.metrics.p50PartitionLagSeconds}s</small>
              </div>
              <div>
                <span>FINAL BACKLOG</span>
                <strong>{number(result.metrics.finalBacklog)}</strong>
                <small>events waiting</small>
              </div>
              <div>
                <span>CLUSTER UTIL.</span>
                <strong>{result.metrics.clusterUtilizationPercent}<sup>%</sup></strong>
                <small>{number(result.metrics.idleCapacity)} idle slots</small>
              </div>
              <div>
                <span>ORDERING</span>
                <strong className="ordering">{result.metrics.orderedStreams}</strong>
                <small>{result.metrics.orderingMode}</small>
              </div>
            </div>

            <div className="heat-title">
              <div>
                <span>FINAL PARTITION BACKLOG</span>
                <strong>Same cluster. Unequal queues.</strong>
              </div>
              <span>adaptive target: {simulation.adaptiveShardCount} shards</span>
            </div>
            <div className="heatmap" role="img" aria-label={`${result.label} partition backlog`}>
              {result.finalBacklogByPartition.map((backlog, index) => (
                <div key={index}>
                  <span>P{String(index).padStart(2, "0")}</span>
                  <i
                    style={{
                      "--heat": Math.max(0.035, backlog / maxHeat),
                    } as React.CSSProperties}
                  />
                  <strong>{backlog > 999 ? `${(backlog / 1000).toFixed(0)}k` : backlog}</strong>
                </div>
              ))}
            </div>
          </article>
        </div>
      </section>

      <section className="contrast">
        <p className="tag light">03 / THE AGGREGATE LIE</p>
        <h2>Idle partitions cannot process the hot key.</h2>
        <div className="contrast-grid">
          <article>
            <span>TENANT KEY</span>
            <strong>{number(tenant.metrics.idleCapacity)}</strong>
            <small>unused processing slots</small>
            <p>while P00 builds {number(tenant.metrics.maxPartitionBacklog)} events of backlog</p>
          </article>
          <div className="equals">
            <span>GLOBAL UTILIZATION</span>
            <strong>{tenant.metrics.clusterUtilizationPercent}%</strong>
            <span>still looks affordable</span>
          </div>
          <article className="safe">
            <span>ADAPTIVE SHARDS</span>
            <strong>{number(adaptive.metrics.finalBacklog)}</strong>
            <small>events left behind</small>
            <p>using {adaptive.metrics.orderedStreams} explicit ordered substreams</p>
          </article>
        </div>
      </section>

      <section className="evidence">
        <div>
          <p className="tag">04 / KEEP THE ROUTING DECISION</p>
          <h2>Partition is a dimension, not trivia.</h2>
          <p>
            Queue totals flatten the topology that caused the incident. Preserve the
            key hash, partition, per-partition lag, arrival rate, and consumer capacity
            on the same event.
          </p>
          <div className="fields">
            {[
              "messaging.destination.partition.id",
              "routing.key_hash",
              "messaging.partition.lag",
              "partition.arrival_rate",
              "consumer.capacity",
              "consumer.utilization",
              "routing.virtual_shard",
              "routing.rebalance_id",
            ].map((field) => <code key={field}>{field}</code>)}
          </div>
        </div>
        <div className="ledger">
          <div className="ledger-head">
            <span>{result.label.toUpperCase()} / HOTTEST EVENTS</span>
            <span>seed {config.seed}</span>
          </div>
          <div className="ledger-row labels">
            <span>TIME</span><span>PARTITION</span><span>KEY</span><span>IN</span><span>LAG</span>
          </div>
          {result.events.slice(-9).map((event, index) => (
            <div className="ledger-row" key={`${event.time}-${event.partitionId}-${index}`}>
              <span>{event.time.slice(3)}</span>
              <span>{event.partitionId.replace("partition-", "p-")}</span>
              <span>{event.routingKey}</span>
              <span>{event.arrivals}/s</span>
              <span className={event.backlog > 0 ? "danger" : ""}>
                {(event.lagMs / 1000).toFixed(1)}s
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="query">
        <div>
          <p className="tag light">05 / ASK TELEMETRY.SH</p>
          <h2>Find the key inside the average.</h2>
          <p>
            Keep the global view for capacity planning. Pivot to partition and routing
            key to explain why spare capacity failed to help.
          </p>
          <a href="https://telemetry.sh" target="_blank" rel="noreferrer">
            Explore telemetry.sh ↗
          </a>
        </div>
        <div className="query-card">
          <div>
            <span>hot-partition.tql</span>
            <button type="button" onClick={copyQuery}>{copied ? "COPIED" : "COPY"}</button>
          </div>
          <pre><code>{query}</code></pre>
        </div>
      </section>

      <footer>
        <a href="#top" className="logo"><span>HP</span> HOT PARTITION LAB</a>
        <p>Deterministic explanatory model. Not a broker benchmark.</p>
        <a href="#top">BACK TO TOP ↑</a>
      </footer>
    </main>
  );
}
