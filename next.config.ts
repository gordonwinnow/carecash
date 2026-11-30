import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
    // Keep visited pages on the phone for a minute so going back to a tab is instant (default is 0: refetch every tap).
    // Saving anything still refreshes them at once (actions call revalidatePath("/", "layout")).
    staleTimes: { dynamic: 60 },
  },
};

export default nextConfig;
