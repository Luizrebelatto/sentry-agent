import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const TIMEOUT_MS = 5 * 60_000;
const MAX_OUTPUT = 8_000;

export type RunResult = { passed: boolean; output: string };
export type Sandbox = {
  setup: () => Promise<RunResult>;
  test: () => Promise<RunResult>;
};

export function checkDocker(): void {
  try {
    execFileSync("docker", ["info"], { stdio: "ignore", timeout: 15_000 });
  } catch {
    throw new Error("Docker is not running. Start it (for example, `colima start`) and try again.");
  }
}

export function createSandbox(
  root: string,
  config: { image: string; setupCommand?: string; testCommand: string },
): Sandbox {
  function run(command: string, network: "none" | "bridge"): Promise<RunResult> {
    const name = `sentry-agent-${randomUUID()}`;
    const user = process.getuid ? ["--user", `${process.getuid()}:${process.getgid!()}`] : [];
    const args = [
      "run", "--rm", "--name", name, "--network", network, ...user,
      "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
      "--memory", "2g", "--pids-limit", "512",
      "--volume", `${root}:/app`,
      // Hides .git, so code in the container cannot change what Git runs on this machine.
      "--tmpfs", "/app/.git",
      "--workdir", "/app", "--env", "HOME=/tmp", "--env", "CI=1",
      config.image, "sh", "-c", command,
    ];

    return new Promise((resolve, reject) => {
      execFile("docker", args, { timeout: TIMEOUT_MS, maxBuffer: 50 * 1024 * 1024 }, (error, stdout, stderr) => {
        const output = `${stdout}\n${stderr}`.trim().slice(-MAX_OUTPUT);
        if (!error) return resolve({ passed: true, output });

        // Stopping the docker command does not stop the container.
        if (error.killed || typeof error.code !== "number") {
          execFile("docker", ["rm", "--force", name], () =>
            reject(new Error(`"${command}" was stopped: it timed out or printed too much.`)),
          );
          return;
        }
        // 125 to 127: the command never ran, which says nothing about the code.
        if (error.code >= 125 && error.code <= 127) {
          return reject(new Error(`Could not run "${command}" in ${config.image}: ${output}`));
        }
        resolve({ passed: false, output });
      });
    });
  }

  return {
    // Runs before the model changes anything, so it may use the network to install dependencies.
    setup: async () => (config.setupCommand ? run(config.setupCommand, "bridge") : { passed: true, output: "" }),
    test: () => run(config.testCommand, "none"),
  };
}
