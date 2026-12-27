import { connectSentry } from "../mcp/sentry.js";
import { renderError } from "../ui/render.js";

async function main(): Promise<void> {
  const client = await connectSentry();
  try {
    const { tools } = await client.listTools();
    console.log(`Connected to ${client.getServerVersion()?.name}. ${tools.length} tools:\n`);
    for (const tool of tools) {
      const access = tool.annotations?.readOnlyHint ? "read " : "WRITE";
      console.log(`${access}  ${tool.name}`);
    }
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  console.error(renderError(error));
  process.exitCode = 1;
});
