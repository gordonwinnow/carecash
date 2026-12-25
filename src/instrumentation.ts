/** Runs once when the server starts (Next.js instrumentation). Starts the hourly clean-up of old demo households. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startDemoCleanup } = await import("./lib/demo");
  startDemoCleanup();
}
