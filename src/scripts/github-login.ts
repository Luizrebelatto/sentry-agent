import { createGitHub } from "../github/client.js";
import { connectGitHub } from "../mcp/github.js";
import { renderError } from "../ui/render.js";

async function main(): Promise<void> {
  const client = await connectGitHub();
  try {
    console.log("Approve the access in your browser...");
    console.log(`Logged in to GitHub as ${await createGitHub(client, "").login()}`);
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  console.error(renderError(error));
  process.exitCode = 1;
});
