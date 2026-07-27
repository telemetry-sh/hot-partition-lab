import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ??
    requestHeaders.get("host") ??
    "hot-partition-lab.telemetry.sh";
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") ? "http" : "https");

  return {
    metadataBase: new URL(`${protocol}://${host}`),
    title: "Hot Partition Lab — The cluster has capacity. The key doesn't.",
    description:
      "A deterministic simulator for skewed routing keys, partition lag, salting, adaptive sharding, and ordering tradeoffs.",
    icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
    openGraph: {
      title: "The cluster has capacity. The key doesn't.",
      description:
        "See how one routing key melts one partition while aggregate capacity looks healthy.",
      type: "website",
    },
    twitter: {
      card: "summary",
      title: "The cluster has capacity. The key doesn't.",
      description:
        "An interactive lab for hot-key routing and partition-level telemetry.",
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
